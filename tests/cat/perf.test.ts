// 性能测量:第 10 关(42 件物品、有 0/1/2 层)上,猫咪判定里求解器到底要花多久。
//
// 为什么单独测:猫咪的慢路(找不到空位才走)会跑 Solver,而 Solver 在 42 件物品的关卡上
// 每个节点都要克隆整份状态,一次求解可能要上百毫秒 —— 那一帧就会掉帧。
// 这里只测量、只打印,不用时间做断言(避免换台机器就红);判定结论写在 docs/status/B.md。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameState } from '../../assets/scripts/logic/GameState';
import { makeSafeSolvableCheck, solveState } from '../../assets/scripts/logic/Solver';
import { CatSystem } from '../../assets/scripts/logic/cat/CatSystem';
import { findMischiefPlan, isSafeRelocation, listTargets } from '../../assets/scripts/logic/cat/CatSafety';
import { makeCatTiming } from '../../assets/scripts/logic/cat/CatTypes';
import type { CatHost } from '../../assets/scripts/logic/cat/CatTypes';
import type { LevelData } from '../../assets/scripts/logic/Types';
import { makeRng } from '../helpers';
import { countStatus } from './catHelpers';

const LEVEL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'resources', 'data', 'levels');

/** 读真实的第 10 关;判定间隔固定 20 秒,让测量可重复 */
function loadLevel10(): LevelData {
  const raw = JSON.parse(readFileSync(join(LEVEL_DIR, 'level_10.json'), 'utf8')) as LevelData;
  return { ...raw, cat: { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 } };
}

/** 带计时的可解性预判:把每次求解器耗时记下来 */
function timedCheck(sink: number[]): (h: CatHost) => boolean {
  return (h: CatHost) => {
    const t0 = performance.now();
    const ok = solveState(h as GameState).verdict === 'solvable';
    sink.push(performance.now() - t0);
    return ok;
  };
}

function stats(list: number[]): string {
  if (list.length === 0) return '0 次';
  const max = Math.max(...list);
  const sum = list.reduce((a, b) => a + b, 0);
  return list.length + ' 次,最慢 ' + max.toFixed(1) + 'ms,平均 ' + (sum / list.length).toFixed(1) + 'ms';
}

test('第 10 关:跑完 3 次捣乱,途中每次求解器调用的耗时', () => {
  const level = loadLevel10();
  const game = new GameState(level);
  const calls: number[] = [];
  const cat = new CatSystem({
    host: game,
    config: level.cat,
    rng: makeRng(2024),
    canStillWin: timedCheck(calls),
  });

  const total = game.items.length;
  let frames = 0;
  while (frames < 6000 && !cat.isGone) {
    cat.update(0.05);
    frames++;
    cat.drainEvents();
  }

  assert.equal(game.mischiefCount, 3, '三次捣乱都应该发生');
  assert.equal(countStatus(game).total, total, '物品总数不变');
  assert.equal(solveState(game).verdict, 'solvable', '捣乱后仍可解');

  console.log('  [真实路径] 物品 ' + total + ' 件,求解器调用 ' + stats(calls) + ',用时 ' + (frames * 0.05).toFixed(0) + ' 秒');
});

