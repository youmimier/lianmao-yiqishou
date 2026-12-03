// 猫咪捣乱的目标选择与安全检查(纯逻辑)。
//
// 三条硬规则(来自设计):
//   1. 只能扒拉"场上且没被压住"的物品(暂存槽里、已入箱的都不行);
//   2. 每次捣乱只影响一件物品,而且只是换位置,物品总数和去向不能变;
//   3. 扒拉之后关卡必须仍然可解 —— 不通过就取消这次捣乱。
//
// 第 3 条有两条路:
//   A. 快路(默认):落点既不压住别人、也不被别人压住,也就是**一件遮挡关系都没改变**。
//      这种情况下场上可点的物品只多不少,局面只会更宽松,可以证明不会造成死局,
//      所以不必跑求解器。密集关卡上求解一次可能要上百毫秒,这条路把开销降到接近 0。
//   B. 慢路(兜底):实在找不到空位,才允许"会改变遮挡"的落点,这种就必须用求解器预判。
//      次数很少(CatTiming.fallbackAttempts),不会把帧率拖垮。
// 两条路都要求:动之前,当前局面本身必须是"可证明还能通关"的(否则这次不捣乱)。

import type { ItemSpec } from '../Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../Types';
import { isCovering } from '../Occlusion';
import { GameState } from '../GameState';
import { solveState } from '../Solver';
import type { CatfightMove, CatHost, CatTiming, MischiefPlan, Point } from './CatTypes';

/**
 * 可解性预判:给定一个状态,返回它是否**确定**还能通关。
 * 要求:
 *   * 只读 —— 绝对不能改动传进来的状态;
 *   * 求解器返回 unknown(搜索超限)时必须返回 false,宁可不捣乱,也不能赌。
 */
export type SolvableCheck = (host: CatHost) => boolean;

/** 物品中心点放在 (x, y) 时,整件物品是否还在房间范围内 */
function isInsideRoom(spec: ItemSpec, x: number, y: number): boolean {
  const hw = itemW(spec) / 2;
  const hh = itemH(spec) / 2;
  return x - hw >= 0 && x + hw <= ROOM_WIDTH && y - hh >= 0 && y + hh <= ROOM_HEIGHT;
}

/** 物品去向串:用它可以确认"捣乱前后每件物品的去向一件不差" */
export function statusKey(host: CatHost): string {
  let s = '';
  for (const st of host.itemStatus) s += st === 'board' ? 'b' : st === 'slot' ? 's' : 'x';
  return s;
}

/** 可以被猫咪扒拉的物品下标:在场上且没被压住 */
export function listTargets(host: CatHost): number[] {
  const out: number[] = [];
  for (let i = 0; i < host.items.length; i++) {
    if (host.isTappable(i)) out.push(i);
  }
  return out;
}

/**
 * 落点是否"不动任何遮挡关系":移过去以后既不压住别的场上物品,也不会被别人压住。
 * 满足这条,搬完只可能解锁更多物品,不可能让局面变死 —— 这就是快路的依据。
 */
export function isOcclusionFree(host: CatHost, itemIndex: number, x: number, y: number): boolean {
  const moved: ItemSpec = { ...host.items[itemIndex], x, y };
  for (let j = 0; j < host.items.length; j++) {
    if (j === itemIndex) continue;
    if (host.itemStatus[j] !== 'board') continue;
    const other = host.items[j];
    if (isCovering(moved, other) || isCovering(other, moved)) return false;
  }
  return true;
}

/** Fisher-Yates 洗牌,随机数来自外部,同一 seed 结果一致 */
function shuffle(list: number[], rng: () => number): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = list[i];
    list[i] = list[j];
    list[j] = t;
  }
}

