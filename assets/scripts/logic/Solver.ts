import type { LevelData } from './Types';
import { GameState } from './GameState';
import type { Move } from './GameState';
import type { CatHost } from './cat/CatTypes';
import type { SolvableCheck } from './cat/CatSafety';

export interface SolveResult {
  /** solvable 能通关 / unsolvable 确定不能通关 / unknown 搜索量超限,无法确定 */
  verdict: 'solvable' | 'unsolvable' | 'unknown';
  /** 一条通关路径(solvable 时) */
  path: Move[];
  /** 搜索展开的状态数 */
  nodes: number;
}

/**
 * 求解器:用带记忆的深度优先搜索,判断关卡是否至少存在一种通关方法。
 * 用途:关卡校验工具、猫咪捣乱前的安全检查(保证捣乱不会造成死局)。
 *
 * 搜索时优先尝试"能直接入箱"的操作,绝大多数关卡很快就能找到解。
 * nodeLimit 是安全阀,防止极端关卡卡死;超限返回 unknown。
 */
export function solveState(start: GameState, nodeLimit = 200000): SolveResult {
  const dead = new Set<string>();
  let nodes = 0;
  let aborted = false;
  const path: Move[] = [];

  function dfs(g: GameState): boolean {
    if (g.status === 'won') return true;
    if (g.status === 'lost') return false;
    const key = g.signature();
    if (dead.has(key)) return false;
    if (++nodes > nodeLimit) {
      aborted = true;
      return false;
    }
    const moves = g.listMoves();
    // 入箱的操作排前面(暂存槽取出 > 场上直接入箱 > 放入暂存槽)
    const rank = (m: Move): number => {
      if (m.type === 'slot') return 0;
      return g.bins.canAccept(g.items[m.index].category) ? 1 : 2;
    };
    moves.sort((a, b) => rank(a) - rank(b));
    for (const m of moves) {
      const next = g.clone();
      next.apply(m);
      path.push(m);
      if (dfs(next)) return true;
      path.pop();
      if (aborted) return false;
    }
    dead.add(key);
    return false;
  }

  const first = start.clone();
  first.updateStatus();
  const ok = dfs(first);
  if (ok) return { verdict: 'solvable', path: path.slice(), nodes };
  return { verdict: aborted ? 'unknown' : 'unsolvable', path: [], nodes };
}

/** 从关卡数据直接求解 */
export function solveLevel(level: LevelData, nodeLimit = 200000): SolveResult {
  return solveState(new GameState(level), nodeLimit);
}

/**
 * 猫咪"捣乱前预判能不能继续通关"专用的安全入口(界面/猫咪系统一行接入,不用类型断言):
 *
 *   new CatSystem({ host, config, rng, canStillWin: makeSafeSolvableCheck() })
 *
 * 为什么要有它:求解器默认上限很大,极端情况下单次可能要几百毫秒,猫一行动就掉帧。
 * 这里把节点上限压到很小,并且定死一条规则——
 * **只有 'solvable' 才算安全;'unknown'(搜索超限)和 'unsolvable' 一律返回 false**,
 * 猫直接放弃这次捣乱。宁可少一次捣乱,也不能因为省时间放过一个死局。
 *
 * 默认上限 750 的依据(窗口 A 在本机实测,2026-11-27,样本是第 8/9/10 关的真实候选落点):
 *   - 500 个节点时,预判判"不确定"的比例约 10%,超过主控定的 ≤5% 门槛;
 *   - 750 个节点时约 4%,单次最坏约 85ms,两条门槛都满足;
 *   - 1000 节点以上判"不确定"的比例降到 3% 以下,但最坏耗时涨到 180ms 以上,不值。
 * 判"不确定"只是让猫换一个落点或放弃这次捣乱,是安全方向,所以这里选"刚好够用"的 750。
 * 这个上限只管"猫咪预判"这一条路径;Solver 本身的默认值、check-levels/audit-levels
 * 这些离线工具都不受影响 —— 离线工具慢一点没关系,必须给出确定答案。
 *
 * 传进来的不是真正的 GameState(比如测试替身)时也返回 false,避免对错误的对象求解。
 */
export function makeSafeSolvableCheck(nodeLimit = 750): SolvableCheck {
  return (host: CatHost): boolean => {
    if (!(host instanceof GameState)) return false;
    return solveState(host, nodeLimit).verdict === 'solvable';
  };
}
