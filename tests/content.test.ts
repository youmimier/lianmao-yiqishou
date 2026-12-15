// 猫咪亲密度养成、台词、故事章节、成就勋章、小鱼干与无尽模式自动测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAT_PROFILES, catBondInfo, partnerSkillCost, pickCatLine } from '../assets/scripts/logic/CatCatalog';
import {
  ACHIEVEMENTS,
  CHAPTERS,
  LEVEL_STORIES,
  ROOM_DECORS,
  chapterOfLevel,
  computeWinFishReward,
  countClaimableAchievements,
  storyOfLevel,
} from '../assets/scripts/logic/ContentSystem';
import { buildEndlessLevel, buildNightmareLevel, buildSpeedRushLevel } from '../assets/scripts/logic/DailyChallenge';
import { GameState } from '../assets/scripts/logic/GameState';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLevel } from '../assets/scripts/logic/LevelValidator';
import { solveLevel } from '../assets/scripts/logic/Solver';

test('猫咪亲密度与性格台词:四猫台词与日记齐全,亲密等级单调递增', () => {
  assert.equal(CAT_PROFILES.length, 4);
  for (const p of CAT_PROFILES) {
    assert.ok(p.lines.pet.length >= 2);
    assert.ok(p.lines.feed.length >= 2);
    assert.ok(p.lines.cheer.length >= 2);
    assert.ok(p.lines.mischief.length >= 2);
    assert.ok(p.lines.shoo.length >= 2);
    assert.ok(p.diaries.length >= 3);
    assert.ok(pickCatLine(p.id, 'pet', 1).length > 0);
  }
  const lv1 = catBondInfo(0);
  const lv2 = catBondInfo(30);
  const lv5 = catBondInfo(999);
  assert.equal(lv1.level, 1);
  assert.equal(lv2.level, 2);
  assert.equal(lv5.level, 5);
  assert.equal(lv5.isMax, true);
  assert.equal(lv5.progress, 1);
});

test('故事章节与13关剧情:全覆盖无断层', () => {
  assert.equal(CHAPTERS.length, 3);
  assert.equal(LEVEL_STORIES.length, 13);
  for (let id = 1; id <= 13; id++) {
    const ch = chapterOfLevel(id);
    const st = storyOfLevel(id);
    assert.equal(st.levelId, id);
    assert.equal(st.chapterId, ch.id);
    assert.ok(st.intro.length >= 8);
  }
});

test('小鱼干奖励、成就进度与客厅小物配置自洽', () => {
  assert.ok(computeWinFishReward({ stars: 3, isFirstClear: true, isDaily: false, isEndless: false }) === 50);
  assert.ok(computeWinFishReward({ stars: 3, isFirstClear: false, isDaily: false, isEndless: false }) === 30);
  assert.ok(computeWinFishReward({ stars: 3, isFirstClear: false, isDaily: true, isEndless: false }) === 40);
  assert.ok(computeWinFishReward({ stars: 3, isFirstClear: false, isDaily: false, isEndless: true, endlessRound: 4 }) > 22);

  assert.equal(ACHIEVEMENTS.length, 12);
  assert.equal(ROOM_DECORS.length, 4);

  const stats = {
    unlockedLevel: 14,
    totalStars: 39,
    clearedCount: 13,
    threeStarCount: 13,
    catsShooed: 15,
    catsPetted: 60,
    dailyStreak: 3,
    maxCombo: 12,
    endlessBestRound: 5,
    catBond: { cow: 120, tux: 40, grey: 0, silver: 0 },
    unlockedDecors: ['decor_bear'],
  };
  assert.equal(countClaimableAchievements(stats, []), 12);
  assert.equal(countClaimableAchievements(stats, ['first_clear', 'pet_10']), 10);
});

test('无尽客厅挑战:第 1~5 轮全部配置合法且经求解器证明 100% 可通关', () => {
  for (let round = 1; round <= 5; round++) {
    const lv = buildEndlessLevel(round);
    const errs = validateLevel(lv);
    assert.deepEqual(errs, [], `第 ${round} 轮配置有误: ${errs.join('; ')}`);
    const res = solveLevel(lv, 30000);
    assert.equal(res.verdict, 'solvable', `第 ${round} 轮必须可解,实际 ${res.verdict}`);
  }
});

test('极速 60 秒大扫除:配置合法、含磁吸道具、60 秒倒计时且 100% 可通关', () => {
  const lv = buildSpeedRushLevel(20261214);
  assert.deepEqual(validateLevel(lv), []);
  assert.equal(lv.timeLimitSeconds, 60);
  assert.ok(lv.items.some((i) => i.magnet), '极速大扫除应包含磁吸双收物品');
  assert.equal(solveLevel(lv, 30000).verdict, 'solvable');
});

