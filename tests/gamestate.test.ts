import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState, MAX_SHUFFLES_PER_LEVEL, MAX_UNDOS_PER_LEVEL } from '../assets/scripts/logic/GameState';
import { getSmartHint, shuffleBoardSafely, solveState } from '../assets/scripts/logic/Solver';
import { buildDailyLevel, todayDateKey } from '../assets/scripts/logic/DailyChallenge';
import { validateLevel } from '../assets/scripts/logic/LevelValidator';
import { CAT_PROFILES, isCatUnlocked, rankForStars } from '../assets/scripts/logic/CatCatalog';
import { makeLevel, makeItem } from './helpers';

// 常用:分类 a/b/c/d 各一只箱子,容量 2。初始显示 a b c,d 在队列里等待。
const fourBins = [
  { category: 'a', capacity: 2 },
  { category: 'b', capacity: 2 },
  { category: 'c', capacity: 2 },
  { category: 'd', capacity: 2 },
];

test('点击物品:对应箱子在场 → 直接入箱', () => {
  const g = new GameState(makeLevel({ items: [makeItem('1', 'a', 0), makeItem('2', 'a', 1)], bins: [{ category: 'a', capacity: 2 }] }));
  const r = g.tapItem(0);
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'bin');
  assert.equal(g.itemStatus[0], 'stored');
  assert.equal(g.slots.used, 0);
});

test('点击物品:箱子不在场 → 进入暂存槽', () => {
  const items = [makeItem('1', 'd', 0), makeItem('2', 'a', 1)];
  const g = new GameState(makeLevel({ items, bins: fourBins.map((b) => ({ ...b, capacity: 1 })) }));
  // d 不在前三只箱子里
  const r = g.tapItem(0);
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'slot');
  assert.equal(g.itemStatus[0], 'slot');
  assert.equal(g.slots.used, 1);
});

test('箱子装满后按预设顺序换上下一只,暂存物品随后可归位', () => {
  // a 容量 1;队列 a b c d,d 排第 4
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
    { category: 'd', capacity: 1 },
  ];
  const items = [makeItem('1', 'a', 0), makeItem('2', 'b', 1), makeItem('3', 'c', 2), makeItem('4', 'd', 3)];
  const g = new GameState(makeLevel({ items, bins }));
  assert.deepEqual(g.bins.visibleCategories(), ['a', 'b', 'c']);

  // 先点 d:进暂存槽
  assert.equal(g.tapItem(3).kind, 'slot');
  // 此时点暂存槽里的 d:没有 d 的箱子,无效
  const bad = g.tapSlot(0);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'no-bin');

  // 收完 a,位置 0 换成 d
  const r = g.tapItem(0);
  assert.equal(r.binCompleted, true);
  assert.equal(r.nextEntry, 3);
  assert.deepEqual(g.bins.visibleCategories(), ['d', 'b', 'c']);

  // 现在暂存槽的 d 可以归位
  const ok = g.tapSlot(0);
  assert.equal(ok.ok, true);
  assert.equal(ok.kind, 'bin');
  assert.equal(g.slots.used, 0);
});

test('队列用完后,装满的位置变空', () => {
  const g = new GameState(makeLevel({ items: [makeItem('1', 'a', 0)], bins: [{ category: 'a', capacity: 1 }] }));
  assert.deepEqual(g.bins.visibleCategories(), ['a', null, null]);
  const r = g.tapItem(0);
  assert.equal(r.status, 'won');
  assert.deepEqual(g.bins.visibleCategories(), [null, null, null]);
});

test('胜利:所有物品归位', () => {
  const items = [makeItem('1', 'a', 0), makeItem('2', 'a', 1)];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'a', capacity: 2 }] }));
  g.tapItem(0);
  assert.equal(g.status, 'playing');
  const r = g.tapItem(1);
  assert.equal(r.status, 'won');
  assert.equal(g.status, 'won');
});