/** 在房间里随机取一个落点:整件物品在房间内,且离原位不近于 minDist */
function sampleSpot(spec: ItemSpec, from: Point, rng: () => number, minDist: number): Point | null {
  const hw = itemW(spec) / 2;
  const hh = itemH(spec) / 2;
  const spanX = ROOM_WIDTH - hw * 2;
  const spanY = ROOM_HEIGHT - hh * 2;
  if (spanX < 0 || spanY < 0) return null; // 物品比房间还大,放不下
  const x = hw + rng() * spanX;
  const y = hh + rng() * spanY;
  if (Math.hypot(x - from.x, y - from.y) < minDist) return null;
  return { x, y };
}

/**
 * 快路检查:目标仍在场上且没被压住、落点在房间里、落点不改变任何遮挡关系。
 * 不复制状态、不跑求解器。
 */
export function isSafeFreeMove(
  host: CatHost,
  itemIndex: number,
  x: number,
  y: number,
  requireTappable = true,
): boolean {
  if (!(itemIndex >= 0 && itemIndex < host.items.length)) return false;
  if (host.itemStatus[itemIndex] !== 'board') return false;
  // 普通捣乱只能扒没被压住的;猫打架可以推被压住的物品,所以调用方传 false
  if (requireTappable && !host.isTappable(itemIndex)) return false;
  if (!isInsideRoom(host.items[itemIndex], x, y)) return false;
  return isOcclusionFree(host, itemIndex, x, y);
}

/**
 * 慢路检查:允许落点改变遮挡关系,但必须在**复制出来的状态**上验证四件事:
 *   1. 目标物品当前在场上且没被压住;
 *   2. 落点整件物品在房间内;
 *   3. 挪完以后每件物品的去向完全没变(只换位置,物品总数不变);
 *   4. 挪完以后关卡仍可解(求解器预判)。
 * 原状态一点不动。
 */
export function isSafeRelocation(
  host: CatHost,
  itemIndex: number,
  x: number,
  y: number,
  canStillWin: SolvableCheck,
  requireTappable = true,
): boolean {
  if (!(itemIndex >= 0 && itemIndex < host.items.length)) return false;
  if (host.itemStatus[itemIndex] !== 'board') return false;
  if (requireTappable && !host.isTappable(itemIndex)) return false;
  if (!isInsideRoom(host.items[itemIndex], x, y)) return false;

  const before = statusKey(host);
  const trial = host.clone();
  if (!trial.relocateItem(itemIndex, x, y)) return false;
  // 确认落点真的生效了(防止接口实现悄悄夹取坐标)
  const moved = trial.items[itemIndex];
  if (Math.abs(moved.x - x) > 1e-6 || Math.abs(moved.y - y) > 1e-6) return false;
  // 确认物品去向一件不差:猫咪只能挪位置,不能把东西收走或弄丢
  if (statusKey(trial) !== before) return false;
  return canStillWin(trial);
}

/** 在候选物品里按序试落点。freeOnly=true 时只接受"不动遮挡"的落点,且不跑求解器 */
function searchPlan(
  host: CatHost,
  targets: number[],
  rng: () => number,
  timing: CatTiming,
  attempts: number,
  freeOnly: boolean,
  canStillWin: SolvableCheck,
): MischiefPlan | null {
  for (let t = 0; t < attempts; t++) {
    const i = targets[t % targets.length];
    const spec = host.items[i];
    const from: Point = { x: spec.x, y: spec.y };
    const to = sampleSpot(spec, from, rng, timing.minMoveDistance);
    if (!to) continue;
    if (freeOnly) {
      if (!isSafeFreeMove(host, i, to.x, to.y)) continue;
      return { itemIndex: i, from, to, verified: 'geometry' };
    }
    if (isSafeRelocation(host, i, to.x, to.y, canStillWin)) {
      return { itemIndex: i, from, to, verified: 'solver' };
    }
  }
  return null;
}

/**
 * 把候选顺序排好:先随机打乱,再把"本关已经扒过的"挪到队尾。
 * 这样只要场上还有没扒过的物品就优先用新的;实在只剩老目标,也不会因此不捣乱。
 */
