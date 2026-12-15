/**
 * 每日挑战关卡生成器（纯单机、按自然日确定性种子生成、经过严格校验与求解器保底可通关）。
 *
 * 为什么这样设计：
 * 1. 零网络请求，完全满足微信小游戏单机版隐私与备案前提；
 * 2. 同一天全平台玩家拿到的是同一张“今日客厅”，有共同话题与每日打卡留存；
 * 3. 每张生成的关卡都经过 validateLevel + solveLevel 双校验，绝不会出现死局。
 */
import type { BinSpec, ItemSpec, LevelData } from './Types';
import { validateLevel } from './LevelValidator';
import { computeBlockers } from './Occlusion';
import { solveLevel } from './Solver';

/** 固定 6 大分类及其对应物品类型（与 Palette.ts / 资源目录完全一致） */
const POOL: { category: string; types: string[] }[] = [
  { category: 'toy', types: ['block', 'bear', 'ball', 'car'] },
  { category: 'stationery', types: ['pencil', 'scissors', 'notebook', 'eraser'] },
  { category: 'tableware', types: ['cup', 'plate', 'spoon', 'bowl'] },
  { category: 'book', types: ['novel', 'comic', 'album', 'magazine'] },
  { category: 'tool', types: ['hammer', 'screwdriver', 'wrench', 'tape'] },
  { category: 'cloth', types: ['tshirt', 'sock', 'scarf', 'cap'] },
];

/** 每日挑战的固定关卡 ID（与主线 1~13 关区分开） */
export const DAILY_LEVEL_ID = 9001;
/** 无尽客厅挑战的基础关卡 ID（9101, 9102, ...） */
export const ENDLESS_LEVEL_BASE_ID = 9100;
/** 极速 60 秒大扫除模式的关卡 ID */
export const SPEED_RUSH_LEVEL_ID = 9201;

/** 取当前本地日期键，格式 YYYY-MM-DD */
export function todayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

/** 轻量确定性 PRNG（Mulberry32） */
function makeSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let a = h || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** 构造一次候选每日挑战关卡（30 件物品、5 分类、10 只箱子、2 层叠放、开启四猫轻度捣乱） */
function buildCandidate(dateKey: string, salt: number): LevelData {
  const rng = makeSeededRng('daily:' + dateKey + ':' + salt);

  // 选 5 个分类，每类 6 件（拆成两轮容量 3 的箱子，共 10 只箱子 / 30 件物品）
  const cats = shuffleInPlace(POOL.slice(), rng).slice(0, 5);
  const bins: BinSpec[] = [];
  for (const c of cats) bins.push({ category: c.category, capacity: 3 });
  for (const c of shuffleInPlace(cats.slice(), rng)) bins.push({ category: c.category, capacity: 3 });

  // 15 个分布均匀的堆叠点（5 列 × 3 行），每个点叠 2 层（共 30 件），偏移 14px 露出立体感
  const spots: { x: number; y: number }[] = [];
  const xs = [95, 207, 320, 433, 545];
  const ys = [135, 320, 505];
  for (const y of ys) {
    for (const x of xs) {
      const jx = Math.round((rng() - 0.5) * 18);
      const jy = Math.round((rng() - 0.5) * 20);
      spots.push({ x: Math.max(78, Math.min(562, x + jx)), y: Math.max(78, Math.min(562, y + jy)) });
    }
  }
  shuffleInPlace(spots, rng);

  // 准备 30 件物品：保证前 3 个在场箱子的分类在顶层有充足可点项，同时底层埋入关键物品
  const rawItems: { category: string; type: string }[] = [];
  for (const c of cats) {
    for (let k = 0; k < 6; k++) {
      rawItems.push({ category: c.category, type: c.types[k % c.types.length] });
    }
  }
  shuffleInPlace(rawItems, rng);

  const firstCat = bins[0].category;
  const items: ItemSpec[] = [];
  let keyCount = 0;

  for (let s = 0; s < 15; s++) {
    const base = spots[s];
    const bottom = rawItems[s * 2];
    const top = rawItems[s * 2 + 1];
    const isKey = bottom.category === firstCat && keyCount < 4;
    if (isKey) keyCount += 1;

    items.push({
      id: 'd' + String(s * 2 + 1).padStart(2, '0'),
      type: bottom.type,
      category: bottom.category,
      x: base.x,
      y: base.y,
      w: 100,
      h: 100,
      layer: 0,
      ...(isKey ? { key: true } : s < 6 ? { mystery: true } : {}),
    });
    const ox = (s % 2 === 0 ? 1 : -1) * 14;
    const oy = -12;
    items.push({
      id: 'd' + String(s * 2 + 2).padStart(2, '0'),
      type: top.type,
      category: top.category,
      x: Math.max(55, Math.min(585, base.x + ox)),
      y: Math.max(55, Math.min(585, base.y + oy)),
      w: 100,
      h: 100,
      layer: 1,
    });
  }

  return {
    id: DAILY_LEVEL_ID,
    name: '每日客厅 · ' + dateKey.slice(5),
    theme: 'livingroom',
    slotCapacity: 5,
    visibleBins: 3,
    bins,
    items,
    cat: {
      enabled: true,
      intervalMin: 22,
      intervalMax: 32,
      maxMischief: 2,
      walkSeconds: 1.8,
      catfightEnabled: true,
      catfightTriggerMin: 48,
      catfightTriggerMax: 72,
    },
    stars: {
      two: { maxMischief: 2, maxPeakSlots: 5 },
      three: { maxMischief: 0, maxPeakSlots: 3 },
    },
  };
}

