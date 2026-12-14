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
    // 拍开纸箱陷阱是严格占优的零代价操作(不占暂存槽、不改箱子状态,只会解锁该物品):
    // 优先选拍开后能直接入箱的纸箱,避免多只纸箱排列组合引起搜索树无谓膨胀
    let unboxMove: Move | null = null;
    for (const m of moves) {
      if (m.type === 'item' && g.isBoxTrapped(m.index)) {
        if (!unboxMove || g.bins.canAccept(g.items[m.index].category)) {
          unboxMove = m;
          if (g.bins.canAccept(g.items[m.index].category)) break;
        }
      }
    }
    if (unboxMove) {
      const next = g.clone();
      next.apply(unboxMove);
      path.push(unboxMove);
      if (dfs(next)) return true;
      path.pop();
      dead.add(key);
      return false;
    }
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

/**
 * 智能提示:为玩家推荐当前局面的最优下一步操作。
 * 1. 先用带节点上限的求解器找一条确定能通关的路径,取第一步(数学上保证不会把玩家指进死胡同);
 * 2. 若超大关卡在预算内未搜出完整路径,按启发式择优:
 *    暂存槽可直接入箱 > 场上可直接入箱(优先能解锁下层关键物品) > 其余有效操作。
 * 绝不修改传入的 GameState。
 */
export function getSmartHint(state: GameState, nodeLimit = 1500): Move | null {
  if (state.status !== 'playing') return null;
  const moves = state.listMoves();
  if (moves.length === 0) return null;

  const solved = solveState(state, nodeLimit);
  if (solved.verdict === 'solvable' && solved.path.length > 0) {
    return solved.path[0];
  }

  // 启发式回退:优先清暂存槽,其次直接入箱并能解锁更多下层物品的场上项
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    let score = 0;
    if (m.type === 'slot') {
      score = 100;
    } else {
      const spec = state.items[m.index];
      const canBin = state.bins.canAccept(spec.category);
      score = canBin ? 60 : 10;
      // 如果移走它能解锁下层物品(尤其是关键物品),加分
      for (let j = 0; j < state.items.length; j++) {
        if (state.itemStatus[j] === 'board' && state.blockers[j].indexOf(m.index) >= 0) {
          score += state.items[j].key ? 25 : 8;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

export interface BoardShuffleMove {
  itemIndex: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

/**
 * 玩家道具「整理洗牌」：把场上仍在的物品位置重新洗牌（同层内互换或将当前箱子需要的物品尽量翻到更易拿的位置），
 * 并用求解器确认洗完后 100% 仍可通关！绝不会把玩家洗进死局。
 * 成功返回每件被挪动物品的起止坐标（用于播绚丽的洗牌飞行动画），失败返回空数组且不扣次数。
 */
export function shuffleBoardSafely(
  state: GameState,
  rng: () => number = Math.random,
  nodeLimit = 12000,
): BoardShuffleMove[] {
  if (!state.canShuffle()) return [];
  const board: number[] = [];
  for (let i = 0; i < state.items.length; i++) {
    if (state.itemStatus[i] === 'board') board.push(i);
  }
  if (board.length < 2) return [];

  // 收集当前场上所有坐标与层级槽位（保留原始格子点位与层数结构，洗完依然整洁不乱堆）
  const slotPoints = board.map((i) => ({ x: state.items[i].x, y: state.items[i].y, layer: state.items[i].layer }));

  for (let attempt = 0; attempt < 6; attempt++) {
    const trial = state.clone();
    const order = board.slice();
    // Fisher-Yates 洗牌；优先把能匹配当前在场箱子的物品放向高层槽位，真正帮到玩家！
    for (let k = order.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      const t = order[k];
      order[k] = order[j];
      order[j] = t;
    }
    // 槽位按 layer 从高到低排，前几个位置更倾向给当前箱子可收的物品
    const sortedSlots = slotPoints.slice().sort((a, b) => b.layer - a.layer);
    const matching: number[] = [];
    const others: number[] = [];
    for (const idx of order) {
      if (state.bins.canAccept(state.items[idx].category)) matching.push(idx);
      else others.push(idx);
    }
    const arranged = matching.concat(others);

    const coords: { index: number; x: number; y: number }[] = [];
    const newLayers: { index: number; layer: number }[] = [];
    for (let k = 0; k < arranged.length; k++) {
      const idx = arranged[k];
      const sp = sortedSlots[k];
      coords.push({ index: idx, x: sp.x, y: sp.y });
      newLayers.push({ index: idx, layer: sp.layer });
    }

    // 在克隆体上试摆并验证仍可解
    for (let k = 0; k < arranged.length; k++) {
      const idx = arranged[k];
      trial.items[idx].layer = newLayers[k].layer;
    }
    if (!trial.applyBoardShuffle(coords)) continue;
    if (solveState(trial, nodeLimit).verdict !== 'solvable') continue;

    // 验证通过！应用到真实状态并记录动画位移
    const moves: BoardShuffleMove[] = [];
    for (let k = 0; k < arranged.length; k++) {
      const idx = arranged[k];
      const from = { x: state.items[idx].x, y: state.items[idx].y };
      const to = { x: coords[k].x, y: coords[k].y };
      state.items[idx].layer = newLayers[k].layer;
      if (Math.hypot(to.x - from.x, to.y - from.y) > 2) {
        moves.push({ itemIndex: idx, from, to });
      }
    }
    state.applyBoardShuffle(coords);
    return moves;
  }

  return [];
}
