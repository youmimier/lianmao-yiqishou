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
import type { CatHost, CatTiming, MischiefPlan, Point } from './CatTypes';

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
export function isSafeFreeMove(host: CatHost, itemIndex: number, x: number, y: number): boolean {
  if (!(itemIndex >= 0 && itemIndex < host.items.length)) return false;
  if (!host.isTappable(itemIndex)) return false;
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
): boolean {
  if (!(itemIndex >= 0 && itemIndex < host.items.length)) return false;
  if (!host.isTappable(itemIndex)) return false;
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