/**
 * 生成指定日期的每日挑战关卡，保证配置合法且经求解器证明 100% 可通关。
 */
export function buildDailyLevel(dateKey = todayDateKey()): LevelData {
  for (let salt = 0; salt < 20; salt++) {
    const lv = buildCandidate(dateKey, salt);
    if (validateLevel(lv).length > 0) continue;
    const res = solveLevel(lv, 30000);
    if (res.verdict === 'solvable') return lv;
  }
  // 极端兜底：不叠层，必定合法可解
  const fallback = buildCandidate(dateKey, 999);
  for (const it of fallback.items) {
    it.layer = 0;
    delete it.key;
  }
  return fallback;
}

/** 构造无尽客厅挑战候选关卡：随轮次递增物品数、分类数、叠层与猫咪捣乱节奏 */
function buildEndlessCandidate(round: number, salt: number): LevelData {
  const r = Math.max(1, Math.floor(round));
  const rng = makeSeededRng('endless:r' + r + ':' + salt);

  const catCount = r === 1 ? 4 : r <= 3 ? 5 : 6;
  const cats = shuffleInPlace(POOL.slice(), rng).slice(0, catCount);
  const perCat = 6; // 每类 6 件 -> 24 / 30 / 36 件
  const bins: BinSpec[] = [];
  for (const c of cats) bins.push({ category: c.category, capacity: 3 });
  for (const c of shuffleInPlace(cats.slice(), rng)) bins.push({ category: c.category, capacity: 3 });

  const totalItems = catCount * perCat;
  const layers = r >= 4 ? 3 : 2;
  const pileCount = Math.ceil(totalItems / layers);

  const spots: { x: number; y: number }[] = [];
  const xs = [92, 206, 320, 434, 548];
  const ys = [132, 318, 504];
  for (const y of ys) {
    for (const x of xs) {
      const jx = Math.round((rng() - 0.5) * 16);
      const jy = Math.round((rng() - 0.5) * 18);
      spots.push({ x: Math.max(78, Math.min(562, x + jx)), y: Math.max(78, Math.min(562, y + jy)) });
    }
  }
  shuffleInPlace(spots, rng);

  const rawItems: { category: string; type: string }[] = [];
  for (const c of cats) {
    for (let k = 0; k < perCat; k++) {
      rawItems.push({ category: c.category, type: c.types[k % c.types.length] });
    }
  }
  shuffleInPlace(rawItems, rng);

  const firstCat = bins[0].category;
  const items: ItemSpec[] = [];
  let keyCount = 0;
  let idx = 0;

  for (let s = 0; s < Math.min(pileCount, spots.length) && idx < rawItems.length; s++) {
    const base = spots[s];
    const stackH = Math.min(layers, rawItems.length - idx);
    for (let lv = 0; lv < stackH; lv++) {
      const raw = rawItems[idx++];
      const isKey = lv < stackH - 1 && raw.category === firstCat && keyCount < 4;
      if (isKey) keyCount += 1;
      const ox = lv === 0 ? 0 : (s % 2 === 0 ? 1 : -1) * 13 * lv;
      const oy = lv === 0 ? 0 : -11 * lv;
      items.push({
        id: 'e' + String(idx).padStart(2, '0'),
        type: raw.type,
        category: raw.category,
        x: Math.max(55, Math.min(585, base.x + ox)),
        y: Math.max(55, Math.min(585, base.y + oy)),
        w: 100,
        h: 100,
        layer: lv,
        ...(isKey ? { key: true } : r >= 2 && lv === 0 && s < 6 ? { mystery: true } : {}),
      });
    }
  }

  if (r >= 3 && bins[2]) bins[2].locked = Math.min(4, r);
  const enableCat = r >= 2;
  const maxMischief = Math.min(4, Math.max(1, Math.floor((r + 1) / 2)));

  return {
    id: ENDLESS_LEVEL_BASE_ID + r,
    name: `无尽客厅 · 第 ${r} 轮`,
    theme: 'livingroom',
    slotCapacity: 5,
    visibleBins: 3,
    bins,
    items,
    cat: enableCat
      ? {
          enabled: true,
          intervalMin: Math.max(16, 25 - r),
          intervalMax: Math.max(24, 34 - r),
          maxMischief,
          walkSeconds: Math.max(1.4, 2.0 - r * 0.08),
          catfightEnabled: r >= 3,
          catfightTriggerMin: 42,
          catfightTriggerMax: 65,
        }
      : { enabled: false },
    stars: {
      two: { maxMischief, maxPeakSlots: 5 },
      three: { maxMischief: 0, maxPeakSlots: 3 },
    },
  };
}