test('四猫专属捣乱技、出战猫搭档大招、纸箱陷阱与噩梦模式全链路验证', () => {
  for (const p of CAT_PROFILES) {
    assert.ok(p.enemySkill.name.length >= 2 && p.partnerSkill.name.length >= 2, p.id + ' 应配齐双技能');
  }
  assert.equal(partnerSkillCost(0), 7);
  assert.equal(partnerSkillCost(40), 6);
  assert.equal(partnerSkillCost(160), 5);

  const lvDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'data', 'levels');
  const lv5 = JSON.parse(readFileSync(join(lvDir, 'level_05.json'), 'utf8'));
  const lv7 = JSON.parse(readFileSync(join(lvDir, 'level_07.json'), 'utf8'));
  const lv8 = JSON.parse(readFileSync(join(lvDir, 'level_08.json'), 'utf8'));

  // 1. 纸箱陷阱拍开 + 撤回还原
  const g5 = new GameState(lv5);
  const trapIdx = lv5.items.findIndex((it: { boxTrap?: boolean }) => it.boxTrap);
  assert.ok(trapIdx >= 0 && g5.isBoxTrapped(trapIdx), '第 5 关应包含煤球纸箱陷阱');
  const rUnbox = g5.tapItem(trapIdx);
  assert.equal(rUnbox.ok, true);
  assert.equal(rUnbox.kind, 'unbox');
  assert.equal(g5.isBoxTrapped(trapIdx), false);
  assert.ok(g5.undo() >= 0);
  assert.equal(g5.isBoxTrapped(trapIdx), true, '撤回后纸箱陷阱应恢复');

  // 2. 四只捣乱猫专属技能
  for (const cid of ['cow', 'tux', 'grey', 'silver']) {
    const g = new GameState(lv8);
    const sk = g.applyEnemyCatSkill(cid);
    assert.ok(sk.skillName.length > 0, cid + ' 捣乱技名不能为空');
  }

  // 3. 四只出战猫搭档主动大招
  const gCow = new GameState(lv5);
  assert.equal(gCow.castPartnerSkill('cow').ok, true);
  const gTux = new GameState(lv5);
  const rTux = gTux.castPartnerSkill('tux');
  assert.equal(rTux.ok, true);
  assert.ok(rTux.unboxed.length + rTux.revealed.length > 0, '煤球透视拆箱应拆开盲盒或纸箱陷阱');
  const gGrey = new GameState(lv8);
  const beforeUndo = gGrey.undosLeft;
  const rGrey = gGrey.castPartnerSkill('grey');
  assert.equal(rGrey.ok, true);
  assert.equal(gGrey.undosLeft, beforeUndo + 1, '团子大招应赠送 +1 次撤回');
  const gSilver = new GameState(lv7);
  const rSilver = gSilver.castPartnerSkill('silver');
  assert.equal(rSilver.ok, true);
  assert.ok(rSilver.unlockedBins.length > 0 && rSilver.freezeCatSeconds === 20, '汤圆大招应唤醒懒猫并镇压 20 秒');

  // 4. 噩梦模式强化验证（100% 可解 + 双倍鱼干）
  for (const base of [lv5, lv7, lv8]) {
    const nm = buildNightmareLevel(base);
    assert.deepEqual(validateLevel(nm), []);
    assert.equal(nm.cat.catCount, 4);
    assert.equal(solveLevel(nm, 30000).verdict, 'solvable', '噩梦模式必须保持可解');
  }
  assert.equal(
    computeWinFishReward({ stars: 3, isFirstClear: false, isDaily: false, isEndless: false, isNightmare: true }),
    60,
  );
});

test('问号盲盒摇盒探测类别与懒猫占箱倒计时自然唤醒验证', () => {
  const levelsDir = join(dirname(fileURLToPath(import.meta.url)), '../assets/resources/data/levels');
  const lv5 = JSON.parse(readFileSync(join(levelsDir, 'level_05.json'), 'utf8'));
  const g5 = new GameState(lv5);
  const mIdx = g5.items.findIndex((_, i) => g5.isMysteryHidden(i));
  assert.ok(mIdx >= 0, '第 5 关应有未揭晓的问号盲盒');
  assert.equal(g5.isMysteryPeeked(mIdx), false);
  const pk = g5.peekMysteryItem(mIdx);
  assert.equal(pk.ok, true);
  assert.equal(pk.category, g5.items[mIdx].category);
  assert.equal(g5.isMysteryPeeked(mIdx), true);
  assert.equal(g5.moveCount, 0, '摇盒探测不消耗步数');

  const lv7 = JSON.parse(readFileSync(join(levelsDir, 'level_07.json'), 'utf8'));
  const g7 = new GameState(lv7);
  const lockPos = g7.bins.positions.findIndex((_, p) => g7.bins.lockCount(p) > 0);
  assert.ok(lockPos >= 0, '第 7 关应有懒猫占箱');
  const beforeLock = g7.bins.lockCount(lockPos);
  const step1 = g7.wakeLockedBinStep(lockPos);
  assert.equal(step1.remainingLock, beforeLock - 1);
  let last = step1;
  while (last.remainingLock > 0) last = g7.wakeLockedBinStep(lockPos);
  assert.equal(last.woke, true);
  assert.equal(g7.bins.lockCount(lockPos), 0);
});
