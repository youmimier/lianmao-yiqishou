// 猫咪系统:状态机 + 捣乱执行(纯逻辑,不依赖 Cocos)。
//
// 设计要点:
//   * 时间完全由外部传入的 update(dt) 推进,不用真实时钟 —— 可以精确测试、可以暂停。
//   * 随机数由外部注入(rng),同一 seed 的进程完全可复现。
//   * 每 intervalMin~intervalMax 秒判定一次;判定成功才行动;每关最多 maxMischief 次机会。
//   * 捣乱前一定有预警(WALK 走过去 + PREPARE_MISCHIEF 抬爪),这段时间点猫就能驱赶,
//     但**驱赶同样消耗一次机会**(防止玩家一直戳猫把捣乱全躲掉)。
//   * 目标与落点必须通过 CatSafety 的安全检查(只碰未被压住的场上物品、物品总数不变、不会死局),
//     任何一项不通过就取消本次捣乱,不计数。
//
// 典型接入(界面窗口 C):
//   const cat = new CatSystem({ host: game, config: level.cat, rng, canStillWin });
//   update 里: cat.update(dt); 通知点击时: cat.tap();
//   每帧: for (const e of cat.drainEvents()) 播放对应动画。

import type { CatConfig } from '../Types';
import type {
  CatCancelReason,
  CatEvent,
  CatfightConfig,
  CatfightMove,
  CatfightFields,
  CatHost,
  CatNudgeKind,
  CatState,
  CatTapResult,
  CatTiming,
  CatTimingFields,
  MischiefPlan,
} from './CatTypes';
import { DEFAULT_CAT_IDS, catfightFromConfig, makeCatTiming, timingFromConfig } from './CatTypes';
import type { SolvableCheck } from './CatSafety';
import {
  displaceForCatfight,
  findMischiefPlan,
  isSafeFreeMove,
  isSafeRelocation,
  shuffleBoardForCatfight,
  verifyBoardWithSolver,
} from './CatSafety';
import type { BoardCheckResult } from './CatSafety';

export interface CatSystemOptions {
  /** 猫咪看到/改动的游戏状态 */
  host: CatHost;
  /** 关卡的 cat 字段:enabled / 判定间隔 / 每关次数上限(以及可选的时长,见 CatTimingFields) */
  config: CatConfig & CatTimingFields & CatfightFields;
  /** 外部随机数,返回 [0,1) */
  rng: () => number;
  /** 可解性预判(生产环境用 Solver:solveState(state).verdict === 'solvable') */
  canStillWin: SolvableCheck;
  /**
   * 大暴走用的"完整求解器 + 节点数"验证。默认就是 verifyBoardWithSolver,
   * 只有在测试里想模拟"证明不可解"时才需要注入别的实现。
   */
  verifyBoard?: (host: CatHost, nodeLimit: number) => BoardCheckResult;
  /**
   * 覆盖时长(走动/预警/扒拉/逃跑)。不传时自动读关卡 cat 字段里的同名可选参数,
   * 都没有才用 DEFAULT_CAT_TIMING。传了以这里为准(关卡 JSON 里的同名字段被忽略)。
   */
  timing?: Partial<CatTiming>;
}

/** 一次更新里最多跨过多少个状态(防止配置异常导致死循环) */
const MAX_STEPS_PER_UPDATE = 64;

/** 玩家操作反馈的最小间隔(秒):连续 nudge 只响应一次,免得猫变成抽筋 */
const NUDGE_COOLDOWN = 1.5;

/**
 * 一场打架里最多允许用几次求解器(默认 0 = 只用"不动遮挡"的空位,可证明安全且几乎零开销)。
 * 实测:预算给 1 时,30~42 件物品的关卡上那一帧可能飙到 200~800ms;给 0 则是 0~80ms,
 * 而且三关实测照样能挪满 4 件(空位足够)。真要更"乱"再调大,代价是可能卡一帧。
 */
const CATFIGHT_SOLVER_BUDGET = 0;

/**
 * 大暴走(把所有物品重新打乱)整场能花的求解器节点总预算。
 * 60000 节点 ≈ 100~300ms;预算内证不出"可解"就退回安全方案,绝不让画面冻结几十秒。
 */
const CATFIGHT_NODE_BUDGET = 60000;

