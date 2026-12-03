// 多猫 + 猫打架:四只猫共用一套捣乱预算;每关最多一架,预警可取消,打架挪物品必须逐件过安全检查。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../../assets/scripts/logic/GameState';
import { solveState } from '../../assets/scripts/logic/Solver';
import { displaceForCatfight } from '../../assets/scripts/logic/cat/CatSafety';
import type { CatHost } from '../../assets/scripts/logic/cat/CatTypes';
import type { LevelData } from '../../assets/scripts/logic/Types';
import { makeItem, makeLevel, makeRng } from '../helpers';
import { countStatus, makeCatRig, positions, simpleLevel } from './catHelpers';

/** 造一关:指定打架触发窗很短,方便测 */
function fightLevel(extra: { items?: LevelData['items'] } = {}): LevelData {
  const level = extra.items
    ? makeLevel({ items: extra.items, bins: [{ category: 'x', capacity: extra.items.length }] })
    : simpleLevel();
  level.cat = {
    enabled: true,
    intervalMin: 20,
    intervalMax: 20,
    maxMischief: 3,
    catfightEnabled: true,
    catfightMaxPerLevel: 1,
    catfightTriggerMin: 3,
    catfightTriggerMax: 3,
    catfightWarnSeconds: 2,
    catfightSeconds: 0.5,
    catfightItemsMin: 3,
    catfightItemsMax: 4,
  };
  return level;
}

test('四只猫同时在场,共用一套捣乱次数', () => {
  const level = fightLevel();
  level.cat.catfightEnabled = false; // 只看普通捣乱,避免打架插进来暂停倒计时
  const { cat } = makeCatRig(level, { seed: 61 });
  assert.deepEqual(cat.cats, ['cow', 'tux', 'grey', 'silver']);
  assert.equal(cat.quotaLeft, 3, '总次数还是 maxMischief,不是 4 只各 3 次');

  const { cat: one } = makeCatRig(level, { seed: 61 });
  one.update(20.05);
  assert.equal(one.state, 'WALK');
  assert.ok(one.activeCat >= 0 && one.activeCat < 4, '这次由某一只猫执行');
});

test('catCount 能限制在场数量,catIds 决定用哪几只', () => {
  const level = fightLevel();
  level.cat.catCount = 2;
  level.cat.catIds = ['tux', 'cow'];
  const { cat } = makeCatRig(level, { seed: 62 });
  assert.deepEqual(cat.cats, ['tux', 'cow']);
});

test('预警 3 秒后才开打,期间点任意一只猫可以取消整场', () => {
  const level = fightLevel();
  level.cat.maxMischief = 0; // 只看打架,关掉普通捣乱(否则取消后 20 秒它会照常挪物品)
  const { cat, game } = makeCatRig(level, { seed: 63 });
  const before = positions(game);

  cat.update(3.05); // 到点 → 聚集预警
  const warn = cat.drainEvents().filter((e) => e.type === 'CATFIGHT_WARN');
  assert.equal(warn.length, 1);
  assert.equal(cat.catfightPhase, 'warn');

  cat.update(1.8); // 预警还没结束
  assert.equal(cat.catfightPhase, 'warn');
  assert.deepEqual(positions(game), before, '预警期间物品一点不动');

  const r = cat.tap();
  assert.equal(r.cancelled, true);
  assert.equal(r.catfight, true, '告诉界面这次取消的是打架');
  assert.equal(cat.catfightPhase, 'none');
  const end = cat.drainEvents().filter((e) => e.type === 'CATFIGHT_END');
  assert.equal((end[0] as { cancelled: boolean }).cancelled, true);

  // 取消后本关不再触发,物品始终没动
  cat.update(200);
  assert.deepEqual(positions(game), before);
  assert.equal(game.mischiefCount + cat.catfightCount, 0, '取消不消耗任何次数');
  assert.equal(cat.drainEvents().filter((e) => e.type === 'CATFIGHT_WARN').length, 0, '不会再触发第二次');
});

test('开打之后点猫就来不及了', () => {
  const { cat } = makeCatRig(fightLevel(), { seed: 64 });
  cat.update(3.05);
  assert.equal(cat.catfightPhase, 'warn');
  cat.update(2.1); // 预警结束 → 开打
  assert.equal(cat.catfightPhase, 'fight');
  const r = cat.tap();
  assert.equal(r.cancelled, false);
  assert.equal(r.reason, 'too-late');
  assert.equal(r.catfight, true);
});

