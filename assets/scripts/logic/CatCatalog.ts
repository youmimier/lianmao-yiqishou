/**
 * 猫咪图鉴、亲密度养成、性格台词与玩家段位配置（纯数据，不依赖 Cocos）。
 * 全部复用仓库已有四只猫咪多姿势立绘（cow / tux / grey / silver），零额外包体负担。
 */

export type CatId = 'cow' | 'tux' | 'grey' | 'silver';

export type CatLineKind = 'pet' | 'feed' | 'cheer' | 'mischief' | 'shoo' | 'sleep';

export interface CatDiaryEntry {
  minLevel: number;
  title: string;
  text: string;
}

export interface CatSkillInfo {
  name: string;
  desc: string;
}

export interface CatProfile {
  /** 品种 id，与素材前缀严格一致 */
  id: CatId;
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
  /** 巡逻捣乱时的专属绝招 */
  enemySkill: CatSkillInfo;
  /** 作为玩家出战搭档时的主动大招 */
  partnerSkill: CatSkillInfo;
  /** 性格分场景台词 */
  lines: Record<CatLineKind, string[]>;
  /** 随亲密度解锁的猫咪小日记 */
  diaries: CatDiaryEntry[];
}

export const CAT_PROFILES: CatProfile[] = [
  {
    id: 'cow',
    name: '奥利奥',
    breed: '奶牛猫 · 客厅老大',
    bio: '好奇心最重的巡逻队长，哪里有刚摆好的小玩意，它三秒就凑过来闻一闻。',
    favorite: '小球、毛线与一切会滚的东西',
    unlockLevel: 1,
    accent: [98, 88, 82],
    enemySkill: { name: '飞毛腿乱堆', desc: '扒拉物品的同时带起毛线缠住附近 1 件物品' },
    partnerSkill: { name: '旋风双收', desc: '自动把 2 件可收物品直接吸进对应箱子！' },
    lines: {
      pet: ['呼噜呼噜~ 好舒服喵！', '再挠挠下巴嘛~', '哼，看在你手法不错的份上！'],
      feed: ['咔哧咔哧！小鱼干真香！', '本大王宣布你是最佳铲屎官！', '还有吗还有吗？喵呜~'],
      cheer: ['收得真利索喵！', '这个连收太帅啦！', '客厅越来越亮堂咯~'],
      mischief: ['嘿嘿，这个球归我啦！', '借本喵玩一下嘛！'],
      shoo: ['哇被发现了！溜了溜了~', '好嘛好嘛，不碰就是了！'],
      sleep: ['呼…Zzz', '阳光晒肚皮好暖…'],
    },
    diaries: [
      { minLevel: 1, title: '新家的地毯', text: '今天客厅铺了新肉垫地毯，我第一时间在正中央滚了三圈宣誓主权。' },
      { minLevel: 2, title: '关于收纳箱', text: '铲屎官把我的皮球收走了，哼…但趁 ta 不注意我偷偷蹭了 ta 裤脚。' },
      { minLevel: 4, title: '巡逻队长宣言', text: '其实看你把房间收得干干净净，我也觉得晒太阳更舒服啦。' },
    ],
  },
  {
    id: 'tux',
    name: '煤球',
    breed: '燕尾服小黑 · 纸箱刺客',
    bio: '穿着小西装却最爱钻进空纸箱露个头，被摸肚皮时会四脚朝天晒粉肉垫。',
    favorite: '空纸箱、铅笔与亮晶晶的胶带',
    unlockLevel: 4,
    accent: [76, 86, 102],
    enemySkill: { name: '纸箱扣盖术', desc: '偷扣 2 个封口纸箱盖住场上物品，需先拍开才能拿' },
    partnerSkill: { name: '透视拆箱', desc: '瞬间拆开全场所有盲盒与纸箱陷阱，并自动收 1 件！' },
    lines: {
      pet: ['翻个肚皮给你摸~', '喵呜！粉肉垫借你捏一下！', '纸箱里好暖和，你也来吗？'],
      feed: ['嚼嚼嚼…幸福到翘尾巴！', '这口小鱼干我给满分！', '吃完更有力气钻箱子啦！'],
      cheer: ['空箱子腾出来啦？归我！', '手速好快喵！', '完美入箱！'],
      mischief: ['悄悄伸出小黑爪…', '这件归纸箱基地征用啦！'],
      shoo: ['撤退撤退！隐身术失败！', '哎呀被抓包啦！'],
      sleep: ['纸箱里最安全…Zzz', '蜷成一颗小煤球…'],
    },
    diaries: [
      { minLevel: 1, title: '完美纸箱尺寸', text: '只要箱子比我小一圈，就一定能把自己塞进去，这是猫科物理定律。' },
      { minLevel: 2, title: '露肚皮信任', text: '今天不小心在你面前翻了肚皮，粉肉垫全被看见了…算了，只给你看。' },
      { minLevel: 4, title: '最佳搭档', text: '以后你负责把东西装满，我负责帮你验收每一个新纸箱的质量！' },
    ],
  },
  {
    id: 'grey',
    name: '团子',
    breed: '灰白短毛 · 毛线专家',
    bio: '平时慢悠悠地看你整理房间，但只要看到毛线球或同伴起哄，跑得比谁都快。',
    favorite: '橙色毛线球、叠高高的书本和围巾',
    unlockLevel: 8,
    accent: [138, 146, 158],
    enemySkill: { name: '毛线大缠绕', desc: '甩出橙色毛线球，一次性缠住 2 件顶层物品' },
    partnerSkill: { name: '快刀剪毛线', desc: '瞬间剪断全场所有毛线缠绕，并额外赠送 +1 次撤回！' },
    lines: {
      pet: ['咕噜咕噜…揉成一团啦~', '毛毛被你顺得好软和！', '今天也很乖哦（大概）~'],
      feed: ['啊呜一大口！太满足啦！', '吃完小鱼干再玩会儿毛线~', '谢谢铲屎官投喂！'],
      cheer: ['稳稳当当，好厉害！', '连收不断，团子鼓掌！', '书山都被你理平啦！'],
      mischief: ['圆滚滚的，推一下会滚吗？', '毛线球大作战开始！'],
      shoo: ['团子光速滚走~', '下次一定不捣乱（才怪）！'],
      sleep: ['毛茸茸打盹中…Zzz', '梦见超大毛线球…'],
    },
    diaries: [
      { minLevel: 1, title: '书山探险记', text: '高高叠起来的漫画书简直是最棒的观景台，不过踩上去有点滑。' },
      { minLevel: 2, title: '大暴走复盘', text: '昨天四只猫一起追毛线把客厅弄乱了…下次你点我我就乖乖停下来。' },
      { minLevel: 4, title: '围巾午睡角', text: '你叠好的围巾暖呼呼的，窝在旁边听你整理的声音最让人安心了。' },
    ],
  },
  {
    id: 'silver',
    name: '汤圆',
    breed: '银渐层 · 傲娇团宠',
    bio: '浑身蓬松如云朵的毛球贵族，嘴上嫌弃房间乱，其实最爱看你把客厅收拾妥帖。',
    favorite: '毛绒小熊、茶杯与阳光窗台',
    unlockLevel: 10,
    accent: [176, 166, 156],
    enemySkill: { name: '傲娇霸箱', desc: '直接跳上 1 只空闲箱子打盹占箱，逼你先收别类吵醒它' },
    partnerSkill: { name: '猫王威压', desc: '唤醒全部占箱懒猫 + 赶走场上捣乱猫并镇压 20 秒！' },
    lines: {
      pet: ['哼，只准摸三下…好吧再加两下', '毛发打理得很体面嘛~', '本喵勉强夸你一句舒服！'],
      feed: ['嗯，这批小鱼干品质上乘。', '看在这么美味的份上，原谅你啦！', '优雅进食中…真香！'],
      cheer: ['嗯，这才配得上本喵的客厅！', '优雅、利落、满分！', '连收气场全开呢~'],
      mischief: ['这件摆歪了，我“帮”你挪挪~', '傲娇猫爪出击！'],
      shoo: ['哼，本喵只是路过而已！', '优雅撤离，不失风度~'],
      sleep: ['蓬松云朵休眠中…Zzz', '午后茶歇时间…'],
    },
    diaries: [
      { minLevel: 1, title: '窗台审美课', text: '我才不是在等你回家呢，只是下午三点的阳光刚好照在窗台上。' },
      { minLevel: 2, title: '关于“连猫一起收”', text: '既然大家都想把我一起收进箱子，那我只好勉为其难住进你心里了。' },
      { minLevel: 4, title: '满分客厅认证', text: '有你在的客厅，每天都像刚晒过太阳的棉被一样柔软温暖。' },
    ],
  },
];