export class CatSystem {
  readonly host: CatHost;
  readonly config: CatConfig & CatTimingFields & CatfightFields;
  readonly timing: CatTiming;
  rng: () => number;
  canStillWin: SolvableCheck;
  verifyBoard: (host: CatHost, nodeLimit: number) => BoardCheckResult;

  /** 当前状态 */
  state: CatState;
  /** 游戏内累计时间(秒),只由 update(dt) 推进 */
  elapsed: number;
  /** 距离下一次判定还剩几秒;Infinity 表示这只猫不再判定 */
  checkTimer: number;
  /** 当前状态还剩几秒(IDLE 用不上) */
  stateTimer: number;
  /** 预警阶段锁定的捣乱计划;null 表示当前没有待执行的捣乱 */
  plan: MischiefPlan | null;
  /** 事件队列,界面用 drainEvents() 取走 */
  events: CatEvent[];
  /** 上一次响应"玩家操作反馈"的游戏内时刻;-Infinity 表示还没响应过 */
  lastNudgeAt: number;
  /**
   * 本关已经被普通捣乱挪过的物品下标。
   * 选目标时优先避开它们:三次机会落在三件不同的物品上,比猫反复扒拉同一件更像"猫在到处捣乱"。
   * 只是"优先避开",不是禁止 —— 场上只剩它可扒时照扒不误。
   */
  readonly movedTargets: Set<number>;

  // ===== 多猫 =====
  /** 同时在场的猫(素材前缀,如 cow/tux/grey/silver) */
  readonly cats: string[];
  /** 这一次普通捣乱是哪只猫在做;-1 表示没有在做 */
  activeCat: number;

  // ===== 猫打架 =====
  readonly catfight: CatfightConfig;
  /** 打架阶段:none 平常 / warn 聚集预警(可驱赶)/ fight 开打中 */
  catfightPhase: 'none' | 'warn' | 'fight';
  /** 当前打架阶段还剩几秒 */
  catfightTimer: number;
  /** 预定开打的游戏内时刻(Infinity 表示本关不会打) */
  catfightDueAt: number;
  /** 真正打完的架数(不含被取消的) */
  catfightCount: number;
  /** 被玩家取消过:本关不再触发 */
  catfightCancelled: boolean;
  /**
   * 本关已经消耗掉的"机会"数:捣乱成功一次算一次,**被玩家驱赶一次也算一次**。
   * 这样玩家不能靠一直戳猫把捣乱全躲掉。上限是 config.maxMischief。
   * 初始值取 GameState.mischiefCount,读档/重建时已经发生的捣乱不会重复计算。
   */
  spent: number;

  constructor(opts: CatSystemOptions) {
    this.host = opts.host;
    this.config = opts.config;
    // 优先级:显式传入的 timing > 关卡 JSON 的 cat 字段 > 默认值
    this.timing = makeCatTiming({ ...timingFromConfig(opts.config), ...opts.timing });
    this.rng = opts.rng;
    this.canStillWin = opts.canStillWin;
    this.verifyBoard = opts.verifyBoard || verifyBoardWithSolver;
    this.state = 'IDLE';
    this.elapsed = 0;
    this.stateTimer = 0;
    this.plan = null;
    this.events = [];
    this.lastNudgeAt = Number.NEGATIVE_INFINITY;
    this.movedTargets = new Set<number>();

    // 多猫:catIds 决定用哪几张图,catCount 决定同时在场几只(1~4)
    const rawIds = Array.isArray(opts.config.catIds) ? opts.config.catIds.filter((x) => typeof x === 'string' && x.length > 0) : [];
    const ids = rawIds.length > 0 ? rawIds : DEFAULT_CAT_IDS.slice();
    const wantCount = Math.floor(Number(opts.config.catCount));
    const n = Number.isFinite(wantCount) ? Math.min(4, Math.max(1, wantCount)) : 4;
    this.cats = [];
    for (let i = 0; i < n; i++) this.cats.push(ids[i % ids.length]);
    this.activeCat = -1;

    // 猫打架:本关打不打、什么时候打
    this.catfight = catfightFromConfig(opts.config);
    this.catfightPhase = 'none';
    this.catfightTimer = 0;
    this.catfightCount = 0;
    this.catfightCancelled = false;
    const fightable = this.isEnabled() && this.catfight.enabled && this.catfight.maxPerLevel > 0;
    this.catfightDueAt = fightable ? this.pickCatfightDue() : Number.POSITIVE_INFINITY;
    // 已经成功捣乱过的次数记在 GameState 上,重建猫咪系统时接着算,不重复消耗机会
    const already = Math.floor(Number(this.host.mischiefCount));
    this.spent = Number.isFinite(already) && already > 0 ? already : 0;
    // 第一次判定也从"开局后 20~30 秒"开始算
    this.checkTimer = this.isEnabled() ? this.pickInterval() : Infinity;
  }

