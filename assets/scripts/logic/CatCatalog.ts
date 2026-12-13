/**
 * 猫咪图鉴与玩家段位配置（纯数据，不依赖 Cocos，方便逻辑层/界面层/测试共用）。
 * 全部使用仓库已有猫咪立绘（cow / tux / grey / silver），不增加额外包体。
 */

export interface CatProfile {
  /** 品种 id，与素材前缀严格一致 */
  id: 'cow' | 'tux' | 'grey' | 'silver';
  /** 昵称 */
  name: string;
  /** 品种与人设标签 */
  breed: string;
  /** 趣味简介 */
  bio: string;
  /** 最爱扒拉的物品提示 */
  favorite: string;
  /** 解锁条件：通关到第几关解锁（1 表示开局即拥有） */
  unlockLevel: number;
  /** 代表暖色（RGB） */
  accent: [number, number, number];
}

export const CAT_PROFILES: CatProfile[] = [
  {
    id: 'cow',
    name: '奥利奥',
    breed: '奶牛猫 · 客厅老大',
    bio: '好奇心最重的巡逻队长，哪里有刚摆好的小玩意，它三秒就凑过来闻一闻。',
    favorite: '小球、毛线与一切会滚的东西',
    unlockLevel: 1,
    accent: [92, 86, 82],
  },
  {
    id: 'tux',
    name: '煤球',
    breed: '燕尾服小黑 · 暗影扒手',
    bio: '穿着小西装却最爱搞突袭，被你点到赶走时会一脸无辜地溜回地毯边。',
    favorite: '文具盒、铅笔和纸团',
    unlockLevel: 4,
    accent: [76, 84, 98],
  },
  {
    id: 'grey',
    name: '团子',
    breed: '灰白短毛 · 沙发监工',
    bio: '平时慢悠悠地看你整理房间，但只要同伴起哄，它是四猫大暴走冲得最快的那个。',
    favorite: '叠高高的书本和柔软围巾',
    unlockLevel: 8,
    accent: [148, 152, 160],
  },
  {
    id: 'silver',
    name: '汤圆',
    breed: '银渐层 · 傲娇团宠',
    bio: '最喜欢钻进刚腾空的收纳箱里打盹，所以才叫“连猫一起收”！',
    favorite: '空纸箱、毛绒小熊和餐具勺',
    unlockLevel: 10,
    accent: [182, 174, 164],
  },
];

export interface PlayerRank {
  minStars: number;
  title: string;
  badgeColor: [number, number, number];
}

export const PLAYER_RANKS: PlayerRank[] = [
  { minStars: 0, title: '见习铲屎官', badgeColor: [184, 152, 114] },
  { minStars: 6, title: '房间整理师', badgeColor: [142, 172, 134] },
  { minStars: 15, title: '抗猫收纳手', badgeColor: [122, 156, 176] },
  { minStars: 26, title: '客厅守护者', badgeColor: [212, 146, 88] },
  { minStars: 36, title: '连猫一起收大师', badgeColor: [224, 174, 62] },
];

/** 根据已获总星数计算当前玩家段位 */
export function rankForStars(totalStars: number): PlayerRank {
  let cur = PLAYER_RANKS[0];
  for (const r of PLAYER_RANKS) {
    if (totalStars >= r.minStars) cur = r;
  }
  return cur;
}

/** 某只猫是否已解锁（unlockedLevel 是“下一关可打的编号”，如通完第 4 关为 5） */
export function isCatUnlocked(profile: CatProfile, unlockedLevel: number): boolean {
  return unlockedLevel >= profile.unlockLevel;
}
