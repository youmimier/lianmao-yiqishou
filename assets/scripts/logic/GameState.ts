import type { GameStatus, ItemSpec, ItemStatus, LevelData } from './Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from './Types';
import { BinQueue } from './BinQueue';
import { SlotBuffer } from './SlotBuffer';
import { computeBlockers } from './Occlusion';

/** 每关临时暂存槽的合计上限(看广告加槽 + 看广告复活,各 1 格,合计 +2) */
export const MAX_BONUS_SLOTS = 2;
/** 每次"看广告"给的格数(两个入口都是 +1) */
export const SLOTS_PER_GRANT = 1;
/** 每关免费撤回次数上限(防止手机误触直接功亏一篑,又不至于让解谜失去策略性) */
export const MAX_UNDOS_PER_LEVEL = 2;
/** 每关免费洗牌整理次数上限 */
export const MAX_SHUFFLES_PER_LEVEL = 1;

/** 单步撤回快照(只记录玩家一步操作前的轻量状态,clone() 时不复制以保证求解器零开销) */
interface UndoSnapshot {
  itemStatus: ItemStatus[];
  itemTangle: number[];
  itemRevealed: boolean[];
  itemBoxTrap: boolean[];
  bins: BinQueue;
  slots: SlotBuffer;
  moveCount: number;
  peakSlots: number;
  binsToUnlockSlot: number;
  bonus: number;
  lastItemIndex: number;
}

/** 一步操作:点场上的物品,或点暂存槽里的物品 */
export interface Move {
  type: 'item' | 'slot';
  /** type=item 时是物品下标;type=slot 时是格子号 */
  index: number;
}

/** 捣乱猫施放专属技能后的结果 */
export interface EnemyCatSkillResult {
  catId: string;
  skillName: string;
  affectedItems: number[];
  lockedBinPos: number;
}

/** 玩家出战猫搭档施放主动大招后的结果 */
export interface PartnerSkillResult {
  ok: boolean;
  skillName: string;
  autoCollected: { itemIndex: number; from: 'board' | 'slot'; slotIndex?: number; binPos: number; binCompleted: boolean }[];
  unboxed: number[];
  revealed: number[];
  untangled: number[];
  unlockedBins: number[];
  extraUndo: boolean;
  freezeCatSeconds: number;
  status: GameStatus;
}
/** 点击的结果,界面根据它播放动画 */
export interface TapResult {
  ok: boolean;
  /** 失败原因(ok=false 时) */
  reason?: 'not-playing' | 'blocked' | 'tangled' | 'not-on-board' | 'slot-empty' | 'slot-full' | 'no-bin';
  /** 物品去向(unbox = 拍开煤球纸箱陷阱) */
  kind?: 'bin' | 'slot' | 'unbox';
  /** 被操作的物品下标 */
  itemIndex?: number;
  /** 进入的显示位(kind=bin)或格子号(kind=slot) */
  target?: number;
  /** 该物品放入后箱子是否装满(kind=bin) */
  binCompleted?: boolean;
  /** 箱子装满后该位置换上的新箱子队列序号,-1 表示位置变空 */
  nextEntry?: number;
  /** 本次操作后,因为上层物品被拿走而新解锁的物品下标 */
  unlocked?: number[];
  /** 本次操作后刚被拆开的神秘盲盒物品下标 */
  revealed?: number[];
  /** 本次入箱后刚刚完全解开毛线缠绕的物品下标 */
  untangled?: number[];
  /** 本次入箱后刚叫醒懒猫解锁的箱子显示位 */
  unlockedBins?: number[];
  /** 猫薄荷磁吸顺带拉入箱子的第二件物品信息 */
  magnetPulled?: { itemIndex: number; from: 'board' | 'slot'; slotIndex?: number };
  /** 本次满箱是否刚好解开了猫爪封印的暂存槽 */
  slotUnlocked?: boolean;
  /** 本次操作后的游戏状态 */
  status?: GameStatus;
}

/**
 * 一局游戏的全部规则状态。纯逻辑,不涉及任何画面。
 * 界面只做两件事:把玩家点击传给 tapItem / tapSlot;根据返回结果播放动画。
 *
 * 规则摘要:
 * 1. 只有"没被压住"的场上物品可以点击。
 * 2. 点击物品:对应分类的箱子正在显示且没满 → 直接入箱;否则放入暂存槽;槽满则点击无效。
 * 3. 点击暂存槽里的物品:若此刻有对应分类的箱子可收 → 入箱;否则无效。
 * 4. 每次操作后检查:全部入箱 → 胜利;没有任何有效操作 → 失败。
 *    "槽满"本身不等于失败,只有"槽满且没有任何有效操作"才失败。
 */
