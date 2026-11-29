// 关卡体检:关卡正式加入游戏前的自动验证(比 check-levels 更严格)。
// 用法:./tools/run.sh tools/audit-levels.ts [关卡号...]
// 不写关卡号就体检全部关卡。
//
// 每关检查这几件事:
//   1. 配置合法(物品不越界、分类数量与箱子容量吻合、关键物品确实被压住等)
//   2. 至少存在一条完整通关路径,并且把这条路回放一遍真的能赢
//   3. 暂存槽有余量:最少需要用到的格数 ≤ 容量 - 1(不允许"必须塞满 5 格才能过")
//   4. 星级条件自洽:三星要求不松于两星、不超过容量、也不比理论最优还苛刻
//   5. 分类箱轮换自洽:每个分类的箱子容量之和 = 该分类物品数;队列长度 ≥ 同时显示数
//   6. 猫咪捣乱安全(关卡开了猫才查):捣乱后物品不丢失不重复、局面仍然可解、次数不超过上限
//   7. 重新开始能恢复初始状态:新建两次游戏状态完全一致,玩过几步后重开也回到初始
//   8. 关键物品数量与位置合理(关卡没标就跳过)
// 任何一项不合格,退出码为 1。
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LevelData } from '../assets/scripts/logic/Types';
import { GameState } from '../assets/scripts/logic/GameState';
import { validateLevel } from '../assets/scripts/logic/LevelValidator';
import { isCovering } from '../assets/scripts/logic/Occlusion';
import { solveLevel, solveState } from '../assets/scripts/logic/Solver';
import { minSlotsNeeded } from './level-stats';
import { CatSystem } from '../assets/scripts/logic/cat/CatSystem';
import type { CatHost } from '../assets/scripts/logic/cat/CatTypes';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'data', 'levels');

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
  /** 警告项:只打印提醒,不影响体检结论(例如上线前必须改回的临时调试值) */
  warn?: boolean;
}

/** 可复现的伪随机数(固定种子,体检结果每次都一样) */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 物品守恒:每件物品只在一个地方,且箱子里的数量与已入箱件数一致 */
function itemsConserved(g: GameState): string {
  let board = 0;
  let slot = 0;
  let stored = 0;
  for (const st of g.itemStatus) {
    if (st === 'board') board++;
    else if (st === 'slot') slot++;
    else stored++;
  }
  if (board + slot + stored !== g.items.length) return '物品总数变了';
  if (slot !== g.slots.used) return '暂存槽件数与记录不一致';
  const filled = g.bins.fills.reduce((a, b) => a + b, 0);
  if (filled !== stored) return '箱子里的数量与已入箱件数不一致';
  return '';
}

/** 关卡实况:从开局按求解路线走,确认每一步都合法且最终胜利 */
function replaySolution(level: LevelData): string {
  const res = solveLevel(level);
  if (res.verdict !== 'solvable') return '找不到通关路径';
  const g = new GameState(level);
  for (const m of res.path) {
    if (!g.apply(m).ok) return '求解路线中有无法执行的步骤';
    const bad = itemsConserved(g);
    if (bad) return bad;
  }
  if (g.status !== 'won') return '按求解路线走完没有胜利';
  return '';
}

function auditRestart(level: LevelData): string {
  const a = new GameState(level);
  const b = new GameState(level);
  if (a.signature() !== b.signature()) return '两次新建的初始状态不一致';
  if (JSON.stringify(a.items) !== JSON.stringify(b.items)) return '两次新建的物品坐标不一致';
  const baseline = JSON.stringify(b.items);
  // 玩几步(用求解路线的头两步),再重开,应该完全回到初始
  const res = solveLevel(level);
  for (const m of res.path.slice(0, 2)) a.apply(m);
  const reopened = new GameState(level);
  if (JSON.stringify(reopened.items) !== baseline) return '玩过之后重开,物品坐标没有回到初始';
  if (reopened.signature() !== b.signature()) return '玩过之后重开,状态没有回到初始';
  return '';
}