test('★ 暂存槽满但仍有有效操作:不判负', () => {
  // 槽容量 2。d 排在第 4 位。场上 d,d 填满槽后,再点 a 入箱 a,a 装满后 d 箱出现,槽内 d 就能归位。
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
    { category: 'd', capacity: 2 },
  ];
  const items = [
    makeItem('d1', 'd', 0),
    makeItem('d2', 'd', 1),
    makeItem('a1', 'a', 2),
    makeItem('b1', 'b', 3),
    makeItem('c1', 'c', 4),
  ];
  const g = new GameState(makeLevel({ items, bins, slotCapacity: 2 }));
  g.tapItem(0);
  const r = g.tapItem(1);
  assert.equal(g.slots.used, 2, '槽已满');
  assert.equal(r.status, 'playing', '槽满但场上还有 a/b/c 可入箱,不能判负');
  g.tapItem(2); // a 入箱,a 装满,d 箱出现
  assert.equal(g.status, 'playing');
  assert.equal(g.tapSlot(0).ok, true);
  assert.equal(g.tapSlot(1).ok, true);
  assert.equal(g.slots.used, 0);
});

test('★ 暂存槽满且没有任何有效操作:判负', () => {
  // 槽容量 1。队列 a b c 显示,d 永远排不上(只有 3 只箱子在队列里,d 没有箱子 → 不合法关卡,专门用来构造死局)
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
  ];
  const items = [makeItem('d1', 'd', 0), makeItem('d2', 'd', 1), makeItem('a1', 'a', 2)];
  const g = new GameState(makeLevel({ items, bins, slotCapacity: 1 }));
  g.tapItem(0); // d1 进槽,槽满
  assert.equal(g.status, 'playing', '场上还有 a1 可入箱,不判负');
  const r = g.tapItem(2); // a1 入箱
  // 剩 d2 在场上、d1 在槽里,没有 d 箱,槽满 → 死局
  assert.equal(r.status, 'lost');
  assert.equal(g.status, 'lost');
});

test('槽满时点击无法入箱的物品:无效且不改变状态', () => {
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
    { category: 'd', capacity: 2 },
  ];
  const items = [makeItem('d1', 'd', 0), makeItem('d2', 'd', 1), makeItem('a1', 'a', 2), makeItem('b1', 'b', 3), makeItem('c1', 'c', 4)];
  const g = new GameState(makeLevel({ items, bins, slotCapacity: 1 }));
  g.tapItem(0);
  const before = g.signature();
  const r = g.tapItem(1);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'slot-full');
  assert.equal(g.signature(), before);
});

test('遮挡:被压住的物品不能点击,上层移除后自动解锁', () => {
  // c 压 b 压 a,三者位置重叠
  const items = [
    makeItem('a', 'x', 0, 0, 200, 200),
    makeItem('b', 'x', 1, 1, 210, 210),
    makeItem('c', 'x', 2, 2, 220, 220),
  ];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'x', capacity: 3 }] }));
  assert.equal(g.isTappable(0), false);
  assert.equal(g.isTappable(1), false);
  assert.equal(g.isTappable(2), true);
  assert.equal(g.tapItem(0).reason, 'blocked');
  const r1 = g.tapItem(2);
  assert.deepEqual(r1.unlocked, [1]);
  assert.equal(g.isTappable(1), true);
  assert.equal(g.isTappable(0), false);
  const r2 = g.tapItem(1);
  assert.deepEqual(r2.unlocked, [0]);
  assert.equal(g.tapItem(0).status, 'won');
});

test('遮挡:顶层物品进槽后,底层物品解锁并可入箱', () => {
  // 槽容量 1:顶层物品 t(分类 z,无箱子)进槽后,底下物品 u(分类 a)解锁,可入箱 → 不判负
  const items = [
    makeItem('u', 'a', 0, 0, 200, 200),
    makeItem('t', 'z', 1, 1, 210, 210),
  ];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'a', capacity: 1 }], slotCapacity: 1 }));
  const r = g.tapItem(1);
  assert.equal(r.kind, 'slot');
  assert.equal(r.status, 'playing');
  assert.deepEqual(r.unlocked, [0]);
});