export class GameState {
  readonly level: LevelData;
  /**
   * 物品列表。这是关卡物品的**副本**:猫咪扒拉会改 x/y,
   * 不能改到关卡原始数据(否则用同一个 LevelData 重开一局会从被挪过的位置开始)。
   */
  items: ItemSpec[];
  /** 每件物品当前位置:board 场上 / slot 暂存槽 / stored 已入箱 */
  itemStatus: ItemStatus[];
  /** 每件物品剩余的毛线团缠绕层数(0 = 未缠绕) */
  itemTangle: number[];
  /** 神秘盲盒物品是否已被拆开揭晓 */
  itemRevealed: boolean[];
  /** 神秘盲盒是否已被玩家点击“摇盒探测”得知所属类别 */
  itemPeeked: boolean[];
  /** 煤球纸箱陷阱状态(true = 被扣在纸箱下,点一下拍开纸箱再拿取) */
  itemBoxTrap: boolean[];
  /**
   * 压住每件物品的物品下标。正常游戏过程中不变;
   * 猫咪扒拉改坐标后会整份重算并替换(不原地修改,避免影响共享它的克隆)。
   */
  blockers: number[][];
  bins: BinQueue;
  slots: SlotBuffer;
  status: GameStatus;
  /** 统计:有效操作次数、暂存槽历史最大占用数(用于星级评价) */
  moveCount: number;
  peakSlots: number;
  /** 统计:猫咪捣乱次数(阶段三使用) */
  mischiefCount: number;
  /** 猫爪封槽剩余需要装满的箱子数(0 = 全部暂存槽已可用) */
  binsToUnlockSlot: number;
  /** 本关临时增加的暂存槽格数(看广告获得,只在本关有效,重开归零) */
  private bonus = 0;
  /** 两个入口各自是否已经用过:游戏中主动加槽 / 失败后复活 */
  private usedInGameGrant: boolean;
  private usedReviveGrant: boolean;
  /** 撤回历史栈(仅记录真实对局步骤,clone() 时清空,绝不拖慢求解器) */
  private undoStack: UndoSnapshot[];
  /** 本关已使用的撤回次数 */
  private undoUsed: number;
  /** 本关由团子大招等额外赠送的撤回次数 */
  private bonusUndos: number;
  /** 本关已使用的洗牌整理次数 */
  private shuffleUsed: number;

  constructor(level: LevelData, shared?: { blockers: number[][] }) {
    this.level = level;
    this.items = level.items.map((it) => ({ ...it }));
    this.itemStatus = this.items.map(() => 'board' as ItemStatus);
    this.itemTangle = this.items.map((it) => (it.tangle && it.tangle > 0 ? Math.floor(it.tangle) : 0));
    this.blockers = shared ? shared.blockers : computeBlockers(this.items);
    this.itemRevealed = this.items.map((it, idx) => !it.mystery || this.blockers[idx].length === 0);
    this.itemPeeked = this.items.map(() => false);
    this.itemBoxTrap = this.items.map((it) => it.boxTrap === true);
    this.bins = new BinQueue(level.bins, level.visibleBins);
    const lockSlotBins = level.lockedSlotBins && level.lockedSlotBins > 0 && level.slotCapacity >= 2
      ? Math.floor(level.lockedSlotBins)
      : 0;
    this.binsToUnlockSlot = lockSlotBins;
    this.slots = new SlotBuffer(lockSlotBins > 0 ? level.slotCapacity - 1 : level.slotCapacity);
    this.status = 'playing';
    this.moveCount = 0;
    this.peakSlots = 0;
    this.mischiefCount = 0;
    this.usedInGameGrant = false;
    this.usedReviveGrant = false;
    this.undoStack = [];
    this.undoUsed = 0;
    this.bonusUndos = 0;
    this.shuffleUsed = 0;
  }

  /** 复制一份状态(求解器和"预判"使用)。关卡数据与遮挡关系共享,不复制 */
  clone(): GameState {
    const g = new GameState(this.level, { blockers: this.blockers });
    // 位置可能被猫咪改过,不能从关卡数据重新拷,要拷当前状态
    g.items = this.items.map((it) => ({ ...it }));
    g.itemStatus = this.itemStatus.slice();
    g.itemTangle = this.itemTangle.slice();
    g.itemRevealed = this.itemRevealed.slice();
    g.itemBoxTrap = this.itemBoxTrap.slice();
    g.bins = this.bins.clone();
    g.slots = this.slots.clone();
    g.status = this.status;
    g.moveCount = this.moveCount;
    g.peakSlots = this.peakSlots;
    g.mischiefCount = this.mischiefCount;
    g.binsToUnlockSlot = this.binsToUnlockSlot;
    // 临时槽和"用过哪个入口"也要一起复制,否则克隆出来的容量不对(猫咪预判会误判)
    g.bonus = this.bonus;
    g.usedInGameGrant = this.usedInGameGrant;
    g.usedReviveGrant = this.usedReviveGrant;
    return g;
  }

  /** 场上是否仍有压住它的物品 */
  isBlocked(i: number): boolean {
    for (const b of this.blockers[i]) {
      if (this.itemStatus[b] === 'board') return true;
    }
    return false;
  }

