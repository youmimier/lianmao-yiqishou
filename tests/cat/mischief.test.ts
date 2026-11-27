import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../../assets/scripts/logic/GameState';
import { solveLevel, solveState } from '../../assets/scripts/logic/Solver';
import { isSafeRelocation, listTargets, statusKey } from '../../assets/scripts/logic/cat/CatSafety';
import { makeItem, makeLevel, makeRng } from '../helpers';
import type { BinSpec, ItemSpec, LevelData } from '../../assets/scripts/logic/Types';
import { FakeCatHost } from './FakeCatHost';
import { countStatus, makeCatRig, positions, run, simpleLevel, solverCheck } from './catHelpers';

/** 组装"游戏 + 替身",不建猫系统,用来单独测安全检查 */
function makeHost(level: LevelData): { game: GameState; host: FakeCatHost } {
  const game = new GameState(level);
  return { game, host: new FakeCatHost(game) };
}

test('捣乱后物品总数不变、每件物品去向不变,只有一件换了位置', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 31 });
  const total = game.items.length;
  const before = countStatus(game);
  const statusBefore = statusKey(new FakeCatHost(game));
  const coordsBefore = positions(game);

  run(cat, 23);
  assert.equal(game.mischiefCount, 1);

  const after = countStatus(game);
  assert.equal(after.total, total, '物品总数不变');
  assert.deepEqual(after, before, '场上/暂存槽/已入箱的数量都不变');
  assert.equal(statusKey(new FakeCatHost(game)), statusBefore, '每件物品的去向一件不差');
  assert.equal(game.bins.fills.reduce((a, b) => a + b, 0), 0, '没有东西被塞进箱子');
  assert.equal(game.slots.used, 0, '没有东西被塞进暂存槽');

  const moved = coordsBefore
    .map((p, i) => ({ i, dx: game.items[i].x - p.x, dy: game.items[i].y - p.y }))
    .filter((d) => Math.abs(d.dx) > 1e-9 || Math.abs(d.dy) > 1e-9);
  assert.equal(moved.length, 1, '每次最多影响一件物品');
});

test('捣乱后关卡仍然可解(不会造成死局)', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 32 });
  run(cat, 23);
  assert.equal(game.mischiefCount, 1);
  assert.equal(game.status, 'playing', '捣乱不能让对局直接判负');
  assert.equal(solveState(game).verdict, 'solvable', '捣乱后必须仍然有通关方法');
});

test('目标只能是场上、没被压住的物品', () => {
  // 三件物品完全叠在一起:只有最上层可点
  const items = [
    makeItem('a', 'x', 0, 0, 200, 200),
    makeItem('b', 'x', 1, 1, 210, 210),
    makeItem('c', 'x', 2, 2, 220, 220),
  ];
  const { host } = makeHost(makeLevel({ items, bins: [{ category: 'x', capacity: 3 }] }));
  assert.deepEqual(listTargets(host), [2], '只有最上层能被扒拉');
  // 被压住的物品即使给一个安全落点也必须拒绝
  assert.equal(isSafeRelocation(host, 0, 550, 550, solverCheck), false);
  assert.equal(isSafeRelocation(host, 1, 550, 550, solverCheck), false);
  assert.equal(isSafeRelocation(host, 2, 550, 550, solverCheck), true);
});

test('暂存槽里的物品不能被扒拉', () => {
  const items = [makeItem('d1', 'd', 0), makeItem('a1', 'a', 1)];
  const level = makeLevel({ items, bins: [{ category: 'a', capacity: 1 }], slotCapacity: 2 });
  const { game, host } = makeHost(level);
  assert.equal(game.tapItem(0).kind, 'slot');
  assert.equal(game.itemStatus[0], 'slot');
  assert.deepEqual(listTargets(host), [1]);
  assert.equal(isSafeRelocation(host, 0, 500, 500, solverCheck), false, '槽里的不能扒');
});

test('会造成死局的落点必须被拒绝(用真实求解器验证)', () => {
  // 只显示 1 只箱子:a 装满后换成 b(容量 2)。
  // 玩家先把 B 塞进暂存槽(槽满),此时唯一的有效操作是"A 入 a 箱"。
  // 如果猫把 A 拖到 H 下面被压住,场上就没有任何有效操作了 → 死局,必须拒绝。
  const bins: BinSpec[] = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 2 },
  ];
  const items = [
    makeItem('A', 'a', 0, 0, 150, 150),
    makeItem('B', 'b', 1, 0, 150, 450),
    makeItem('H', 'b', 2, 2, 450, 450),
  ];
  const level = makeLevel({ items, bins, slotCapacity: 1, visibleBins: 1 });
  const { game, host } = makeHost(level);
  assert.equal(solveLevel(level).verdict, 'solvable', '关卡本身是可解的');

  assert.equal(game.tapItem(1).ok, true); // B 进暂存槽
  assert.equal(game.slots.used, 1);
  assert.equal(game.status, 'playing', '此刻还有 A 可以入箱,不判负');

  // 把 A 拖到 H 的下面:H 层级更高,会把 A 压死 → 无有效操作 → 拒绝
  assert.equal(isSafeRelocation(host, 0, 455, 455, solverCheck), false);
  // 换个空地就没事
  assert.equal(isSafeRelocation(host, 0, 300, 150, solverCheck), true);
});