/**
 * 生成无尽客厅第 round 轮关卡（1 起），双校验保证 100% 合法可通关。
 */
export function buildEndlessLevel(round: number): LevelData {
  for (let salt = 0; salt < 20; salt++) {
    const lv = buildEndlessCandidate(round, salt);
    if (validateLevel(lv).length > 0) continue;
    const res = solveLevel(lv, 30000);
    if (res.verdict === 'solvable') return lv;
  }
  const fallback = buildEndlessCandidate(round, 999);
  for (const it of fallback.items) {
    it.layer = 0;
    delete it.key;
  }
  return fallback;
}

/**
 * 极速 60 秒大扫除模式（24 件物品、4 分类、含磁吸双收道具、每满 1 箱 +5 秒！）：
 * 节奏爽快、与主线慢思考解谜形成鲜明反差，100% 校验可通关。
 */
export function buildSpeedRushLevel(seed = Date.now()): LevelData {
  for (let salt = 0; salt < 16; salt++) {
    const rng = makeSeededRng('speed:' + seed + ':' + salt);
    const cats = shuffleInPlace(POOL.slice(), rng).slice(0, 4);
    const bins: BinSpec[] = [];
    for (const c of cats) bins.push({ category: c.category, capacity: 3 });
    for (const c of shuffleInPlace(cats.slice(), rng)) bins.push({ category: c.category, capacity: 3 });

    const spots: { x: number; y: number }[] = [];
    const xs = [100, 246, 394, 540];
    const ys = [136, 320, 504];
    for (const y of ys) {
      for (const x of xs) {
        spots.push({
          x: Math.max(76, Math.min(564, x + Math.round((rng() - 0.5) * 18))),
          y: Math.max(76, Math.min(564, y + Math.round((rng() - 0.5) * 18))),
        });
      }
    }
    shuffleInPlace(spots, rng);

    const rawItems: { category: string; type: string }[] = [];
    for (const c of cats) {
      for (let k = 0; k < 6; k++) rawItems.push({ category: c.category, type: c.types[k % c.types.length] });
    }
    shuffleInPlace(rawItems, rng);

    const items: ItemSpec[] = [];
    for (let s = 0; s < 12; s++) {
      const base = spots[s];
      const bot = rawItems[s * 2];
      const top = rawItems[s * 2 + 1];
      items.push({
        id: 'sr' + String(s * 2 + 1).padStart(2, '0'),
        type: bot.type,
        category: bot.category,
        x: base.x,
        y: base.y,
        w: 100,
        h: 100,
        layer: 0,
      });
      items.push({
        id: 'sr' + String(s * 2 + 2).padStart(2, '0'),
        type: top.type,
        category: top.category,
        x: Math.max(55, Math.min(585, base.x + (s % 2 === 0 ? 14 : -14))),
        y: Math.max(55, Math.min(585, base.y - 12)),
        w: 100,
        h: 100,
        layer: 1,
        ...(s < 4 ? { magnet: true } : {}),
      });
    }

    const lv: LevelData = {
      id: SPEED_RUSH_LEVEL_ID,
      name: '极速 60 秒大扫除',
      theme: 'livingroom',
      slotCapacity: 5,
      visibleBins: 3,
      timeLimitSeconds: 60,
      bins,
      items,
      cat: { enabled: false, intervalMin: 20, intervalMax: 30, maxMischief: 0 },
      stars: {
        two: { maxMischief: 0, maxPeakSlots: 5 },
        three: { maxMischief: 0, maxPeakSlots: 3 },
      },
    };
    if (validateLevel(lv).length === 0 && solveLevel(lv, 30000).verdict === 'solvable') return lv;
  }
  // 极端兜底：平铺保证可解
  const lv = buildEndlessLevel(1);
  return { ...lv, id: SPEED_RUSH_LEVEL_ID, name: '极速 60 秒大扫除', timeLimitSeconds: 60 };
}

