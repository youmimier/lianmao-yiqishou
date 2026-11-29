// 猫咪时长参数从关卡 JSON 读取:写在 level.cat 里就生效,没写用默认,写错了不崩。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameState } from '../../assets/scripts/logic/GameState';
import { CatSystem } from '../../assets/scripts/logic/cat/CatSystem';
import { DEFAULT_CAT_TIMING, makeCatTiming, timingFromConfig } from '../../assets/scripts/logic/cat/CatTypes';
import type { CatTimingFields } from '../../assets/scripts/logic/cat/CatTypes';
import type { CatConfig, LevelData } from '../../assets/scripts/logic/Types';
import { makeRng } from '../helpers';
import { makeCatRig, simpleLevel, solverCheck } from './catHelpers';

const LEVEL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'resources', 'data', 'levels');

/** 往关卡 cat 里塞可选的时长字段(这些字段还没写进 Types.ts 的 CatConfig) */
function setCatTiming(level: LevelData, fields: CatTimingFields): void {
  Object.assign(level.cat as CatConfig & CatTimingFields, fields);
}

test('关卡 JSON 里写了时长,状态机就按它走', () => {
  const level = simpleLevel();
  // 判定间隔固定 20 秒;走动 0.3、抬爪 0.2、扒拉 0.1、逃跑 0.1
  setCatTiming(level, { walkSeconds: 0.3, prepareSeconds: 0.2, mischiefSeconds: 0.1, runAwaySeconds: 0.1 });
  const { cat, game } = makeCatRig(level, { seed: 3 });

  assert.equal(cat.timing.walkSeconds, 0.3);
  assert.equal(cat.timing.prepareSeconds, 0.2);

  cat.update(20.05);
  assert.equal(cat.state, 'WALK');
  cat.update(0.3); // 20.35 → 走动结束,进入抬爪
  assert.equal(cat.state, 'PREPARE_MISCHIEF');
  cat.update(0.2); // 20.55 → 扒拉
  assert.equal(cat.state, 'MISCHIEF');
  assert.equal(game.mischiefCount, 1);
  cat.update(0.1);
  assert.equal(cat.state, 'RUN_AWAY');
  cat.update(0.1);
  assert.equal(cat.state, 'IDLE');
});

test('没写的字段用默认值', () => {
  const level = simpleLevel();
  setCatTiming(level, { prepareSeconds: 0.4 }); // 只写一个
  const { cat } = makeCatRig(level, { seed: 4 });
  assert.equal(cat.timing.prepareSeconds, 0.4);
  assert.equal(cat.timing.walkSeconds, DEFAULT_CAT_TIMING.walkSeconds);
  assert.equal(cat.timing.mischiefSeconds, DEFAULT_CAT_TIMING.mischiefSeconds);
  assert.equal(cat.timing.runAwaySeconds, DEFAULT_CAT_TIMING.runAwaySeconds);
});

test('写错了(负数 / 字符串 / NaN)不崩,回落默认值', () => {
  const bad = {
    walkSeconds: -1,
    prepareSeconds: '1.6' as unknown as number,
    mischiefSeconds: Number.NaN,
    runAwaySeconds: undefined,
    planAttempts: 0,
    fallbackAttempts: -3,
    minMoveDistance: Number.POSITIVE_INFINITY,
  } as CatTimingFields;
  const picked = timingFromConfig(bad);
  assert.deepEqual(picked, {}, '全部非法值都应该被忽略');
  assert.equal(makeCatTiming(picked).prepareSeconds, DEFAULT_CAT_TIMING.prepareSeconds);

  // 真的塞进 CatSystem 也不能崩
  const level = simpleLevel();
  Object.assign(level.cat as CatConfig & CatTimingFields, bad);
  const { cat } = makeCatRig(level, { seed: 5 });
  assert.equal(cat.timing.prepareSeconds, DEFAULT_CAT_TIMING.prepareSeconds);
  assert.equal(cat.timing.planAttempts, DEFAULT_CAT_TIMING.planAttempts);
});

test('整数参数会取整,并且守住下限', () => {
  const picked = timingFromConfig({ planAttempts: 7.9, fallbackAttempts: 0.4, minMoveDistance: 30 });
  assert.equal(picked.planAttempts, 7);
  assert.equal(picked.fallbackAttempts, 0);
  assert.equal(picked.minMoveDistance, 30);
});

test('构造时显式传的 timing 优先于关卡 JSON', () => {
  const level = simpleLevel();
  setCatTiming(level, { walkSeconds: 0.3, prepareSeconds: 0.2 });
  const game = new GameState(level);
  const cat = new CatSystem({
    host: game,
    config: level.cat,
    rng: makeRng(6),
    canStillWin: solverCheck,
    timing: { prepareSeconds: 2.5 },
  });
  assert.equal(cat.timing.prepareSeconds, 2.5, '显式传的优先');
  assert.equal(cat.timing.walkSeconds, 0.3, '没被覆盖的仍然读关卡 JSON');
});

test('真实关卡 JSON(第 8~10 关没写时长)仍然是默认节奏', () => {
  for (const file of ['level_08.json', 'level_09.json', 'level_10.json']) {
    const raw = JSON.parse(readFileSync(join(LEVEL_DIR, file), 'utf8')) as LevelData;
    const game = new GameState(raw);
    const cat = new CatSystem({ host: game, config: raw.cat, rng: makeRng(1), canStillWin: solverCheck });
    assert.deepEqual(cat.timing, DEFAULT_CAT_TIMING, file + ' 应该用默认节奏');
  }
});
