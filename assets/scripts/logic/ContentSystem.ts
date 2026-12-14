/**
 * 剧情章节、小鱼干经济、成就勋章与客厅装饰系统（纯 TS，无 Cocos 依赖）。
 * 全部基于单机本地成长循环，零内购、零联网，显著提升中长线留存与收集乐趣。
 */
import type { CatId } from './CatCatalog';
import { CAT_PROFILES, catBondInfo, isCatUnlocked } from './CatCatalog';

export const FEED_FISH_COST = 10;
export const FEED_BOND_XP = 25;
export const PET_BOND_XP = 4;
export const WIN_BOND_XP = 10;
export const SHOO_FISH_REWARD = 3;

export interface StoryChapter {
  id: number;
  title: string;
  subtitle: string;
  fromLevel: number;
  toLevel: number;
  accent: [number, number, number];
}

export const CHAPTERS: StoryChapter[] = [
  { id: 1, title: '第一章 · 阳光午后', subtitle: '搬进温暖新客厅，认识好奇的奥利奥', fromLevel: 1, toLevel: 4, accent: [238, 154, 72] },
  { id: 2, title: '第二章 · 毛球危机', subtitle: '叠高高的杂物与四猫巡逻大作战', fromLevel: 5, toLevel: 9, accent: [130, 186, 134] },
  { id: 3, title: '第三章 · 连猫一起收', subtitle: '全员毛孩子齐聚，终极客厅大扫除', fromLevel: 10, toLevel: 13, accent: [234, 128, 108] },
];

export interface LevelStory {
  levelId: number;
  chapterId: number;
  leadCat: CatId;
  /** 本关创意机制短标（选关卡片展示） */
  gimmick?: string;
  intro: string;
}

export const LEVEL_STORIES: LevelStory[] = [
  { levelId: 1, chapterId: 1, leadCat: 'cow', intro: '刚搬进阳光客厅，奥利奥正好奇地围着地毯转圈~' },
  { levelId: 2, chapterId: 1, leadCat: 'cow', intro: '东西多起来了，暂时没箱子的可以先放进暂存槽！' },
  { levelId: 3, chapterId: 1, leadCat: 'cow', gimmick: '箱子轮换', intro: '箱子装满就会换新，提前看好「接下来」的队列哦~' },
  { levelId: 4, chapterId: 1, leadCat: 'cow', gimmick: '磁吸+单猫', intro: '新道具「猫薄荷磁吸」！点亮闪光物品自动双收，同时防备奥利奥巡逻！' },
  { levelId: 5, chapterId: 2, leadCat: 'tux', gimmick: '盲盒+磁吸', intro: '煤球把底层塞进了封口盲盒纸箱，善用磁吸双收快速拆箱吧！' },
  { levelId: 6, chapterId: 2, leadCat: 'tux', gimmick: '毛线+封槽', intro: '调皮猫不仅缠了毛线，还用猫爪按住了 1 格暂存槽！满 2 箱才能解锁！' },
  { levelId: 7, chapterId: 2, leadCat: 'grey', gimmick: '懒猫+磁吸', intro: '中央箱子有懒猫打盹！利用磁吸双收快速吵醒它吧！' },
  { levelId: 8, chapterId: 2, leadCat: 'grey', gimmick: '四猫+封槽', intro: '四猫全员巡逻 + 毛线缠绕 + 猫爪封槽！连收 5 次触发「猫神时刻」破局！' },
  { levelId: 9, chapterId: 2, leadCat: 'grey', gimmick: '占箱+盲盒', intro: '三层盲盒纸箱配懒猫占箱！算准顺序才能不堵死暂存槽~' },
  { levelId: 10, chapterId: 3, leadCat: 'silver', gimmick: '三大机关全开', intro: '盲盒 + 毛线 + 懒猫占箱 + 四猫暴走齐聚！终极客厅挑战！' },
  { levelId: 11, chapterId: 3, leadCat: 'silver', gimmick: '盲盒+占箱', intro: '床底下翻出成堆神秘纸箱，还有懒猫守着箱子打盹~' },
  { levelId: 12, chapterId: 3, leadCat: 'cow', gimmick: '双层毛线', intro: '周末大扫除！54 件物品加双层毛线缠绕，步步都要精打细算！' },
  { levelId: 13, chapterId: 3, leadCat: 'silver', gimmick: '终极全机关', intro: '最后一间 60 件阳光屋子！把全套机关和四只小猫一起收服吧！' },
];

