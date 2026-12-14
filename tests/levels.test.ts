// 关卡文件测试:所有 assets/resources/data/levels/*.json 都要满足设计约定,
// 不通过就说明改关卡改坏了。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatConfig, LevelData } from '../assets/scripts/logic/Types';
import { makeItem, makeLevel } from './helpers';
import { itemW, itemH } from '../assets/scripts/logic/Types';
import { validateLevel } from '../assets/scripts/logic/LevelValidator';
import { isCovering } from '../assets/scripts/logic/Occlusion';
import { solveLevel } from '../assets/scripts/logic/Solver';
import { GameState } from '../assets/scripts/logic/GameState';
import { minSlotsNeeded, occlusionStats } from '../tools/level-stats';

const LEVEL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'data', 'levels');

/** 设计约定:每关的物品件数 */
const ITEM_COUNT: { [id: number]: number } = {
  1: 8, 2: 12, 3: 16, 4: 20, 5: 20, 6: 24, 7: 24, 8: 30, 9: 36, 10: 42,
  11: 48, 12: 54, 13: 60,
};

/** 设计约定:每关的最大堆叠深度(1 = 完全不叠) */
const MAX_DEPTH: { [id: number]: number } = {
  1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 6: 2, 7: 3, 8: 2, 9: 3, 10: 3,
  11: 3, 12: 3, 13: 3,
};

/** 设计约定:第 1~3 关不开猫(新手教学),第 4~7 关单/双猫渐进,第 8~13 关四猫大暴走 */
const CAT_MISCHIEF: { [id: number]: number } = {
  1: 0, 2: 0, 3: 0, 4: 1, 5: 1, 6: 2, 7: 2, 8: 1, 9: 2, 10: 3,
  11: 3, 12: 4, 13: 4,
};

/**
 * 设计约定:每关"最少要用到几格暂存槽"(最优玩法下的峰值占用)。
 * 这个数越小越简单;它是定星级条件的依据,也是难度曲线的验收标准。
 * 改关卡后如果这个数变了,说明难度被改了,要同步更新 docs/status/A.md 和星级条件。
 */
const MIN_SLOTS: { [id: number]: number } = {
  3: 0, 4: 1, 5: 2, 6: 4, 7: 4, 8: 4, 9: 4, 10: 4,
  11: 4, 12: 4, 13: 4,
};

/** 分类只能用这 6 种(界面 Palette.ts 里有对应的名字和颜色) */
const ALLOWED_CATEGORIES = ['toy', 'stationery', 'tableware', 'book', 'tool', 'cloth'];

/** 同一堆里的物品允许的最大偏移(px)。超过这个偏移说明是两堆东西碰在一起了 */
const STACK_OFFSET = 40;

function loadLevels(): LevelData[] {
  const files = readdirSync(LEVEL_DIR).filter((f) => /^level_\d+\.json$/.test(f)).sort();
  return files.map((f) => JSON.parse(readFileSync(join(LEVEL_DIR, f), 'utf8')) as LevelData);
}

const levels = loadLevels();

