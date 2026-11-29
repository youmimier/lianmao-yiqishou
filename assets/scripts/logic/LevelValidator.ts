import type { LevelData } from './Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from './Types';
import { isCovering } from './Occlusion';

/**
 * 检查关卡配置本身是否合法(不含"能否通关",那个由 Solver 判断)。
 * 返回错误列表,空数组表示合法。
 */
export function validateLevel(level: LevelData): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push('关卡' + level.id + ':' + msg);

  if (level.visibleBins < 1) err('visibleBins 必须 >= 1');
  if (level.slotCapacity < 1) err('slotCapacity 必须 >= 1');
  if (level.items.length === 0) err('没有物品');

  // 物品 id 不能重复
  const ids = new Set<string>();
  for (const it of level.items) {
    if (ids.has(it.id)) err('物品 id 重复:' + it.id);
    ids.add(it.id);
    const hw = itemW(it) / 2;
    const hh = itemH(it) / 2;
    if (it.x - hw < 0 || it.x + hw > ROOM_WIDTH || it.y - hh < 0 || it.y + hh > ROOM_HEIGHT) {
      err('物品 ' + it.id + ' 超出房间范围');
    }
  }

  // 关键物品必须是"真的被压住"的:否则它其实一开局就能点,标记写错了
  for (let i = 0; i < level.items.length; i++) {
    if (!level.items[i].key) continue;
    let covered = false;
    for (let j = 0; j < level.items.length; j++) {
      if (i !== j && isCovering(level.items[j], level.items[i])) covered = true;
    }
    if (!covered) err('物品 ' + level.items[i].id + ' 标了关键物品,但并没有被别的物品压住');
  }

  // 每种分类:物品数量必须等于该分类所有箱子的容量之和,否则永远收不完或有空箱
  const itemCount: { [c: string]: number } = {};
  for (const it of level.items) itemCount[it.category] = (itemCount[it.category] || 0) + 1;
  const binCap: { [c: string]: number } = {};
  for (const b of level.bins) binCap[b.category] = (binCap[b.category] || 0) + b.capacity;
  const cats = new Set<string>(Object.keys(itemCount).concat(Object.keys(binCap)));
  cats.forEach((c) => {
    if ((itemCount[c] || 0) !== (binCap[c] || 0)) {
      err('分类 ' + c + ' 物品数 ' + (itemCount[c] || 0) + ' 与箱子总容量 ' + (binCap[c] || 0) + ' 不一致');
    }
  });

  if (level.cat.intervalMin > level.cat.intervalMax) err('猫咪间隔范围 min > max');

  // 猫咪可选节奏参数(不写就用 logic/cat 里的默认值;写了就必须合法)
  const seconds: { [name: string]: number | undefined } = {
    walkSeconds: level.cat.walkSeconds,
    prepareSeconds: level.cat.prepareSeconds,
    mischiefSeconds: level.cat.mischiefSeconds,
    runAwaySeconds: level.cat.runAwaySeconds,
    minMoveDistance: level.cat.minMoveDistance,
  };
  for (const name of Object.keys(seconds)) {
    const v = seconds[name];
    if (v === undefined) continue;
    if (!Number.isFinite(v) || v < 0) err('cat.' + name + ' 必须是 >= 0 的有限数');
  }
  if (level.cat.prepareSeconds !== undefined && level.cat.prepareSeconds >= 0 && level.cat.prepareSeconds < 0.5) {
    err('cat.prepareSeconds 必须 >= 0.5(太短玩家来不及点猫驱赶,预警就失去意义)');
  }
  if (level.cat.planAttempts !== undefined && (!Number.isInteger(level.cat.planAttempts) || level.cat.planAttempts < 1)) {
    err('cat.planAttempts 必须是 >= 1 的整数');
  }
  if (level.cat.fallbackAttempts !== undefined && (!Number.isInteger(level.cat.fallbackAttempts) || level.cat.fallbackAttempts < 0)) {
    err('cat.fallbackAttempts 必须是 >= 0 的整数(每加 1 就多跑一次求解器,别调大)');
  }
  return errors;
}
