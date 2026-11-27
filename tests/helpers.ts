import type { ItemSpec, LevelData, BinSpec } from '../assets/scripts/logic/Types';

/** 测试用:快速造一个关卡 */
export function makeLevel(opts: {
  items: ItemSpec[];
  bins: BinSpec[];
  slotCapacity?: number;
  visibleBins?: number;
}): LevelData {
  return {
    id: 99,
    name: 'test',
    theme: 'livingroom',
    slotCapacity: opts.slotCapacity === undefined ? 5 : opts.slotCapacity,
    visibleBins: opts.visibleBins === undefined ? 3 : opts.visibleBins,
    bins: opts.bins,
    items: opts.items,
    cat: { enabled: false, intervalMin: 20, intervalMax: 30, maxMischief: 3 },
    stars: {
      two: { maxMischief: 2, maxPeakSlots: 4 },
      three: { maxMischief: 0, maxPeakSlots: 2 },
    },
  };
}

/** 测试用:造一件物品,默认互相不重叠(按序号横向错开) */
export function makeItem(id: string, category: string, n: number, layer = 0, x?: number, y?: number): ItemSpec {
  return {
    id,
    type: category + '_' + id,
    category,
    x: x === undefined ? 60 + (n % 5) * 120 : x,
    y: y === undefined ? 60 + Math.floor(n / 5) * 120 : y,
    layer,
  };
}

/** 可复现的伪随机数(固定种子,测试结果每次一致) */
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