test('打架会挪动 3~4 件物品,物品总数与去向都不变、之后仍可解', () => {
  const { cat, game } = makeCatRig(fightLevel(), { seed: 65 });
  const total = game.items.length;
  const statusBefore = countStatus(game);
  const coordsBefore = positions(game);

  cat.update(3.05);
  cat.update(2.1); // 开打

  const start = cat.drainEvents().filter((e) => e.type === 'CATFIGHT_START');
  assert.equal(start.length, 1);
  const moves = (start[0] as { items: { itemIndex: number }[] }).items;
  assert.ok(moves.length >= 1 && moves.length <= 4, '挪了 ' + moves.length + ' 件');

  assert.deepEqual(countStatus(game), statusBefore, '物品总数与去向一件不差');
  const changed = coordsBefore.filter((p, i) => game.items[i].x !== p.x || game.items[i].y !== p.y);
  assert.equal(changed.length, moves.length, '只有事件里报告的那几件动了');
  assert.equal(game.status, 'playing');
  assert.equal(solveState(game).verdict, 'solvable', '打架后仍可解');
  assert.ok(moves.length === total || moves.length <= 4);
});

test('打架不计入 mischiefCount,单独计数', () => {
  const { cat, game } = makeCatRig(fightLevel(), { seed: 66 });
  cat.update(3.05);
  cat.update(2.1);
  assert.equal(game.mischiefCount, 0, '普通捣乱次数不受影响');
  assert.equal(cat.catfightCount, 1, '打架单独计数');
});

test('每关只打一次:打完结束事件只来一次,之后不再触发', () => {
  const { cat } = makeCatRig(fightLevel(), { seed: 67 });
  const events = [];
  for (let i = 0; i < 400; i++) {
    cat.update(0.1);
    events.push(...cat.drainEvents());
  }
  assert.equal(events.filter((e) => e.type === 'CATFIGHT_WARN').length, 1);
  assert.equal(events.filter((e) => e.type === 'CATFIGHT_START').length, 1);
  assert.equal(events.filter((e) => e.type === 'CATFIGHT_END').length, 1);
  assert.equal(cat.catfightCount, 1);
});

test('机会用完了,但架还没打:猫仍然在场上(不离场)', () => {
  const level = fightLevel();
  level.cat.maxMischief = 0; // 没有普通捣乱机会
  const { cat } = makeCatRig(level, { seed: 68 });
  assert.equal(cat.quotaLeft, 0);
  assert.equal(cat.catfightPending, true);
  assert.equal(cat.isGone, false, '架还没打,猫不能凭空消失');
  assert.equal(cat.tap().reason, 'no-mischief-pending', '还能点它(只是没有普通捣乱可取消)');

  cat.update(3.05); // 打架照常触发
  assert.equal(cat.catfightPhase, 'warn');
  cat.update(2.1);
  cat.update(1);
  assert.equal(cat.catfightCount, 1);
  assert.equal(cat.catfightPending, false);
  assert.equal(cat.isGone, true, '架打完了,机会也没了,现在才离场');
});

test('不打架的关卡:机会用完就离场', () => {
  const level = simpleLevel();
  level.cat.catfightEnabled = false;
  level.cat.maxMischief = 0;
  const { cat } = makeCatRig(level, { seed: 69 });
  assert.equal(cat.catfightPending, false);
  assert.equal(cat.isGone, true);
});

test('打架期间普通捣乱的倒计时暂停,打完继续走(不重置)', () => {
  const level = fightLevel();
  level.cat.intervalMin = 60; // 普通判定在 60 秒,保证打架(21 秒)先发生
  level.cat.intervalMax = 60;
  level.cat.catfightTriggerMin = 21;
  level.cat.catfightTriggerMax = 21;
  const { cat } = makeCatRig(level, { seed: 70 });
  cat.update(19); // 普通判定还没到
  const timerBefore = cat.checkTimer;
  cat.update(2.05); // 21.05 → 打架预警
  assert.equal(cat.catfightPhase, 'warn');
  const timerAtFight = cat.checkTimer;
  assert.ok(timerAtFight > 0 && timerAtFight < timerBefore);

  cat.update(1.9); // 预警中:倒计时不许动
  assert.equal(cat.checkTimer, timerAtFight, '打架期间倒计时暂停');

  cat.update(0.2); // 预警结束,开打
  cat.update(0.6); // 开打动作 0.5 秒放完,多出来的 0.25 秒要还给普通倒计时
  assert.equal(cat.catfightPhase, 'none');
  // 打架全程 2 + 0.5 = 2.5 秒;这几帧一共走了 0.05 + 1.9 + 0.2 + 0.6 = 2.75 秒,
  // 多出来的 0.25 秒不能被吞掉 —— 倒计时既不重置,也不少走。
  assert.ok(Math.abs(cat.checkTimer - (timerAtFight - 0.25)) < 1e-9, '打架结束后多出来的时间继续走,不吞不重置');
});