test('结束后不再响应点击', () => {
  const g = new GameState(makeLevel({ items: [makeItem('1', 'a', 0)], bins: [{ category: 'a', capacity: 1 }] }));
  g.tapItem(0);
  assert.equal(g.status, 'won');
  assert.equal(g.tapItem(0).ok, false);
  assert.equal(g.tapItem(0).reason, 'not-playing');
});

test('重复点击已入箱的物品:无效', () => {
  const g = new GameState(makeLevel({ items: [makeItem('1', 'a', 0), makeItem('2', 'a', 1)], bins: [{ category: 'a', capacity: 2 }] }));
  g.tapItem(0);
  const r = g.tapItem(0);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not-on-board');
  assert.equal(g.moveCount, 1);
});

test('同分类有两只箱子同时显示时,先用队列靠前的', () => {
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
  ];
  const g = new GameState(makeLevel({ items: [makeItem('1', 'a', 0), makeItem('2', 'a', 1), makeItem('3', 'b', 2)], bins }));
  const r = g.tapItem(0);
  assert.equal(r.target, 0);
  assert.equal(r.binCompleted, true);
});

// ===== 猫咪扒拉接口 relocateItem(见 docs/requests/B-to-A-relocate-item.md)=====

test('relocateItem:挪走上层物品后,下层物品重新变成可点', () => {
  // b 压住 a,把 b 挪到角落,a 就解锁了
  const items = [makeItem('a', 'x', 0, 0, 200, 200), makeItem('b', 'x', 1, 1, 210, 210)];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] }));
  assert.equal(g.isTappable(0), false);
  assert.equal(g.relocateItem(1, 500, 500), true);
  assert.deepEqual(g.items[1], { ...g.items[1], x: 500, y: 500 });
  assert.equal(g.isTappable(0), true, '压住它的物品挪走后应该能点');
  assert.equal(g.isTappable(1), true);
  // 物品去向没变:两件都还在场上
  assert.equal(g.itemStatus[0], 'board');
  assert.equal(g.itemStatus[1], 'board');
});

test('relocateItem:挪到别的物品身上会产生遮挡', () => {
  // 两层物品,把上层那件挪到下层那件头上
  const items = [makeItem('a', 'x', 0, 0, 200, 200), makeItem('b', 'x', 1, 1, 500, 200)];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] }));
  assert.equal(g.isTappable(0), true);
  assert.equal(g.relocateItem(1, 210, 200), true);
  assert.equal(g.isTappable(0), false, '被上层物品压住后不能再点');
  assert.equal(g.isTappable(1), true);
});

test('relocateItem:越界、下标非法、不在场上、已结束都返回 false 且不改状态', () => {
  const items = [makeItem('a', 'a', 0, 0, 200, 200), makeItem('b', 'a', 1, 0, 400, 200)];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'a', capacity: 2 }] }));
  const before = g.signature();
  assert.equal(g.relocateItem(0, 10, 200), false, '左边越界');
  assert.equal(g.relocateItem(0, 200, 640), false, '下边越界');
  assert.equal(g.relocateItem(0, Number.NaN, 200), false, '坐标非法');
  assert.equal(g.relocateItem(9, 200, 200), false, '下标越界');
  assert.equal(g.relocateItem(-1, 200, 200), false, '下标负数');
  assert.equal(g.signature(), before, '失败时不能改状态');
  assert.equal(g.items[0].x, 200);

  // 已经入箱的物品不在场上,不能扒拉
  g.tapItem(0);
  assert.equal(g.itemStatus[0], 'stored');
  assert.equal(g.relocateItem(0, 300, 300), false);

  // 游戏结束后也不能扒拉
  const g2 = new GameState(makeLevel({ items: [makeItem('1', 'a', 0)], bins: [{ category: 'a', capacity: 1 }] }));
  g2.tapItem(0);
  assert.equal(g2.status, 'won');
  assert.equal(g2.relocateItem(0, 300, 300), false);
});