test('安全检查不通过时:猫放弃本次捣乱,物品一点不动', () => {
  // 预判函数永远说"不可解",模拟最坏情况(比如搜索超限、关卡复杂)
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 33, canStillWin: () => false });
  const before = positions(game);
  const events = run(cat, 120);
  assert.equal(game.mischiefCount, 0, '不安全的捣乱一次都不能发生');
  assert.deepEqual(positions(game), before, '物品位置不变');
  const cancelled = events.filter((e) => e.type === 'cancelled');
  assert.ok(cancelled.length >= 1, '要能告诉界面"这次没捣乱"');
  assert.equal((cancelled[0] as { reason: string }).reason, 'no-candidate');
});

test('预警期间玩家把目标物品收走了:执行前重新检查,取消本次捣乱', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 34 });
  cat.update(20.05);
  assert.equal(cat.state, 'WALK');
  const target = cat.targetItem;
  assert.ok(target >= 0, '预警要锁定一件目标物品');

  // 玩家把目标物品收进箱子(这一关每件物品都有对应的箱子)
  const r = game.tapItem(target);
  assert.equal(r.ok, true);
  assert.notEqual(game.itemStatus[target], 'board');
  assert.equal(game.status, 'playing', '还剩下别的物品,游戏继续');

  const before = positions(game);
  const events = run(cat, 3); // 走完预警 → 该扒拉了
  assert.equal(game.mischiefCount, 0, '目标已经不在场上了,不能算一次捣乱');
  assert.deepEqual(positions(game), before);
  const cancelled = events.filter((e) => e.type === 'cancelled');
  assert.equal(cancelled.length, 1);
  assert.equal((cancelled[0] as { reason: string }).reason, 'unsafe');
});

test('场上没有可扒拉的物品时:这次不捣乱,等下一次判定', () => {
  // 只有一件物品,而且它已经被压住:没有合法目标
  const items = [makeItem('low', 'x', 0, 0, 200, 200), makeItem('top', 'x', 1, 1, 210, 210)];
  const level = makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] });
  const { game, host } = makeHost(level);
  assert.deepEqual(listTargets(host), [1]);

  const rig = makeCatRig(level, { seed: 35, canStillWin: () => false });
  const before = positions(rig.game);
  run(rig.cat, 60);
  assert.equal(rig.game.mischiefCount, 0);
  assert.deepEqual(positions(rig.game), before);
  assert.equal(rig.game.status, 'playing');
  assert.equal(game.status, 'playing');
});

test('随机关卡反复捣乱:每次之后都可解、物品守恒、没有死局', () => {
  const rng = makeRng(20240601);
  let levels = 0;
  let mischiefs = 0;
  for (let k = 0; k < 40 && levels < 15; k++) {
    const level = randomSolvableLevel(rng);
    if (!level) continue;
    levels++;
    const { cat, game } = makeCatRig(level, { seed: 1000 + k });
    const total = game.items.length;
    let seen = 0;
    // 一点点推进,每发生一次捣乱就立刻检查
    for (let step = 0; step < 3000 && !cat.isGone; step++) {
      cat.update(0.1);
      if (game.mischiefCount === seen) continue;
      seen = game.mischiefCount;
      mischiefs++;
      assert.equal(countStatus(game).total, total, '物品总数不变');
      assert.equal(game.status, 'playing', '捣乱后不能直接判负');
      assert.equal(solveState(game).verdict, 'solvable', '捣乱后必须仍然可解');
    }
    assert.ok(seen <= 3, '每关最多 3 次');
  }
  assert.ok(levels >= 10, '样本太少:' + levels);
  assert.ok(mischiefs > 0, '一个捣乱都没发生,测试没验证到东西');
  console.log('  随机关卡 ' + levels + ' 个,捣乱 ' + mischiefs + ' 次,全部仍可解');
});

/** 随机造一个"初始可解"的关卡,不可解的丢掉 */
function randomSolvableLevel(rng: () => number): LevelData | null {
  const cats = ['a', 'b', 'c', 'd'].slice(0, 3 + Math.floor(rng() * 2));
  const cap = 2 + Math.floor(rng() * 2);
  const bins: BinSpec[] = cats.map((c) => ({ category: c, capacity: cap }));
  const items: ItemSpec[] = [];
  let n = 0;
  for (const c of cats) {
    for (let k = 0; k < cap; k++) {
      items.push(makeItem('i' + n, c, n, Math.floor(rng() * 3), 80 + rng() * 480, 80 + rng() * 480));
      n++;
    }
  }
  const level = makeLevel({ items, bins, slotCapacity: 4 });
  level.cat = { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 };
  if (solveLevel(level).verdict !== 'solvable') return null;
  return level;
}