  /** 物品是否仍被毛线团缠绕 */
  tangleOf(i: number): number {
    return this.itemTangle[i] || 0;
  }

  /** 物品是否处于神秘盲盒未揭晓状态 */
  isMysteryHidden(i: number): boolean {
    return !this.itemRevealed[i] && this.isBlocked(i);
  }

  /** 神秘盲盒是否已被玩家“摇盒探测”知晓类别 */
  isMysteryPeeked(i: number): boolean {
    return this.isMysteryHidden(i) && this.itemPeeked[i] === true;
  }

  /**
   * 摇一摇问号盲盒：零消耗探测盲盒内物品的大类（不占暂存槽、不扣步数），
   * 让玩家能凭局部线索做策略判断，告别纯盲猜！
   */
  peekMysteryItem(i: number): { ok: boolean; category?: string; alreadyPeeked?: boolean } {
    if (this.status !== 'playing') return { ok: false };
    if (this.itemStatus[i] !== 'board' || !this.isMysteryHidden(i)) return { ok: false };
    const already = this.itemPeeked[i] === true;
    this.itemPeeked[i] = true;
    return { ok: true, category: this.items[i].category, alreadyPeeked: already };
  }

  /**
   * 懒猫占箱自然打盹倒计时推进：自然醒来减 1 层锁（到 0 即完全离开），
   * 与「往其它箱子收物品加速吵醒」组成双渠道唤醒机制。
   */
  wakeLockedBinStep(binPos: number): { woke: boolean; remainingLock: number } {
    if (this.status !== 'playing') return { woke: false, remainingLock: 0 };
    const e = this.bins.positions[binPos];
    if (e === undefined || e < 0 || this.bins.locks[e] <= 0) return { woke: false, remainingLock: 0 };
    this.bins.locks[e] -= 1;
    const left = this.bins.locks[e];
    this.updateStatus();
    return { woke: left === 0, remainingLock: left };
  }

  /** 物品是否正被煤球扣在纸箱陷阱里 */
  isBoxTrapped(i: number): boolean {
    return this.itemBoxTrap[i] === true;
  }

  /** 物品当前是否可点击(在场上、没被压住、且没有毛线缠绕) */
  isTappable(i: number): boolean {
    return this.itemStatus[i] === 'board' && !this.isBlocked(i) && this.itemTangle[i] <= 0;
  }

  /** 还没入箱的物品数 */
  get remaining(): number {
    let n = 0;
    for (const s of this.itemStatus) if (s !== 'stored') n++;
    return n;
  }

  /** 点击场上物品 */
  tapItem(i: number): TapResult {
    if (this.status !== 'playing') return { ok: false, reason: 'not-playing' };
    if (this.itemStatus[i] !== 'board') return { ok: false, reason: 'not-on-board' };
    if (this.isBlocked(i)) return { ok: false, reason: 'blocked' };
    if (this.itemTangle[i] > 0) return { ok: false, reason: 'tangled' };

    // 煤球纸箱陷阱：先拍飞纸箱露出物品，不占暂存槽
    if (this.itemBoxTrap[i]) {
      this.pushUndoSnapshot(i);
      this.itemBoxTrap[i] = false;
      this.moveCount += 1;
      this.updateStatus();
      return { ok: true, kind: 'unbox', itemIndex: i, status: this.status };
    }

    const spec = this.items[i];
    const binPos = this.bins.findPosition(spec.category);
    if (binPos < 0 && !this.slots.hasSpace) {
      return { ok: false, reason: 'slot-full' };
    }
    this.pushUndoSnapshot(i);
    let result: TapResult;
    if (binPos >= 0) {
      result = this.putIntoBin(i, binPos);
    } else {
      const slotIndex = this.slots.add(i);
      this.itemStatus[i] = 'slot';
      if (this.slots.used > this.peakSlots) this.peakSlots = this.slots.used;
      result = { ok: true, kind: 'slot', itemIndex: i, target: slotIndex };
    }
    return this.finishMove(i, result);
  }

  /** 点击暂存槽里的物品 */
  tapSlot(slotIndex: number): TapResult {
    if (this.status !== 'playing') return { ok: false, reason: 'not-playing' };
    const i = this.slots.slots[slotIndex];
    if (i === undefined || i < 0) return { ok: false, reason: 'slot-empty' };

    const binPos = this.bins.findPosition(this.items[i].category);
    if (binPos < 0) return { ok: false, reason: 'no-bin' };
    this.pushUndoSnapshot(i);
    this.slots.take(slotIndex);
    const result = this.putIntoBin(i, binPos);
    return this.finishMove(i, result);
  }