test('relocateItem:不改关卡原始数据,也不影响克隆和重开', () => {
  const items = [makeItem('a', 'a', 0, 0, 200, 200), makeItem('b', 'a', 1, 0, 400, 200)];
  const level = makeLevel({ items, bins: [{ category: 'a', capacity: 2 }] });
  const g = new GameState(level);
  const other = g.clone();
  assert.equal(g.relocateItem(0, 300, 400), true);
  assert.equal(g.items[0].x, 300, '当前状态要改');
  assert.equal(level.items[0].x, 200, '关卡数据不能被改');
  assert.equal(items[0].x, 200, '传给关卡的物品对象也不能被改');
  assert.equal(other.items[0].x, 200, '已经存在的克隆不能被带改');
  // 用同一个关卡数据再开一局,位置应该是原始的
  const fresh = new GameState(level);
  assert.equal(fresh.items[0].x, 200);
  // 克隆改位置也不影响本体
  other.relocateItem(1, 300, 400);
  assert.equal(g.items[1].x, 400);
});

test('relocateItem:挪完仍然能正常通关', () => {
  const items = [makeItem('a', 'x', 0, 0, 200, 200), makeItem('b', 'x', 1, 1, 210, 210)];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] }));
  g.relocateItem(1, 500, 500);
  assert.equal(g.tapItem(1).ok, true);
  assert.equal(g.tapItem(0).status, 'won');
});

// ===== 看广告获得的临时暂存槽 / 复活(docs/requests/D-to-A-临时暂存槽与复活.md)=====

/**
 * 造一个"槽满且没有有效操作"的局面:
 * 三件物品叠在一起 —— 最下面 a1(有箱子),中间 d2、最上面 d1(分类 d 的箱子排第 2,开局不在场)。
 * 暂存槽只有 1 格:点走 d1 之后,d2 想进槽没位置,a1 又被 d2 压着 → 判负。
 */
function trappedLevel() {
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'd', capacity: 2 },
  ];
  const items = [makeItem('a1', 'a', 0, 0, 200, 200), makeItem('d2', 'd', 1, 1, 210, 200), makeItem('d1', 'd', 2, 2, 220, 200)];
  return makeLevel({ items, bins, slotCapacity: 1, visibleBins: 1 });
}

test('临时暂存槽:失败后加一格,状态回到 playing 并且能继续玩到胜利', () => {
  const level = trappedLevel();
  const g = new GameState(level);
  assert.equal(g.tapItem(2).ok, true, '先把最上面的 d1 放进暂存槽');
  assert.equal(g.status, 'lost', '槽满且没有有效操作,应判负');
  assert.equal(g.canRevive(), true);

  assert.equal(g.grantTemporarySlots(1), true, '复活应该成功');
  assert.equal(g.status, 'playing', '加槽后必须重新判定成 playing');
  assert.equal(g.slots.capacity, 2);
  assert.equal(g.bonusSlots, 1);
  assert.ok(g.hasValidMove());

  // 接着玩完:再收 d2 → 解锁 a1 → 收 a1,第一只箱子装满,d 箱出现 → 把槽里的两件 d 收掉
  assert.equal(g.tapItem(1).ok, true);
  assert.equal(g.tapItem(0).ok, true);
  assert.equal(g.bins.canAccept('d'), true, 'a 收满后 d 箱应该出现');
  assert.equal(g.tapSlot(0).ok, true);
  assert.equal(g.tapSlot(1).status, 'won');
  assert.equal(g.remaining, 0);
});

/** 四件叠一起的死局:a1 在最下面,上面压着 d3 / d2 / d1;分类 d 的箱子排在第 2 只 */
function deepTrappedLevel() {
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'd', capacity: 3 },
  ];
  const items = [
    makeItem('a1', 'a', 0, 0, 200, 200),
    makeItem('d3', 'd', 1, 1, 210, 200),
    makeItem('d2', 'd', 2, 2, 220, 200),
    makeItem('d1', 'd', 3, 3, 230, 200),
  ];
  return makeLevel({ items, bins, slotCapacity: 1, visibleBins: 1 });
}

