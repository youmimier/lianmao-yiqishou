import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../assets/scripts/logic/GameState';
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
