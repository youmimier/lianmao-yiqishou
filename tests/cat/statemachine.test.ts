import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeItem, makeLevel } from '../helpers';
import { makeCatRig, run, simpleLevel, positions } from './catHelpers';

// 说明:simpleLevel() 里猫的判定间隔固定为 20 秒,默认时长:
//   走动 0.9s + 抬爪预警 1.6s + 扒拉 0.5s + 逃跑 0.9s
// 所以时间线是:20.0 判定 → WALK;20.9 PREPARE_MISCHIEF;22.5 MISCHIEF;23.0 RUN_AWAY;23.9 IDLE

test('开局是待机,判定间隔没到之前不会行动', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 11 });
  assert.equal(cat.state, 'IDLE');
  assert.equal(cat.elapsed, 0);
  cat.update(19.99);
  assert.equal(cat.state, 'IDLE', '20 秒前不许判定');
  assert.equal(game.mischiefCount, 0);
  cat.update(0.02);
  assert.equal(cat.state, 'WALK', '到点开始走向目标');
});

test('状态顺序:IDLE → WALK → PREPARE_MISCHIEF → MISCHIEF → RUN_AWAY → IDLE', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 12 });
  const events = run(cat, 23.5); // 一路推进到"扒拉完、正在逃跑"
  const states = events.filter((e) => e.type === 'state').map((e) => (e as { state: string }).state);
  assert.deepEqual(states, ['WALK', 'PREPARE_MISCHIEF', 'MISCHIEF', 'RUN_AWAY']);
  assert.equal(game.mischiefCount, 1);
  run(cat, 1);
  assert.equal(cat.state, 'IDLE');
  // 回到待机后重新开始倒计时(20 秒的间隔,已经走了 0.6 秒左右)
  assert.ok(cat.checkTimer > 19 && cat.checkTimer <= 20, 'checkTimer=' + cat.checkTimer);
});

test('预警阶段:从判定到真正挪动物品至少 走动+抬爪 那么久,期间物品不动', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 13 });
  cat.update(20.05); // 判定 → WALK
  assert.equal(cat.state, 'WALK');
  const before = positions(game);
  cat.update(0.9); // 走到目标旁
  assert.equal(cat.state, 'PREPARE_MISCHIEF');
  cat.update(1.5); // 抬爪预警还没结束
  assert.equal(cat.state, 'PREPARE_MISCHIEF');
  assert.deepEqual(positions(game), before, '预警期间物品不能被挪动');
  assert.equal(game.mischiefCount, 0);
  cat.update(0.15); // 预警结束 → 扒拉
  assert.equal(cat.state, 'MISCHIEF');
  assert.equal(game.mischiefCount, 1);
  assert.notDeepEqual(positions(game), before, '扒拉后确实有一件物品换了位置');
});

test('预警阶段点猫可以驱赶:逃跑、本次捣乱取消、物品不动,但消耗一次机会', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 14 });
  cat.update(20.05);
  assert.equal(cat.state, 'WALK');
  const before = positions(game);
  assert.equal(cat.quotaLeft, 3);
  const r = cat.tap();
  assert.equal(r.hit, true);
  assert.equal(r.cancelled, true);
  assert.equal(r.state, 'RUN_AWAY');
  assert.ok(r.itemIndex >= 0, '告诉界面这次要取消的是哪件物品');
  assert.deepEqual(positions(game), before, '取消后物品一点没动');
  assert.equal(game.mischiefCount, 0, '被驱赶不算"捣乱过一次",不影响星级');
  assert.equal(cat.quotaLeft, 2, '驱赶也消耗一次机会');

  // 逃跑动画结束 → 回到待机,重新排期
  cat.update(0.9);
  assert.equal(cat.state, 'IDLE');
  assert.ok(Math.abs(cat.checkTimer - 20) < 1e-6);
  // 再过 20 秒还会判定(还剩机会)
  cat.update(20.01);
  assert.equal(cat.state, 'WALK');
});

test('抬爪阶段点猫同样可以驱赶', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 15 });
  cat.update(21.8); // 20 + 0.9 走完,进入抬爪
  assert.equal(cat.state, 'PREPARE_MISCHIEF');
  const r = cat.tap();
  assert.equal(r.cancelled, true);
  assert.equal(game.mischiefCount, 0);
  assert.equal(cat.quotaLeft, 2);
});

test('驱赶 3 次后猫咪离场:不能靠一直戳猫把捣乱全躲掉,但也没真被捣乱', () => {
  const level = simpleLevel();
  level.cat.catfightEnabled = false; // 本用例只看普通捣乱的机会,关掉猫打架
  const { cat, game } = makeCatRig(level, { seed: 30 });
  const before = positions(game);
  const worlds: number[] = [];
  for (let k = 0; k < 3; k++) {
    cat.update(20.05); // 判定 → WALK
    assert.equal(cat.state, 'WALK', '第 ' + (k + 1) + ' 次判定');
    const r = cat.tap();
    assert.equal(r.cancelled, true);
    cat.update(0.95); // 逃跑结束
    assert.equal(cat.state, 'IDLE');
    worlds.push(cat.quotaLeft);
  }
  assert.deepEqual(worlds, [2, 1, 0], '每驱赶一次少一次机会');
  assert.equal(cat.isGone, true, '机会用完,猫咪离场');
  assert.equal(game.mischiefCount, 0, '三次都被赶走了,一次也没真捣乱');
  assert.deepEqual(positions(game), before, '物品全程没动');
  run(cat, 200);
  assert.equal(cat.state, 'IDLE');
  assert.equal(game.mischiefCount, 0, '之后也不会再来');
});

