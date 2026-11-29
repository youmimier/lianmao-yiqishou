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
  CatHost,
  CatNudgeKind,
  CatState,
  CatTapResult,
  CatTiming,
  CatTimingFields,
  MischiefPlan,
} from './CatTypes';
import { makeCatTiming, timingFromConfig } from './CatTypes';
import type { SolvableCheck } from './CatSafety';
import { findMischiefPlan, isSafeFreeMove, isSafeRelocation } from './CatSafety';

export interface CatSystemOptions {
  /** 猫咪看到/改动的游戏状态 */
  host: CatHost;
  /** 关卡的 cat 字段:enabled / 判定间隔 / 每关次数上限(以及可选的时长,见 CatTimingFields) */
  config: CatConfig & CatTimingFields;
  /** 外部随机数,返回 [0,1) */
  rng: () => number;
  /** 可解性预判(生产环境用 Solver:solveState(state).verdict === 'solvable') */
  canStillWin: SolvableCheck;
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

export class CatSystem {
  readonly host: CatHost;
  readonly config: CatConfig & CatTimingFields;
  readonly timing: CatTiming;
  rng: () => number;
  canStillWin: SolvableCheck;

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
    this.state = 'IDLE';
    this.elapsed = 0;
    this.stateTimer = 0;
    this.plan = null;
    this.events = [];
    this.lastNudgeAt = Number.NEGATIVE_INFINITY;
    // 已经成功捣乱过的次数记在 GameState 上,重建猫咪系统时接着算,不重复消耗机会
    this.spent = Math.max(0, Math.floor(this.host.mischiefCount));
    // 第一次判定也从"开局后 20~30 秒"开始算
    this.checkTimer = this.isEnabled() ? this.pickInterval() : Infinity;
  }

  /** 本关还剩几次机会(捣乱成功和被驱赶都会消耗) */
  get quotaLeft(): number {
    const max = Math.max(0, Math.floor(this.config.maxMischief));
    return Math.max(0, max - this.spent);
  }

  /** 猫咪是否已经离场(关卡没开猫,或本关机会用完并播完最后一段动画) */
  get isGone(): boolean {
    if (!this.isEnabled()) return true;
    // 机会用完了,还要等手上这次动作(扒拉/逃跑)播完才真的不在画面里
    return this.quotaLeft <= 0 && this.state === 'IDLE';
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
      if (this.state !== 'IDLE') this.cancel('game-over');
      return;
    }

    let left = dt;
    for (let guard = 0; guard < MAX_STEPS_PER_UPDATE && left > 0; guard++) {
      if (this.host.status !== 'playing') {
        if (this.state !== 'IDLE') this.cancel('game-over');
        return;
      }

      if (this.state === 'IDLE') {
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
    const plan = findMischiefPlan(this.host, this.rng, this.timing, this.canStillWin);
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
    this.emit({ type: 'mischief', itemIndex: plan.itemIndex, from, to: { x: plan.to.x, y: plan.to.y }, time: this.elapsed });
    this.enter('MISCHIEF', this.timing.mischiefSeconds);
  }

  /** 取消本次捣乱:猫逃跑,物品不动,次数不扣 */
  private cancel(reason: CatCancelReason, itemIndex = this.targetItem): void {
    this.plan = null;
    this.emit({ type: 'cancelled', reason, itemIndex, time: this.elapsed });
    if (reason === 'game-over') {
      this.state = 'IDLE';
      this.stateTimer = 0;
      this.checkTimer = Infinity;
      this.emit({ type: 'state', state: 'IDLE', time: this.elapsed });
      return;
    }
    this.enter('RUN_AWAY', this.timing.runAwaySeconds);
  }

  /** 回到待机,并重新开始下一次判定的倒计时 */
  private toIdle(): void {
    this.reschedule();
    this.state = 'IDLE';
    this.stateTimer = 0;
    this.emit({ type: 'state', state: 'IDLE', time: this.elapsed });
  }

  private reschedule(): void {
    this.checkTimer = this.hasQuota() ? this.pickInterval() : Infinity;
  }

  private enter(state: CatState, seconds: number): void {
    this.state = state;
    this.stateTimer = Math.max(0, seconds);
    this.emit({ type: 'state', state, time: this.elapsed });
  }

  private emit(event: CatEvent): void {
    this.events.push(event);
  }
}
