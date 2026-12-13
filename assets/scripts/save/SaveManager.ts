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