  /** 本关还剩几次机会(捣乱成功和被驱赶都会消耗) */
  get quotaLeft(): number {
    // maxMischief 写坏(缺字段 / NaN)时按 0 算:界面读 quotaLeft 也不会看到 NaN
    const max = Math.floor(Number(this.config.maxMischief));
    const cap = Number.isFinite(max) ? Math.max(0, max) : 0;
    return Math.max(0, cap - this.spent);
  }

  /**
   * 本关还有没有可能打这一架(没打过、没被取消、还有次数)。
   * 离场条件要用它:普通捣乱次数用完但架还没打时,猫仍然留在场上。
   */
  get catfightPending(): boolean {
    if (!this.isEnabled() || !this.catfight.enabled) return false;
    if (this.catfightCancelled) return false;
    return this.catfightCount < this.catfight.maxPerLevel;
  }

  /**
   * 猫咪是否已经离场。
   * 规则(主控 M 定):机会用完 **且** 打架事件已经结束(打过 / 不打架 / 已取消),
   * 才真正离场 —— 否则玩家会遇到"捣乱次数用完,猫凭空消失,但说好的打架还没来"。
   */
  get isGone(): boolean {
    if (!this.isEnabled()) return true;
    // 机会用完了,还要等手上这次动作(扒拉/逃跑)播完才真的不在画面里
    if (this.quotaLeft > 0) return false;
    if (this.catfightPending) return false;
    return this.state === 'IDLE' && this.catfightPhase === 'none';
  }

  /**
   * 打架期间(聚集预警 + 开打)界面应该锁住物品操作。
   * 给 C 的单一判断入口:看这一个字段就够,不用比对 catfightPhase / state 多个值。
   */
  get isInputLocked(): boolean {
    return this.catfightPhase !== 'none';
  }

  /** 当前预警锁定的目标物品下标;-1 表示没有 */
  get targetItem(): number {
    return this.plan ? this.plan.itemIndex : -1;
  }

  /** 距离下一次判定还有多少秒(界面可以拿来做"猫要来了"的提示) */
  get secondsUntilCheck(): number {
    return this.checkTimer;
  }

  /**
   * 当前动作播到第几成(0~1)。界面做插值用,避免自己在界面里另写一套"速度"。
   *   WALK:0→1 表示从起点走到目标物品旁边,走到 1 时正好该抬爪;
   *   PREPARE_MISCHIEF:0→1 是抬爪预警的进度(可以做光圈呼吸);
   *   MISCHIEF / RUN_AWAY:动作进度;
   *   IDLE:返回 0。
   * 界面的正确用法:猫的位置 = 起点 + (终点 - 起点) * cat.progress,
   * 这样"走多久"完全由逻辑层的 timing.walkSeconds 决定,界面的 px/秒 就不需要了。
   */
  get progress(): number {
    let total = 0;
    if (this.state === 'WALK') total = this.timing.walkSeconds;
    else if (this.state === 'PREPARE_MISCHIEF') total = this.timing.prepareSeconds;
    else if (this.state === 'MISCHIEF') total = this.timing.mischiefSeconds;
    else if (this.state === 'RUN_AWAY') total = this.timing.runAwaySeconds;
    if (!(total > 0)) return this.state === 'IDLE' ? 0 : 1;
    const p = 1 - this.stateTimer / total;
    return p < 0 ? 0 : p > 1 ? 1 : p;
  }