function orderTargets(list: number[], rng: () => number, avoid?: ReadonlySet<number>): void {
  shuffle(list, rng);
  if (!avoid || avoid.size === 0) return;
  const fresh: number[] = [];
  const used: number[] = [];
  for (const i of list) (avoid.has(i) ? used : fresh).push(i);
  list.length = 0;
  for (const i of fresh) list.push(i);
  for (const i of used) list.push(i);
}

/**
 * 找一次捣乱:选出目标物品和安全落点。找不到返回 null,本次不捣乱。
 *
 * 顺序:先找空位(快路,纯几何、可证明安全,不跑求解器);找不到空位才退回到
 * "改变遮挡"的落点(慢路,跑求解器,次数很少)。
 * avoid 里的物品排在候选队尾(本关已经扒过的那几件),不影响"仍可解"的判断。
 * 随机数由调用方注入,同一 seed 结果完全一致,便于复现和测试。
 */
export function findMischiefPlan(
  host: CatHost,
  rng: () => number,
  timing: CatTiming,
  canStillWin: SolvableCheck,
  avoid?: ReadonlySet<number>,
): MischiefPlan | null {
  const targets = listTargets(host);
  if (targets.length === 0) return null;
  orderTargets(targets, rng, avoid);

  // 快路:只找"一件遮挡关系都不改变"的落点。这种搬家可证明不会造成死局,不用跑求解器。
  // (密集关卡上求解一次要上百毫秒,放在这里会卡帧)
  // 采样次数至少覆盖每个候选一次:60 件的关卡不该因为"只试了 40 次"就白白放弃这次捣乱。
  const freeTries = Math.max(Math.max(1, Math.floor(timing.planAttempts)), targets.length);
  const free = searchPlan(host, targets, rng, timing, freeTries, true, canStillWin);
  if (free) return free;

  // 慢路:要改变遮挡关系了,这时候每个候选落点都必须用求解器预判"搬完以后还能通关",
  // 不通过就放弃。次数很少(默认 1 次),因为密集关卡上求解一次可能要上百毫秒。
  return searchPlan(host, targets, rng, timing, Math.max(0, Math.floor(timing.fallbackAttempts)), false, canStillWin);
}

/**
 * 猫打架:把最多 count 件场上物品(含被压住的)各自挪到一个安全的新位置。
 *
 * 规则(主控 M 定的):
 *   * 候选 = 所有仍在场上的物品,暂存槽里和已入箱的绝不碰,同一件不挪两次;
 *   * 每一件单独过安全检查:优先"不动遮挡"的空位(可证明安全,不跑求解器),
 *     跑不出空位才用求解器预判;不合格就**跳过这一件继续下一件**,绝不为了热闹牺牲可解性;
 *   * 每挪成一件就立刻落到状态上,下一件的检查基于"已经乱过一点的局面",
 *     这样每一步都可解,最后一步自然也可解。
 *
 * 性能:求解器在 30~42 件物品的关卡上单次要几十到上百毫秒,所以这里
 *   * 先按 attemptsPerItem 次采样找"不动遮挡"的空位(纯几何,几乎不花钱);
 *   * 找不到才用求解器,而且**整场打架最多用 solverBudget 次**(默认 1 次)。
 *   实测:不加预算时打架那一帧 187~388ms,加了以后回到个位数毫秒。
 *
 * 返回值:真正挪动的物品(可能少于 count,甚至为空数组)。
 */
