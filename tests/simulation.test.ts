import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameState } from '../assets/scripts/logic/GameState';
import { solveLevel, solveState, makeSafeSolvableCheck } from '../assets/scripts/logic/Solver';
import { CatSystem } from '../assets/scripts/logic/cat/CatSystem';
import { listTargets } from '../assets/scripts/logic/cat/CatSafety';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../assets/scripts/logic/Types';
import { makeLevel, makeItem, makeRng } from './helpers';
import type { ItemSpec, BinSpec, LevelData } from '../assets/scripts/logic/Types';

/** 读全部真实关卡(和 tools/check-levels.ts 用的是同一批文件) */
function loadAllLevels(): LevelData[] {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'data', 'levels');
  return readdirSync(dir)
    .filter((f) => /^level_\d+\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as LevelData);
}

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

// ===== 猫咪预判专用的安全求解入口 makeSafeSolvableCheck =====

test('安全预判:真实关卡上绝不放行无解局面(默认 750 节点)', () => {
  const levels = loadAllLevels();
  const safe = makeSafeSolvableCheck();
  const generous = makeSafeSolvableCheck(900000);
  const skipped: number[] = [];
  let worst = 0;
  for (const level of levels) {
    const t0 = Date.now();
    const allowed = safe(new GameState(level));
    worst = Math.max(worst, Date.now() - t0);
    if (!allowed) {
      // 搜索超限 → 当成不安全,猫放弃这次捣乱。这是允许的,不算错。
      skipped.push(level.id);
      continue;
    }
    // 放行了就必须真的可解:绝不能因为省时间把死局放过
    assert.equal(generous(new GameState(level)), true, '第 ' + level.id + ' 关被放行,但大上限判定不是可解');
  }
  console.log('  750 上限:放行 ' + (levels.length - skipped.length) + '/' + levels.length + ' 关,跳过(unknown)第 ' + skipped.join('、') + ' 关;最慢一次 ' + worst + 'ms');
});

test('安全预判:确定无解的关卡两边都判 false', () => {
  // 分类 d 根本没有箱子,槽满之后必死
  const bins = [
    { category: 'a', capacity: 1 },
    { category: 'b', capacity: 1 },
    { category: 'c', capacity: 1 },
  ];
  const items = [makeItem('d1', 'd', 0), makeItem('d2', 'd', 1), makeItem('a', 'a', 2), makeItem('b', 'b', 3), makeItem('c', 'c', 4)];
  const level = makeLevel({ items, bins, slotCapacity: 1 });
  assert.equal(solveLevel(level).verdict, 'unsolvable');
  assert.equal(makeSafeSolvableCheck()(new GameState(level)), false);
  assert.equal(makeSafeSolvableCheck(900000)(new GameState(level)), false);
});

test('安全预判:搜索超限(unknown)一律当作不安全', () => {
  const level = loadAllLevels()[0];
  // 节点上限给 0,求解器必然立刻放弃 → verdict 是 unknown
  assert.equal(solveState(new GameState(level), 0).verdict, 'unknown');
  assert.equal(makeSafeSolvableCheck(0)(new GameState(level)), false, 'unknown 不能当成安全');
  // 换成正常的默认上限,同一局面就放行了
  assert.equal(makeSafeSolvableCheck()(new GameState(level)), true);
});

/**
 * 真实候选落点的取样方式:复刻 CatSafety.sampleSpot ——
 * 在房间里均匀取一个落点,整件物品不出界,且离原位不小于最小移动距离(默认 120)。
 * 猫咪"慢路"预判拿到的就是这种"随机挪一件物品"的局面。
 */
function sampleSpotLikeCat(spec: ItemSpec, rng: () => number): { x: number; y: number } {
  const hw = itemW(spec) / 2;
  const hh = itemH(spec) / 2;
  return { x: hw + rng() * (ROOM_WIDTH - hw * 2), y: hh + rng() * (ROOM_HEIGHT - hh * 2) };
}

/**
 * 造一批"真实候选落点"局面:从第 8 关到 maxId 关随机走到中途,再按猫的方式随机挪一件物品。
 * 默认只取第 8~10 关 —— 750 节点这个上限就是按这三关的实测定的(见 docs/status/A.md),
 * 第 11 关起物品更多,750 节点的 unknown 比例会明显升高,单独统计、不混进这条门槛。
 */
function realCandidateStates(seed: number, maxId = 10): GameState[] {
  const rng = makeRng(seed);
  const states: GameState[] = [];
  for (const level of loadAllLevels().filter((l) => l.id >= 8 && l.id <= maxId)) {
    for (let round = 0; round < 15; round++) {
      const g = new GameState(level);
      const steps = Math.floor(rng() * 12);
      for (let s = 0; s < steps && g.status === 'playing'; s++) {
        const moves = g.listMoves();
        if (moves.length === 0) break;
        g.apply(moves[Math.floor(rng() * moves.length)]);
      }
      if (g.status !== 'playing') continue;
      const targets = listTargets(g);
      if (targets.length === 0) continue;
      for (let k = 0; k < 3 && k < targets.length; k++) {
        const i = targets[Math.floor(rng() * targets.length)];
        for (let s = 0; s < 2; s++) {
          const spot = sampleSpotLikeCat(g.items[i], rng);
          const trial = g.clone();
          if (!trial.relocateItem(i, spot.x, spot.y)) continue;
          states.push(trial);
        }
      }
    }
  }
  return states;
}