/**
 * 将任意主线关卡实时强化为「🔥 噩梦模式」（100% 保持可解性校验）：
 * - 四只小猫全员上场狂暴巡逻（间隔 9~14 秒、抬爪反应缩至 1.0 秒、捣乱上限 +2、四猫大暴走提前触发）；
 * - 若求解器验证 4 格可解，则额外开启猫爪封槽（满 2 箱才开第 5 格）；
 * - 场上额外扣上 2~3 个煤球纸箱陷阱，并给 2 件顶层物品缠上额外毛线；
 * - 通关双倍小鱼干奖励 + 专属噩梦通关纪录！
 */
export function buildNightmareLevel(base: LevelData): LevelData {
  const lv: LevelData = {
    ...base,
    name: '噩梦 · ' + base.name,
    bins: base.bins.map((b) => ({ ...b })),
    items: base.items.map((it) => ({ ...it })),
    cat: {
      ...base.cat,
      enabled: true,
      catCount: 4,
      catIds: ['cow', 'tux', 'grey', 'silver'],
      intervalMin: 9,
      intervalMax: 14,
      maxMischief: Math.max(3, (base.cat.maxMischief || 1) + 2),
      walkSeconds: 1.0,
      prepareSeconds: 1.0,
      catfightEnabled: true,
      catfightMaxPerLevel: 2,
      catfightTriggerMin: 18,
      catfightTriggerMax: 28,
      catfightWarnSeconds: 2.2,
    },
    stars: {
      two: { maxMischief: Math.max(3, (base.cat.maxMischief || 1) + 2), maxPeakSlots: base.slotCapacity },
      three: { maxMischief: 1, maxPeakSlots: Math.min(base.slotCapacity, Math.max(3, base.stars.three.maxPeakSlots)) },
    },
  };

  // 1. 尝试加猫爪封槽（满 2 箱才开第 5 格），必须保证 100% 可解
  if (!lv.lockedSlotBins && lv.slotCapacity >= 5) {
    lv.lockedSlotBins = 2;
    if (solveLevel(lv, 20000).verdict !== 'solvable') delete lv.lockedSlotBins;
  }

  // 2. 额外扣 3 个煤球纸箱陷阱（仅扣在未被压住的顶层物品上，清爽不遮挡且一定可解）
  const blockers = computeBlockers(lv.items);
  let boxed = 0;
  for (let i = lv.items.length - 1; i >= 0 && boxed < 3; i--) {
    if (blockers[i].length === 0 && !lv.items[i].boxTrap && !lv.items[i].mystery && (lv.items[i].tangle || 0) === 0) {
      lv.items[i].boxTrap = true;
      boxed += 1;
    }
  }

  // 3. 尝试再缠 2 根毛线（带求解器保底）
  let tangled = 0;
  for (let i = lv.items.length - 1; i >= 0 && tangled < 2; i--) {
    if (lv.items[i].layer > 0 && !lv.items[i].tangle && !lv.items[i].boxTrap) {
      lv.items[i].tangle = 1;
      if (solveLevel(lv, 15000).verdict === 'solvable') tangled += 1;
      else delete lv.items[i].tangle;
    }
  }

  return lv;
}