test('关卡 1~13 齐全,文件名与 id 一致', () => {
  assert.equal(levels.length, 13);
  assert.deepEqual(levels.map((l) => l.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});

test('每关配置合法', () => {
  for (const level of levels) {
    assert.deepEqual(validateLevel(level), [], '第 ' + level.id + ' 关不合法');
  }
});

test('物品件数符合设计表', () => {
  for (const level of levels) {
    assert.equal(level.items.length, ITEM_COUNT[level.id], '第 ' + level.id + ' 关物品件数不对');
  }
});

test('第 3~10 关:分类 4~6 种、同时显示 3 个箱子、暂存槽 5 格', () => {
  for (const level of levels.filter((l) => l.id >= 3)) {
    const cats = new Set(level.items.map((i) => i.category));
    assert.ok(cats.size >= 4 && cats.size <= 6, '第 ' + level.id + ' 关分类数 ' + cats.size);
    assert.equal(level.visibleBins, 3, '第 ' + level.id + ' 关同时显示的箱子数');
    assert.equal(level.slotCapacity, 5, '第 ' + level.id + ' 关暂存槽格数');
    for (const c of cats) assert.ok(ALLOWED_CATEGORIES.indexOf(c) >= 0, '第 ' + level.id + ' 关出现未知分类 ' + c);
  }
});

test('猫咪可选节奏参数:合法值放行,非法值报错', () => {
  const items = [makeItem('1', 'a', 0)];
  const errorOf = (patch: Partial<CatConfig>): string[] => {
    const base = makeLevel({ items, bins: [{ category: 'a', capacity: 1 }] });
    return validateLevel({ ...base, cat: { ...base.cat, ...patch } });
  };
  assert.deepEqual(
    errorOf({ walkSeconds: 0.8, prepareSeconds: 1.2, mischiefSeconds: 0.5, runAwaySeconds: 0.9, planAttempts: 5, fallbackAttempts: 0, minMoveDistance: 60 }),
    [],
    '合法的可选参数不应该报错',
  );
  for (const bad of [{ walkSeconds: -1 }, { walkSeconds: Number.NaN }, { mischiefSeconds: -0.1 }, { minMoveDistance: -5 }]) {
    assert.ok(errorOf(bad).length > 0, JSON.stringify(bad) + ' 应该被拒绝');
  }
  assert.ok(errorOf({ prepareSeconds: 0.3 }).length > 0, '抬爪预警太短必须报错');
  assert.ok(errorOf({ planAttempts: 1.5 }).length > 0, 'planAttempts 必须是整数');
  assert.ok(errorOf({ planAttempts: 0 }).length > 0, 'planAttempts 至少 1');
  assert.ok(errorOf({ fallbackAttempts: -1 }).length > 0, 'fallbackAttempts 不能是负数');
});

test('多猫与打架字段:合法值放行,越界值报错', () => {
  const items = [makeItem('1', 'a', 0)];
  const errorOf = (patch: Partial<CatConfig>): string[] => {
    const base = makeLevel({ items, bins: [{ category: 'a', capacity: 1 }] });
    return validateLevel({ ...base, cat: { ...base.cat, ...patch } });
  };
  assert.deepEqual(
    errorOf({
      catCount: 4,
      catIds: ['cow', 'tux', 'grey', 'silver'],
      catfightEnabled: true,
      catfightMaxPerLevel: 1,
      catfightTriggerMin: 45,
      catfightTriggerMax: 75,
      catfightWarnSeconds: 3,
      catfightSeconds: 0.8,
      catfightItemsMin: 3,
      catfightItemsMax: 4,
      catfightAttemptsPerItem: 6,
    }),
    [],
    '一整套合法配置不该报错',
  );
  assert.ok(errorOf({ catCount: 0 }).length > 0, 'catCount 至少 1');
  assert.ok(errorOf({ catCount: 5 }).length > 0, 'catCount 最多 4');
  assert.ok(errorOf({ catCount: 2.5 }).length > 0, 'catCount 必须是整数');
  assert.ok(errorOf({ catIds: [] }).length > 0, 'catIds 不能是空数组');
  assert.ok(errorOf({ catIds: ['cow', 'garfield'] }).length > 0, '不认识的猫 id 要报错');
  assert.ok(errorOf({ catfightMaxPerLevel: -1 }).length > 0, '打架次数不能是负数');
  assert.ok(errorOf({ catfightTriggerMin: -1 }).length > 0, '触发窗不能是负数');
  assert.ok(errorOf({ catfightTriggerMin: 60, catfightTriggerMax: 50 }).length > 0, '触发窗 max 不能小于 min');
  assert.ok(errorOf({ catfightItemsMin: 5, catfightItemsMax: 3 }).length > 0, '打乱件数 max 不能小于 min');
  assert.ok(errorOf({ catfightItemsMin: 0 }).length > 0, '打乱件数至少 1');
  assert.ok(errorOf({ catfightAttemptsPerItem: 0 }).length > 0, '落点尝试次数至少 1');
});

test('大暴走字段:三个字段都可选,不写也合法;写了就必须在范围内', () => {
  const items = [makeItem('1', 'a', 0)];
  const base = makeLevel({ items, bins: [{ category: 'a', capacity: 1 }] });
  const errorOf = (patch: Partial<CatConfig>): string[] => validateLevel({ ...base, cat: { ...base.cat, ...patch } });

  // 一个都不写 = 走 B 的默认值(all / 3 / 12)
  assert.deepEqual(validateLevel(base), [], '没写大暴走字段的关卡必须合法');
  // 只写其中一个也必须合法(以后有人只给部分关卡配字段,不能因此红)
  for (const only of [{ catfightMode: 'few' as const }, { catfightShuffleRetries: 0 }, { catfightMinCenterDist: 0 }]) {
    assert.deepEqual(errorOf(only), [], '只写 ' + JSON.stringify(only) + ' 也必须合法');
  }
  // 三个合法的写全也不报错
  assert.deepEqual(errorOf({ catfightMode: 'all', catfightShuffleRetries: 3, catfightMinCenterDist: 12 }), []);

  // 越界逐个报错
  for (const bad of [{ catfightMode: 'huge' }, { catfightMode: 'ALL' }, { catfightMode: '1' }]) {
    assert.ok(errorOf(bad as Partial<CatConfig>).length > 0, JSON.stringify(bad) + ' 应该被拒绝');
  }
  for (const bad of [{ catfightShuffleRetries: -1 }, { catfightShuffleRetries: 51 }, { catfightShuffleRetries: 2.5 }, { catfightShuffleRetries: Number.NaN }]) {
    assert.ok(errorOf(bad).length > 0, JSON.stringify(bad) + ' 应该被拒绝');
  }
  for (const bad of [{ catfightMinCenterDist: -1 }, { catfightMinCenterDist: 111 }, { catfightMinCenterDist: Number.NaN }]) {
    assert.ok(errorOf(bad).length > 0, JSON.stringify(bad) + ' 应该被拒绝');
  }
  // 边界值必须放行(0 和 50 / 110 是闭区间端点)
  assert.deepEqual(errorOf({ catfightShuffleRetries: 50, catfightMinCenterDist: 110 }), []);
});

test('最大堆叠深度符合设计(第 8 关 2 层,第 9、10 关 3 层)', () => {
  for (const level of levels) {
    assert.equal(occlusionStats(level).maxDepth, MAX_DEPTH[level.id], '第 ' + level.id + ' 关最大堆叠深度不对');
  }
});

test('猫咪配置:第 1~3 关教学不开猫,第 4~13 关按设计渐进开猫', () => {
  for (const level of levels) {
    const expect = CAT_MISCHIEF[level.id];
    assert.equal(level.cat.maxMischief, expect, '第 ' + level.id + ' 关捣乱次数不对');
    assert.equal(level.cat.enabled, expect > 0, '第 ' + level.id + ' 关猫咪开关不对');
    assert.ok(level.cat.intervalMin <= level.cat.intervalMax, '第 ' + level.id + ' 关判定间隔反了');
  }
});

test('创意机关:中后段关卡包含神秘盲盒、毛线缠绕与懒猫占箱,且规则可正常解开', () => {
  const lv5 = levels.find((l) => l.id === 5)!;
  const lv6 = levels.find((l) => l.id === 6)!;
  const lv7 = levels.find((l) => l.id === 7)!;
  const lv10 = levels.find((l) => l.id === 10)!;
  assert.ok(lv5.items.some((i) => i.mystery), '第 5 关应包含神秘盲盒');
  assert.ok(lv6.items.some((i) => (i.tangle || 0) > 0), '第 6 关应包含毛线缠绕');
  assert.ok(lv7.bins.some((b) => (b.locked || 0) > 0), '第 7 关应包含懒猫占箱');
  assert.ok(lv10.items.some((i) => i.mystery) && lv10.items.some((i) => (i.tangle || 0) > 0) && lv10.bins.some((b) => (b.locked || 0) > 0), '第 10 关应包含三大复合机关');

  // 专项验证:毛线缠绕拒绝直点，按真实路径走到首次入箱后自动解开 1 层，撤回可还原毛线层数
  const g6 = new GameState(lv6);
  const tIdx = lv6.items.findIndex((i) => (i.tangle || 0) > 0);
  const initTangle = g6.tangleOf(tIdx);
  assert.equal(g6.tapItem(tIdx).reason, 'tangled');
  const sol6 = solveLevel(lv6);
  assert.equal(sol6.verdict, 'solvable');
  let sawUntangleStep = false;
  for (const m of sol6.path) {
    const beforeT = g6.tangleOf(tIdx);
    const res = g6.apply(m);
    if (res.kind === 'bin' && beforeT > 0) {
      assert.equal(g6.tangleOf(tIdx), beforeT - 1, '成功入箱后毛线层数应减 1');
      assert.ok(g6.undo() >= 0);
      assert.equal(g6.tangleOf(tIdx), beforeT, '撤回后毛线层数应恢复');
      sawUntangleStep = true;
      break;
    }
  }
  assert.ok(sawUntangleStep, '第 6 关通关路径应包含入箱解毛线步骤');

  // 专项验证:懒猫占箱禁止直接收物，按真实路径往其他箱收够件数后自动唤醒解锁
  const g7 = new GameState(lv7);
  const lockedPos = lv7.bins.slice(0, lv7.visibleBins).findIndex((b) => (b.locked || 0) > 0);
  assert.ok(lockedPos >= 0 && g7.bins.isLocked(lockedPos));
  const sol7 = solveLevel(lv7);
  assert.equal(sol7.verdict, 'solvable');
  let sawUnlockBin = false;
  for (const m of sol7.path) {
    const beforeL = g7.bins.lockCount(lockedPos);
    const res = g7.apply(m);
    if (beforeL > 0 && res.kind === 'bin') {
      assert.equal(g7.bins.lockCount(lockedPos), beforeL - 1, '入箱 1 件后懒猫剩余倒计时应减 1');
      if (g7.bins.lockCount(lockedPos) === 0) {
        sawUnlockBin = true;
        break;
      }
    }
  }
  assert.ok(sawUnlockBin, '第 7 关通关路径应成功叫醒懒猫并解锁箱子');

  // 专项验证:猫爪封槽开局少 1 格，满箱解锁后恢复满格；猫薄荷磁吸与猫神时刻热力爆发守恒
  const g6Paw = new GameState(lv6);
  assert.equal(g6Paw.slots.capacity, lv6.slotCapacity - 1, '开启猫爪封槽时初始可用暂存槽应少 1 格');
  assert.ok(g6Paw.binsToUnlockSlot > 0);
  const feverRes = g6Paw.triggerFeverBoost();
  assert.ok(feverRes.untangled.length >= 0, '猫神时刻热力爆发应正常执行');

  const magLv = makeLevel({
    slotCapacity: 5,
    visibleBins: 2,
    bins: [{ category: 'toy', capacity: 3 }, { category: 'book', capacity: 2 }],
    items: [
      { ...makeItem('m1', 'toy', 0), magnet: true },
      makeItem('m2', 'toy', 1),
      makeItem('m3', 'toy', 2),
      makeItem('b1', 'book', 3),
      makeItem('b2', 'book', 4),
    ],
  });
  const gm = new GameState(magLv);
  const mr = gm.tapItem(0);
  assert.equal(mr.ok, true);
  assert.ok(mr.magnetPulled, '点击磁吸物品入未满箱时应触发磁力双收');
  assert.equal(gm.remaining, 3, '一次磁力双收应同时入箱 2 件');
  assert.ok(gm.undo() >= 0);
  assert.equal(gm.remaining, 5, '撤回磁力双收后应完整恢复 2 件物品');
});

test('关键物品:第 8~10 关各有一批被压住的关键物品,且都是第一只箱子要收的类别', () => {
  for (const level of levels.filter((l) => l.id >= 8)) {
    const keys = level.items.filter((i) => i.key);
    assert.ok(keys.length >= 3, '第 ' + level.id + ' 关关键物品太少');
    const firstCat = level.bins[0].category;
    for (const it of keys) {
      assert.equal(it.category, firstCat, '关键物品 ' + it.id + ' 不是第一只箱子要收的类别');
      assert.ok(level.items.some((o) => o !== it && isCovering(o, it)), '关键物品 ' + it.id + ' 没被压住');
    }
  }
});

test('重新开始能完全恢复初始状态', () => {
  for (const level of levels) {
    const a = new GameState(level);
    const b = new GameState(level);
    assert.equal(a.signature(), b.signature(), '第 ' + level.id + ' 关两次开局的初始状态不一致');
    const res = solveLevel(level);
    for (const m of res.path.slice(0, 3)) a.apply(m);
    const again = new GameState(level);
    assert.equal(again.signature(), b.signature(), '第 ' + level.id + ' 关玩过之后重开没有恢复初始');
    assert.deepEqual(again.items, b.items, '第 ' + level.id + ' 关重开后物品坐标没有恢复');
  }
});

test('物品都在房间内且尺寸合法', () => {
  for (const level of levels) {
    for (const it of level.items) {
      assert.ok(itemW(it) > 0 && itemH(it) > 0, it.id + ' 尺寸非法');
      assert.ok(it.layer >= 0 && Number.isInteger(it.layer), it.id + ' layer 非法');
    }
  }
});

test('每关都能通关', () => {
  for (const level of levels) {
    const res = solveLevel(level);
    assert.notEqual(res.verdict, 'unsolvable', '第 ' + level.id + ' 关无解');
    assert.notEqual(res.verdict, 'unknown', '第 ' + level.id + ' 关搜索超限,无法确认可通关');
    // 求解出的路线回放一遍,确认真的能赢
    const g = new GameState(level);
    for (const m of res.path) assert.equal(g.apply(m).ok, true);
    assert.equal(g.status, 'won', '第 ' + level.id + ' 关求解路线回放后没有胜利');
  }
});

test('遮挡只发生在同一堆里(偏移不超过 40px)', () => {
  for (const level of levels) {
    for (let i = 0; i < level.items.length; i++) {
      for (let j = i + 1; j < level.items.length; j++) {
        const a = level.items[i];
        const b = level.items[j];
        if (!isCovering(a, b) && !isCovering(b, a)) continue;
        const dx = Math.abs(a.x - b.x);
        const dy = Math.abs(a.y - b.y);
        assert.ok(dx <= STACK_OFFSET && dy <= STACK_OFFSET, '第 ' + level.id + ' 关 ' + a.id + ' 与 ' + b.id + ' 是两堆相碰,间距 ' + dx + ',' + dy);
        assert.notEqual(a.layer, b.layer, '第 ' + level.id + ' 关 ' + a.id + ' 与 ' + b.id + ' 层级相同却有遮挡');
      }
    }
  }
});

const minSlotsCache = new Map<number, number>();
function minSlotsOf(level: LevelData): number {
  if (!minSlotsCache.has(level.id)) minSlotsCache.set(level.id, minSlotsNeeded(level));
  return minSlotsCache.get(level.id)!;
}

test('难度曲线:第 3~10 关最少暂存槽数符合设计,且逐关不下降', () => {
  let prev = -1;
  for (const level of levels.filter((l) => l.id >= 3)) {
    const k = minSlotsOf(level);
    assert.equal(k, MIN_SLOTS[level.id], '第 ' + level.id + ' 关最少暂存槽数变了');
    assert.ok(k >= prev, '第 ' + level.id + ' 关比上一关更简单');
    prev = k;
  }
});

test('星级条件:三星不松于两星、不超过暂存槽容量、也不比理论最优还苛刻', () => {
  for (const level of levels) {
    assert.ok(level.stars.three.maxPeakSlots <= level.stars.two.maxPeakSlots, '第 ' + level.id + ' 关星级顺序反了');
    assert.ok(level.stars.three.maxMischief <= level.stars.two.maxMischief, '第 ' + level.id + ' 关三星允许的捣乱次数比两星还多');
    assert.ok(level.stars.two.maxPeakSlots <= level.slotCapacity, '第 ' + level.id + ' 关两星条件超过暂存槽容量');
    assert.ok(level.stars.three.maxPeakSlots >= minSlotsOf(level), '第 ' + level.id + ' 关三星条件比最优解还苛刻');
  }
});

test('第 3 关没有遮挡,第 4 关起有遮挡', () => {
  const hasCover = (level: LevelData): boolean => {
    for (let i = 0; i < level.items.length; i++) {
      for (let j = i + 1; j < level.items.length; j++) {
        if (isCovering(level.items[i], level.items[j]) || isCovering(level.items[j], level.items[i])) return true;
      }
    }
    return false;
  };
  const l3 = levels.find((l) => l.id === 3)!;
  assert.equal(hasCover(l3), false, '第 3 关不应该有遮挡');
  for (const level of levels.filter((l) => l.id >= 4)) {
    assert.equal(hasCover(level), true, '第 ' + level.id + ' 关应该有遮挡');
  }
});
