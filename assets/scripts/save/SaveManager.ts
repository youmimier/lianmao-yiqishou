import { sys } from 'cc';

/**
 * 存档管理(单机版)。
 *
 * 设计约束来自 docs/requests/D-to-C-03-存档与隐私边界.md:
 * 1. 只走本地存储,只用 `wx.setStorageSync/getStorageSync`(微信)或 `sys.localStorage`(浏览器/编辑器)。
 * 2. 严禁任何"个人信息类"接口(不要 getUserInfo / getLocation / 开放数据域 …),
 *    这样后台才能勾"承诺未处理用户任何个人信息"。
 * 3. 其它任何文件都不许直接碰存储,一律走本模块。
 * 4. 存储满、被清理、内容损坏时不能让游戏崩,最多退回默认存档。
 * 5. 存档带版本号,以后加字段能迁移。
 */

/** 存档格式版本。以后字段有增减就 +1,并在 sanitize() 里处理老存档 */
export const SAVE_VERSION = 1;

/** 存档键名。带游戏名前缀,避免和同域其它页面撞车 */
const SAVE_KEY = 'lianmao_yiqishou_save';

/** 单关成绩 */
export interface LevelRecord {
  /** 历史最好星级 0~3,0 表示没通关过 */
  stars: number;
  /** 历史最少操作数,0 表示没有记录 */
  moves: number;
}

/** 整份存档 */
export interface SaveData {
  version: number;
  /** 已解锁到第几关(1 起) */
  unlockedLevel: number;
  /** 每关成绩,键是关卡 id(数字转成字符串) */
  levels: { [levelId: string]: LevelRecord };
  /** 音效开关(点击、收纳、通关这类短音) */
  soundOn: boolean;
  /** 音乐开关(背景音乐),现在还没有音乐文件,先把开关存好 */
  musicOn: boolean;
  /** 音量 0~1,音效和音乐共用 */
  volume: number;
  /** 轻震动反馈开关（移动端提升手感） */
  hapticOn: boolean;
  /** 生涯统计：累计驱赶猫咪次数（猫咪图鉴展示） */
  catsShooed: number;
  /** 生涯统计：累计撸猫次数（猫咪图鉴展示） */
  catsPetted: number;
  /** 每日挑战最近完成日期 YYYY-MM-DD */
  dailyDoneDate: string;
  /** 每日挑战连续打卡天数 */
  dailyStreak: number;
  /** 单机小鱼干数量（喂猫、解锁客厅小物） */
  fish: number;
  /** 每只猫的亲密度经验 */
  catBond: { [catId: string]: number };
  /** 已领取奖励的成就 ID 列表 */
  claimedAchievements: string[];
  /** 已解锁的客厅装饰小物 ID 列表 */
  unlockedDecors: string[];
  /** 历史最高连续入箱连击 */
  maxCombo: number;
  /** 无尽挑战历史最高通过轮次 */
  endlessBestRound: number;
  /** 极速 60 秒大扫除历史最快用时（秒，0 = 尚未通关） */
  speedBestSec: number;
  /** 当前选择的出战猫搭档（cow / tux / grey / silver） */
  activePartnerCat: string;
  /** 已在「🔥 噩梦模式」通关的主线关卡 ID 列表 */
  nightmareCleared: number[];
}

/** 一份全新的存档 */
function defaultData(): SaveData {
  return {
    version: SAVE_VERSION,
    unlockedLevel: 1,
    levels: {},
    soundOn: true,
    musicOn: true,
    volume: 0.7,
    hapticOn: true,
    catsShooed: 0,
    catsPetted: 0,
    dailyDoneDate: '',
    dailyStreak: 0,
    fish: 30,
    catBond: { cow: 0, tux: 0, grey: 0, silver: 0 },
    claimedAchievements: [],
    unlockedDecors: [],
    maxCombo: 0,
    endlessBestRound: 0,
    speedBestSec: 0,
    activePartnerCat: 'cow',
    nightmareCleared: [],
  };
}