export interface CatBondTier {
  level: number;
  minXp: number;
  title: string;
}

export const CAT_BOND_TIERS: CatBondTier[] = [
  { level: 1, minXp: 0, title: '初相识' },
  { level: 2, minXp: 30, title: '熟络啦' },
  { level: 3, minXp: 80, title: '粘人精' },
  { level: 4, minXp: 150, title: '小棉袄' },
  { level: 5, minXp: 240, title: '灵魂猫搭子' },
];

export interface CatBondInfo {
  level: number;
  title: string;
  xp: number;
  nextXp: number;
  progress: number;
  isMax: boolean;
}

/** 根据猫咪亲密经验计算当前亲密等级与进度 */
export function catBondInfo(rawXp: number): CatBondInfo {
  const xp = Math.max(0, Math.floor(rawXp || 0));
  let idx = 0;
  for (let i = 0; i < CAT_BOND_TIERS.length; i++) {
    if (xp >= CAT_BOND_TIERS[i].minXp) idx = i;
  }
  const cur = CAT_BOND_TIERS[idx];
  const next = CAT_BOND_TIERS[idx + 1];
  if (!next) {
    return { level: cur.level, title: cur.title, xp, nextXp: cur.minXp, progress: 1, isMax: true };
  }
  const span = Math.max(1, next.minXp - cur.minXp);
  return {
    level: cur.level,
    title: cur.title,
    xp,
    nextXp: next.minXp,
    progress: Math.max(0, Math.min(1, (xp - cur.minXp) / span)),
    isMax: false,
  };
}

export function getCatProfile(catId: string): CatProfile {
  return CAT_PROFILES.find((c) => c.id === catId) || CAT_PROFILES[0];
}

export function pickCatLine(catId: string, kind: CatLineKind, seed = 0): string {
  const p = getCatProfile(catId);
  const arr = p.lines[kind] || p.lines.pet;
  const idx = Math.abs(Math.floor(seed)) % arr.length;
  return arr[idx];
}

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

/** 某只猫的出战大招所需充能件数（亲密度越高充能越快：Lv.1 需 7 件 → Lv.2 需 6 件 → Lv.4 需 5 件） */
export function partnerSkillCost(bondXp: number): number {
  const lv = catBondInfo(bondXp).level;
  if (lv >= 4) return 5;
  if (lv >= 2) return 6;
  return 7;
}

/** 某只猫是否已解锁（unlockedLevel 是“下一关可打的编号”，如通完第 4 关为 5） */
export function isCatUnlocked(profile: CatProfile, unlockedLevel: number): boolean {
  return unlockedLevel >= profile.unlockLevel;
}