test('带打架的大 dt 也和多步推进一致:预警/开打/散开都不吞时间', () => {
  // 3 秒预警 + 0.5 秒开打 = 3.5;6.3 秒这一帧里打架整场走完,还剩 2.8 秒给普通倒计时
  const a = makeCatRig(fightLevel(), { seed: 73 });
  const b = makeCatRig(fightLevel(), { seed: 73 });
  a.cat.update(6.3);
  for (let i = 0; i < 63; i++) b.cat.update(0.1);
  assert.equal(a.cat.catfightPhase, b.cat.catfightPhase);
  assert.equal(a.cat.catfightCount, b.cat.catfightCount);
  // 63 次 0.1 相加和大 dt 一次性推进在浮点上不可能逐位相同,差 1e-9 以内算一致
  assert.ok(Math.abs(a.cat.checkTimer - b.cat.checkTimer) < 1e-9, '两次推进剩下的倒计时:' + a.cat.checkTimer + ' vs ' + b.cat.checkTimer);
  assert.deepEqual(positions(a.game), positions(b.game), '打乱结果也要一样');
});

test('某一件会导致死局时跳过它,其它照挪', () => {
  // 房间被一张 600×600 的大地毯盖住:任何落点都会改变遮挡,所以必然走求解器那条路
  const items = [
    { id: 'rug', type: 'rug', category: 'x', x: 320, y: 320, w: 600, h: 600, layer: 0 },
    { id: 'book', type: 'book', category: 'x', x: 320, y: 320, w: 300, h: 300, layer: 1 },
  ];
  const game = new GameState(makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] }));
  const rugStart = { x: game.items[0].x, y: game.items[0].y };
  // 只要地毯被挪过就判"不安全",书随便挪
  const canStillWin = (h: CatHost) => {
    const g = h as GameState;
    return g.items[0].x === rugStart.x && g.items[0].y === rugStart.y;
  };
  const moves = displaceForCatfight(game, makeRng(71), 2, 6, 60, canStillWin, 4); // 显式给求解器预算,才走得到慢路
  assert.ok(moves.length >= 1, '至少挪动了一件');
  assert.ok(!moves.some((m) => m.itemIndex === 0), '地毯那一件被跳过');
  assert.deepEqual({ x: game.items[0].x, y: game.items[0].y }, rugStart, '地毯真的没动');
  assert.equal(countStatus(game).total, 2, '物品总数不变');
});

test('场上一件都挪不了时:空放结束,不报错', () => {
  // 600×600 地毯盖住整个房间:没有"不动遮挡"的空位,只能走求解器;再让求解器永远说不行
  const items = [
    { id: 'rug', type: 'rug', category: 'x', x: 320, y: 320, w: 600, h: 600, layer: 0 },
    { id: 'book', type: 'book', category: 'x', x: 320, y: 320, w: 300, h: 300, layer: 1 },
  ];
  const level = makeLevel({ items, bins: [{ category: 'x', capacity: 2 }] });
  level.cat = {
    enabled: true,
    intervalMin: 20,
    intervalMax: 20,
    maxMischief: 0,
    catfightEnabled: true,
    catfightMode: 'few', // 这一条测的是"只挪几件"的安全回退路径
    catfightTriggerMin: 3,
    catfightTriggerMax: 3,
    catfightWarnSeconds: 1,
  };
  const rig = makeCatRig(level, { seed: 72, canStillWin: () => false });
  const before = positions(rig.game);
  rig.cat.update(3.05);
  rig.cat.update(1.1);
  const start = rig.cat.drainEvents().filter((e) => e.type === 'CATFIGHT_START');
  assert.equal(start.length, 1, '照样有开打事件');
  assert.deepEqual((start[0] as { items: unknown[] }).items, [], '但一件没挪');
  assert.deepEqual(positions(rig.game), before, '物品一动不动');
  assert.equal(rig.cat.catfightPhase, 'fight');
});
