// 玩家操作反馈 nudge():只产生事件,不干扰捣乱状态机,并且有节流。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CatEvent } from '../../assets/scripts/logic/cat/CatTypes';
import { makeCatRig, run, simpleLevel } from './catHelpers';

function nudges(events: CatEvent[]): CatEvent[] {
  return events.filter((e) => e.type === 'nudge');
}

test('happy / curious 都能收到事件', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 51 });
  assert.equal(cat.nudge('happy'), true);
  let got = nudges(cat.drainEvents());
  assert.equal(got.length, 1);
  assert.equal((got[0] as { kind: string }).kind, 'happy');

  cat.update(2); // 过掉节流
  assert.equal(cat.nudge('curious'), true);
  got = nudges(cat.drainEvents());
  assert.equal(got.length, 1);
  assert.equal((got[0] as { kind: string }).kind, 'curious');
});

test('不改变任何游戏状态,也不动判定倒计时', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 52 });
  cat.update(5);
  const timer = cat.checkTimer;
  const before = JSON.stringify(game.itemStatus);
  assert.equal(cat.nudge('happy'), true);
  assert.equal(cat.state, 'IDLE');
  assert.equal(cat.checkTimer, timer, '倒计时不受影响');
  assert.equal(JSON.stringify(game.itemStatus), before, '物品去向不受影响');
  assert.equal(game.mischiefCount, 0);

  // 到点照样按原计划判定,提前/延后都不行
  cat.update(15.05);
  assert.equal(cat.state, 'WALK', '判定时间线完全没变');
});

test('猫正在捣乱(WALK / 抬爪 / 扒拉 / 逃跑)时不响应', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 53 });
  cat.update(20.05);
  assert.equal(cat.state, 'WALK');
  assert.equal(cat.nudge('happy'), false);

  cat.update(0.9);
  assert.equal(cat.state, 'PREPARE_MISCHIEF');
  assert.equal(cat.nudge('curious'), false, '抬爪预警期间不被打断');

  cat.update(1.6);
  assert.equal(cat.state, 'MISCHIEF');
  assert.equal(cat.nudge('happy'), false);
  assert.equal(cat.drainEvents().filter((e) => e.type === 'nudge').length, 0);
});

test('本关机会用完之后不再响应', () => {
  const level = simpleLevel();
  level.cat.maxMischief = 0; // 一开局就没有机会
  level.cat.catfightEnabled = false; // 不打这一架,猫才会真的离场
  const { cat } = makeCatRig(level, { seed: 54 });
  assert.equal(cat.isGone, true);
  assert.equal(cat.nudge('happy'), false);
  assert.equal(cat.nudge('curious'), false);
});

test('关卡没开猫时也不响应', () => {
  const level = simpleLevel();
  level.cat.enabled = false;
  const { cat } = makeCatRig(level, { seed: 55 });
  assert.equal(cat.nudge('happy'), false);
});

test('游戏结束后不响应', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 56 });
  for (let i = 0; i < game.items.length; i++) game.tapItem(i);
  assert.equal(game.status, 'won');
  assert.equal(cat.nudge('happy'), false);
});

test('节流:1.5 秒内只响应一次,而且用的是游戏内时间', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 57 });
  assert.equal(cat.nudge('happy'), true, '第一次响应');
  assert.equal(cat.nudge('happy'), false, '同一时刻第二次不响应');

  cat.update(1.4);
  assert.equal(cat.nudge('curious'), false, '1.4 秒还不够');
  cat.update(0.2);
  assert.equal(cat.nudge('curious'), true, '过了 1.5 秒才响应');

  // 不调用 update 就没有游戏内时间流逝 → 永远不响应第二次
  assert.equal(cat.nudge('happy'), false);
  assert.equal(cat.nudge('happy'), false);
  assert.equal(nudges(cat.drainEvents()).length, 2, '一共只产生 2 个事件');
});

test('连点 20 次也只得到一个事件', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 58 });
  let accepted = 0;
  for (let k = 0; k < 20; k++) if (cat.nudge('happy')) accepted++;
  assert.equal(accepted, 1);
  assert.equal(nudges(cat.drainEvents()).length, 1);
});

test('按钮事件不影响后面的捣乱,该来的还是会来', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 59 });
  cat.nudge('happy');
  cat.update(2);
  cat.nudge('curious');
  const events = run(cat, 25);
  assert.equal(game.mischiefCount, 1, '捣乱照常发生');
  assert.equal(events.filter((e) => e.type === 'state' && e.state === 'PREPARE_MISCHIEF').length, 1);
});