test('第 10 关:各条路径的单次成本(快路 / 兜底 / 裸求解)', () => {
  const level = loadLevel10();
  const game = new GameState(level);

  // ① 快路:找一次"不改变遮挡"的空位(纯几何,应该是亚毫秒级)
  const tFast = performance.now();
  const fastPlan = findMischiefPlan(game, makeRng(11), makeCatTiming(), () => {
    throw new Error('快路不应该调用求解器');
  });
  const fastCost = performance.now() - tFast;
  // 第 10 关目前很空,应该走快路;如果以后关卡改成很密集,这里只记录、不判失败
  if (fastPlan) assert.equal(fastPlan.verified, 'geometry', '这一关走的是快路,不调求解器');
  else console.log('  [快路] 本关找不到空位(关卡可能已改成很密集)');

  // ② 裸求解一次当前局面
  const bare: number[] = [];
  timedCheck(bare)(game);

  // ③ 兜底路径的单个候选:克隆 + 挪 + 求解(慢路一次尝试的真实成本)
  const targets = listTargets(game);
  assert.ok(targets.length > 0);
  const fallback: number[] = [];
  const check = timedCheck(fallback);
  const spots = [
    { x: 320, y: 320 },
    { x: 120, y: 520 },
    { x: 520, y: 120 },
  ];
  for (const s of spots) isSafeRelocation(game, targets[0], s.x, s.y, check);

  console.log('  [快路] 一次判定 ' + fastCost.toFixed(2) + 'ms(不跑求解器)');
  console.log('  [裸求解] 当前局面 ' + stats(bare));
  console.log('  [兜底单次] 克隆+挪+求解 ' + stats(fallback));

  // 兜底路径最坏的一帧 = 兜底尝试次数 × 单次成本(默认 1 次)
  const worstFallback = fallback.length > 0 ? Math.max(...fallback) * makeCatTiming().fallbackAttempts : 0;
  console.log('  [兜底最坏一帧] ' + worstFallback.toFixed(1) + 'ms(默认 fallbackAttempts=' + makeCatTiming().fallbackAttempts + ')');

  // ④ 扫一批随机落点,专门找"求解器最难判定"的那种(尤其是会死局、要搜很久才敢下结论的)
  const sweep: number[] = [];
  const sweepCheck = timedCheck(sweep);
  const rng = makeRng(99);
  let rejected = 0;
  let worstSpot = { ms: 0, x: 0, y: 0 };
  for (let k = 0; k < 30; k++) {
    const t = listTargets(game)[k % Math.max(1, listTargets(game).length)];
    const s = { x: 60 + rng() * 520, y: 60 + rng() * 520 };
    const before = sweep.length;
    const ok = isSafeRelocation(game, t, s.x, s.y, sweepCheck);
    if (!ok) rejected++;
    if (sweep.length > before && sweep[sweep.length - 1] > worstSpot.ms) {
      worstSpot = { ms: sweep[sweep.length - 1], x: s.x, y: s.y };
    }
  }
  console.log('  [随机落点扫描] 30 个落点,被拒 ' + rejected + ' 个,求解器 ' + stats(sweep));
  console.log('    最慢的一个落点 (' + worstSpot.x.toFixed(0) + ',' + worstSpot.y.toFixed(0) + ') 用了 ' + worstSpot.ms.toFixed(1) + 'ms');

  // ⑤ 方案验证(不改代码,只换节点上限):给猫咪预判设 15000 节点上限会怎样
  const limited: number[] = [];
  const limitedCheck = (h: CatHost) => {
    const t0 = performance.now();
    const ok = solveState(h as GameState, 15000).verdict === 'solvable';
    limited.push(performance.now() - t0);
    return ok;
  };
  const rng2 = makeRng(99);
  let limitedRejected = 0;
  for (let k = 0; k < 30; k++) {
    const t = listTargets(game)[k % Math.max(1, listTargets(game).length)];
    const s = { x: 60 + rng2() * 520, y: 60 + rng2() * 520 };
    if (!isSafeRelocation(game, t, s.x, s.y, limitedCheck)) limitedRejected++;
  }
  console.log('  [方案:节点上限 15000] 30 个落点,被拒 ' + limitedRejected + ' 个,求解器 ' + stats(limited));
});

test('第 10 关:生产用的 makeSafeSolvableCheck() 实际花多少', () => {
  // 界面现在接的是 A 的 makeSafeSolvableCheck():节点上限 15000,unknown 一律当不安全
  const level = loadLevel10();
  const game = new GameState(level);
  const check = makeSafeSolvableCheck();
  const calls: number[] = [];
  for (let k = 0; k < 5; k++) {
    const t0 = performance.now();
    check(game);
    calls.push(performance.now() - t0);
  }
  console.log('  [生产预判] 当前局面 ' + stats(calls) + '(A 当前的默认上限)');
});