  /**
   * 推进时间。
   * 传 0、负数或 NaN 时什么都不做;传很大的 dt(比如切后台回来)会按状态顺序一路追平。
   */
  update(dt: number): void {
    if (!(dt > 0)) return;
    this.elapsed += dt;
    if (!this.isEnabled()) return;
    if (this.host.status !== 'playing') {
      this.endForGameOver();
      return;
    }

    // 打架(含预警)期间:普通捣乱的倒计时暂停,这一帧的时间只给打架。
    // 打架在这一帧里提前结束的话,多出来的时间照常还给普通捣乱,不会被吞掉。
    let left = dt;
    if (this.catfightPhase !== 'none') {
      left = this.advanceCatfight(left);
      if (this.catfightPhase !== 'none' || left <= 0) return;
    }

    for (let guard = 0; guard < MAX_STEPS_PER_UPDATE && left > 0; guard++) {
      if (this.host.status !== 'playing') {
        this.endForGameOver();
        return;
      }

      if (this.state === 'IDLE') {
        // 待机:先看这一架该不该开打。注意**触发点之前的那段时间要先还给捣乱倒计时**,
        // 否则一次 update 传了大 dt 时,这段时间会被打架整个吞掉(实测过的 bug)。
        if (this.catfightPending) {
          const now = this.elapsed - left; // 这一帧已经走到哪了
          const untilFight = this.catfightDueAt - now;
          if (untilFight <= left) {
            const before = Math.max(0, untilFight);
            if (this.checkTimer !== Infinity) this.checkTimer = Math.max(0, this.checkTimer - before);
            left -= before;
            this.startCatfightWarn();
            // 预警/开打在这一帧里就走完的话,剩下的时间继续给普通捣乱
            left = this.advanceCatfight(left);
            if (this.catfightPhase !== 'none' || left <= 0) return;
            continue;
          }
        }
        // 待机:倒计时到 0 就开始下一次判定
        if (!this.hasQuota()) {
          this.checkTimer = Infinity;
          return;
        }
        if (this.checkTimer === Infinity) return;
        if (this.checkTimer > left) {
          this.checkTimer -= left;
          left = 0;
          break;
        }
        left -= Math.max(0, this.checkTimer);
        this.checkTimer = 0;
        this.startCheck();
        continue;
      }

      // 其余状态:把当前动作播完再进入下一个状态
      if (this.stateTimer > left) {
        this.stateTimer -= left;
        left = 0;
        break;
      }
      left -= Math.max(0, this.stateTimer);
      this.stateTimer = 0;
      this.advance();
    }
  }

  /**
   * 玩家操作反馈(界面调用):玩家刚收纳成功 → 'happy',刚卡住/操作无效 → 'curious'。
   *
   * 这个入口**只产生一个事件**,不动任何游戏状态、不动判定倒计时、不动捣乱时间线。
   * 以下情况直接忽略(返回 false):
   *   * 关卡没开猫 / 本关机会已经用完(isGone);
   *   * 游戏已经结束;
   *   * 猫正在做捣乱相关的动作(WALK / PREPARE_MISCHIEF / MISCHIEF / RUN_AWAY)——
   *     正在捣乱的猫不该被玩家的一次收纳打断,也不该因此改变时间线;
   *   * 距离上次反馈不足 1.5 秒(节流,时间是游戏内时间,只由 update(dt) 推进)。
   * 返回 true 表示这次反馈被采纳(事件已经进队列)。
   */
  nudge(kind: CatNudgeKind): boolean {
    if (kind !== 'happy' && kind !== 'curious') return false;
    if (!this.isEnabled() || this.isGone) return false;
    if (this.host.status !== 'playing') return false;
    if (this.state !== 'IDLE') return false;
    if (this.catfightPhase !== 'none') return false;
    if (this.elapsed - this.lastNudgeAt < NUDGE_COOLDOWN) return false;
    this.lastNudgeAt = this.elapsed;
    this.emit({ type: 'nudge', kind, time: this.elapsed });
    return true;
  }