/** 最小存储接口,微信和浏览器各实现一份 */
interface StorageLike {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/**
 * 微信小游戏环境:优先用 wx.*。
 * 用"有没有这个函数"判断环境,Cocos 已帮你把 sys.localStorage 适配到 wx,但我们仍然显式优先走 wx.*,
 * 避免真机和编辑器行为不一致。
 */
function wxStorage(): StorageLike | null {
  const g = globalThis as unknown as { wx?: { getStorageSync?: (k: string) => unknown; setStorageSync?: (k: string, v: string) => void } };
  const wx = g.wx;
  if (!wx || typeof wx.getStorageSync !== 'function' || typeof wx.setStorageSync !== 'function') return null;
  return {
    get(key: string): string | null {
      const v = wx.getStorageSync!(key);
      // 微信在键不存在时返回空字符串
      return typeof v === 'string' && v.length > 0 ? v : null;
    },
    set(key: string, value: string): void {
      wx.setStorageSync!(key, value);
    },
  };
}

/** 浏览器 / 编辑器预览环境 */
function browserStorage(): StorageLike | null {
  try {
    const ls = sys.localStorage;
    if (!ls) return null;
    return {
      get: (key: string) => ls.getItem(key),
      set: (key: string, value: string) => ls.setItem(key, value),
    };
  } catch (e) {
    // 隐私模式等情况下访问 localStorage 可能直接抛错
    return null;
  }
}

/** 挑一个能用的存储;都没有时返回 null,存档退化成"本次运行内有效" */
function pickStorage(): StorageLike | null {
  return wxStorage() || browserStorage();
}

/** 把任意读到的内容清洗成一份合法存档,坏字段一律退回默认值 */
function sanitize(raw: unknown): SaveData {
  const out = defaultData();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<SaveData> & { levels?: { [k: string]: unknown } };

  if (typeof r.soundOn === 'boolean') out.soundOn = r.soundOn;
  if (typeof r.musicOn === 'boolean') out.musicOn = r.musicOn;
  if (typeof r.hapticOn === 'boolean') out.hapticOn = r.hapticOn;
  if (typeof r.catsShooed === 'number' && isFinite(r.catsShooed)) out.catsShooed = Math.max(0, Math.floor(r.catsShooed));
  if (typeof r.catsPetted === 'number' && isFinite(r.catsPetted)) out.catsPetted = Math.max(0, Math.floor(r.catsPetted));
  if (typeof r.dailyDoneDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dailyDoneDate)) out.dailyDoneDate = r.dailyDoneDate;
  if (typeof r.dailyStreak === 'number' && isFinite(r.dailyStreak)) out.dailyStreak = Math.max(0, Math.floor(r.dailyStreak));
  if (typeof r.fish === 'number' && isFinite(r.fish)) out.fish = Math.max(0, Math.floor(r.fish));
  if (typeof r.maxCombo === 'number' && isFinite(r.maxCombo)) out.maxCombo = Math.max(0, Math.floor(r.maxCombo));
  if (typeof r.endlessBestRound === 'number' && isFinite(r.endlessBestRound)) out.endlessBestRound = Math.max(0, Math.floor(r.endlessBestRound));
  if (typeof r.speedBestSec === 'number' && isFinite(r.speedBestSec)) out.speedBestSec = Math.max(0, Math.round(r.speedBestSec * 10) / 10);
  if (typeof r.activePartnerCat === 'string' && ['cow', 'tux', 'grey', 'silver'].includes(r.activePartnerCat)) {
    out.activePartnerCat = r.activePartnerCat;
  }
  if (Array.isArray(r.nightmareCleared)) {
    out.nightmareCleared = r.nightmareCleared.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0);
  }
  if (r.catBond && typeof r.catBond === 'object') {
    for (const cid of ['cow', 'tux', 'grey', 'silver']) {
      const v = Number((r.catBond as Record<string, unknown>)[cid]);
      if (isFinite(v) && v >= 0) out.catBond[cid] = Math.floor(v);
    }
  }
  if (Array.isArray(r.claimedAchievements)) {
    out.claimedAchievements = r.claimedAchievements.filter((x): x is string => typeof x === 'string' && x.length > 0);
  }
  if (Array.isArray(r.unlockedDecors)) {
    out.unlockedDecors = r.unlockedDecors.filter((x): x is string => typeof x === 'string' && x.length > 0);
  }
  if (typeof r.volume === 'number' && isFinite(r.volume)) {
    // 老存档没有这个字段时保留默认 0.7;有但越界(被改过)就夹回 0~1
    out.volume = Math.max(0, Math.min(1, r.volume));
  }
  if (typeof r.unlockedLevel === 'number' && isFinite(r.unlockedLevel)) {
    out.unlockedLevel = Math.max(1, Math.floor(r.unlockedLevel));
  }
  if (r.levels && typeof r.levels === 'object') {
    for (const key of Object.keys(r.levels)) {
      const item = r.levels[key] as Partial<LevelRecord> | null;
      if (!item || typeof item !== 'object') continue;
      const stars = Math.floor(Number(item.stars));
      const moves = Math.floor(Number(item.moves));
      out.levels[key] = {
        stars: isFinite(stars) ? Math.max(0, Math.min(3, stars)) : 0,
        moves: isFinite(moves) && moves > 0 ? moves : 0,
      };
    }
  }
  return out;
}