  /** 记录撤回快照(只在正常对局保留最近若干步,防止长局内存增长) */
  private pushUndoSnapshot(itemIndex: number): void {
    this.undoStack.push({
      itemStatus: this.itemStatus.slice(),
      itemTangle: this.itemTangle.slice(),
      itemRevealed: this.itemRevealed.slice(),
      itemBoxTrap: this.itemBoxTrap.slice(),
      bins: this.bins.clone(),
      slots: this.slots.clone(),
      moveCount: this.moveCount,
      peakSlots: this.peakSlots,
      binsToUnlockSlot: this.binsToUnlockSlot,
      bonus: this.bonus,
      lastItemIndex: itemIndex,
    });
    if (this.undoStack.length > 10) this.undoStack.shift();
  }

  /** 本关剩余可用撤回次数 */
  get undosLeft(): number {
    return Math.max(0, MAX_UNDOS_PER_LEVEL + this.bonusUndos - this.undoUsed);
  }

  /** 当前是否允许撤回上一步(进行中 + 有历史步 + 有剩余次数) */
  canUndo(): boolean {
    return this.status === 'playing' && this.undoStack.length > 0 && this.undosLeft > 0;
  }

  /**
   * 撤回最近一步玩家操作。
   * 只恢复物品去向、箱子进度、暂存槽占用、步数与峰值;
   * 不重置猫咪捣乱次数、不收回已获得的临时暂存槽(扩容格子保留为空),保证规则公平且物品守恒。
   * 返回被撤回的物品下标,失败返回 -1。
   */
  undo(): number {
    if (!this.canUndo()) return -1;
    const snap = this.undoStack.pop()!;
    this.itemStatus = snap.itemStatus;
    this.itemTangle = snap.itemTangle;
    this.itemRevealed = snap.itemRevealed;
    this.itemBoxTrap = snap.itemBoxTrap;
    this.bins = snap.bins;
    // 若快照之后玩家通过看广告增加了临时槽,撤回时仅保留广告扩容空格,同时精准还原猫爪封槽状态
    const extraAdCaps = Math.max(0, this.bonus - snap.bonus);
    this.slots = snap.slots;
    for (let k = 0; k < extraAdCaps; k++) this.slots.addSlot();
    this.binsToUnlockSlot = snap.binsToUnlockSlot;
    this.moveCount = snap.moveCount;
    this.peakSlots = snap.peakSlots;
    this.undoUsed += 1;
    this.updateStatus();
    return snap.lastItemIndex;
  }

  /** 本关剩余可用洗牌整理次数 */
  get shufflesLeft(): number {
    return Math.max(0, MAX_SHUFFLES_PER_LEVEL - this.shuffleUsed);
  }

  /** 当前是否允许使用“整理洗牌”(进行中 + 有剩余次数 + 场上至少 2 件物品) */
  canShuffle(): boolean {
    if (this.status !== 'playing' || this.shufflesLeft <= 0) return false;
    let onBoard = 0;
    for (const s of this.itemStatus) if (s === 'board') onBoard++;
    return onBoard >= 2;
  }

  /**
   * 应用一组已验证安全的场上新坐标并消耗 1 次整理次数。
   * 仅由安全整理入口(Solver.shuffleBoardSafely)调用;不改物品去向,只重排坐标与遮挡。
   */
  /** 重算遮挡后，任何不再被压住的盲盒物品自动揭晓 */
  private syncRevealed(): void {
    for (let j = 0; j < this.items.length; j++) {
      if (!this.itemRevealed[j] && this.itemStatus[j] === 'board' && !this.isBlocked(j)) {
        this.itemRevealed[j] = true;
      }
    }
  }

  applyBoardShuffle(coords: { index: number; x: number; y: number }[]): boolean {
    if (!this.canShuffle() || coords.length === 0) return false;
    for (const c of coords) {
      if (this.itemStatus[c.index] !== 'board') return false;
      const spec = this.items[c.index];
      spec.x = c.x;
      spec.y = c.y;
    }
    this.blockers = computeBlockers(this.items);
    this.syncRevealed();
    this.shuffleUsed += 1;
    this.updateStatus();
    return true;
  }

  /**
   * 猫咪扒拉:把场上物品挪到新的中心点坐标。
   * 只改坐标,不改物品去向(board / slot / stored 一个都不动),然后重算遮挡与胜负。
   * 返回是否成功。以下情况返回 false 且不改任何状态:
   * 游戏已结束、下标非法、物品不在场上、坐标越界或不是有限数。
   * 注意:这里不做可解性检查,调用方(猫咪系统)执行前会先用 Solver 预判。
   */
  relocateItem(index: number, x: number, y: number): boolean {
    if (this.status !== 'playing') return false;
    if (!Number.isInteger(index) || index < 0 || index >= this.items.length) return false;
    if (this.itemStatus[index] !== 'board') return false;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const spec = this.items[index];
    const hw = itemW(spec) / 2;
    const hh = itemH(spec) / 2;
    if (x - hw < 0 || x + hw > ROOM_WIDTH || y - hh < 0 || y + hh > ROOM_HEIGHT) return false;
    if (spec.x === x && spec.y === y) return true;
    spec.x = x;
    spec.y = y;
    // 遮挡跟坐标有关,整份重算;整体替换数组,免得改到克隆共享的那一份
    this.blockers = computeBlockers(this.items);
    this.syncRevealed();
    this.updateStatus();
    return true;
  }

