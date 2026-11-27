import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../assets/scripts/logic/GameState';
import { solveLevel } from '../assets/scripts/logic/Solver';
import { makeLevel, makeItem, makeRng } from './helpers';
import type { ItemSpec, BinSpec } from '../assets/scripts/logic/Types';

/** 随机造一个合法关卡:categoryCount 种分类,每种箱子容量 cap,物品随机摆放并带遮挡 */
function randomLevel(rng: () => number, categoryCount: number, cap: number, slotCapacity: number) {
  const cats = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, categoryCount);
  const bins: BinSpec[] = cats.map((c) => ({ category: c, capacity: cap }));
  const items: ItemSpec[] = [];
  let n = 0;
  for (const c of cats) {
    for (let k = 0; k < cap; k++) {
      items.push(makeItem('i' + n, c, n, Math.floor(rng() * 4), 80 + rng() * 480, 80 + rng() * 480));
      n++;
    }
  }
  return makeLevel({ items, bins, slotCapacity });
}

/** 守恒检查:物品总数不变;每件物品只在一个地方;箱子装的数量与入箱物品数一致 */
function checkInvariants(g: GameState) {
  const total = g.items.length;
  let board = 0, slot = 0, stored = 0;
  for (const s of g.itemStatus) {
    if (s === 'board') board++;
    else if (s === 'slot') slot++;
    else stored++;
  }
  assert.equal(board + slot + stored, total);
  assert.equal(slot, g.slots.used, '暂存槽物品数与记录一致');
  const filled = g.bins.fills.reduce((a, b) => a + b, 0);
  assert.equal(filled, stored, '箱子里的数量等于已入箱物品数');
  // 暂存槽里的每个下标指向的物品确实是 slot 状态,且不重复
  const seen = new Set<number>();
  for (const i of g.slots.slots) {
    if (i < 0) continue;
    assert.equal(g.itemStatus[i], 'slot');
    assert.equal(seen.has(i), false);
    seen.add(i);
  }
}

test('随机对局 2000 局:不崩溃、守恒、胜负判定一致', () => {
  const rng = makeRng(12345);
  let won = 0, lost = 0;
  for (let game = 0; game < 2000; game++) {
    const level = randomLevel(rng, 4 + Math.floor(rng() * 3), 3 + Math.floor(rng() * 2), 3 + Math.floor(rng() * 3));
    const g = new GameState(level);
    let steps = 0;
    while (g.status === 'playing') {
      const moves = g.listMoves();
      // 关键断言:playing 状态下一定有有效操作(否则应该已经判负)
      assert.ok(moves.length > 0, 'playing 但没有有效操作');
      const m = moves[Math.floor(rng() * moves.length)];
      const r = g.apply(m);
      assert.equal(r.ok, true, '列出的有效操作必须能执行');
      checkInvariants(g);
      assert.ok(++steps < 1000, '对局没有收敛');
    }
    if (g.status === 'won') {
      won++;
      assert.equal(g.remaining, 0);
    } else {
      lost++;
      assert.equal(g.listMoves().length, 0, '判负时必须真的没有有效操作');
      assert.ok(g.remaining > 0);
    }
  }
  // 随机乱点应该既能赢也能输,说明规则既不太松也不太紧
  assert.ok(won > 0, '随机乱点一局都没赢过');
  assert.ok(lost > 0, '随机乱点一局都没输过');
  console.log('  随机 2000 局:胜 ' + won + ' 负 ' + lost);
});

test('求解器:能找到通关路径,且路径回放后真的胜利', () => {
  const rng = makeRng(777);
  let solvable = 0;
  for (let k = 0; k < 40; k++) {
    const level = randomLevel(rng, 5, 3, 4);
    const res = solveLevel(level);
    assert.notEqual(res.verdict, 'unknown');
    if (res.verdict === 'solvable') {
      solvable++;
      const g = new GameState(level);
      for (const m of res.path) assert.equal(g.apply(m).ok, true);
      assert.equal(g.status, 'won', '求解器给出的路径回放后必须胜利');
    }
  }
  assert.ok(solvable > 0);
  console.log('  随机关卡 40 个,可解 ' + solvable + ' 个');
});

test('求解器:能识别无解关卡', () => {
  // 槽容量 1,d 没有箱子,必然死局
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
  ];
  const items = [makeItem('d1', 'd', 0), makeItem('d2', 'd', 1), makeItem('a', 'a', 2), makeItem('b', 'b', 3), makeItem('c', 'c', 4)];
  const res = solveLevel(makeLevel({ items, bins, slotCapacity: 1 }));
  assert.equal(res.verdict, 'unsolvable');
});

test('求解器:需要先暂存再等箱子轮换的关卡可解', () => {
  // 4 个分类各 1 件,箱子队列 a b c d(各容量 1);槽容量 1。
  // 场上:d 在最上面,必须先放进槽;其余 a b c 直接入箱,a 装满后 d 箱出现,槽里的 d 归位 → 可解。
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
    { category: 'd', capacity: 1 },
  ];
  const items = [makeItem('d', 'd', 0), makeItem('a', 'a', 1), makeItem('b', 'b', 2), makeItem('c', 'c', 3)];
  assert.equal(solveLevel(makeLevel({ items, bins, slotCapacity: 1 })).verdict, 'solvable');
});
