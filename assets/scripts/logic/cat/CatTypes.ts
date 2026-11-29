// 猫咪系统(纯逻辑)的类型与依赖接口。
// 约束与 logic/ 其他文件相同:不 import 'cc'、不用 enum、类型用 import type,
// 这样 Node 可以直接跑测试,猫咪逻辑也可以脱离画面单独验证。

import type { GameStatus, ItemSpec, ItemStatus } from '../Types';

/**
 * 状态机状态。名字按设计文档固定,界面按它播放待机/走动/抬爪/扒拉/逃跑动画。
 * IDLE 待机 → WALK 走向目标 → PREPARE_MISCHIEF 预警(抬爪) → MISCHIEF 扒拉 → RUN_AWAY 逃跑 → IDLE
 */
export type CatState = 'IDLE' | 'WALK' | 'PREPARE_MISCHIEF' | 'MISCHIEF' | 'RUN_AWAY';

/** 房间坐标系里的一点 */
export interface Point {
  x: number;
  y: number;
}

/** 一次捣乱计划:扒拉哪件物品、从哪挪到哪 */
export interface MischiefPlan {
  /** 被扒拉的物品下标 */
  itemIndex: number;
  /** 计划制定时物品的位置(只用于界面表现) */
  from: Point;
  /** 扒拉后的落点 */
  to: Point;
  /**
   * 这个计划是怎么被判定为安全的:
   * geometry = 落点不改变任何遮挡关系,局面只会更宽松,可证明不会死局(不跑求解器);
   * solver   = 落点会改变遮挡关系,已经用求解器预判过仍然可解。
   * 执行前要按同样的方式重新校验一遍。
   */
  verified: 'geometry' | 'solver';
}

/**
 * 猫咪操作游戏状态所需的最小接口(端口)。
 *
 * 目前 `logic/GameState.ts` 还缺 `relocateItem`,已写请求:docs/requests/B-to-A-relocate-item.md。
 * A 把这个方法补上之后,GameState 就自动满足本接口,接入时不需要额外适配层。
 * 在 A 完成之前,tests/cat/FakeCatHost.ts 用测试替身先跑通全部逻辑。
 */
export interface CatHost {
  /** 游戏是否还在进行(胜利/失败后猫咪不再行动) */
  readonly status: GameStatus;
  /** 全部物品(关卡里定义的那批,长度不变,只改坐标) */
  readonly items: readonly ItemSpec[];
  /** 每件物品当前所在位置:board 场上 / slot 暂存槽 / stored 已入箱 */
  readonly itemStatus: readonly ItemStatus[];
  /** 物品是否在场上且没被压住(猫咪只允许扒拉这种物品) */
  isTappable(index: number): boolean;
  /**
   * 把场上的物品挪到新的中心点(只改坐标,不改变物品去向),并重算遮挡关系。
   * 返回是否成功;物品不在场上、坐标越界等情况返回 false。
   */
  relocateItem(index: number, x: number, y: number): boolean;
  /** 复制一份当前状态,用于"先预判再执行" */
  clone(): CatHost;
  /** 已经发生的捣乱次数(星级评价用)。猫咪每成功捣乱一次就 +1 */
  mischiefCount: number;
}

/**
 * 猫咪的时间参数(单位:秒)。
 * 全部都可以在关卡 JSON 的 cat 字段里写(见 CatTimingFields),不写就用默认值。
 */
export interface CatTiming {
  /** 从待机走到目标物品旁边的时间(属预警的一部分) */
  walkSeconds: number;
  /** 抬爪预警时间:这段时间里点猫可以驱赶,取消本次捣乱 */
  prepareSeconds: number;
  /** 扒拉动作时间 */
  mischiefSeconds: number;
  /** 逃跑动作时间(结束后回到待机,重新开始下一次判定倒计时) */
  runAwaySeconds: number;
  /** 找"不动遮挡"的落点最多试几次(这类落点不用跑求解器,便宜) */
  planAttempts: number;
  /**
   * 找不到安全空位时,再试几个"会改变遮挡"的落点(每个都要跑一次求解器预判,很贵)。
   * 密集关卡上求解一次可能上百毫秒,所以这里必须小。
   */
  fallbackAttempts: number;
  /** 落点与原位置的最小距离(px)。太近的话玩家看不出发生过什么 */
  minMoveDistance: number;
}