  /** 内部:一步推进场上毛线松开 1 层，返回刚完全解开的下标 */
  private loosenTangles(): number[] {
    const untangled: number[] = [];
    for (let j = 0; j < this.items.length; j++) {
      if (this.itemStatus[j] === 'board' && this.itemTangle[j] > 0) {
        this.itemTangle[j] -= 1;
        if (this.itemTangle[j] === 0) untangled.push(j);
      }
    }
    return untangled;
  }

  /**
   * 5 连收「猫神时刻」热力爆发：
   * 免费帮玩家解开场上全部毛线 1 层，并让在场打盹懒猫距离醒来再减 1！
   */
  triggerFeverBoost(): { untangled: number[]; unlockedBins: number[] } {
    if (this.status !== 'playing') return { untangled: [], unlockedBins: [] };
    const untangled = this.loosenTangles();
    const unlockedBins: number[] = [];
    for (let p = 0; p < this.bins.positions.length; p++) {
      const e = this.bins.positions[p];
      if (e >= 0 && this.bins.locks[e] > 0) {
        this.bins.locks[e] -= 1;
        if (this.bins.locks[e] === 0) unlockedBins.push(p);
      }
    }
    this.updateStatus();
    return { untangled, unlockedBins };
  }

  /**
   * 捣乱猫专属绝招（在猫咪完成扒拉后由对局触发，全部带安全检查绝不造死局）：
   * - cow (奥利奥·飞毛腿乱堆): 给 1 件可点物品缠上 1 层毛线
   * - tux (煤球·纸箱扣盖术): 给至多 2 件场上物品扣上纸箱陷阱(需先拍开)
   * - grey (团子·毛线大缠绕): 给至多 2 件可点物品各缠上 1 层毛线
   * - silver (汤圆·傲娇霸箱): 跳上 1 只空闲在场箱子打盹(lock=2)，保证至少留 1 只可用箱
   */
  applyEnemyCatSkill(catId: string, canStillWin?: (trial: GameState) => boolean): EnemyCatSkillResult {
    const out: EnemyCatSkillResult = { catId, skillName: '', affectedItems: [], lockedBinPos: -1 };
    if (this.status !== 'playing') return out;
    const isSafe = (trial: GameState): boolean => (canStillWin ? canStillWin(trial) : trial.hasValidMove());

    if (catId === 'tux') {
      out.skillName = '纸箱扣盖术';
      for (let i = 0; i < this.items.length && out.affectedItems.length < 2; i++) {
        if (this.itemStatus[i] === 'board' && !this.isBlocked(i) && !this.itemBoxTrap[i] && this.itemTangle[i] <= 0) {
          this.itemBoxTrap[i] = true;
          out.affectedItems.push(i);
        }
      }
      return out;
    }

    if (catId === 'silver') {
      out.skillName = '傲娇霸箱';
      let openCount = 0;
      for (let p = 0; p < this.bins.positions.length; p++) {
        const e = this.bins.positions[p];
        if (e >= 0 && this.bins.locks[e] === 0) openCount += 1;
      }
      if (openCount >= 2) {
        for (let p = this.bins.positions.length - 1; p >= 0; p--) {
          const e = this.bins.positions[p];
          if (e < 0 || this.bins.locks[e] > 0) continue;
          const trial = this.clone();
          trial.bins.locks[e] = 2;
          if (isSafe(trial)) {
            this.bins.locks[e] = 2;
            out.lockedBinPos = p;
            break;
          }
        }
      }
      return out;
    }

    // cow (1 件缠线) / grey (2 件缠线)
    const maxTargets = catId === 'grey' ? 2 : 1;
    out.skillName = catId === 'grey' ? '毛线大缠绕' : '飞毛腿乱堆';
    for (let i = 0; i < this.items.length && out.affectedItems.length < maxTargets; i++) {
      if (this.itemStatus[i] !== 'board' || this.isBlocked(i) || this.itemTangle[i] > 0 || this.itemBoxTrap[i]) continue;
      const trial = this.clone();
      trial.itemTangle[i] = 1;
      if (isSafe(trial)) {
        this.itemTangle[i] = 1;
        out.affectedItems.push(i);
      }
    }
    return out;
  }