test('临时暂存槽:每个入口各一次、合计最多 +2', () => {
  const g = new GameState(deepTrappedLevel());
  // 游戏中主动加槽:一次成功,再来一次失败
  assert.equal(g.canGrantTemporarySlots(), true);
  assert.equal(g.grantTemporarySlots(1), true, '游戏中加槽');
  assert.equal(g.slots.capacity, 2);
  assert.equal(g.grantTemporarySlots(1), false, '同一个入口不能用第二次');
  assert.equal(g.slots.capacity, 2, '失败时不能加格子');

  // 用掉两格之后仍然会走进死局(还剩 d3 没地方放,a1 被压着)
  assert.equal(g.tapItem(3).ok, true);
  assert.equal(g.tapItem(2).ok, true);
  assert.equal(g.status, 'lost');
  assert.equal(g.canRevive(), true, '复活入口还没用过');

  // 复活再 +1,这次能一路收完
  assert.equal(g.grantTemporarySlots(1), true, '复活成功');
  assert.equal(g.slots.capacity, 3);
  assert.equal(g.bonusSlots, 2);
  assert.equal(g.canGrantTemporarySlots(), false);
  assert.equal(g.canRevive(), false);
  assert.equal(g.grantTemporarySlots(1), false, '合计上限 +2 已到');
  assert.equal(g.slots.capacity, 3);

  assert.equal(g.tapItem(1).ok, true, '最后一件 d 进槽');
  assert.equal(g.tapItem(0).ok, true, 'a1 解锁后入箱');
  assert.equal(g.tapSlot(0).ok, true);
  assert.equal(g.tapSlot(1).ok, true);
  assert.equal(g.tapSlot(2).status, 'won');
});

test('临时暂存槽:非法参数一律拒绝且不改状态', () => {
  const g = new GameState(trappedLevel());
  const cap = g.slots.capacity;
  const sig = g.signature();
  for (const bad of [0, -1, 1.5, NaN, Infinity]) {
    assert.equal(g.grantTemporarySlots(bad), false, '参数 ' + String(bad) + ' 应该被拒绝');
    assert.equal(g.slots.capacity, cap);
    assert.equal(g.bonusSlots, 0);
    assert.equal(g.signature(), sig);
  }
  // 每个入口只 +1,一次要 2 格属于调用错误
  assert.equal(g.grantTemporarySlots(2), false);
  assert.equal(g.slots.capacity, cap);
});

test('临时暂存槽:加了还是死局就回滚,不浪费玩家的次数', () => {
  // 这个关卡里分类 d 完全没有箱子:槽里的 d 永远收不掉,加格子也救不回来
  const bins = [{ category: 'a', capacity: 1 }];
  const items = [makeItem('d1', 'd', 0), makeItem('d2', 'd', 1), makeItem('a1', 'a', 2)];
  const g = new GameState(makeLevel({ items, bins, slotCapacity: 2 }));
  g.tapItem(0); // d1 进槽
  g.tapItem(1); // d2 进槽,槽满
  g.tapItem(2); // a1 入箱,a 箱装满后队列用完
  assert.equal(g.status, 'lost');

  const capBefore = g.slots.capacity;
  assert.equal(g.grantTemporarySlots(1), false, '加完仍无解必须返回 false');
  assert.equal(g.slots.capacity, capBefore, '必须把加的格子回滚掉');
  assert.equal(g.bonusSlots, 0, '回滚后不能算作已经用掉');
  assert.equal(g.status, 'lost', '状态要回到失败');
  assert.equal(g.canRevive(), true, '回滚后复活入口仍然可用(只是这关救不活)');
});

test('临时暂存槽:不污染关卡数据,重开回到原始格数', () => {
  const level = trappedLevel();
  const g = new GameState(level);
  g.grantTemporarySlots(1);
  assert.equal(g.slots.capacity, 2);
  assert.equal(level.slotCapacity, 1, '关卡数据不能被改');
  const fresh = new GameState(level);
  assert.equal(fresh.slots.capacity, 1, '重开本关必须回到原始格数');
  assert.equal(fresh.bonusSlots, 0);
  assert.equal(fresh.canGrantTemporarySlots(), true, '重开后两个入口都重新可用');
});