test('扒拉动作已经开始就来不及了', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 16 });
  cat.update(22.6); // 已经进入 MISCHIEF
  assert.equal(cat.state, 'MISCHIEF');
  const r = cat.tap();
  assert.equal(r.hit, true);
  assert.equal(r.cancelled, false);
  assert.equal(r.reason, 'too-late');
  assert.equal(game.mischiefCount, 1);
});

test('待机时点猫没有影响,也不会重置倒计时(不能被刷)', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 17 });
  cat.update(10);
  assert.equal(cat.state, 'IDLE');
  const timer = cat.checkTimer;
  const r = cat.tap();
  assert.equal(r.cancelled, false);
  assert.equal(r.reason, 'no-mischief-pending');
  assert.equal(cat.state, 'IDLE');
  assert.equal(cat.checkTimer, timer, '倒计时不受影响');
  assert.equal(cat.quotaLeft, 3, '待机时点猫也不扣机会');
  cat.update(10.05);
  assert.equal(cat.state, 'WALK', '还是按原定时间判定');
});

test('每关最多 3 次:用完之后猫咪离场,不再行动', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 18 });
  const events = run(cat, 600);
  const mischiefs = events.filter((e) => e.type === 'mischief');
  assert.equal(mischiefs.length, 3, '整关最多 3 次');
  assert.equal(game.mischiefCount, 3);
  assert.equal(cat.state, 'IDLE');
  assert.equal(cat.isGone, true);
  assert.equal(cat.checkTimer, Infinity);
  assert.equal(cat.tap().reason, 'cat-gone');
});

test('两次判定之间至少间隔 20 秒', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 19 });
  const times: number[] = [];
  // 用事件里的 time 记录每次进入 WALK 的时刻
  let left = 120;
  while (left > 0) {
    cat.update(0.1);
    left -= 0.1;
    for (const e of cat.drainEvents()) {
      if (e.type === 'state' && e.state === 'WALK') times.push(e.time);
    }
  }
  assert.ok(times.length >= 2, '120 秒里至少判定两次');
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] - times[i - 1] >= 20 - 1e-6, '间隔不能小于 20 秒');
  }
});

test('判定间隔落在关卡配置的 20~30 秒之间', () => {
  const level = simpleLevel();
  level.cat = { enabled: true, intervalMin: 20, intervalMax: 30, maxMischief: 3 };
  const { cat } = makeCatRig(level, { seed: 2024 });
  // 20 秒内一定不判定
  cat.update(19.99);
  assert.equal(cat.state, 'IDLE');
  // 30 秒内一定判定
  run(cat, 10.2);
  assert.notEqual(cat.state, 'IDLE');
});

test('时间只由 update(dt) 推进:0、负数、NaN 都不算', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 21 });
  cat.update(0);
  cat.update(-5);
  cat.update(Number.NaN);
  assert.equal(cat.elapsed, 0);
  assert.equal(cat.state, 'IDLE');
  cat.update(5);
  assert.equal(cat.elapsed, 5);
});

test('一次大 dt(比如切后台回来)会按顺序追平,和多步推进结果一致', () => {
  const a = makeCatRig(simpleLevel(), { seed: 22 });
  const b = makeCatRig(simpleLevel(), { seed: 22 });
  a.cat.update(40);
  run(b.cat, 40);
  assert.equal(a.cat.state, b.cat.state);
  assert.equal(a.game.mischiefCount, b.game.mischiefCount);
  assert.deepEqual(positions(a.game), positions(b.game));
});

test('游戏结束后猫咪不再捣乱', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 23 });
  assert.equal(game.status, 'playing');
  for (let i = 0; i < game.items.length; i++) game.tapItem(i);
  assert.equal(game.status, 'won');
  run(cat, 300);
  assert.equal(game.mischiefCount, 0);
  assert.equal(cat.state, 'IDLE');
});

test('捣乱进行到一半关卡结束:本次捣乱取消', () => {
  const { cat, game } = makeCatRig(simpleLevel(), { seed: 24 });
  cat.update(20.5); // 正在走向目标
  assert.equal(cat.state, 'WALK');
  for (let i = 0; i < game.items.length; i++) game.tapItem(i);
  assert.equal(game.status, 'won');
  cat.update(0.1);
  assert.equal(cat.state, 'IDLE');
  assert.equal(game.mischiefCount, 0);
  const cancelled = cat.drainEvents().filter((e) => e.type === 'cancelled');
  assert.equal(cancelled.length, 1);
  assert.equal((cancelled[0] as { reason: string }).reason, 'game-over');
});