  /**
   * 玩家出战猫搭档主动大招：
   * - cow (奥利奥·旋风双收): 自动把至多 2 件可收物品直接吸进对应箱子
   * - tux (煤球·透视拆箱): 拆开全场纸箱陷阱 & 揭晓所有神秘盲盒，并自动收 1 件可收物品
   * - grey (团子·快刀剪毛线): 剪断全场所有毛线缠绕，并额外赠送 +1 次撤回
   * - silver (汤圆·猫王威压): 唤醒全部占箱懒猫，并返回 20 秒镇压猫咪时长
   */
  castPartnerSkill(catId: string): PartnerSkillResult {
    const res: PartnerSkillResult = {
      ok: false,
      skillName: '',
      autoCollected: [],
      unboxed: [],
      revealed: [],
      untangled: [],
      unlockedBins: [],
      extraUndo: false,
      freezeCatSeconds: 0,
      status: this.status,
    };
    if (this.status !== 'playing') return res;

    const autoCollectOne = (allowBuried = false): boolean => {
      // 优先清暂存槽里可入箱的物品
      for (let s = 0; s < this.slots.slots.length; s++) {
        const idx = this.slots.slots[s];
        if (idx < 0) continue;
        const binPos = this.bins.findPosition(this.items[idx].category);
        if (binPos < 0) continue;
        this.slots.take(s);
        const put = this.bins.put(binPos);
        this.itemStatus[idx] = 'stored';
        for (const u of this.loosenTangles()) if (res.untangled.indexOf(u) < 0) res.untangled.push(u);
        for (const b of put.unlockedBins) if (res.unlockedBins.indexOf(b) < 0) res.unlockedBins.push(b);
        if (put.completed && this.binsToUnlockSlot > 0) {
          this.binsToUnlockSlot -= 1;
          if (this.binsToUnlockSlot === 0) this.slots.addSlot();
        }
        res.autoCollected.push({ itemIndex: idx, from: 'slot', slotIndex: s, binPos, binCompleted: put.completed });
        return true;
      }
      // 其次吸走场上可点击且可入箱的物品（优先非纸箱陷阱）
      for (let pass = 0; pass < (allowBuried ? 2 : 1); pass++) {
        for (let i = 0; i < this.items.length; i++) {
          if (this.itemStatus[i] !== 'board') continue;
          if (pass === 0 && (!this.isTappable(i) || this.itemBoxTrap[i])) continue;
          const binPos = this.bins.findPosition(this.items[i].category);
          if (binPos < 0) continue;
          this.itemBoxTrap[i] = false;
          this.itemTangle[i] = 0;
          this.itemRevealed[i] = true;
          const put = this.bins.put(binPos);
          this.itemStatus[i] = 'stored';
          for (const u of this.loosenTangles()) if (res.untangled.indexOf(u) < 0) res.untangled.push(u);
          for (const b of put.unlockedBins) if (res.unlockedBins.indexOf(b) < 0) res.unlockedBins.push(b);
          if (put.completed && this.binsToUnlockSlot > 0) {
            this.binsToUnlockSlot -= 1;
            if (this.binsToUnlockSlot === 0) this.slots.addSlot();
          }
          this.syncRevealed();
          res.autoCollected.push({ itemIndex: i, from: 'board', binPos, binCompleted: put.completed });
          return true;
        }
      }
      return false;
    };

    if (catId === 'cow') {
      res.skillName = '旋风双收';
      const got1 = autoCollectOne(true);
      const got2 = autoCollectOne(true);
      res.ok = got1 || got2;
    } else if (catId === 'tux') {
      res.skillName = '透视拆箱';
      for (let i = 0; i < this.items.length; i++) {
        if (this.itemStatus[i] !== 'board') continue;
        if (this.itemBoxTrap[i]) {
          this.itemBoxTrap[i] = false;
          res.unboxed.push(i);
        }
        if (!this.itemRevealed[i]) {
          this.itemRevealed[i] = true;
          res.revealed.push(i);
        }
      }
      const got = autoCollectOne(true);
      res.ok = res.unboxed.length > 0 || res.revealed.length > 0 || got;
    } else if (catId === 'grey') {
      res.skillName = '快刀剪毛线';
      for (let i = 0; i < this.items.length; i++) {
        if (this.itemStatus[i] === 'board' && this.itemTangle[i] > 0) {
          this.itemTangle[i] = 0;
          res.untangled.push(i);
        }
      }
      this.bonusUndos += 1;
      res.extraUndo = true;
      res.ok = true;
    } else {
      res.skillName = '猫王威压';
      for (let p = 0; p < this.bins.positions.length; p++) {
        const e = this.bins.positions[p];
        if (e >= 0 && this.bins.locks[e] > 0) {
          this.bins.locks[e] = 0;
          res.unlockedBins.push(p);
        }
      }
      res.freezeCatSeconds = 20;
      res.ok = true;
    }

    if (res.ok && res.autoCollected.length > 0) {
      // 大招已直接吸走物品，清空此前撤回栈防止玩家撤回抹除大招结果却无法退还充能
      this.undoStack = [];
    }
    this.updateStatus();
    res.status = this.status;
    return res;
  }