test('临时暂存槽:只加格子不放物品,峰值占用不变', () => {
  const g = new GameState(trappedLevel());
  assert.equal(g.peakSlots, 0);
  g.grantTemporarySlots(1);
  assert.equal(g.peakSlots, 0, 'peakSlots 只在真正放东西时才更新');
});

test('临时暂存槽:物品守恒、猫咪次数不受影响', () => {
  const g = new GameState(trappedLevel());
  g.tapItem(2);
  g.mischiefCount = 1;
  const before = g.itemStatus.slice();
  assert.equal(g.grantTemporarySlots(1), true);
  // 物品去向一件都没变
  assert.deepEqual(g.itemStatus, before);
  let board = 0;
  let slot = 0;
  let stored = 0;
  for (const s of g.itemStatus) {
    if (s === 'board') board++;
    else if (s === 'slot') slot++;
    else stored++;
  }
  assert.equal(board + slot + stored, g.items.length);
  assert.equal(slot, g.slots.used);
  assert.equal(g.mischiefCount, 1, '临时槽不能重置猫咪捣乱次数');
});

test('临时暂存槽:胜利之后不能再加', () => {
  const g = new GameState(makeLevel({ items: [makeItem('1', 'a', 0)], bins: [{ category: 'a', capacity: 1 }] }));
  g.tapItem(0);
  assert.equal(g.status, 'won');
  assert.equal(g.canGrantTemporarySlots(), false);
  assert.equal(g.canRevive(), false);
  assert.equal(g.grantTemporarySlots(1), false);
  assert.equal(g.slots.capacity, 5);
});

test('星级:按捣乱次数与暂存槽峰值', () => {
  const items = [makeItem('1', 'a', 0)];
  const g = new GameState(makeLevel({ items, bins: [{ category: 'a', capacity: 1 }] }));
  g.tapItem(0);
  assert.equal(g.stars(), 3);
  const g2 = new GameState(makeLevel({ items, bins: [{ category: 'a', capacity: 1 }] }));
  g2.mischiefCount = 1;
  g2.tapItem(0);
  assert.equal(g2.stars(), 2);
  const g3 = new GameState(makeLevel({ items, bins: [{ category: 'a', capacity: 1 }] }));
  g3.mischiefCount = 3;
  g3.tapItem(0);
  assert.equal(g3.stars(), 1);
});

test('撤回:恢复上一步物品/箱子/暂存槽与峰值,保留临时扩容且受每关次数限制', () => {
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
  ];
  const items = [makeItem('1', 'a', 0), makeItem('2', 'b', 1), makeItem('3', 'c', 2)];
  const g = new GameState(makeLevel({ items, bins, visibleBins: 1, slotCapacity: 2 }));
  assert.equal(g.canUndo(), false, '开局没有历史步,不能撤回');
  assert.equal(g.undosLeft, MAX_UNDOS_PER_LEVEL);

  // 第 1 步把 b 放进暂存槽
  assert.equal(g.tapItem(1).ok, true);
  assert.equal(g.slots.used, 1);
  assert.equal(g.peakSlots, 1);
  // 途中加一格临时暂存槽
  assert.equal(g.grantTemporarySlots(1), true);
  assert.equal(g.slots.capacity, 3);

  // 撤回第 1 步:物品回到场上,峰值恢复 0,但临时槽容量保持 3 不被吞掉
  assert.equal(g.canUndo(), true);
  assert.equal(g.undo(), 1);
  assert.equal(g.itemStatus[1], 'board');
  assert.equal(g.slots.used, 0);
  assert.equal(g.peakSlots, 0);
  assert.equal(g.slots.capacity, 3, '撤回不得吞掉已获得的临时暂存槽');
  assert.equal(g.undosLeft, MAX_UNDOS_PER_LEVEL - 1);

  // 再走两步并撤回一次,耗尽每关 2 次撤回额度
  assert.equal(g.tapItem(0).ok, true); // a 入箱,换上 b 箱
  assert.equal(g.undo(), 0);
  assert.equal(g.itemStatus[0], 'board');
  assert.equal(g.bins.positions[0], 0, '撤回满箱后原箱子应恢复在位');
  assert.equal(g.undosLeft, 0);
  assert.equal(g.tapItem(0).ok, true);
  assert.equal(g.canUndo(), false, '次数用完后不能再撤回');
});

