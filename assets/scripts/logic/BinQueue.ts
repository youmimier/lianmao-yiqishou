import type { BinSpec } from './Types';

/** 往箱子里放入一件物品的结果 */
export interface BinPutResult {
  /** 放入的是第几个显示位(0 ~ visibleBins-1) */
  position: number;
  /** 这一件放进去后箱子是否装满 */
  completed: boolean;
  /** 装满后,该显示位换上的新箱子在队列中的序号;队列用完则为 -1(该位置变空) */
  nextEntry: number;
  /** 本次入箱后,因吵醒打盹小猫而刚解锁的箱子显示位列表 */
  unlockedBins: number[];
}

/**
 * 分类箱队列。
 * 关卡里预设了一串箱子(bins)。同一时间只显示 visible 只(默认 3 只),
 * 某只箱子装满后,在原位置换成队列里的下一只;队列用完就空着。
 * 顺序完全由关卡配置决定,没有随机。
 */
export class BinQueue {
  readonly specs: BinSpec[];
  readonly visible: number;
  /** 每只箱子已装的数量(按队列序号) */
  fills: number[];
  /** 每只箱子剩余“懒猫占箱”锁定计数(0 = 可用) */
  locks: number[];
  /** 每个显示位当前显示的是队列里的第几只;-1 表示该位置已空 */
  positions: number[];
  /** 队列里下一只要出场的序号 */
  private nextEntry: number;

  constructor(specs: BinSpec[], visible: number) {
    this.specs = specs;
    this.visible = visible;
    this.fills = specs.map(() => 0);
    this.locks = specs.map((s) => (s.locked && s.locked > 0 ? Math.floor(s.locked) : 0));
    this.positions = [];
    for (let p = 0; p < visible; p++) {
      this.positions.push(p < specs.length ? p : -1);
    }
    this.nextEntry = Math.min(visible, specs.length);
  }

  clone(): BinQueue {
    const q = new BinQueue(this.specs, this.visible);
    q.fills = this.fills.slice();
    q.locks = this.locks.slice();
    q.positions = this.positions.slice();
    q.nextEntry = this.nextEntry;
    return q;
  }

  /** 指定显示位的箱子是否正被懒猫占据(未解锁) */
  isLocked(position: number): boolean {
    const e = this.positions[position];
    return e !== undefined && e >= 0 && this.locks[e] > 0;
  }

  /** 指定显示位箱子还差几件入箱才能叫醒懒猫 */
  lockCount(position: number): number {
    const e = this.positions[position];
    return e !== undefined && e >= 0 ? this.locks[e] : 0;
  }

  /**
   * 找到当前能收下该分类的显示位。
   * 如果有多只同分类的箱子同时显示,优先用队列序号小的那只。
   * 被懒猫占据的箱子暂时不能收物。找不到返回 -1。
   */
  findPosition(category: string): number {
    let best = -1;
    let bestEntry = Infinity;
    for (let p = 0; p < this.positions.length; p++) {
      const e = this.positions[p];
      if (e < 0 || this.locks[e] > 0) continue;
      const spec = this.specs[e];
      if (spec.category === category && this.fills[e] < spec.capacity && e < bestEntry) {
        best = p;
        bestEntry = e;
      }
    }
    return best;
  }

  /** 当前是否有箱子能收这个分类 */
  canAccept(category: string): boolean {
    return this.findPosition(category) >= 0;
  }

  /** 把一件物品放进指定显示位的箱子。调用前必须保证 findPosition 返回了该位置 */
  put(position: number): BinPutResult {
    const e = this.positions[position];
    if (e < 0) throw new Error('显示位 ' + position + ' 没有箱子');
    if (this.locks[e] > 0) throw new Error('显示位 ' + position + ' 正被懒猫占着');
    this.fills[e] += 1;

    // 其它在场且正被懒猫占据的箱子，每收到 1 件物品就朝醒来推进 1 步
    const unlockedBins: number[] = [];
    for (let p = 0; p < this.positions.length; p++) {
      const oe = this.positions[p];
      if (oe >= 0 && oe !== e && this.locks[oe] > 0) {
        this.locks[oe] -= 1;
        if (this.locks[oe] === 0) unlockedBins.push(p);
      }
    }

    const completed = this.fills[e] >= this.specs[e].capacity;
    let nextEntry = e;
    if (completed) {
      if (this.nextEntry < this.specs.length) {
        nextEntry = this.nextEntry;
        this.nextEntry += 1;
      } else {
        nextEntry = -1;
      }
      this.positions[position] = nextEntry;
    }
    return { position, completed, nextEntry: completed ? nextEntry : e, unlockedBins };
  }

  /** 当前显示的所有箱子的分类(空位置为 null),给界面显示用 */
  visibleCategories(): (string | null)[] {
    return this.positions.map((e) => (e < 0 ? null : this.specs[e].category));
  }

  /** 所有箱子是否都已装满 */
  allCompleted(): boolean {
    for (let i = 0; i < this.specs.length; i++) {
      if (this.fills[i] < this.specs[i].capacity) return false;
    }
    return true;
  }

  /** 用于搜索去重的状态签名 */
  signature(): string {
    let hasLock = false;
    for (const l of this.locks) if (l > 0) { hasLock = true; break; }
    return hasLock ? this.fills.join(',') + '|L' + this.locks.join(',') : this.fills.join(',');
  }
}