export function chapterOfLevel(levelId: number): StoryChapter {
  return CHAPTERS.find((c) => levelId >= c.fromLevel && levelId <= c.toLevel) || CHAPTERS[0];
}

export function storyOfLevel(levelId: number): LevelStory {
  return LEVEL_STORIES.find((s) => s.levelId === levelId) || LEVEL_STORIES[0];
}

/** 计算单局通关奖励的小鱼干数量 */
export function computeWinFishReward(opts: {
  stars: number;
  isFirstClear: boolean;
  isDaily: boolean;
  isEndless: boolean;
  isSpeedRush?: boolean;
  isNightmare?: boolean;
  endlessRound?: number;
}): number {
  if (opts.isDaily) return 40;
  if (opts.isSpeedRush) return 35;
  if (opts.isEndless) return 22 + Math.min(30, Math.max(0, (opts.endlessRound || 1) - 1) * 4);
  const base = opts.stars >= 3 ? 30 : opts.stars === 2 ? 22 : 15;
  const sum = base + (opts.isFirstClear ? 20 : 0);
  return opts.isNightmare ? sum * 2 : sum;
}

/** 用于计算成就进度的统一统计快照（与 SaveData 结构解耦，纯数据） */
export interface AchievementStats {
  unlockedLevel: number;
  totalStars: number;
  clearedCount: number;
  threeStarCount: number;
  catsShooed: number;
  catsPetted: number;
  dailyStreak: number;
  maxCombo: number;
  endlessBestRound: number;
  catBond: { [catId: string]: number };
  unlockedDecors: string[];
}

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  rewardFish: number;
  target: number;
  iconKind: 'item' | 'bin' | 'cat';
  iconKey: string;
  valueOf: (s: AchievementStats) => number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_clear',
    title: '初次收纳',
    desc: '完成任意 1 个主线关卡',
    rewardFish: 20,
    target: 1,
    iconKind: 'bin',
    iconKey: 'toy',
    valueOf: (s) => s.clearedCount,
  },
  {
    id: 'pet_10',
    title: '撸猫新手',
    desc: '累计撸猫互动达到 10 次',
    rewardFish: 20,
    target: 10,
    iconKind: 'cat',
    iconKey: 'cow_face',
    valueOf: (s) => s.catsPetted,
  },
  {
    id: 'pet_50',
    title: '撸猫狂魔',
    desc: '累计撸猫互动达到 50 次',
    rewardFish: 45,
    target: 50,
    iconKind: 'cat',
    iconKey: 'tux_face',
    valueOf: (s) => s.catsPetted,
  },
  {
    id: 'combo_5',
    title: '行云流水',
    desc: '单局达成 5 次连续入箱',
    rewardFish: 25,
    target: 5,
    iconKind: 'item',
    iconKey: 'ball',
    valueOf: (s) => s.maxCombo,
  },
  {
    id: 'combo_10',
    title: '收纳之神',
    desc: '单局达成 10 次连续入箱',
    rewardFish: 50,
    target: 10,
    iconKind: 'item',
    iconKey: 'bear',
    valueOf: (s) => s.maxCombo,
  },
  {
    id: 'stars_15',
    title: '星光客厅',
    desc: '主线累计收集 15 颗星',
    rewardFish: 35,
    target: 15,
    iconKind: 'bin',
    iconKey: 'book',
    valueOf: (s) => s.totalStars,
  },
  {
    id: 'three_star_6',
    title: '完美强迫症',
    desc: '主线拿到 6 个三星通关',
    rewardFish: 45,
    target: 6,
    iconKind: 'bin',
    iconKey: 'stationery',
    valueOf: (s) => s.threeStarCount,
  },
  {
    id: 'shoo_10',
    title: '防猫卫士',
    desc: '累计成功驱赶捣乱小猫 10 次',
    rewardFish: 35,
    target: 10,
    iconKind: 'cat',
    iconKey: 'grey_face',
    valueOf: (s) => s.catsShooed,
  },
  {
    id: 'bond_lv3',
    title: '粘人小猫',
    desc: '任意一只猫咪亲密度升到 Lv.3',
    rewardFish: 40,
    target: 3,
    iconKind: 'cat',
    iconKey: 'silver_face',
    valueOf: (s) => {
      let best = 1;
      for (const p of CAT_PROFILES) {
        const lv = catBondInfo(s.catBond[p.id] || 0).level;
        if (lv > best) best = lv;
      }
      return best;
    },
  },
  {
    id: 'daily_1',
    title: '今日值日生',
    desc: '完成 1 次「每日客厅」挑战',
    rewardFish: 30,
    target: 1,
    iconKind: 'item',
    iconKey: 'cup',
    valueOf: (s) => s.dailyStreak,
  },
  {
    id: 'endless_3',
    title: '无尽整理师',
    desc: '在「无尽挑战」中连续通过第 3 轮',
    rewardFish: 45,
    target: 3,
    iconKind: 'bin',
    iconKey: 'cloth',
    valueOf: (s) => s.endlessBestRound,
  },
  {
    id: 'all_cats',
    title: '猫舍大团圆',
    desc: '解锁全部 4 只小猫档案',
    rewardFish: 60,
    target: 4,
    iconKind: 'cat',
    iconKey: 'silver_face',
    valueOf: (s) => CAT_PROFILES.filter((p) => isCatUnlocked(p, s.unlockedLevel)).length,
  },
];