test('节点上限换算:每节点成本 × 上限 = 最坏一帧', () => {
  // 造一关很紧的(42 件、6 类、暂存槽 1 格、只显示 3 个箱子),搜索会一直打满到上限,
  // 用不同上限的时间差算出"每节点成本",再换算 makeSafeSolvableCheck(15000) 的绝对最坏。
  const level = hardLevel();
  const game = new GameState(level);
  const bench = (limit: number) => {
    let best = Infinity;
    let nodes = 0;
    for (let k = 0; k < 2; k++) {
      const t0 = performance.now();
      const r = solveState(game, limit);
      const ms = performance.now() - t0;
      if (ms < best) best = ms;
      nodes = r.nodes;
    }
    return { ms: best, nodes };
  };
  const low = bench(400);
  const high = bench(2000);
  const perNode = (high.ms - low.ms) / Math.max(1, high.nodes - low.nodes);
  console.log(
    '  [节点成本] 400 节点 ' + low.ms.toFixed(0) + 'ms、2000 节点 ' + high.ms.toFixed(0) + 'ms' +
      ' → 每节点约 ' + (perNode * 1000).toFixed(0) + 'µs',
  );
  // 生产上限是 A 的 makeSafeSolvableCheck 默认值(M 定为 500);1500 只作对照
  console.log('  [换算] 上限 500 最坏约 ' + (perNode * 500).toFixed(0) + 'ms;上限 1500 最坏约 ' + (perNode * 1500).toFixed(0) + 'ms');
});

test('预判上限下的 unknown 比例,以及兜底路径到底会不会被用到', () => {
  // M 关心两件事:① 上限压小以后有多少次会"搜不完"(unknown → 猫放弃这次捣乱);
  // ② 真实对局里兜底路径(要跑求解器的那条)到底走不走得到。
  // 与 A 的默认值保持一致(现在 750)。A 再改默认值时,下面"防漂移"用例会报错提醒同步。
  const LIMIT = 750;
  const check = makeSafeSolvableCheck(LIMIT);
  for (const file of ['level_08.json', 'level_09.json', 'level_10.json']) {
    const level = loadLevelFile(file);
    const game = new GameState(level);
    const targets = listTargets(game);
    const rng = makeRng(2024);
    const counts: { [k: string]: number } = {};
    const times: number[] = [];
    for (let k = 0; k < 100; k++) {
      const i = targets[Math.floor(rng() * targets.length)];
      const trial = game.clone();
      if (!trial.relocateItem(i, 60 + rng() * 400, 60 + rng() * 400)) continue;
      const t0 = performance.now();
      check(trial);
      times.push(performance.now() - t0);
      const verdict = solveState(trial, LIMIT).verdict; // 同一状态、同一上限,只为分类
      counts[verdict] = (counts[verdict] || 0) + 1;
    }
    const total = times.length;
    const sorted = times.slice().sort((a, b) => a - b);
    const unknown = counts['unknown'] || 0;
    // 真实判定:100 次里走快路/慢路/放弃各多少次
    const rng2 = makeRng(31);
    let geo = 0;
    let solver = 0;
    let none = 0;
    for (let k = 0; k < 100; k++) {
      const plan = findMischiefPlan(game, rng2, makeCatTiming(), check);
      if (!plan) none++;
      else if (plan.verified === 'geometry') geo++;
      else solver++;
    }
    console.log(
      '  ' + file + '(物品 ' + game.items.length + '):trial unknown ' + unknown + '/' + total +
        '(' + ((unknown / Math.max(1, total)) * 100).toFixed(1) + '%),' +
        ' 中位 ' + sorted[Math.floor(sorted.length / 2)].toFixed(1) + 'ms;' +
        '判定 100 次:快路 ' + geo + '、慢路 ' + solver + '、放弃 ' + none,
    );
  }
});