  /**
   * 点击猫咪。
   * 只有在预警阶段(走过去 + 抬爪)点它才有用:猫会逃跑,本次捣乱取消,不计数。
   * 扒拉动作已经开始(MISCHIEF)就来不及了;待机时点它没有影响,也不重置倒计时。
   */
  tap(): CatTapResult {
    // 打架预警期间点任意一只猫 = 取消整场(不消耗任何次数,但本关不再打)
    if (this.catfightPhase === 'warn') {
      this.cancelCatfight();
      return { hit: true, cancelled: true, itemIndex: -1, reason: 'shooed', catfight: true, state: this.state };
    }
    // 已经开打了,来不及
    if (this.catfightPhase === 'fight') {
      return { hit: true, cancelled: false, itemIndex: -1, reason: 'too-late', catfight: true, state: this.state };
    }
    if (this.isGone) return { hit: false, cancelled: false, itemIndex: -1, reason: 'cat-gone', state: this.state };

    if (this.state === 'WALK' || this.state === 'PREPARE_MISCHIEF') {
      const itemIndex = this.targetItem;
      this.plan = null;
      // 驱赶也算消耗一次机会:否则玩家一直戳猫就能把捣乱全躲掉
      this.spent += 1;
      this.emit({ type: 'cancelled', reason: 'shooed', itemIndex, time: this.elapsed });
      this.enter('RUN_AWAY', this.timing.runAwaySeconds);
      return { hit: true, cancelled: true, itemIndex, reason: 'shooed', state: this.state };
    }
    if (this.state === 'MISCHIEF') {
      return { hit: true, cancelled: false, itemIndex: -1, reason: 'too-late', state: this.state };
    }
    return { hit: true, cancelled: false, itemIndex: -1, reason: 'no-mischief-pending', state: this.state };
  }

  /** 取走累积的事件(取完自动清空) */
  drainEvents(): CatEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  // ---------- 猫打架 ----------

  /** 从现在起,还要过多久才可能开打:在 [triggerMin, triggerMax] 之间随机 */
  private pickCatfightDelay(): number {
    const min = Math.max(0, this.catfight.triggerMin);
    const max = Math.max(min, this.catfight.triggerMax);
    if (!Number.isFinite(min) || !Number.isFinite(max)) return Number.POSITIVE_INFINITY;
    return min + this.rng() * (max - min);
  }

  /** 预定开打时刻(绝对时间):从现在起 [triggerMin, triggerMax] 秒之间 */
  private pickCatfightDue(): number {
    const delay = this.pickCatfightDelay();
    return Number.isFinite(delay) ? this.elapsed + delay : Number.POSITIVE_INFINITY;
  }

  /** 进入聚集预警(这 3 秒里点任意一只猫可以取消整场) */
  private startCatfightWarn(): void {
    this.catfightDueAt = Number.POSITIVE_INFINITY; // 只触发一次
    this.catfightPhase = 'warn';
    this.catfightTimer = Math.max(0, this.catfight.warnSeconds);
    this.emit({ type: 'CATFIGHT_WARN', cats: this.cats.slice(), time: this.elapsed });
    if (this.catfightTimer <= 0) this.fight();
  }

  /**
   * 推进打架阶段。返回值是"打架已经结束、这一帧还剩多少秒",交还给普通捣乱的倒计时。
   * 预警→开打、开打→散开这两次切换都不吞时间:传进来的 dt 比剩余时长长时,
   * 多出来的部分顺延到下一阶段(和普通状态机的处理一致)。
   */
  private advanceCatfight(dt: number): number {
    let left = Math.max(0, dt);
    for (let guard = 0; guard < MAX_STEPS_PER_UPDATE && left > 0; guard++) {
      if (this.catfightPhase === 'none') return left;
      if (this.catfightTimer > left) {
        this.catfightTimer -= left;
        return 0;
      }
      left -= Math.max(0, this.catfightTimer);
      this.catfightTimer = 0;
      if (this.catfightPhase === 'warn') {
        this.fight();
        continue;
      }
      // 开打动作放完 → 散开；若本关允许打多场(如噩梦模式2场)，重新排下一场
      this.catfightPhase = 'none';
      this.catfightDueAt = this.catfightPending ? this.pickCatfightDue() : Number.POSITIVE_INFINITY;
      this.emit({ type: 'CATFIGHT_END', cats: this.cats.slice(), cancelled: false, time: this.elapsed });
      return left;
    }
    return this.catfightPhase === 'none' ? left : 0;
  }

