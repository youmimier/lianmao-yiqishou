import type { ItemSpec } from './Types';
import { itemW, itemH } from './Types';

/**
 * 遮挡判定:上层物品压住下层物品的面积,占"下层物品自身面积"的比例达到这个值,才算压住。
 * 比例太小的轻微擦边不算遮挡,避免玩家看着没被盖住却点不了。
 */
export const OCCLUSION_RATIO = 0.15;

/** 两个矩形(以中心点+宽高表示)的相交面积 */
function overlapArea(a: ItemSpec, b: ItemSpec): number {
  const ow = Math.min(a.x + itemW(a) / 2, b.x + itemW(b) / 2) - Math.max(a.x - itemW(a) / 2, b.x - itemW(b) / 2);
  const oh = Math.min(a.y + itemH(a) / 2, b.y + itemH(b) / 2) - Math.max(a.y - itemH(a) / 2, b.y - itemH(b) / 2);
  if (ow <= 0 || oh <= 0) return 0;
  return ow * oh;
}

/** 物品 upper 是否压住物品 lower */
export function isCovering(upper: ItemSpec, lower: ItemSpec): boolean {
  if (upper.layer <= lower.layer) return false;
  const area = itemW(lower) * itemH(lower);
  return overlapArea(upper, lower) / area >= OCCLUSION_RATIO;
}

/**
 * 预先计算每件物品被哪些物品压住。
 * 返回 blockers[i] = 压住第 i 件物品的所有物品下标。
 * 只在加载关卡时算一次;之后"是否被遮挡"只需检查这些压住它的物品是否还在场上。
 */
export function computeBlockers(items: ItemSpec[]): number[][] {
  const result: number[][] = [];
  for (let i = 0; i < items.length; i++) {
    const list: number[] = [];
    for (let j = 0; j < items.length; j++) {
      if (i !== j && isCovering(items[j], items[i])) list.push(j);
    }
    result.push(list);
  }
  return result;
}