test('防漂移:makeSafeSolvableCheck 的默认上限仍是本文件假定的 750', () => {
  // 本文件有几个用例用固定数字(750)去解释生产行为;如果 A 改了默认值,这里会报错,
  // 提醒把数字同步过去 —— 免得像上次那样,测试量的是 500、线上跑的是别的值。
  const game = new GameState(hardLevel());
  const rng = makeRng(5);
  const withDefault = makeSafeSolvableCheck();
  const with750 = makeSafeSolvableCheck(750);
  let diff = 0;
  for (let k = 0; k < 20; k++) {
    const trial = game.clone();
    if (!trial.relocateItem(Math.floor(rng() * game.items.length), 60 + rng() * 500, 60 + rng() * 500)) continue;
    if (withDefault(trial) !== with750(trial)) diff++;
  }
  assert.equal(diff, 0, '默认上限已经不是 750 了,请把本文件里的 750 改成 A 的新默认值');
});

/** 读某个关卡 JSON,并把猫打开(判定间隔固定 20 秒) */
function loadLevelFile(file: string): LevelData {
  const raw = JSON.parse(readFileSync(join(LEVEL_DIR, file), 'utf8')) as LevelData;
  return { ...raw, cat: { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 } };
}

/** 造一关搜索空间很大的困难关卡:42 件、6 类、暂存槽 1 格、只显示 3 个箱子 */
function hardLevel(): LevelData {
  const r = makeRng(100);
  const cats = ['toy', 'stationery', 'tableware', 'book', 'tool', 'cloth'];
  const bins = cats.map((c) => ({ category: c, capacity: 7 }));
  const items = [];
  let n = 0;
  for (const c of cats) {
    for (let k = 0; k < 7; k++) {
      items.push({
        id: 'i' + n,
        type: c,
        category: c,
        x: 60 + r() * 520,
        y: 60 + r() * 520,
        layer: Math.floor(r() * 3),
      });
      n++;
    }
  }
  return {
    id: 999,
    name: 'hard',
    theme: 'livingroom',
    slotCapacity: 1,
    visibleBins: 3,
    bins,
    items,
    cat: { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 },
    stars: { two: { maxMischief: 2, maxPeakSlots: 4 }, three: { maxMischief: 0, maxPeakSlots: 2 } },
  };
}

/**
 * 第 11~13 关(48 / 54 / 60 件)在**生产接线**下的最慢一帧:只打印,不做时间断言。
 * 这里用 C 在 GameView 里传的同一个 makeSafeSolvableCheck(),大暴走也走默认预算 ——
 * 测的就是玩家实际会碰到的那条路径。数据同时记在 docs/status/B.md。
 */
test('第 11~13 关:生产接线下最慢一帧(只打印,数据见 docs/status/B.md)', () => {
  for (const file of ['level_11.json', 'level_12.json', 'level_13.json']) {
    const level = loadLevelFile(file);
    const game = new GameState(level);
    const cat = new CatSystem({ host: game, config: level.cat, rng: makeRng(5), canStillWin: makeSafeSolvableCheck() });
    let worst = 0;
    let over16 = 0;
    for (let i = 0; i < 12000; i++) {
      const t0 = performance.now();
      cat.update(0.016); // 60 FPS,一共 192 秒(足够走完捣乱 + 打架大暴走)
      const dt = performance.now() - t0;
      if (dt > worst) worst = dt;
      if (dt > 16) over16++;
      cat.drainEvents();
    }
    console.log('  ' + file + ':' + game.items.length + ' 件,192 秒内最慢一帧 ' + worst.toFixed(1) + 'ms,超过 16ms 的帧 ' + over16 + ' 个');
    assert.ok(worst < 5000, '最慢一帧至少不能卡死(粗闸,耗时受机器和 GC 影响)');
  }
});
