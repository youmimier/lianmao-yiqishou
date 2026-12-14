import type { LevelData } from './Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from './Types';
import { isCovering } from './Occlusion';

/** 允许出现的猫 id(必须和 docs/art/sprites/cat4/ 的素材前缀一致,英式 grey) */
export const CAT_IDS = ['cow', 'tux', 'grey', 'silver'];

/**
 * 检查关卡配置本身是否合法(不含"能否通关",那个由 Solver 判断)。
 * 返回错误列表,空数组表示合法。
 */
export function validateLevel(level: LevelData): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push('关卡' + level.id + ':' + msg);

  if (level.visibleBins < 1) err('visibleBins 必须 >= 1');
  if (level.slotCapacity < 1) err('slotCapacity 必须 >= 1');
  if (
    level.lockedSlotBins !== undefined &&
    (!Number.isInteger(level.lockedSlotBins) || level.lockedSlotBins < 0 || level.lockedSlotBins > 5)
  ) {
    err('lockedSlotBins 必须是 0~5 的整数');
  }
  if (level.lockedSlotBins && level.lockedSlotBins > 0 && level.slotCapacity < 2) {
    err('开启猫爪封槽时 slotCapacity 至少为 2');
  }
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
    if (it.tangle !== undefined && (!Number.isInteger(it.tangle) || it.tangle < 0 || it.tangle > 5)) {
      err('物品 ' + it.id + ' 的 tangle 必须是 0~5 的整数');
    }
  }

  // 检查箱子懒猫占箱配置合法性，且开局不能把全部在场箱子都锁死
  let initialOpenBins = 0;
  for (let bi = 0; bi < level.bins.length; bi++) {
    const b = level.bins[bi];
    if (b.locked !== undefined && (!Number.isInteger(b.locked) || b.locked < 0 || b.locked > 10)) {
      err('箱子 #' + bi + ' 的 locked 必须是 0~10 的整数');
    }
    if (bi < level.visibleBins && !(b.locked && b.locked > 0)) initialOpenBins += 1;
  }
  if (level.bins.length > 0 && initialOpenBins === 0) {
    err('开局在场箱子不能全部被懒猫锁定，至少留 1 只可用箱子');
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

  // 多猫 + 猫打架(规则见 docs/requests/B-to-A-猫打架与多猫配置字段.md)
  if (level.cat.catCount !== undefined && (!Number.isInteger(level.cat.catCount) || level.cat.catCount < 1 || level.cat.catCount > 4)) {
    err('cat.catCount 必须是 1~4 的整数');
  }
  if (level.cat.catIds !== undefined) {
    if (!Array.isArray(level.cat.catIds) || level.cat.catIds.length === 0) {
      err('cat.catIds 必须是非空数组');
    } else {
      for (const id of level.cat.catIds) {
        if (CAT_IDS.indexOf(id) < 0) err('cat.catIds 里的 "' + id + '" 不认识,只能是 ' + CAT_IDS.join(' / '));
      }
    }
  }
  if (level.cat.catfightMaxPerLevel !== undefined && (!Number.isInteger(level.cat.catfightMaxPerLevel) || level.cat.catfightMaxPerLevel < 0)) {
    err('cat.catfightMaxPerLevel 必须是 >= 0 的整数');
  }
  if (level.cat.catfightTriggerMin !== undefined && (!Number.isFinite(level.cat.catfightTriggerMin) || level.cat.catfightTriggerMin < 0)) {
    err('cat.catfightTriggerMin 必须是 >= 0 的秒数');
  }
  if (level.cat.catfightTriggerMax !== undefined) {
    if (!Number.isFinite(level.cat.catfightTriggerMax) || level.cat.catfightTriggerMax < 0) {
      err('cat.catfightTriggerMax 必须是 >= 0 的秒数');
    } else if (level.cat.catfightTriggerMin !== undefined && level.cat.catfightTriggerMax < level.cat.catfightTriggerMin) {
      err('cat.catfightTriggerMax 不能小于 catfightTriggerMin');
    }
  }
  if (level.cat.catfightWarnSeconds !== undefined && (!Number.isFinite(level.cat.catfightWarnSeconds) || level.cat.catfightWarnSeconds < 0)) {
    err('cat.catfightWarnSeconds 必须是 >= 0 的秒数');
  }
  if (level.cat.catfightSeconds !== undefined && (!Number.isFinite(level.cat.catfightSeconds) || level.cat.catfightSeconds < 0)) {
    err('cat.catfightSeconds 必须是 >= 0 的秒数');
  }
  if (level.cat.catfightItemsMin !== undefined && (!Number.isInteger(level.cat.catfightItemsMin) || level.cat.catfightItemsMin < 1)) {
    err('cat.catfightItemsMin 必须是 >= 1 的整数');
  }
  if (level.cat.catfightItemsMax !== undefined) {
    if (!Number.isInteger(level.cat.catfightItemsMax) || level.cat.catfightItemsMax < 1) {
      err('cat.catfightItemsMax 必须是 >= 1 的整数');
    } else if (level.cat.catfightItemsMin !== undefined && level.cat.catfightItemsMax < level.cat.catfightItemsMin) {
      err('cat.catfightItemsMax 不能小于 catfightItemsMin');
    }
  }
  if (level.cat.catfightAttemptsPerItem !== undefined && (!Number.isInteger(level.cat.catfightAttemptsPerItem) || level.cat.catfightAttemptsPerItem < 1)) {
    err('cat.catfightAttemptsPerItem 必须是 >= 1 的整数');
  }

  // 四猫大暴走(规则见 docs/requests/B-to-A-大暴走配置字段.md)
  if (level.cat.catfightMode !== undefined && level.cat.catfightMode !== 'all' && level.cat.catfightMode !== 'few') {
    err("cat.catfightMode 只能是 'all'(大暴走)或 'few'(只挪几件),实际是 " + JSON.stringify(level.cat.catfightMode));
  }
  if (
    level.cat.catfightShuffleRetries !== undefined &&
    (!Number.isInteger(level.cat.catfightShuffleRetries) || level.cat.catfightShuffleRetries < 0 || level.cat.catfightShuffleRetries > 50)
  ) {
    err('cat.catfightShuffleRetries 必须是 0~50 的整数(默认 3;总节点预算会先耗尽,别调大)');
  }
  if (
    level.cat.catfightMinCenterDist !== undefined &&
    (!Number.isFinite(level.cat.catfightMinCenterDist) || level.cat.catfightMinCenterDist < 0 || level.cat.catfightMinCenterDist > 110)
  ) {
    err('cat.catfightMinCenterDist 必须是 0~110 的像素值(默认 12)');
  }
  return errors;
}