  /** 内部:物品入箱（支持猫薄荷磁吸双收、松开毛线、推进懒猫占箱、满箱解开猫爪封槽） */
  private putIntoBin(i: number, binPos: number): TapResult {
    const spec = this.items[i];
    let put = this.bins.put(binPos);
    this.itemStatus[i] = 'stored';
    const untangled = this.loosenTangles();
    const unlockedBins = put.unlockedBins.slice();
    let completed = put.completed;
    let nextEntry = put.nextEntry;
    let magnetPulled: { itemIndex: number; from: 'board' | 'slot'; slotIndex?: number } | undefined;

    // 猫薄荷磁吸：若本件带 magnet 且箱子还未装满，顺手再磁吸 1 件同类可拿物品（优先暂存槽，其次场上）
    if (spec.magnet && !completed) {
      let pullIdx = -1;
      let pullFrom: 'board' | 'slot' = 'board';
      let pullSlot = -1;
      for (let s = 0; s < this.slots.slots.length; s++) {
        const si = this.slots.slots[s];
        if (si >= 0 && si !== i && this.items[si].category === spec.category) {
          pullIdx = si;
          pullFrom = 'slot';
          pullSlot = s;
          break;
        }
      }
      if (pullIdx < 0) {
        for (let j = 0; j < this.items.length; j++) {
          if (j !== i && this.isTappable(j) && !this.itemBoxTrap[j] && this.items[j].category === spec.category) {
            pullIdx = j;
            pullFrom = 'board';
            break;
          }
        }
      }
      if (pullIdx >= 0) {
        if (pullFrom === 'slot') this.slots.take(pullSlot);
        const put2 = this.bins.put(binPos);
        this.itemStatus[pullIdx] = 'stored';
        for (const u of this.loosenTangles()) if (untangled.indexOf(u) < 0) untangled.push(u);
        for (const b of put2.unlockedBins) if (unlockedBins.indexOf(b) < 0) unlockedBins.push(b);
        completed = put2.completed;
        nextEntry = put2.nextEntry;
        magnetPulled = pullFrom === 'slot'
          ? { itemIndex: pullIdx, from: 'slot', slotIndex: pullSlot }
          : { itemIndex: pullIdx, from: 'board' };
      }
    }

    let slotUnlocked = false;
    if (completed && this.binsToUnlockSlot > 0) {
      this.binsToUnlockSlot -= 1;
      if (this.binsToUnlockSlot === 0) {
        this.slots.addSlot();
        slotUnlocked = true;
      }
    }

    return {
      ok: true,
      kind: 'bin',
      itemIndex: i,
      target: binPos,
      binCompleted: completed,
      nextEntry,
      untangled,
      unlockedBins,
      ...(magnetPulled ? { magnetPulled } : {}),
      ...(slotUnlocked ? { slotUnlocked: true } : {}),
    };
  }

  /** 内部:一步操作完成后的统一收尾——计数、解锁与盲盒拆箱列表、胜负判定 */
  private finishMove(i: number, result: TapResult): TapResult {
    this.moveCount += 1;
    const removed = [i];
    if (result.magnetPulled && result.magnetPulled.from === 'board') {
      removed.push(result.magnetPulled.itemIndex);
    }
    const unlocked: number[] = [];
    const revealed: number[] = [];
    for (let j = 0; j < this.items.length; j++) {
      if (this.itemStatus[j] !== 'board') continue;
      let touched = false;
      for (const rm of removed) {
        if (this.blockers[j].indexOf(rm) >= 0) { touched = true; break; }
      }
      if (touched && !this.isBlocked(j)) {
        unlocked.push(j);
        if (!this.itemRevealed[j]) {
          this.itemRevealed[j] = true;
          revealed.push(j);
        }
      }
    }
    result.unlocked = unlocked;
    result.revealed = revealed;
    this.updateStatus();
    result.status = this.status;
    return result;
  }

  /**
   * 重新判定胜负。
   * 胜利:所有物品都已入箱。
   * 失败:没有任何有效操作(见 listMoves)。
   */
  updateStatus(): GameStatus {
    if (this.status !== 'playing') return this.status;
    if (this.remaining === 0) {
      this.status = 'won';
    } else if (!this.hasValidMove()) {
      this.status = 'lost';
    }
    return this.status;
  }

  // ===== 看广告获得的临时暂存槽(规则见 docs/requests/D-to-A-临时暂存槽与复活.md)=====

  /** 本关已经拿到的临时暂存槽格数(0~2,只在本关有效,重开/换关归零) */
  get bonusSlots(): number {
    return this.bonus;
  }

  /**
   * 现在能不能再加一格临时暂存槽。
   * 两个入口各只能用一次:游戏进行中一次(加槽),失败后一次(复活)。
   * 界面拿它决定按钮要不要点亮,但真正的校验在 grantTemporarySlots 里。
   */
  canGrantTemporarySlots(): boolean {
    if (this.bonus >= MAX_BONUS_SLOTS) return false;
    if (this.status === 'playing') return !this.usedInGameGrant;
    if (this.status === 'lost') return !this.usedReviveGrant;
    return false; // 已胜利,没有再加槽的意义
  }