/** 猫咪捣乱安全:让猫尽情捣乱,每次捣乱后检查守恒、可解性和次数上限 */
function auditCat(level: LevelData): { ok: boolean; detail: string } {
  if (!level.cat.enabled) return { ok: true, detail: '未启用(跳过)' };
  const g = new GameState(level);
  const rng = makeRng(20261127);
  const cat = new CatSystem({
    host: g,
    config: level.cat,
    rng,
    // 生产环境同样用求解器预判;这里给较小的搜索上限,避免体检太慢
    canStillWin: (h: CatHost) => solveState(h as GameState, 40000).verdict === 'solvable',
  });
  let mischief = 0;
  // 每步推进 1 秒,足够触发若干次 20~30 秒的判定
  for (let sec = 0; sec < 250 && !cat.isGone; sec++) {
    cat.update(1);
    for (const e of cat.drainEvents()) {
      if (e.type !== 'mischief') continue;
      mischief++;
      const bad = itemsConserved(g);
      if (bad) return { ok: false, detail: '第 ' + mischief + ' 次捣乱后' + bad };
      if (solveState(g, 40000).verdict !== 'solvable') return { ok: false, detail: '第 ' + mischief + ' 次捣乱后局面无解' };
    }
  }
  if (mischief > level.cat.maxMischief) return { ok: false, detail: '捣乱次数 ' + mischief + ' 超过上限 ' + level.cat.maxMischief };
  if (mischief === 0) return { ok: false, detail: '模拟 250 秒一次捣乱都没发生(判定间隔可能配错了)' };
  return { ok: true, detail: mischief + ' 次捣乱后仍然可解' };
}

