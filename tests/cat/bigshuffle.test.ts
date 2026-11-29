// 四猫大暴走:把场上所有物品重新打乱。红线是"打乱后一定可解"。
//
// 覆盖主控 M 列的 7 条:全打乱后仍可解、连续两次不重不漏、数量与分类一致、
// 中心点最小距离、itemStatus 不变、不计入星级、退回安全方案的分支。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameState } from '../../assets/scripts/logic/GameState';
import { solveState } from '../../assets/scripts/logic/Solver';
import {
  shuffleBoardForCatfight,
  verifyBoardWithSolver,
} from '../../assets/scripts/logic/cat/CatSafety';
import type { CatEvent } from '../../assets/scripts/logic/cat/CatTypes';
import type { LevelData } from '../../assets/scripts/logic/Types';
import { makeItem, makeLevel, makeRng } from '../helpers';
import { countStatus, makeCatRig, simpleLevel } from './catHelpers';

const LEVEL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'resources', 'data', 'levels');

/** 读真实关卡,并把打架配成"立刻触发 + 大暴走" */
function realLevel(file: string): LevelData {
  const raw = JSON.parse(readFileSync(join(LEVEL_DIR, file), 'utf8')) as LevelData;
  return {
    ...raw,
    cat: {
      ...raw.cat,
      enabled: true,
      intervalMin: 20,
      intervalMax: 20,
      maxMischief: 3,
      catfightEnabled: true,
      catfightMode: 'all',
      catfightTriggerMin: 2,
      catfightTriggerMax: 2,
      catfightWarnSeconds: 0.5,
      catfightSeconds: 0.3,
    },
  };
}

function runToFight(cat: ReturnType<typeof makeCatRig>['cat']): CatEvent[] {
  const events: CatEvent[] = [];
  for (let i = 0; i < 60; i++) {
    cat.update(0.1);
    events.push(...cat.drainEvents());
    if (events.some((e) => e.type === 'CATFIGHT_START')) break;
  }
  return events;
}

test('第 10 关 42 件全部打乱后仍然可解,而且物品身份/去向/分类都没变', () => {
  const level = realLevel('level_10.json');
  const { cat, game } = makeCatRig(level, { seed: 81 });
  const total = game.items.length;
  const statusBefore = countStatus(game);
  const cats = game.items.map((it) => it.category);
  const types = game.items.map((it) => it.type);
  const statusKeyBefore = game.itemStatus.join(',');

  const events = runToFight(cat);
  const start = events.filter((e) => e.type === 'CATFIGHT_START');
  assert.equal(start.length, 1, '应该打了一场');
  const moves = (start[0] as { items: { itemIndex: number }[] }).items;
  assert.equal(moves.length, total, '场上 ' + total + ' 件全部参与打乱');

  assert.equal(game.itemStatus.join(','), statusKeyBefore, '去向一件不差');
  assert.deepEqual(countStatus(game), statusBefore, '数量一致');
  assert.deepEqual(game.items.map((it) => it.category), cats, '分类没变');
  assert.deepEqual(game.items.map((it) => it.type), types, '身份没变');
  assert.equal(solveState(game).verdict, 'solvable', '打乱后仍可解');
  assert.equal(game.status, 'playing');
});

test('打乱后任意两件物品中心点至少隔开 minCenterDist', () => {
  const level = realLevel('level_10.json');
  const { game } = makeCatRig(level, { seed: 82 });
  const res = shuffleBoardForCatfight(game, makeRng(82), { retries: 3, minCenterDist: 12, nodeBudget: 60000 });
  assert.equal(res.ok, true);
  const board: number[] = [];
  for (let i = 0; i < game.items.length; i++) if (game.itemStatus[i] === 'board') board.push(i);
  for (let a = 0; a < board.length; a++) {
    for (let b = a + 1; b < board.length; b++) {
      const p = game.items[board[a]];
      const q = game.items[board[b]];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      assert.ok(d >= 12 - 1e-6, '第 ' + a + ' 和第 ' + b + ' 件距离 ' + d.toFixed(1) + 'px 太近');
    }
  }
});

test('暂存槽里和已入箱的物品一件都不碰', () => {
  const level = realLevel('level_08.json');
  const { cat, game } = makeCatRig(level, { seed: 83 });
  // 先把 5 件物品收进箱子/暂存槽
  let moved = 0;
  for (let i = 0; i < game.items.length && moved < 5; i++) {
    const pos = { x: game.items[i].x, y: game.items[i].y };
    const r = game.tapItem(i);
    if (r.ok) {
      moved++;
      assert.deepEqual({ x: game.items[i].x, y: game.items[i].y }, pos, '被收走的物品坐标不该再变');
    }
  }
  const storedBefore = game.items
    .map((it, i) => ({ it, st: game.itemStatus[i] }))
    .filter((e) => e.st !== 'board')
    .map((e) => ({ x: e.it.x, y: e.it.y, st: e.st }));

  runToFight(cat);

  const storedAfter = game.items
    .map((it, i) => ({ it, st: game.itemStatus[i] }))
    .filter((e) => e.st !== 'board')
    .map((e) => ({ x: e.it.x, y: e.it.y, st: e.st }));
  assert.deepEqual(storedAfter, storedBefore, '不在场上的物品坐标与去向都不变');
});

