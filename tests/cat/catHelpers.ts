// tests/cat 共用的小工具:组装"游戏状态 + 测试替身 + 猫咪系统",以及几种构造关卡的快捷方式。

import { GameState } from '../../assets/scripts/logic/GameState';
import { solveState } from '../../assets/scripts/logic/Solver';
import { CatSystem } from '../../assets/scripts/logic/cat/CatSystem';
import type { CatTiming, CatHost } from '../../assets/scripts/logic/cat/CatTypes';
import type { SolvableCheck } from '../../assets/scripts/logic/cat/CatSafety';
import type { CatConfig, ItemSpec, LevelData } from '../../assets/scripts/logic/Types';
import { makeItem, makeLevel, makeRng } from '../helpers';
import { FakeCatHost } from './FakeCatHost';

/**
 * 正式接入时的安全检查写法:求解器说"可解"才算安全;
 * unsolvable 和 unknown(搜索超限)都按"不安全"处理,宁可不捣乱。
 */
export function solverCheck(host: CatHost): boolean {
  const game = (host as FakeCatHost).game;
  return solveState(game).verdict === 'solvable';
}

export interface CatRig {
  game: GameState;
  host: FakeCatHost;
  cat: CatSystem;
}

export interface CatRigOptions {
  seed?: number;
  timing?: Partial<CatTiming>;
  cat?: Partial<CatConfig>;
  canStillWin?: SolvableCheck;
}

/** 组装一套"游戏 + 猫"用于测试 */
export function makeCatRig(level: LevelData, opts: CatRigOptions = {}): CatRig {
  const config: CatConfig = {
    enabled: level.cat.enabled,
    intervalMin: level.cat.intervalMin,
    intervalMax: level.cat.intervalMax,
    maxMischief: level.cat.maxMischief,
  };
  if (opts.cat) {
    if (opts.cat.enabled !== undefined) config.enabled = opts.cat.enabled;
    if (opts.cat.intervalMin !== undefined) config.intervalMin = opts.cat.intervalMin;
    if (opts.cat.intervalMax !== undefined) config.intervalMax = opts.cat.intervalMax;
    if (opts.cat.maxMischief !== undefined) config.maxMischief = opts.cat.maxMischief;
  }
  const game = new GameState(level);
  const host = new FakeCatHost(game);
  const cat = new CatSystem({
    host,
    config,
    rng: makeRng(opts.seed === undefined ? 1 : opts.seed),
    canStillWin: opts.canStillWin === undefined ? solverCheck : opts.canStillWin,
    timing: opts.timing,
  });
  return { game, host, cat };
}

/** 一关"最普通的"测试关卡:4 件物品、2 只箱子、互相不遮挡 */
export function simpleLevel(over?: { items?: ItemSpec[]; slotCapacity?: number }): LevelData {
  const level = makeLevel({
    items: over && over.items ? over.items : [makeItem('a1', 'a', 0), makeItem('a2', 'a', 1), makeItem('b1', 'b', 2), makeItem('b2', 'b', 3)],
    bins: [
      { category: 'a', capacity: 2 },
      { category: 'b', capacity: 2 },
    ],
    slotCapacity: over && over.slotCapacity !== undefined ? over.slotCapacity : 5,
  });
  // 打开猫咪:判定间隔固定 20 秒,方便按时间断言
  level.cat = { enabled: true, intervalMin: 20, intervalMax: 20, maxMischief: 3 };
  return level;
}

/**
 * 按 0.1 秒的步长推进时间,直到 seconds 用完。
 * 返回期间产生的事件(按顺序),方便断言状态变化顺序。
 */
export function run(cat: CatSystem, seconds: number, step = 0.1): ReturnType<CatSystem['drainEvents']> {
  const events: ReturnType<CatSystem['drainEvents']> = [];
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(step, left);
    cat.update(dt);
    left -= dt;
    events.push(...cat.drainEvents());
  }
  return events;
}

/** 统计物品去向数量(用于"物品总数不变"的断言) */
export function countStatus(game: GameState): { board: number; slot: number; stored: number; total: number } {
  let board = 0;
  let slot = 0;
  let stored = 0;
  for (const s of game.itemStatus) {
    if (s === 'board') board++;
    else if (s === 'slot') slot++;
    else stored++;
  }
  return { board, slot, stored, total: board + slot + stored };
}

/** 一件关卡物品的坐标快照,用来确认"哪几件动过" */
export function positions(game: GameState): { x: number; y: number }[] {
  return game.items.map((it) => ({ x: it.x, y: it.y }));
}
