// 关卡难度统计工具:给每关算几个数,用来定难度曲线和星级条件。
// 用法:./tools/run.sh tools/level-stats.ts
// 输出:
//   物品数 / 分类数 / 箱子数
//   遮挡:最大堆叠深度、开局被压住的物品数、遮挡对数
//   最少暂存槽:能通关所需的最小暂存槽格数(等价于"最优玩法下暂存槽的峰值占用")
//   最短步数:求解器找到的第一条通关路线长度(上界,不是严格最短)
// 最少暂存槽的解释:把 slotCapacity 依次改成 0、1、2……重新求解,
// 第一个"能通关"的格数就是这关最少要用到的暂存槽数。格数越少越简单。
// 注意:没有遮挡的关卡这个数一定是 0(总能等到对应箱子出现再点)。
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ItemSpec, LevelData } from '../assets/scripts/logic/Types';
import { itemW, itemH } from '../assets/scripts/logic/Types';
import { computeBlockers, isCovering } from '../assets/scripts/logic/Occlusion';
import { solveLevel } from '../assets/scripts/logic/Solver';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'data', 'levels');

/** 求解时的搜索上限,防止某个关卡卡住 */
const NODE_LIMIT = 120000;

export interface LevelStats {
  id: number;
  name: string;
  items: number;
  categories: number;
  bins: number;
  /** 最大堆叠深度(同一位置上下叠了几件,1 表示完全没叠) */
  maxDepth: number;
  /** 开局被压住、不能点的物品数 */
  blockedAtStart: number;
  /** 有遮挡关系的物品对数 */
  coverPairs: number;
  /** 最少需要几格暂存槽才能通关;-1 表示没算出来(搜索超限) */
  minSlots: number;
  /** 求解器找到的通关路线步数;-1 表示无解 */
  solutionSteps: number;
}

/** 统计遮挡:最大堆叠深度、开局被压住的物品数、遮挡对数 */
export function occlusionStats(level: LevelData): { maxDepth: number; blockedAtStart: number; coverPairs: number } {
  const blockers = computeBlockers(level.items);
  let blockedAtStart = 0;
  for (const b of blockers) if (b.length > 0) blockedAtStart++;
  let coverPairs = 0;
  for (let i = 0; i < level.items.length; i++) {
    for (let j = i + 1; j < level.items.length; j++) {
      if (isCovering(level.items[i], level.items[j]) || isCovering(level.items[j], level.items[i])) coverPairs++;
    }
  }
  // 堆叠深度:同一堆里最多的物品数。堆的判定用"上层压住下层"的连通关系
  const parent = level.items.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (let i = 0; i < level.items.length; i++) {
    for (let j = i + 1; j < level.items.length; j++) {
      if (isCovering(level.items[i], level.items[j]) || isCovering(level.items[j], level.items[i])) {
        parent[find(i)] = find(j);
      }
    }
  }
  const groupSize: { [root: number]: number } = {};
  for (let i = 0; i < level.items.length; i++) {
    const r = find(i);
    groupSize[r] = (groupSize[r] || 0) + 1;
  }
  let maxDepth = 1;
  for (const k of Object.keys(groupSize)) maxDepth = Math.max(maxDepth, groupSize[Number(k)]);
  return { maxDepth, blockedAtStart, coverPairs };
}

/** 最少暂存槽格数:依次用 0..slotCapacity 的容量求解,第一个能通关的就是答案 */
export function minSlotsNeeded(level: LevelData): number {
  for (let k = 0; k <= level.slotCapacity; k++) {
    const res = solveLevel({ ...level, slotCapacity: k }, NODE_LIMIT);
    if (res.verdict === 'solvable') return k;
    if (res.verdict === 'unknown') return -1;
  }
  return -1;
}

export function statsOf(level: LevelData): LevelStats {
  const o = occlusionStats(level);
  const cats = new Set(level.items.map((i) => i.category));
  const res = solveLevel(level, NODE_LIMIT);
  return {
    id: level.id,
    name: level.name,
    items: level.items.length,
    categories: cats.size,
    bins: level.bins.length,
    maxDepth: o.maxDepth,
    blockedAtStart: o.blockedAtStart,
    coverPairs: o.coverPairs,
    minSlots: res.verdict === 'solvable' ? minSlotsNeeded(level) : -1,
    solutionSteps: res.verdict === 'solvable' ? res.path.length : -1,
  };
}

/** 物品是否越界、尺寸是否为整数等,只给调试用 */
export function boundsOf(items: ItemSpec[]): string {
  let minX = 1e9;
  let maxX = -1e9;
  for (const it of items) {
    minX = Math.min(minX, it.x - itemW(it) / 2);
    maxX = Math.max(maxX, it.x + itemW(it) / 2);
  }
  return 'x 范围 ' + Math.round(minX) + '~' + Math.round(maxX);
}

function main() {
  const files = readdirSync(dir).filter((f) => /^level_\d+\.json$/.test(f)).sort();
  const rows: LevelStats[] = [];
  for (const f of files) {
    const level = JSON.parse(readFileSync(join(dir, f), 'utf8')) as LevelData;
    rows.push(statsOf(level));
  }
  const head = ['关卡', '物品', '分类', '箱子', '最大堆叠', '开局被压', '遮挡对数', '最少暂存槽', '路线步数'];
  const table = rows.map((r) => [
    String(r.id),
    String(r.items),
    String(r.categories),
    String(r.bins),
    String(r.maxDepth),
    String(r.blockedAtStart),
    String(r.coverPairs),
    r.minSlots < 0 ? '?' : String(r.minSlots),
    r.solutionSteps < 0 ? '?' : String(r.solutionSteps),
  ]);
  const widths = head.map((h, i) => Math.max(h.length * 2, ...table.map((row) => row[i].length)));
  const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.length));
  console.log(head.map((h, i) => pad(h, widths[i])).join('  '));
  for (const row of table) console.log(row.map((c, i) => pad(c, widths[i])).join('  '));
  const bad = rows.filter((r) => r.minSlots < 0);
  if (bad.length > 0) {
    console.log('有 ' + bad.length + ' 关没算出最少暂存槽(无解或搜索超限)');
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('level-stats.ts')) main();