/** 默认时间参数。预警(走动+抬爪)合计 2.5 秒,足够玩家反应 */
export const DEFAULT_CAT_TIMING: CatTiming = {
  walkSeconds: 0.9,
  prepareSeconds: 1.6,
  mischiefSeconds: 0.5,
  runAwaySeconds: 0.9,
  planAttempts: 40,
  fallbackAttempts: 1,
  minMoveDistance: 60,
};

/**
 * 关卡 JSON 的 cat 字段里可以写的时长(全部可选,不写就用默认值)。
 * 例如:
 *   "cat": { "enabled": true, "intervalMin": 20, "intervalMax": 30, "maxMischief": 1,
 *            "walkSeconds": 0.9, "prepareSeconds": 1.6, "mischiefSeconds": 0.5, "runAwaySeconds": 0.9 }
 *
 * 说明:这些字段目前还没写进 `Types.ts` 的 CatConfig(那是窗口 A 的文件,请求已提交),
 * 所以猫咪这边用"结构化读取 + 非法值忽略"的方式先跑起来 —— 关卡 JSON 里写了就生效,没写就用默认。
 */
export interface CatTimingFields {
  /** 从待机走到目标物品旁边要多久(秒,>=0) */
  walkSeconds?: number;
  /** 抬爪预警多久(秒,>=0);玩家只能在这段时间里驱赶 */
  prepareSeconds?: number;
  /** 扒拉动作多久(秒,>=0) */
  mischiefSeconds?: number;
  /** 逃跑动作多久(秒,>=0) */
  runAwaySeconds?: number;
  /** 找"不动遮挡"的落点最多试几次(整数,>=1) */
  planAttempts?: number;
  /** 兜底(改变遮挡)的落点最多试几次(整数,>=0);每试一次都要跑求解器,别调大 */
  fallbackAttempts?: number;
  /** 落点离原位至少多远(px,>=0) */
  minMoveDistance?: number;
}

/** 从关卡 cat 配置里挑出合法的时长参数;写错/负数/NaN 一律忽略,用默认值兜住 */
export function timingFromConfig(config: CatTimingFields | null | undefined): Partial<CatTiming> {
  const out: Partial<CatTiming> = {};
  if (!config) return out;
  const num = (v: unknown, min: number): number | undefined => {
    const n = typeof v === 'number' ? v : NaN;
    return Number.isFinite(n) && n >= min ? n : undefined;
  };
  const walk = num(config.walkSeconds, 0);
  if (walk !== undefined) out.walkSeconds = walk;
  const prepare = num(config.prepareSeconds, 0);
  if (prepare !== undefined) out.prepareSeconds = prepare;
  const mischief = num(config.mischiefSeconds, 0);
  if (mischief !== undefined) out.mischiefSeconds = mischief;
  const runAway = num(config.runAwaySeconds, 0);
  if (runAway !== undefined) out.runAwaySeconds = runAway;
  const plan = num(config.planAttempts, 1);
  if (plan !== undefined) out.planAttempts = Math.floor(plan);
  const fallback = num(config.fallbackAttempts, 0);
  if (fallback !== undefined) out.fallbackAttempts = Math.floor(fallback);
  const dist = num(config.minMoveDistance, 0);
  if (dist !== undefined) out.minMoveDistance = dist;
  return out;
}

