// 猫咪亲密度养成、台词、故事章节、成就勋章、小鱼干与无尽模式自动测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAT_PROFILES, catBondInfo, pickCatLine } from '../assets/scripts/logic/CatCatalog';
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
import { buildEndlessLevel, buildSpeedRushLevel } from '../assets/scripts/logic/DailyChallenge';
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