test('安全预判:真实候选落点上 unknown ≤ 5%(性能数据见 docs/status/A.md,这里只防死循环)', () => {
  const states = realCandidateStates(998877, 10);
  assert.ok(states.length >= 150, '候选局面样本太少:' + states.length);
  const safe = makeSafeSolvableCheck();
  let unknown = 0;
  const times: number[] = [];
  for (const state of states) {
    const t0 = Date.now();
    const verdict = solveState(state.clone(), 750).verdict;
    times.push(Date.now() - t0);
    if (verdict === 'unknown') unknown++;
    // 安全入口的返回值必须严格等于"确定为可解"
    assert.equal(safe(state.clone()), verdict === 'solvable', '安全入口和求解器结论不一致');
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  const worst = times[times.length - 1];
  const rate = unknown / states.length;
  console.log(
    '  候选落点 ' + states.length + ' 个:unknown ' + unknown + ' 个(' + Math.round(rate * 100) +
    '%),95% 分位 ' + p95 + 'ms,最坏 ' + worst + 'ms,平均 ' + (times.reduce((a, b) => a + b, 0) / times.length).toFixed(1) + 'ms',
  );
  // 这里只卡"确定性"的那一条:unknown 比例 ≤ 5%。
  // unknown 只跟节点上限和局面有关,不受机器快慢影响,所以可以放心卡死。
  assert.ok(rate <= 0.05, 'unknown 比例 ' + Math.round(rate * 100) + '% 超过 5%');

  // 耗时只打印、不断言:同一份代码在空闲机器上最坏 81ms,在 4 个窗口同时干活时能跳到 280ms+,
  // 拿墙钟时间卡阈值只会随机飘红。实测记录写在 docs/status/A.md,要评估性能请看那份记录。
  // 下面这条 5000ms 只是"防死循环"的粗闸:真跑到这个数量级说明上限被改大或求解器卡住了。
  assert.ok(worst < 5000, '单次预判耗时 ' + worst + 'ms(上限 750 节点),疑似死循环或节点上限被改大');

  // 第 11~13 关只统计、不卡门槛:关更大,750 节点判不动的比例会上去,
  // 这件事要单独拿数据给主控定(上限要不要跟着关卡大小走),不在测试里擅自放宽或加严。
  const big = realCandidateStates(998877, 13).filter((st) => st.level.id >= 11);
  if (big.length > 0) {
    let bigUnknown = 0;
    for (const state of big) if (solveState(state.clone(), 750).verdict === 'unknown') bigUnknown++;
    console.log(
      '  第 11~13 关候选落点 ' + big.length + ' 个:750 节点下 unknown ' + bigUnknown + ' 个(' +
      Math.round((bigUnknown / big.length) * 100) + '%),仅供参考,不设门槛',
    );
  }
});

test('安全预判:真实候选落点上,750 与 90 万节点的"确定结论"必须一致', () => {
  const states = realCandidateStates(246810, 10);
  let checked = 0;
  for (const state of states) {
    const fast = solveState(state.clone(), 750).verdict;
    const slow = solveState(state.clone(), 900000).verdict;
    if (fast === 'unknown' || slow === 'unknown') continue;
    checked++;
    assert.equal(fast, slow, '750 和 90 万给出的确定结论不一致');
  }
  assert.ok(checked > 50, '能对比的样本太少:' + checked);
  console.log('  可对比样本 ' + checked + ' 个:750 与 90 万结论全部一致');
});

test('安全预判:不是 GameState 的对象一律判不安全', () => {
  // 测试替身/适配对象不能直接丢进求解器
  assert.equal(makeSafeSolvableCheck()(null as never), false);
  assert.equal(makeSafeSolvableCheck()({} as never), false);
});

test('安全预判:能直接当 CatSystem 的 canStillWin 用(一行接入、不需断言)', () => {
  const level = loadAllLevels().find((l) => l.id === 10)!;
  const g = new GameState(level);
  const cat = new CatSystem({
    host: g,
    config: level.cat,
    rng: makeRng(20261127),
    canStillWin: makeSafeSolvableCheck(), // ← 直接传,不用 as
  });
  let mischief = 0;
  for (let sec = 0; sec < 200 && !cat.isGone; sec++) {
    cat.update(1);
    for (const e of cat.drainEvents()) if (e.type === 'mischief') mischief++;
  }
  assert.ok(mischief <= level.cat.maxMischief, '捣乱次数不能超过关卡上限');
  assert.equal(g.mischiefCount, mischief, '捣乱次数应该记在 GameState 上');
  assert.equal(solveState(g).verdict, 'solvable', '猫折腾完以后局面仍然可解');
  console.log('  第 10 关模拟 200 秒:捣乱 ' + mischief + ' 次,局面仍可解');
});
