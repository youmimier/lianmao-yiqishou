import type { LevelData } from './Types';
import { GameState } from './GameState';
import type { Move } from './GameState';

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