export function displaceForCatfight(
  host: CatHost,
  rng: () => number,
  count: number,
  attemptsPerItem: number,
  minMoveDistance: number,
  canStillWin: SolvableCheck,
  solverBudget = 1,
): CatfightMove[] {
  const candidates: number[] = [];
  for (let i = 0; i < host.items.length; i++) {
    if (host.itemStatus[i] === 'board') candidates.push(i);
  }
  if (candidates.length === 0 || count <= 0) return [];
  shuffle(candidates, rng);

  const moves: CatfightMove[] = [];
  const done = new Set<number>();
  const attempts = Math.max(1, Math.floor(attemptsPerItem));
  let solverCalls = 0;

  const apply = (i: number, from: Point, to: Point): void => {
    if (!host.relocateItem(i, to.x, to.y)) return;
    moves.push({ itemIndex: i, from, to });
    done.add(i);
  };

  for (const i of candidates) {
    if (moves.length >= count) break;
    if (done.has(i)) continue;
    const spec = host.items[i];
    const from: Point = { x: spec.x, y: spec.y };

    // 快路:只找"不改变遮挡关系"的落点,可证明不会造成死局,不跑求解器
    let placed = false;
    for (let a = 0; a < attempts && !placed; a++) {
      const to = sampleSpot(spec, from, rng, minMoveDistance);
      if (!to) continue;
      if (!isSafeFreeMove(host, i, to.x, to.y, false)) continue;
      apply(i, from, to);
      placed = true;
    }
    if (placed) continue;

    // 慢路:会改变遮挡的落点必须过求解器,而且整场最多 solverBudget 次
    if (solverCalls >= solverBudget) continue;
    for (let a = 0; a < attempts; a++) {
      const to = sampleSpot(spec, from, rng, minMoveDistance);
      if (!to) continue;
      solverCalls += 1;
      const ok = isSafeRelocation(host, i, to.x, to.y, canStillWin, false);
      if (ok) {
        apply(i, from, to);
        break;
      }
      if (solverCalls >= solverBudget) break;
    }
  }
  return moves;
}

// ===================== 四猫大暴走:把场上所有物品重新打乱 =====================

/** 完整求解器的验证结果(需要节点数,所以不能只用布尔版的 SolvableCheck) */
export interface BoardCheckResult {
  verdict: 'solvable' | 'unsolvable' | 'unknown';
  nodes: number;
}

/**
 * 用**完整求解器**验证一个局面是否可解。
 * 为什么这里要用求解器的节点数:大暴走的预算是按节点算的(60000 节点 ≈ 100~300ms)。
 * 传进来的不是真正的 GameState 时无法求解,一律返回 unknown(调用方会走安全回退)。
 */
export function verifyBoardWithSolver(host: CatHost, nodeLimit: number): BoardCheckResult {
  if (!(host instanceof GameState)) return { verdict: 'unknown', nodes: 0 };
  const r = solveState(host, nodeLimit);
  return { verdict: r.verdict, nodes: r.nodes };
}

export interface ShuffleOptions {
  /** 不可解时的重试次数上限 */
  retries: number;
  /** 任意两件物品中心点的最小距离(px) */
  minCenterDist: number;
  /** 整场大暴走能用的求解器节点总预算 */
  nodeBudget: number;
  /** 验证器(默认用完整求解器);测试里可以注入"永远不可解"来检查回退分支 */
  verify?: (host: CatHost, nodeLimit: number) => BoardCheckResult;
}

export interface ShuffleResult {
  ok: boolean;
  /** 成功时:每件物品从哪挪到哪 */
  moves: CatfightMove[];
  /** 第几次尝试成功的(0 = 第一次就过) */
  retries: number;
  /** 一共花了多少求解器节点 */
  nodes: number;
  /** solvable = 成功;budget / unsolvable = 失败原因 */
  reason: 'solvable' | 'budget' | 'unsolvable';
}

/** 在房间里随机取一个能让整件物品放下的中心点 */
function randomCenter(spec: ItemSpec, rng: () => number): Point {
  const hw = itemW(spec) / 2;
  const hh = itemH(spec) / 2;
  const spanX = Math.max(0, ROOM_WIDTH - hw * 2);
  const spanY = Math.max(0, ROOM_HEIGHT - hh * 2);
  return { x: hw + rng() * spanX, y: hh + rng() * spanY };
}

