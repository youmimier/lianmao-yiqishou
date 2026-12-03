import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../../assets/scripts/logic/GameState';
import { solveLevel, solveState } from '../../assets/scripts/logic/Solver';
import {
  findMischiefPlan,
  isOcclusionFree,
  isSafeRelocation,
  listTargets,
  statusKey,
} from '../../assets/scripts/logic/cat/CatSafety';
import { makeCatTiming } from '../../assets/scripts/logic/cat/CatTypes';
import { isCovering } from '../../assets/scripts/logic/Occlusion';
import { makeItem, makeLevel, makeRng } from '../helpers';
import type { BinSpec, ItemSpec, LevelData } from '../../assets/scripts/logic/Types';
import { countStatus, makeCatRig, positions, run, simpleLevel, solverCheck } from './catHelpers';

/** 只造一个游戏状态,不建猫系统,用来单独测安全检查(GameState 自己就是 CatHost) */
function makeHost(level: LevelData): GameState {
  return new GameState(level);
}

test('捣乱后物品总数不变、每件物品去向不变,只有一件换了位置', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 31 });
  const total = game.items.length;
  const before = countStatus(game);
  const statusBefore = statusKey(game);
  const coordsBefore = positions(game);

  run(cat, 23);
  assert.equal(game.mischiefCount, 1);

  const after = countStatus(game);
  assert.equal(after.total, total, '物品总数不变');
  assert.deepEqual(after, before, '场上/暂存槽/已入箱的数量都不变');
  assert.equal(statusKey(game), statusBefore, '每件物品的去向一件不差');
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
  const game = makeHost(makeLevel({ items, bins: [{ category: 'x', capacity: 3 }] }));
  assert.deepEqual(listTargets(game), [2], '只有最上层能被扒拉');
  // 被压住的物品即使给一个安全落点也必须拒绝
  assert.equal(isSafeRelocation(game, 0, 550, 550, solverCheck), false);
  assert.equal(isSafeRelocation(game, 1, 550, 550, solverCheck), false);
  assert.equal(isSafeRelocation(game, 2, 550, 550, solverCheck), true);
});

test('暂存槽里的物品不能被扒拉', () => {
  const items = [makeItem('d1', 'd', 0), makeItem('a1', 'a', 1)];
  const level = makeLevel({ items, bins: [{ category: 'a', capacity: 1 }], slotCapacity: 2 });
  const game = makeHost(level);
  assert.equal(game.tapItem(0).kind, 'slot');
  assert.equal(game.itemStatus[0], 'slot');
  assert.deepEqual(listTargets(game), [1]);
  assert.equal(isSafeRelocation(game, 0, 500, 500, solverCheck), false, '槽里的不能扒');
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
  const game = makeHost(level);
  assert.equal(solveLevel(level).verdict, 'solvable', '关卡本身是可解的');

  assert.equal(game.tapItem(1).ok, true); // B 进暂存槽
  assert.equal(game.slots.used, 1);
  assert.equal(game.status, 'playing', '此刻还有 A 可以入箱,不判负');

  // 把 A 拖到 H 的下面:H 层级更高,会把 A 压死 → 无有效操作 → 拒绝
  assert.equal(isSafeRelocation(game, 0, 455, 455, solverCheck), false);
  // 换个空地就没事
  assert.equal(isSafeRelocation(game, 0, 300, 150, solverCheck), true);
});

test('证明不了"还能通关"时,猫只敢搬到不改变遮挡的位置', () => {
  // 求解器搜索超限(unknown)会被当成"不可解"。这种局面下:
  //   * 搬到空地(一件遮挡关系都没改)仍然允许 —— 局面只会更宽松,不可能是猫把局搞死;
  //   * 任何会改变遮挡关系的落点,一律不许碰。
  const items = [
    makeItem('a', 'x', 0, 0, 200, 200),
    makeItem('b', 'x', 1, 1, 210, 210),
    makeItem('c', 'x', 2, 2, 220, 220),
  ];
  const level = makeLevel({ items, bins: [{ category: 'x', capacity: 3 }] });
  level.cat = { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 };
  const { cat, game } = makeCatRig(level, { seed: 36, canStillWin: () => false });

  const events = run(cat, 25);
  assert.equal(game.mischiefCount, 1, '有空地就可以搬');
  assert.equal(events.filter((e) => e.type === 'mischief').length, 1);
  const c = game.items[2];
  assert.equal(isCovering(game.items[0], c) || isCovering(game.items[1], c), false, 'c 不能被压住');
  assert.equal(isCovering(c, game.items[0]) || isCovering(c, game.items[1]), false, 'c 也不能压住别人');
  assert.equal(countStatus(game).total, 3);
});

