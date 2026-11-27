// 猫咪捣乱的目标选择与安全检查(纯逻辑)。
//
// 三条硬规则(来自设计):
//   1. 只能扒拉"场上且没被压住"的物品(暂存槽里、已入箱的都不行);
//   2. 每次捣乱只影响一件物品,而且只是换位置,物品总数和去向不能变;
//   3. 扒拉之后关卡必须仍然可解 —— 用 Solver 预判,不通过就取消这次捣乱。

import type { ItemSpec } from '../Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../Types';
import type { CatHost, CatTiming, MischiefPlan, Point } from './CatTypes';

/**
 * 可解性预判:给定一个(复制出来的)状态,返回它是否**确定**还能通关。
 * 求解器返回 unknown(搜索超限)时必须返回 false —— 宁可不捣乱,也不能赌。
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
 * 判断"把第 itemIndex 件物品挪到 (x, y)"这一步是否安全。
 * 四个条件必须同时成立:
 *   1. 目标物品当前在场上且没被压住;
 *   2. 落点整件物品在房间内;
 *   3. 挪完以后每件物品的去向完全没变(只换位置,物品总数不变);
 *   4. 挪完以后关卡仍可解(求解器预判)。
 * 全程都在复制出来的状态上试,原状态一点不动。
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

/**
 * 找一次捣乱:选出目标物品和安全落点。
 * 找不到(没有可扒拉的物品,或所有候选落点都不安全)返回 null,本次不捣乱。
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

  const attempts = Math.max(1, Math.floor(timing.planAttempts));
  for (let t = 0; t < attempts; t++) {
    const i = targets[t % targets.length];
    const spec = host.items[i];
    const from: Point = { x: spec.x, y: spec.y };
    const to = sampleSpot(spec, from, rng, timing.minMoveDistance);
    if (!to) continue;
    if (isSafeRelocation(host, i, to.x, to.y, canStillWin)) return { itemIndex: i, from, to };
  }
  return null;
}