test('关卡没开猫(enabled=false)时完全不动', () => {
  const level = simpleLevel();
  level.cat.enabled = false;
  const { cat, game } = makeCatRig(level, { seed: 25 });
  assert.equal(cat.isGone, true);
  run(cat, 300);
  assert.equal(game.mischiefCount, 0);
  assert.equal(cat.state, 'IDLE');
});

test('maxMischief=0 时不捣乱', () => {
  const level = simpleLevel();
  level.cat.maxMischief = 0;
  const { cat, game } = makeCatRig(level, { seed: 26 });
  run(cat, 300);
  assert.equal(game.mischiefCount, 0);
  assert.equal(cat.state, 'IDLE');
  assert.equal(cat.isGone, true);
});

test('progress:给界面做插值用,走到 1 时正好该抬爪', () => {
  const { cat } = makeCatRig(simpleLevel(), { seed: 41 });
  assert.equal(cat.progress, 0, '待机时是 0');

  cat.update(20.05); // 判定 → WALK
  assert.equal(cat.state, 'WALK');
  assert.ok(cat.progress > 0 && cat.progress < 0.2, '刚起步进度很小:' + cat.progress);

  cat.update(0.4); // 累计走 0.45s / 0.9s
  assert.ok(Math.abs(cat.progress - 0.5) < 0.12, '走一半左右:' + cat.progress);

  cat.update(0.45); // 走满 0.9s → 进入抬爪
  assert.equal(cat.state, 'PREPARE_MISCHIEF');
  assert.ok(cat.progress < 0.1, '抬爪刚从 0 开始:' + cat.progress);

  cat.update(0.8); // 抬爪 0.8s / 1.6s
  assert.ok(Math.abs(cat.progress - 0.5) < 0.12, '抬爪走到一半:' + cat.progress);

  run(cat, 5); // 一路跑完
  assert.equal(cat.progress, 0, '回到待机又是 0');
});

/**
 * 造一个"槽满且没有有效操作"的局面(和 GameState 的复活测试同一套路):
 * a1 在最下面,上面压着 d2、d1,暂存槽只有 1 格 —— 把最上面的 d1 放进槽里就直接判负。
 * 这里额外打开猫咪,用来验证"失败 → 看广告复活"之后猫还会不会继续。
 */
function trappedCatLevel() {
  const items = [
    makeItem('a1', 'a', 0, 0, 200, 200),
    makeItem('d2', 'd', 1, 1, 210, 200),
    makeItem('d1', 'd', 2, 2, 220, 200),
  ];
  const level = makeLevel({
    items,
    bins: [
      { category: 'a', capacity: 1 },
      { category: 'd', capacity: 2 },
    ],
    slotCapacity: 1,
    visibleBins: 1,
  });
  level.cat = { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3, catfightEnabled: false };
  return level;
}

test('失败后看广告复活:猫照常回来捣乱(不会被永久关掉)', () => {
  const { cat, game } = makeCatRig(trappedCatLevel(), { seed: 91 });
  cat.update(20.05); // 猫正走向目标的时候……
  assert.equal(cat.state, 'WALK');
  assert.equal(game.tapItem(2).ok, true); // ……玩家把 d1 塞进最后一格,直接判负
  assert.equal(game.status, 'lost');
  cat.update(0.1);
  assert.equal(cat.state, 'IDLE', '本关结束时先把手上的动作收掉');
  assert.ok(cat.checkTimer > 0 && cat.checkTimer <= 20, '下一次判定已经重新排上:' + cat.checkTimer);

  assert.equal(game.grantTemporarySlots(1), true, '看广告复活:暂存槽 +1');
  assert.equal(game.status, 'playing');
  assert.ok(cat.checkTimer < Infinity, '复活后必须重新排上判定倒计时');

  run(cat, 30);
  assert.equal(game.mischiefCount, 1, '复活后猫要照常判定、照常捣乱');
});

test('打架预警时关卡失败:复活后这一架还会来(不因一次临时失败被永久取消)', () => {
  const level = trappedCatLevel();
  level.cat.maxMischief = 0; // 只看打架
  level.cat.catfightEnabled = true;
  level.cat.catfightTriggerMin = 3;
  level.cat.catfightTriggerMax = 3;
  level.cat.catfightWarnSeconds = 2;
  const { cat, game } = makeCatRig(level, { seed: 92 });

  cat.update(3.05);
  assert.equal(cat.catfightPhase, 'warn');

  assert.equal(game.tapItem(2).ok, true);
  assert.equal(game.status, 'lost');
  cat.update(0.1);
  assert.equal(cat.catfightPhase, 'none', '关卡结束时先把预警收掉');
  const end = cat.drainEvents().filter((e) => e.type === 'CATFIGHT_END');
  assert.equal((end[0] as { cancelled: boolean }).cancelled, true);
  assert.equal(cat.catfightCount, 0, '这一架还没打成');

  assert.equal(game.grantTemporarySlots(1), true);
  run(cat, 15);
  assert.equal(cat.catfightCount, 1, '复活后这一架要重新排上、照常打');
});