/** 合并外部传入的时间参数与默认值(不修改默认值对象) */
export function makeCatTiming(over?: Partial<CatTiming>): CatTiming {
  const t: CatTiming = {
    walkSeconds: DEFAULT_CAT_TIMING.walkSeconds,
    prepareSeconds: DEFAULT_CAT_TIMING.prepareSeconds,
    mischiefSeconds: DEFAULT_CAT_TIMING.mischiefSeconds,
    runAwaySeconds: DEFAULT_CAT_TIMING.runAwaySeconds,
    planAttempts: DEFAULT_CAT_TIMING.planAttempts,
    fallbackAttempts: DEFAULT_CAT_TIMING.fallbackAttempts,
    minMoveDistance: DEFAULT_CAT_TIMING.minMoveDistance,
  };
  if (over) {
    if (over.walkSeconds !== undefined) t.walkSeconds = over.walkSeconds;
    if (over.prepareSeconds !== undefined) t.prepareSeconds = over.prepareSeconds;
    if (over.mischiefSeconds !== undefined) t.mischiefSeconds = over.mischiefSeconds;
    if (over.runAwaySeconds !== undefined) t.runAwaySeconds = over.runAwaySeconds;
    if (over.planAttempts !== undefined) t.planAttempts = over.planAttempts;
    if (over.fallbackAttempts !== undefined) t.fallbackAttempts = over.fallbackAttempts;
    if (over.minMoveDistance !== undefined) t.minMoveDistance = over.minMoveDistance;
  }
  return t;
}

/** 本次捣乱被取消的原因 */
export type CatCancelReason =
  /** 玩家在预警阶段点了猫 */
  | 'shooed'
  /** 场上没有可以安全扒拉的物品,或找不到安全落点 */
  | 'no-candidate'
  /** 安全检查不通过(预判会死局 / 目标物品已经不在场上) */
  | 'unsafe'
  /** 游戏已结束 */
  | 'game-over';

/** 打架时挪动的一件物品 */
export interface CatfightMove {
  itemIndex: number;
  from: Point;
  to: Point;
}

/** 猫打架的配置(全部可选,不写就用默认值) */
export interface CatfightConfig {
  /** 本关要不要打架(默认开启,但关卡没开猫时一律无效) */
  enabled: boolean;
  /** 每关最多打几次架(默认 1) */
  maxPerLevel: number;
  /** 开场后最早可能开打的时间(秒,默认 45) */
  triggerMin: number;
  /** 最晚什么时候开打(秒,默认 75) */
  triggerMax: number;
  /** 聚集预警时长(秒,默认 3),这段时间点任意一只猫可以取消整场 */
  warnSeconds: number;
  /** 开打动作时长(秒,默认 0.8) */
  fightSeconds: number;
  /** 打乱几件物品(下限/上限,默认 3~4) */
  itemsMin: number;
  itemsMax: number;
  /** 每件物品最多试几个落点(每个都要过安全检查,默认 6) */
  attemptsPerItem: number;
}

/** 关卡 JSON 的 cat 字段里,打架相关字段的真实名字(和 Types.ts 的 CatConfig 一致) */
export interface CatfightFields {
  catfightMode?: string;
  catfightShuffleRetries?: number;
  catfightMinCenterDist?: number;
  catfightEnabled?: boolean;
  catfightMaxPerLevel?: number;
  catfightTriggerMin?: number;
  catfightTriggerMax?: number;
  catfightWarnSeconds?: number;
  catfightSeconds?: number;
  catfightItemsMin?: number;
  catfightItemsMax?: number;
  catfightAttemptsPerItem?: number;
}

export const DEFAULT_CATFIGHT: CatfightConfig = {
  enabled: true,
  maxPerLevel: 1,
  triggerMin: 45,
  triggerMax: 75,
  warnSeconds: 3,
  fightSeconds: 0.8,
  itemsMin: 3,
  itemsMax: 4,
  attemptsPerItem: 6,
  mode: 'all',
  shuffleRetries: 3,
  minCenterDist: 12,
};

/** 默认的四只猫(必须和 docs/art/sprites/cat4/ 的素材前缀一致,英式 grey) */
export const DEFAULT_CAT_IDS = ['cow', 'tux', 'grey', 'silver'];

/**
 * 从关卡 cat 配置里读出打架配置;写错/负数一律回落默认值。
 * catEnable 为假时,配置本身也视为关闭(第 1~7 关没有猫)。
 */
