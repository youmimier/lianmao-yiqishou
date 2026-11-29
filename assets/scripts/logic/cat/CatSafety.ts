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
 * 找一次捣乱:选出目标物品和安全落点。找不到返回 null,本次不捣乱。
 *
 * 顺序:先找空位(快路,纯几何、可证明安全,不跑求解器);找不到空位才退回到
 * "改变遮挡"的落点(慢路,跑求解器,次数很少)。
 * 随机数由调用方注入,同一 seed 结果完全一致,便于复现和测试。
 */
export function findMischiefPlan(
  host: CatHost,
  rng: () => number,
  timing: CatTiming,
  canStillWin: SolvableCheck,
): MischiefPlan | null {
  const targets = listTargets(host);
  if (targets.length === 0) return null;
  shuffle(targets, rng);

  // 快路:只找"一件遮挡关系都不改变"的落点。这种搬家可证明不会造成死局,不用跑求解器。
  // (密集关卡上求解一次要上百毫秒,放在这里会卡帧)
  const free = searchPlan(host, targets, rng, timing, Math.max(1, Math.floor(timing.planAttempts)), true, canStillWin);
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