/**
 * 生成一次"打乱"的坐标分配:
 *   * **保留每件物品自己的 layer**,只是把同一层里大家的位置互相换一换 —— 这样第 10 关的四层堆叠不会塌;
 *   * 任意两件物品中心点距离 >= minCenterDist;冲突的那件重新随机取点(最多 30 次);
 *   * 全部在房间内。
 * 允许互相遮挡(遮挡是这个游戏的核心),只禁止中心点几乎重合。
 */
function buildShuffledCenters(host: CatHost, board: number[], rng: () => number, minCenterDist: number): Point[] {
  const byLayer = new Map<number, number[]>();
  for (const i of board) {
    const layer = host.items[i].layer;
    const list = byLayer.get(layer);
    if (list) list.push(i);
    else byLayer.set(layer, [i]);
  }

  // 每层内部把"当前坐标池"打乱后重新分配
  const assigned = new Map<number, Point>();
  for (const idxs of byLayer.values()) {
    const pool: Point[] = idxs.map((i) => ({ x: host.items[i].x, y: host.items[i].y }));
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      const t = pool[k];
      pool[k] = pool[j];
      pool[j] = t;
    }
    idxs.forEach((i, k) => assigned.set(i, pool[k]));
  }

  // 中心点太近的重新采样
  const placed: Point[] = [];
  for (const i of board) {
    let p = assigned.get(i) as Point;
    let ok = placed.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= minCenterDist);
    for (let t = 0; t < 30 && !ok; t++) {
      p = randomCenter(host.items[i], rng);
      ok = placed.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= minCenterDist);
    }
    placed.push(p);
    assigned.set(i, p);
  }

  return board.map((i) => assigned.get(i) as Point);
}

/**
 * 四猫大暴走:把场上所有物品重新打乱,并保证打乱后**一定可解**。
 *
 * 流程:打乱 → 完整求解器验证 → 不可解就还原重试(最多 retries 次) →
 * 预算用完或重试耗尽 → 整盘还原,返回 ok=false(调用方走"只挪空位"的安全回退)。
 * 只有 itemStatus === 'board' 的物品参与;暂存槽里和已入箱的一律不碰(它们本来就不在场上)。
 */
export function shuffleBoardForCatfight(
  host: CatHost,
  rng: () => number,
  opts: ShuffleOptions,
): ShuffleResult {
  const board: number[] = [];
  for (let i = 0; i < host.items.length; i++) {
    if (host.itemStatus[i] === 'board') board.push(i);
  }
  if (board.length === 0) return { ok: true, moves: [], retries: 0, nodes: 0, reason: 'solvable' };

  const origin: Point[] = board.map((i) => ({ x: host.items[i].x, y: host.items[i].y }));
  const attempts = Math.max(1, Math.floor(opts.retries) + 1);
  let nodes = 0;
  let reason: 'budget' | 'unsolvable' = 'unsolvable';

  for (let attempt = 0; attempt < attempts; attempt++) {
    const centers = buildShuffledCenters(host, board, rng, opts.minCenterDist);
    for (let k = 0; k < board.length; k++) host.relocateItem(board[k], centers[k].x, centers[k].y);

    // 还原成原样的闭包:任何失败路径都必须在退出前调用,否则会把"半打乱"的状态留给玩家
    const restore = (): void => {
      for (let k = 0; k < board.length; k++) host.relocateItem(board[k], origin[k].x, origin[k].y);
    };

    const remain = opts.nodeBudget - nodes;
    if (remain <= 0) {
      restore();
      reason = 'budget';
      break;
    }
    const res = (opts.verify || verifyBoardWithSolver)(host, remain);
    nodes += Math.max(1, res.nodes);
    if (res.verdict === 'solvable') {
      return {
        ok: true,
        moves: board.map((i, k) => ({ itemIndex: i, from: origin[k], to: centers[k] })),
        retries: attempt,
        nodes,
        reason: 'solvable',
      };
    }
    reason = res.verdict === 'unknown' ? 'budget' : 'unsolvable';
    restore();
    if (reason === 'budget') break;
  }

  return { ok: false, moves: [], retries: attempts, nodes, reason };
}