test('智能提示:返回当前合法且通向胜利的下一步操作,绝不修改原状态', () => {
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
  ];
  const items = [makeItem('a1', 'a', 0, 0, 200, 200), makeItem('b1', 'b', 1, 1, 205, 200)];
  const g = new GameState(makeLevel({ items, bins, visibleBins: 1, slotCapacity: 2 }));
  const before = g.signature();
  const hint = getSmartHint(g);
  assert.ok(hint !== null);
  assert.equal(g.signature(), before, 'getSmartHint 绝不能修改原状态');
  assert.deepEqual(hint, { type: 'item', index: 1 }, '必须先拿走压在上面的 b1');
  assert.equal(g.apply(hint!).ok, true);
  const hint2 = getSmartHint(g);
  assert.deepEqual(hint2, { type: 'item', index: 0 }, '第二步收走解锁的 a1');
});

test('整理洗牌:保证物品守恒、洗完仍 100% 可通关且受每关次数限制', () => {
  const bins = [
    { category: 'a', capacity: 2 },
    { category: 'b', capacity: 2 },
  ];
  const items = [
    makeItem('a1', 'a', 0, 0, 200, 200),
    makeItem('b1', 'b', 1, 1, 208, 200),
    makeItem('a2', 'a', 2, 0, 380, 200),
    makeItem('b2', 'b', 3, 1, 388, 200),
  ];
  const g = new GameState(makeLevel({ items, bins, visibleBins: 1, slotCapacity: 2 }));
  assert.equal(g.shufflesLeft, MAX_SHUFFLES_PER_LEVEL);
  assert.equal(g.canShuffle(), true);

  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const moves = shuffleBoardSafely(g, rng);
  assert.ok(moves.length > 0, '洗牌应移动物品位置');
  assert.equal(g.shufflesLeft, 0);
  assert.equal(g.canShuffle(), false, '每关洗牌次数用完后不能再用');
  assert.equal(g.remaining, 4, '洗牌不改变物品总数与去向');
  assert.equal(solveState(g, 10000).verdict, 'solvable', '洗牌后局面必须仍可通关');
});

test('每日挑战:同一日期确定性一致,多日均合法且经求解器证明可通关', () => {
  const d1 = buildDailyLevel('2026-12-13');
  const d1Again = buildDailyLevel('2026-12-13');
  const d2 = buildDailyLevel('2026-12-14');
  assert.deepEqual(d1, d1Again, '同一天的每日挑战必须完全一致');
  assert.notEqual(d1.name, d2.name);
  assert.match(todayDateKey(), /^\d{4}-\d{2}-\d{2}$/);
  for (const date of ['2026-12-13', '2026-12-14', '2026-12-25', '2027-01-01']) {
    const lv = buildDailyLevel(date);
    assert.deepEqual(validateLevel(lv), [], date + ' 每日挑战配置非法');
    assert.equal(solveState(new GameState(lv), 30000).verdict, 'solvable', date + ' 每日挑战必须可通关');
  }
});

test('猫咪图鉴与玩家段位:四只猫档案完整,星级段位单调递增', () => {
  assert.equal(CAT_PROFILES.length, 4);
  assert.equal(isCatUnlocked(CAT_PROFILES[0], 1), true, '奥利奥开局即解锁');
  assert.equal(isCatUnlocked(CAT_PROFILES[3], 1), false, '汤圆需后期解锁');
  assert.equal(isCatUnlocked(CAT_PROFILES[3], 10), true);
  assert.equal(rankForStars(0).title, '见习铲屎官');
  assert.equal(rankForStars(39).title, '连猫一起收大师');
});