  /**
   * 真的开打:随机挑 3~4 件场上物品各自挪到安全位置。
   * 每一件都单独过安全检查(CatSafety.displaceForCatfight),会死局/说不准的那件直接跳过。
   * 挪动物品**不改去向**(itemStatus 不变),也不计入 mischiefCount(打架单独计数)。
   */
  private fight(): void {
    let moves: CatfightMove[] = [];
    let usedFallback = false;

    if (this.catfight.mode === 'all') {
      // 大暴走:整盘打乱,并用完整求解器验证"仍可解";不行就重试,再不行退回安全方案
      const res = shuffleBoardForCatfight(this.host, this.rng, {
        retries: this.catfight.shuffleRetries,
        minCenterDist: this.catfight.minCenterDist,
        nodeBudget: CATFIGHT_NODE_BUDGET,
        verify: this.verifyBoard,
      });
      if (res.ok) {
        moves = res.moves;
      } else {
        usedFallback = true;
        this.emit({
          type: 'CATFIGHT_FALLBACK',
          cats: this.cats.slice(),
          reason: res.reason,
          retries: res.retries,
          nodes: res.nodes,
          time: this.elapsed,
        });
      }
    }

    if (this.catfight.mode !== 'all' || usedFallback) {
      const span = Math.max(0, this.catfight.itemsMax - this.catfight.itemsMin);
      const count = this.catfight.itemsMin + (span > 0 ? Math.floor(this.rng() * (span + 1)) : 0);
      moves = displaceForCatfight(
        this.host,
        this.rng,
        count,
        this.catfight.attemptsPerItem,
        this.timing.minMoveDistance,
        this.canStillWin,
        CATFIGHT_SOLVER_BUDGET,
      );
    }
    this.catfightCount += 1;
    this.emit({ type: 'CATFIGHT_START', cats: this.cats.slice(), items: moves, time: this.elapsed });
    if (this.catfight.fightSeconds <= 0) {
      this.catfightPhase = 'none';
      this.catfightTimer = 0;
      this.catfightDueAt = this.catfightPending ? this.pickCatfightDue() : Number.POSITIVE_INFINITY;
      this.emit({ type: 'CATFIGHT_END', cats: this.cats.slice(), cancelled: false, time: this.elapsed });
      return;
    }
    this.catfightPhase = 'fight';
    this.catfightTimer = this.catfight.fightSeconds;
  }

  /** 玩家在预警期驱赶:整场取消,不消耗任何次数,但本关不再打 */
  private cancelCatfight(): void {
    this.catfightPhase = 'none';
    this.catfightTimer = 0;
    this.catfightDueAt = Number.POSITIVE_INFINITY;
    this.catfightCancelled = true;
    this.emit({ type: 'CATFIGHT_END', cats: this.cats.slice(), cancelled: true, time: this.elapsed });
  }

  /**
   * 关卡结束(胜利/失败)时的收尾。
   * 关键:**不把猫永久关掉** —— 玩家看完广告复活后 GameState 会回到 playing,
   * 猫必须照常继续(判定倒计时重新排上、没打成的架重新排期)。
   * 这个方法每帧都会被调用,所以必须幂等:收过一次之后什么都不做。
   */
  private endForGameOver(): void {
    if (this.state !== 'IDLE') {
      const itemIndex = this.targetItem;
      this.plan = null;
      this.emit({ type: 'cancelled', reason: 'game-over', itemIndex, time: this.elapsed });
      this.state = 'IDLE';
      this.stateTimer = 0;
      this.emit({ type: 'state', state: 'IDLE', cat: -1, time: this.elapsed });
      // 复活后照常判定;机会真用完了才不再排
      this.checkTimer = this.hasQuota() ? this.pickInterval() : Infinity;
    }
    if (this.catfightPhase === 'none') return;
    const wasWarn = this.catfightPhase === 'warn';
    this.catfightPhase = 'none';
    this.catfightTimer = 0;
    this.emit({ type: 'CATFIGHT_END', cats: this.cats.slice(), cancelled: true, time: this.elapsed });
    // 预警就被打断的架:这一架根本没打成,复活后按同样的触发窗重新排一次。
    // (开打中途被打断的,物品已经乱过了,catfightCount 也已经记上,不再重排)
    this.catfightDueAt = wasWarn && this.catfightPending ? this.elapsed + this.pickCatfightDelay() : Number.POSITIVE_INFINITY;
  }

  // ---------- 内部 ----------

  private isEnabled(): boolean {
    return this.config.enabled === true;
  }

  private hasQuota(): boolean {
    return this.quotaLeft > 0;
  }