  /** 当前是否可以"看广告复活"(失败状态 + 复活入口还没用过) */
  canRevive(): boolean {
    return this.status === 'lost' && this.canGrantTemporarySlots();
  }

  /**
   * 给本关暂存槽临时加 n 格。游戏进行中调用 = 主动加槽;失败后调用 = 复活。
   * 每个入口每关只能用一次、每次只能 +1,合计最多 +2。
   *
   * 返回 false 且完全不改状态的情况:
   *   n 不是正整数、这个入口已经用过、总上限已到、已胜利、
   *   或者加完格子局面依然无解(这时会把格子回滚,不白扣玩家的次数)。
   */
  grantTemporarySlots(n: number): boolean {
    if (!Number.isInteger(n) || n < 1) return false;
    if (!this.canGrantTemporarySlots()) return false;
    // 每个入口只给 SLOTS_PER_GRANT 格,一次要更多就是调用方弄错了
    if (n !== SLOTS_PER_GRANT) return false;

    const before = this.status;
    // 失败状态是"算出来的"(见 updateStatus):先回到 playing 才允许它重新判定
    this.status = 'playing';
    this.slots.addSlot();
    this.bonus += 1;
    if (before === 'lost') this.usedReviveGrant = true;
    else this.usedInGameGrant = true;

    if (this.updateStatus() === 'lost') {
      // 加了格子还是死局(例如场上没东西可点、槽里的物品也没有箱子能收):全量回滚
      this.slots.removeSlot();
      this.bonus -= 1;
      if (before === 'lost') this.usedReviveGrant = false;
      else this.usedInGameGrant = false;
      this.status = before;
      return false;
    }
    return true;
  }

  /** 列出当前所有有效操作 */
  listMoves(): Move[] {
    const moves: Move[] = [];
    const slotHasSpace = this.slots.hasSpace;
    // 暂存槽里的物品:只要对应箱子能收,就是有效操作
    for (let s = 0; s < this.slots.slots.length; s++) {
      const i = this.slots.slots[s];
      if (i >= 0 && this.bins.canAccept(this.items[i].category)) moves.push({ type: 'slot', index: s });
    }
    // 场上可点击的物品:纸箱陷阱可直接拍开,其余能入箱或暂存槽还有空位
    for (let i = 0; i < this.items.length; i++) {
      if (!this.isTappable(i)) continue;
      if (this.itemBoxTrap[i] || slotHasSpace || this.bins.canAccept(this.items[i].category)) {
        moves.push({ type: 'item', index: i });
      }
    }
    return moves;
  }

  /** 是否还有有效操作(比 listMoves 快,找到一个就返回) */
  hasValidMove(): boolean {
    for (let s = 0; s < this.slots.slots.length; s++) {
      const i = this.slots.slots[s];
      if (i >= 0 && this.bins.canAccept(this.items[i].category)) return true;
    }
    const slotHasSpace = this.slots.hasSpace;
    for (let i = 0; i < this.items.length; i++) {
      if (!this.isTappable(i)) continue;
      if (this.itemBoxTrap[i] || slotHasSpace || this.bins.canAccept(this.items[i].category)) return true;
    }
    return false;
  }

  /** 执行一步操作 */
  apply(move: Move): TapResult {
    return move.type === 'item' ? this.tapItem(move.index) : this.tapSlot(move.index);
  }

  /**
   * 计算星级(只在 won 之后有意义)。
   * 三星:猫咪捣乱次数与暂存槽峰值都在三星条件内;两星同理;否则一星。
   */
  stars(): number {
    if (this.status !== 'won') return 0;
    const { two, three } = this.level.stars;
    if (this.mischiefCount <= three.maxMischief && this.peakSlots <= three.maxPeakSlots) return 3;
    if (this.mischiefCount <= two.maxMischief && this.peakSlots <= two.maxPeakSlots) return 2;
    return 1;
  }

  /** 状态签名:求解器去重用 */
  signature(): string {
    let s = '';
    let hasTangle = false;
    let hasBox = false;
    for (let i = 0; i < this.itemStatus.length; i++) {
      const st = this.itemStatus[i];
      s += st === 'board' ? 'b' : st === 'slot' ? 's' : 'x';
      if (this.itemTangle[i] > 0) hasTangle = true;
      if (this.itemBoxTrap[i]) hasBox = true;
    }
    return (
      s +
      '|' +
      this.bins.signature() +
      (hasTangle ? '|T' + this.itemTangle.join(',') : '') +
      (hasBox ? '|B' + this.itemBoxTrap.map((v) => (v ? '1' : '0')).join('') : '') +
      (this.binsToUnlockSlot > 0 ? '|S' + this.binsToUnlockSlot : '')
    );
  }
}