class SaveManagerImpl {
  private data: SaveData = defaultData();
  private storage: StorageLike | null = pickStorage();
  private loaded = false;
  /** 最近一次读档是否因为内容损坏而重置(界面想提示时可用) */
  brokenOnLoad = false;

  /** 第一次用到时真正去读,失败就退回默认存档,绝不抛错 */
  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.storage) return;
    let text: string | null = null;
    try {
      text = this.storage.get(SAVE_KEY);
    } catch (e) {
      this.brokenOnLoad = true;
      return;
    }
    if (!text) return; // 第一次玩,没有存档是正常的
    try {
      const parsed = JSON.parse(text);
      this.data = sanitize(parsed);
    } catch (e) {
      // 内容损坏(半截写入、被改过、编码乱了):退回默认,不崩
      console.warn('[SaveManager] 存档内容损坏,已重置为默认存档');
      this.brokenOnLoad = true;
      this.data = defaultData();
    }
  }

  /** 只读取当前存档(不会写盘) */
  get(): SaveData {
    this.ensureLoaded();
    return this.data;
  }

  /** 某一关的历史最好星级;没通关过返回 0 */
  getBestStars(levelId: number): number {
    const rec = this.get().levels[String(levelId)];
    return rec ? rec.stars : 0;
  }

  /** 某一关的历史最少操作数;没记录返回 0 */
  getBestMoves(levelId: number): number {
    const rec = this.get().levels[String(levelId)];
    return rec ? rec.moves : 0;
  }

  /**
   * 记录一次通关。只保留更好的成绩,然后解锁下一关并立刻写盘。
   * 写盘失败(比如存储满)只打日志,不影响这一局继续玩。
   */
  recordWin(levelId: number, stars: number, moves: number): void {
    const d = this.get();
    const key = String(levelId);
    const old = d.levels[key];
    const s = Math.max(0, Math.min(3, Math.floor(stars)));
    const m = Math.max(0, Math.floor(moves));
    if (!old || s > old.stars || (s === old.stars && (old.moves === 0 || m < old.moves))) {
      d.levels[key] = { stars: s, moves: m };
    }
    if (levelId + 1 > d.unlockedLevel) d.unlockedLevel = levelId + 1;
    this.flush();
  }

  /** 某一关是否已解锁(第 1 关默认解锁,通关第 N 关解锁 N+1) */
  isLevelUnlocked(levelId: number): boolean {
    return levelId <= this.get().unlockedLevel;
  }

  /** 全部已获总星数 */
  getTotalStars(): number {
    const levels = this.get().levels;
    let sum = 0;
    for (const k of Object.keys(levels)) sum += levels[k].stars || 0;
    return sum;
  }

  setSoundOn(on: boolean): void {
    this.get().soundOn = !!on;
    this.flush();
  }

  setMusicOn(on: boolean): void {
    this.get().musicOn = !!on;
    this.flush();
  }

  setHapticOn(on: boolean): void {
    this.get().hapticOn = !!on;
    this.flush();
  }

  /** 记录一次成功驱赶猫咪 */
  recordCatShooed(): void {
    this.get().catsShooed += 1;
    this.flush();
  }

  /** 记录一次撸猫互动 */
  recordCatPetted(): void {
    this.get().catsPetted += 1;
    this.flush();
  }

  /** 记录当日每日挑战通关，自动维护连续打卡天数 */
  recordDailyWin(dateKey: string): void {
    const d = this.get();
    if (d.dailyDoneDate === dateKey) return;
    // 判断是否为昨天，若是则连胜 +1，否则从 1 开始
    const prev = d.dailyDoneDate;
    let isConsecutive = false;
    if (prev) {
      const t1 = Date.parse(prev + 'T00:00:00Z');
      const t2 = Date.parse(dateKey + 'T00:00:00Z');
      if (isFinite(t1) && isFinite(t2) && Math.round((t2 - t1) / 86400000) === 1) {
        isConsecutive = true;
      }
    }
    d.dailyStreak = isConsecutive ? d.dailyStreak + 1 : 1;
    d.dailyDoneDate = dateKey;
    this.flush();
  }

  /** 当日每日挑战是否已完成 */
  isDailyDone(dateKey: string): boolean {
    return this.get().dailyDoneDate === dateKey;
  }

  /** 获得小鱼干 */
  addFish(amount: number): void {
    const n = Math.floor(Number(amount));
    if (!isFinite(n) || n <= 0) return;
    this.get().fish += n;
    this.flush();
  }

  /** 消耗小鱼干（余额不足返回 false） */
  spendFish(amount: number): boolean {
    const n = Math.floor(Number(amount));
    if (!isFinite(n) || n <= 0) return false;
    const d = this.get();
    if (d.fish < n) return false;
    d.fish -= n;
    this.flush();
    return true;
  }

  /** 增加指定猫咪的亲密度经验，返回最新经验值 */
  addCatBond(catId: string, xp: number): number {
    const n = Math.floor(Number(xp));
    const d = this.get();
    const cur = d.catBond[catId] || 0;
    if (!isFinite(n) || n <= 0) return cur;
    d.catBond[catId] = cur + n;
    this.flush();
    return d.catBond[catId];
  }

  getCatBond(catId: string): number {
    return this.get().catBond[catId] || 0;
  }

  /** 领取成就奖励，已领过返回 false */
  claimAchievement(id: string, rewardFish: number): boolean {
    const d = this.get();
    if (d.claimedAchievements.includes(id)) return false;
    d.claimedAchievements.push(id);
    if (rewardFish > 0) d.fish += Math.floor(rewardFish);
    this.flush();
    return true;
  }

  /** 解锁客厅小物装饰 */
  unlockDecor(id: string, costFish: number): boolean {
    const d = this.get();
    if (d.unlockedDecors.includes(id)) return false;
    if (d.fish < costFish) return false;
    d.fish -= costFish;
    d.unlockedDecors.push(id);
    this.flush();
    return true;
  }

  recordMaxCombo(streak: number): void {
    const n = Math.floor(Number(streak));
    const d = this.get();
    if (isFinite(n) && n > d.maxCombo) {
      d.maxCombo = n;
      this.flush();
    }
  }

  recordEndlessRound(round: number): void {
    const n = Math.floor(Number(round));
    const d = this.get();
    if (isFinite(n) && n > d.endlessBestRound) {
      d.endlessBestRound = n;
      this.flush();
    }
  }

  recordSpeedClear(elapsedSec: number): void {
    const s = Math.max(1, Math.round(Number(elapsedSec) * 10) / 10);
    const d = this.get();
    if (isFinite(s) && (d.speedBestSec <= 0 || s < d.speedBestSec)) {
      d.speedBestSec = s;
      this.flush();
    }
  }

  setActivePartnerCat(catId: string): void {
    if (!['cow', 'tux', 'grey', 'silver'].includes(catId)) return;
    this.get().activePartnerCat = catId;
    this.flush();
  }

  recordNightmareClear(levelId: number): void {
    const d = this.get();
    if (d.nightmareCleared.indexOf(levelId) < 0) {
      d.nightmareCleared.push(levelId);
      this.flush();
    }
  }

  isNightmareCleared(levelId: number): boolean {
    return this.get().nightmareCleared.indexOf(levelId) >= 0;
  }

  getThreeStarCount(): number {
    const levels = this.get().levels;
    let n = 0;
    for (const k of Object.keys(levels)) if ((levels[k].stars || 0) >= 3) n += 1;
    return n;
  }

  getClearedCount(): number {
    return Object.keys(this.get().levels).length;
  }

  /** 音量 0~1。越界的值直接夹住,免得写进存档一个非法值 */
  setVolume(v: number): void {
    const n = Number(v);
    this.get().volume = isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.7;
    this.flush();
  }

  /** 清空存档(以后做"重置进度"按钮时用) */
  reset(): void {
    this.ensureLoaded();
    this.data = defaultData();
    this.flush();
  }

  /** 真正写盘。所有异常都在这里吞掉,游戏不会因为存档而崩 */
  private flush(): void {
    if (!this.storage) return; // 没有可用存储时,只在内存里保留本次运行的进度
    try {
      this.storage.set(SAVE_KEY, JSON.stringify(this.data));
    } catch (e) {
      console.warn('[SaveManager] 存档写入失败(可能是存储空间已满),本局仍可继续');
    }
  }
}

/** 全局唯一的存档入口。任何地方要用存档都只 import 这个 */
export const SaveManager = new SaveManagerImpl();