  /** 在 [intervalMin, intervalMax] 之间取一个判定间隔 */
  private pickInterval(): number {
    const min = Math.max(0, this.config.intervalMin);
    const max = Math.max(min, this.config.intervalMax);
    // 配置缺失/写错(0、NaN)时干脆不判定,不要让猫每帧都跳出来
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > 0)) return Infinity;
    return min + this.rng() * (max - min);
  }

  /** 倒计时到点:判定一次,决定这一轮捣乱的目标 */
  private startCheck(): void {
    this.checkTimer = 0;
    if (!this.hasQuota()) {
      this.checkTimer = Infinity;
      return;
    }
    // 由哪只猫执行这次捣乱:随机(四只猫共用同一套次数预算,所以只挑一只)
    this.activeCat = this.cats.length > 0 ? Math.floor(this.rng() * this.cats.length) : -1;
    // 本关已经扒过的物品排在候选队尾:三次机会落在三件不同的东西上,更像"到处捣乱"
    const plan = findMischiefPlan(this.host, this.rng, this.timing, this.canStillWin, this.movedTargets);
    if (!plan) {
      // 场上没有能安全扒拉的物品:这次不捣乱,排下一次
      this.emit({ type: 'cancelled', reason: 'no-candidate', itemIndex: -1, time: this.elapsed });
      this.reschedule();
      return;
    }
    this.plan = plan;
    this.enter('WALK', this.timing.walkSeconds);
  }

  /** 当前状态到期,进入下一个状态 */
  private advance(): void {
    switch (this.state) {
      case 'WALK':
        this.enter('PREPARE_MISCHIEF', this.timing.prepareSeconds);
        return;
      case 'PREPARE_MISCHIEF':
        this.performMischief();
        return;
      case 'MISCHIEF':
        // 扒拉完就溜走;次数用完则不再回来
        if (this.hasQuota()) this.enter('RUN_AWAY', this.timing.runAwaySeconds);
        else this.toIdle();
        return;
      case 'RUN_AWAY':
        this.toIdle();
        return;
      default:
        return;
    }
  }

  /** 真正执行捣乱。执行前重新做一遍安全检查:预警期间玩家可能已经把目标物品收走了 */
  private performMischief(): void {
    const plan = this.plan;
    this.plan = null;
    if (!plan || !this.hasQuota()) {
      this.cancel('no-candidate', plan ? plan.itemIndex : -1);
      return;
    }
    // 重新校验(按当初判定的方式重新验一遍,预警期间场上可能已经变了)
    const ok =
      plan.verified === 'geometry'
        ? isSafeFreeMove(this.host, plan.itemIndex, plan.to.x, plan.to.y)
        : isSafeRelocation(this.host, plan.itemIndex, plan.to.x, plan.to.y, this.canStillWin);
    if (!ok) {
      this.cancel('unsafe', plan.itemIndex);
      return;
    }
    const item = this.host.items[plan.itemIndex];
    const from = { x: item.x, y: item.y };
    if (!this.host.relocateItem(plan.itemIndex, plan.to.x, plan.to.y)) {
      this.cancel('unsafe', plan.itemIndex);
      return;
    }
    // 计一次捣乱(影响星级),并消耗一次机会。数量守恒由 CatSafety 保证
    this.host.mischiefCount += 1;
    this.spent += 1;
    this.movedTargets.add(plan.itemIndex);
    this.emit({ type: 'mischief', itemIndex: plan.itemIndex, from, to: { x: plan.to.x, y: plan.to.y }, time: this.elapsed });
    this.enter('MISCHIEF', this.timing.mischiefSeconds);
  }

  /** 取消本次捣乱:猫逃跑,物品不动,次数不扣 */
  private cancel(reason: CatCancelReason, itemIndex = this.targetItem): void {
    this.plan = null;
    this.emit({ type: 'cancelled', reason, itemIndex, time: this.elapsed });
    this.enter('RUN_AWAY', this.timing.runAwaySeconds);
  }

  /** 回到待机,并重新开始下一次判定的倒计时 */
  private toIdle(): void {
    this.reschedule();
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.emit({ type: 'state', state: 'IDLE', cat: -1, time: this.elapsed });
  }

  private reschedule(): void {
    this.checkTimer = this.hasQuota() ? this.pickInterval() : Infinity;
  }

  private enter(state: CatState, seconds: number): void {
    this.state = state;
    this.stateTimer = Math.max(0, seconds);
    this.emit({ type: 'state', state, cat: state === 'IDLE' ? -1 : this.activeCat, time: this.elapsed });
  }

  private emit(event: CatEvent): void {
    this.events.push(event);
  }
}