export interface RoomDecorDef {
  id: string;
  name: string;
  desc: string;
  costFish: number;
  /** 使用现有水彩贴图在首页客厅展示，零新增包体 */
  iconKind: 'item' | 'bin';
  iconKey: string;
  /** 首页摆放在客厅里的设计坐标 */
  homeX: number;
  homeY: number;
  homeSize: number;
}

export const ROOM_DECORS: RoomDecorDef[] = [
  { id: 'decor_bear', name: '地毯小熊', desc: '摆在阳光地毯边，奥利奥最爱靠着它打盹', costFish: 25, iconKind: 'item', iconKey: 'bear', homeX: -268, homeY: -36, homeSize: 78 },
  { id: 'decor_ball', name: '彩虹皮球', desc: '点一下会弹跳冒泡的客厅玩具球', costFish: 35, iconKind: 'item', iconKey: 'ball', homeX: -122, homeY: -44, homeSize: 64 },
  { id: 'decor_cup', name: '午后暖茶', desc: '放在客厅一角的温热花茶杯，香气袅袅', costFish: 45, iconKind: 'item', iconKey: 'cup', homeX: 274, homeY: 46, homeSize: 68 },
  { id: 'decor_scarf', name: '软绒围巾', desc: '团子和汤圆冬天最爱的暖烘烘窝垫', costFish: 60, iconKind: 'item', iconKey: 'scarf', homeX: -252, homeY: 224, homeSize: 76 },
];

export function countClaimableAchievements(stats: AchievementStats, claimedIds: string[]): number {
  let n = 0;
  for (const a of ACHIEVEMENTS) {
    if (claimedIds.includes(a.id)) continue;
    if (a.valueOf(stats) >= a.target) n += 1;
  }
  return n;
}