function auditLevel(level: LevelData): CheckResult[] {
  const results: CheckResult[] = [];
  const push = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

  const errors = validateLevel(level);
  push('配置合法', errors.length === 0, errors.join(';'));

  // 临时调试值提醒(只警告、不判失败):猫咪判定间隔被调小,上线前必须改回 20~30
  if (level.cat.enabled && level.cat.intervalMin < 10) {
    results.push({
      name: '猫咪间隔',
      ok: true,
      warn: true,
      detail:
        '临时调试值 intervalMin / intervalMax = ' + level.cat.intervalMin + ' / ' + level.cat.intervalMax +
        ',设计值是 20 / 30,上线前必须改回(见 docs/status/A.md 的「临时改动清单」)',
    });
  }

  // 猫打架:触发窗被临时调小也提醒一次(同样只警告、不判失败)
  const fightOn = level.cat.enabled && level.cat.catfightEnabled !== false;
  const fightMin = level.cat.catfightTriggerMin === undefined ? 45 : level.cat.catfightTriggerMin;
  if (fightOn && fightMin < 20) {
    results.push({
      name: '打架触发窗',
      ok: true,
      warn: true,
      detail:
        '临时调试值 catfightTriggerMin / Max = ' + level.cat.catfightTriggerMin + ' / ' + level.cat.catfightTriggerMax +
        ',设计值是 45 / 75,上线前必须改回(见 docs/status/A.md 的「临时改动清单」)',
    });
  }

  // 打架最坏要连续跑多少次求解器,超过 12 次提示可能掉帧(只警告)
  if (fightOn && (level.cat.catfightAttemptsPerItem !== undefined || level.cat.catfightItemsMax !== undefined)) {
    const attempts = level.cat.catfightAttemptsPerItem === undefined ? 6 : level.cat.catfightAttemptsPerItem;
    const items = level.cat.catfightItemsMax === undefined ? 4 : level.cat.catfightItemsMax;
    if (attempts * items > 12) {
      results.push({
        name: '打架预判开销',
        ok: true,
        warn: true,
        detail: '最坏要连续跑 ' + attempts * items + ' 次求解器(' + attempts + ' × ' + items + ' 件),注意掉帧',
      });
    }
  }

  const replay = replaySolution(level);
  push('可通关且路线可回放', replay === '', replay);

  const minSlots = minSlotsNeeded(level);
  push(
    '暂存槽有余量',
    minSlots >= 0 && minSlots < level.slotCapacity,
    minSlots < 0
      ? '算不出最少暂存槽(无解或搜索超限)'
      : minSlots >= level.slotCapacity
        ? '必须占满 ' + minSlots + ' 格才能通关,没有容错空间'
        : '最少 ' + minSlots + ' 格 / 共 ' + level.slotCapacity + ' 格',
  );

  const starProblem =
    level.stars.three.maxPeakSlots > level.stars.two.maxPeakSlots
      ? '三星比两星还松'
      : level.stars.two.maxPeakSlots > level.slotCapacity
        ? '两星条件超过暂存槽容量'
        : level.stars.three.maxMischief > level.stars.two.maxMischief
          ? '三星允许的捣乱次数比两星还多'
          : level.stars.three.maxPeakSlots < minSlots
            ? '三星条件比理论最优还苛刻'
            : '';
  push('星级条件自洽', starProblem === '', starProblem);

  // 箱子轮换:每个分类容量之和 = 物品数;队列本身不能比同时显示数还短
  const itemCount: { [c: string]: number } = {};
  for (const it of level.items) itemCount[it.category] = (itemCount[it.category] || 0) + 1;
  const binCap: { [c: string]: number } = {};
  for (const b of level.bins) binCap[b.category] = (binCap[b.category] || 0) + b.capacity;
  const cats = new Set(Object.keys(itemCount).concat(Object.keys(binCap)));
  let binProblem = '';
  cats.forEach((c) => {
    if ((itemCount[c] || 0) !== (binCap[c] || 0)) binProblem = '分类 ' + c + ' 物品数与箱子容量不一致';
  });
  if (level.bins.length < level.visibleBins) binProblem = '箱子队列比同时显示数还短';
  push('分类箱轮换自洽', binProblem === '', binProblem);

  const catResult = auditCat(level);
  push('猫咪捣乱安全', catResult.ok, catResult.detail);

  const restart = auditRestart(level);
  push('重新开始恢复初始', restart === '', restart);

  // 关键物品:有标记就要求确实被压住(配置校验已查),这里只报数量
  const keys = level.items.filter((i) => i.key);
  let keyProblem = '';
  for (const it of keys) {
    if (!level.items.some((other) => other !== it && isCovering(other, it))) keyProblem = '关键物品 ' + it.id + ' 没被压住';
  }
  push('关键物品', keyProblem === '', keyProblem === '' ? keys.length + ' 件' : keyProblem);

  return results;
}

function main() {
  const only = process.argv.slice(2).map(Number).filter((n) => n > 0);
  const files = readdirSync(dir)
    .filter((f) => /^level_\d+\.json$/.test(f))
    .sort();
  let failed = 0;
  for (const f of files) {
    const level = JSON.parse(readFileSync(join(dir, f), 'utf8')) as LevelData;
    if (only.length > 0 && only.indexOf(level.id) < 0) continue;
    const results = auditLevel(level);
    const bad = results.filter((r) => !r.ok);
    if (bad.length > 0) failed++;
    console.log((bad.length === 0 ? '✔ ' : '✘ ') + '第 ' + level.id + ' 关 ' + level.name + '(' + level.items.length + ' 件)');
    for (const r of results) {
      const mark = !r.ok ? '✗' : r.warn ? '⚠' : '✓';
      console.log('    ' + mark + ' ' + r.name + (r.detail ? ':' + r.detail : ''));
    }
  }
  console.log(failed === 0 ? '体检通过:全部 ' + (only.length > 0 ? only.length : files.length) + ' 关' : failed + ' 关体检不通过,不能发布');
  process.exit(failed === 0 ? 0 : 1);
}

main();