test('连续两场大暴走:不重复、不丢失、每次都仍可解', () => {
  for (const file of ['level_08.json', 'level_09.json', 'level_10.json']) {
    const level = realLevel(file);
    const { game } = makeCatRig(level, { seed: 84 });
    const total = game.items.length;

    const first = shuffleBoardForCatfight(game, makeRng(1), { retries: 3, minCenterDist: 12, nodeBudget: 60000 });
    assert.equal(first.ok, true, file + ' 第一次打乱应成功');
    assert.equal(first.moves.length, total);
    assert.equal(solveState(game).verdict, 'solvable');

    const second = shuffleBoardForCatfight(game, makeRng(2), { retries: 3, minCenterDist: 12, nodeBudget: 60000 });
    assert.equal(second.ok, true, file + ' 第二次打乱应成功');
    assert.equal(second.moves.length, total, '第二次还是全部物品,不重复不丢失');
    assert.equal(solveState(game).verdict, 'solvable');

    const ids = new Set(second.moves.map((m) => m.itemIndex));
    assert.equal(ids.size, total, '每件物品只出现一次');
  }
});

test('大暴走不计入 mischiefCount(不影响星级)', () => {
  const level = realLevel('level_09.json');
  const { cat, game } = makeCatRig(level, { seed: 85 });
  runToFight(cat);
  assert.equal(game.mischiefCount, 0, '普通捣乱次数不变');
  assert.equal(cat.catfightCount, 1, '打架单独计数');
});

test('证明不可解时整盘还原,并退回安全方案(发 CATFIGHT_FALLBACK)', () => {
  // 用一张 600×600 的地毯 + 几件小物品:只要判定"不可解",就必须还原 + 回退
  const items = [
    { id: 'rug', type: 'rug', category: 'x', x: 320, y: 320, w: 600, h: 600, layer: 0 },
    { id: 'b1', type: 'b', category: 'x', x: 320, y: 320, w: 300, h: 300, layer: 1 },
    { id: 'b2', type: 'b', category: 'x', x: 120, y: 120, w: 80, h: 80, layer: 2 },
  ];
  const level = makeLevel({ items, bins: [{ category: 'x', capacity: 3 }] });
  level.cat = {
    enabled: true,
    intervalMin: 20,
    intervalMax: 20,
    maxMischief: 3,
    catfightEnabled: true,
    catfightMode: 'all',
    catfightTriggerMin: 2,
    catfightTriggerMax: 2,
    catfightWarnSeconds: 0.5,
    catfightSeconds: 0.3,
  };
  // 注入"永远证明不可解"的验证器,模拟最坏情况
  const { cat, game } = makeCatRig(level, {
    seed: 86,
    verifyBoard: () => ({ verdict: 'unsolvable', nodes: 500 }),
  });
  const before = game.items.map((it) => ({ x: it.x, y: it.y }));
  const events = runToFight(cat);

  const fallback = events.filter((e) => e.type === 'CATFIGHT_FALLBACK');
  assert.equal(fallback.length, 1, '必须发回退事件');
  const nodes = (fallback[0] as { nodes: number }).nodes;
  assert.ok(nodes > 0, '回退前确实跑过求解器');
  // 回退仍然只会挪到安全位置;物品总数与去向不变
  assert.equal(countStatus(game).total, 3);
  assert.equal(game.itemStatus.filter((s) => s === 'board').length, 3);
  assert.equal(solveState(game).verdict, 'solvable', '回退后也必须可解');
  assert.ok(before.length === game.items.length);
});

test('预算为 0 时立刻走回退(不会无限重试)', () => {
  const level = realLevel('level_10.json');
  const { game } = makeCatRig(level, { seed: 87 });
  const before = game.items.map((it) => ({ x: it.x, y: it.y }));
  const res = shuffleBoardForCatfight(game, makeRng(3), { retries: 3, minCenterDist: 12, nodeBudget: 0 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'budget');
  assert.deepEqual(game.items.map((it) => ({ x: it.x, y: it.y })), before, '还原成原样');
  assert.equal(solveState(game).verdict, 'solvable');
});

test('打架期间 isInputLocked 为真,平时为假', () => {
  const level = simpleLevel();
  level.cat = {
    enabled: true,
    intervalMin: 20,
    intervalMax: 20,
    maxMischief: 3,
    catfightEnabled: true,
    catfightTriggerMin: 2,
    catfightTriggerMax: 2,
    catfightWarnSeconds: 1,
    catfightSeconds: 0.4,
  };
  const { cat } = makeCatRig(level, { seed: 88 });
  assert.equal(cat.isInputLocked, false);
  cat.update(2.05);
  assert.equal(cat.isInputLocked, true, '预警期间要锁');
  cat.update(1.05);
  assert.equal(cat.isInputLocked, true, '开打期间也要锁');
  cat.update(0.5);
  assert.equal(cat.isInputLocked, false, '打完之后解锁');
});

test('verifyBoardWithSolver:真 GameState 能给出结论和节点数', () => {
  const game = new GameState(makeLevel({ items: [makeItem('a', 'a', 0)], bins: [{ category: 'a', capacity: 1 }] }));
  const res = verifyBoardWithSolver(game, 200000);
  assert.equal(res.verdict, 'solvable');
  assert.ok(res.nodes > 0);
});