test('既找不到空地、又证明不了还能通关:这次不捣乱,物品一点不动', () => {
  // 房间被一张 600×600 的大地毯盖住,任何落点都会改变遮挡关系 → 快路必然失败
  const items: ItemSpec[] = [
    { id: 'rug', type: 'rug', category: 'a', x: 320, y: 320, w: 600, h: 600, layer: 0 },
    { id: 'book', type: 'book', category: 'a', x: 320, y: 320, w: 300, h: 300, layer: 1 },
  ];
  const level = makeLevel({ items, bins: [{ category: 'a', capacity: 2 }] });
  level.cat = { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 };
  const { cat, game } = makeCatRig(level, { seed: 37, canStillWin: () => false });
  const before = positions(game);
  const events = run(cat, 60);
  assert.equal(game.mischiefCount, 0, '不安全就不能动');
  assert.deepEqual(positions(game), before, '物品位置一点不动');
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

test('被压住的物品永远不会成为目标', () => {
  const items = [makeItem('low', 'x', 0, 0, 200, 200), makeItem('top', 'x', 1, 1, 210, 210)];
  const level = makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] });
  const game = makeHost(level);
  assert.deepEqual(listTargets(game), [1], '只有上层可扒');
  // 反复找计划,目标永远只会是上层那件
  const rng = makeRng(35);
  for (let k = 0; k < 20; k++) {
    const plan = findMischiefPlan(game, rng, makeCatTiming(), solverCheck);
    if (!plan) continue;
    assert.equal(plan.itemIndex, 1);
  }
});

test('有空位时走快路:落点不改变任何遮挡关系,不用跑求解器', () => {
  const level = simpleLevel();
  const game = makeHost(level);
  const plan = findMischiefPlan(game, makeRng(41), makeCatTiming(), solverCheck);
  assert.ok(plan, '这一关有很多空地,应该找得到落点');
  assert.equal(plan.verified, 'geometry', '有空位就走快路');
  assert.equal(isOcclusionFree(game, plan.itemIndex, plan.to.x, plan.to.y), true);
  // 搬完以后场上可点的物品只多不少
  const before = listTargets(game);
  assert.equal(game.relocateItem(plan.itemIndex, plan.to.x, plan.to.y), true);
  const after = listTargets(game);
  for (const i of before) if (i !== plan.itemIndex) assert.ok(after.includes(i), '原本能点的还是能点');
  assert.ok(after.length >= before.length);
});

test('找不到空位时走兜底:用求解器预判,而且只试很少几次', () => {
  // 房间被一张 600×600 的大地毯盖住,任何落点都会压住它 → 没有"不动遮挡"的位置
  const items: ItemSpec[] = [
    { id: 'rug', type: 'rug', category: 'a', x: 320, y: 320, w: 600, h: 600, layer: 0 },
    { id: 'book', type: 'book', category: 'a', x: 320, y: 320, w: 300, h: 300, layer: 1 },
  ];
  const level = makeLevel({ items, bins: [{ category: 'a', capacity: 2 }] });
  const game = makeHost(level);
  assert.equal(solveState(game).verdict, 'solvable');

  const plan = findMischiefPlan(game, makeRng(42), makeCatTiming(), solverCheck);
  assert.ok(plan, '兜底路径应该能找到落点');
  assert.equal(plan.verified, 'solver', '改变遮挡的落点必须过求解器');
  assert.equal(isOcclusionFree(game, plan.itemIndex, plan.to.x, plan.to.y), false);
  assert.equal(game.relocateItem(plan.itemIndex, plan.to.x, plan.to.y), true);
  assert.equal(solveState(game).verdict, 'solvable', '兜底路径也不许造成死局');

  // 同一关,如果预判说"不可解",兜底也必须放弃
  const game2 = makeHost(level);
  assert.equal(findMischiefPlan(game2, makeRng(42), makeCatTiming(), () => false), null);
  assert.equal(game2.items[1].x, 320, '什么都没动');
});

test('同一关的三次捣乱落在三件不同的物品上(不反复扒同一件)', () => {
  const level = simpleLevel();
  level.cat.catfightEnabled = false; // 只看普通捣乱,免得打架插进来打乱时间线
  const { cat, game } = makeCatRig(level, { seed: 93 });
  const events = run(cat, 100); // 20 / 40 / 60 秒各判定一次
  const targets = events.filter((e) => e.type === 'mischief').map((e) => (e as { itemIndex: number }).itemIndex);
  assert.equal(targets.length, 3, '三次机会都用上了');
  assert.equal(new Set(targets).size, 3, '三件不同的物品:' + targets.join(','));
  assert.equal(game.mischiefCount, 3);
  assert.deepEqual([...cat.movedTargets].sort(), targets.slice().sort(), '挪过的物品都记下来了');
});

test('场上只剩扒过的那件可扒时,照样选它(只是排在队尾,不是禁止)', () => {
  const items = [makeItem('low', 'x', 0, 0, 200, 200), makeItem('top', 'x', 1, 1, 210, 210)];
  const game = makeHost(makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] }));
  const avoid = new Set([1]); // 唯一能扒的那件"已经扒过"
  const plan = findMischiefPlan(game, makeRng(94), makeCatTiming(), solverCheck, avoid);
  assert.ok(plan, '不能因为都扒过就放弃');
  assert.equal(plan.itemIndex, 1);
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