export function catfightFromConfig(config: CatfightFields | null | undefined): CatfightConfig {
  const out: CatfightConfig = { ...DEFAULT_CATFIGHT };
  if (!config) return out;
  const num = (v: unknown, min: number): number | undefined => {
    const n = typeof v === 'number' ? v : NaN;
    return Number.isFinite(n) && n >= min ? n : undefined;
  };
  if (typeof config.catfightEnabled === 'boolean') out.enabled = config.catfightEnabled;
  const max = num(config.catfightMaxPerLevel, 0);
  if (max !== undefined) out.maxPerLevel = Math.floor(max);
  const tMin = num(config.catfightTriggerMin, 0);
  if (tMin !== undefined) out.triggerMin = tMin;
  const tMax = num(config.catfightTriggerMax, out.triggerMin);
  if (tMax !== undefined) out.triggerMax = Math.max(out.triggerMin, tMax);
  const warn = num(config.catfightWarnSeconds, 0);
  if (warn !== undefined) out.warnSeconds = warn;
  const fight = num(config.catfightSeconds, 0);
  if (fight !== undefined) out.fightSeconds = fight;
  const iMin = num(config.catfightItemsMin, 1);
  if (iMin !== undefined) out.itemsMin = Math.floor(iMin);
  const iMax = num(config.catfightItemsMax, out.itemsMin);
  if (iMax !== undefined) out.itemsMax = Math.max(out.itemsMin, Math.floor(iMax));
  const attempts = num(config.catfightAttemptsPerItem, 1);
  if (attempts !== undefined) out.attemptsPerItem = Math.floor(attempts);
  if (config.catfightMode === 'few' || config.catfightMode === 'all') out.mode = config.catfightMode;
  const retries = num(config.catfightShuffleRetries, 0);
  if (retries !== undefined) out.shuffleRetries = Math.min(50, Math.floor(retries));
  const dist = num(config.catfightMinCenterDist, 0);
  if (dist !== undefined) out.minCenterDist = Math.min(110, dist);
  return out;
}

/** 玩家操作反馈的种类 */
export type CatNudgeKind =
  /** 玩家刚收纳成功:猫做个轻反应(点头/眯眼) */
  | 'happy'
  /** 玩家刚卡住/操作无效:猫歪头看你 */
  | 'curious';

/**
 * 猫咪事件。界面读取它播放动画、弹提示;
 * 逻辑层只记录,由外部用 drainEvents() 取走。
 */
export type CatEvent =
  /** cat: 这次动作是哪只猫(下标,对应 cats 数组);-1 表示不涉及具体某只 */
  | { type: 'state'; state: CatState; cat: number; time: number }
  | { type: 'mischief'; itemIndex: number; from: Point; to: Point; time: number }
  | { type: 'cancelled'; reason: CatCancelReason; itemIndex: number; time: number }
  | { type: 'nudge'; kind: CatNudgeKind; time: number }
  /** 打架预警开始:4 只猫聚拢,这段时间点任意一只猫可以取消整场 */
  | { type: 'CATFIGHT_WARN'; cats: string[]; time: number }
  /** 开打:items 是真正被挪动的物品(已经过安全检查,可能导致死局的会被跳过) */
  | { type: 'CATFIGHT_START'; cats: string[]; items: CatfightMove[]; time: number }
  /** 结束(打完了,或者被玩家取消);cancelled=true 表示是被取消的 */
  | { type: 'CATFIGHT_END'; cats: string[]; cancelled: boolean; time: number }
  /**
   * 大暴走没能整体打乱,退回到"只挪到安全空位"的方案。
   * 界面可以据此提示"猫只弄乱了一点"。此时随后仍会发一条 CATFIGHT_START(items 是回退方案挪的那几件)。
   */
  | { type: 'CATFIGHT_FALLBACK'; cats: string[]; reason: 'budget' | 'unsolvable'; retries: number; nodes: number; time: number };

/** 点猫的结果,界面据此决定是播放"逃跑"还是"没反应" */
export interface CatTapResult {
  /** 是否点到了猫(false 表示猫不在场) */
  hit: boolean;
  /** 是否成功取消了本次捣乱 */
  cancelled: boolean;
  /** 被取消的捣乱目标物品下标;-1 表示没有目标 */
  itemIndex: number;
  reason?: 'shooed' | 'too-late' | 'no-mischief-pending' | 'cat-gone';
  /** true 表示这次点到的是"猫打架"的预警/开打,而不是普通捣乱 */
  catfight?: boolean;
  state: CatState;
}
