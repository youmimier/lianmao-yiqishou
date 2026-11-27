/**
 * 暂存槽。每格最多放一件物品,格子位置固定(物品取走后该格变空,其他物品不挪动)。
 * 槽里只记录物品下标,-1 表示空格。
 */
export class SlotBuffer {
  slots: number[];

  constructor(capacity: number) {
    this.slots = [];
    for (let i = 0; i < capacity; i++) this.slots.push(-1);
  }

  clone(): SlotBuffer {
    const s = new SlotBuffer(0);
    s.slots = this.slots.slice();
    return s;
  }

  get capacity(): number {
    return this.slots.length;
  }

  /** 已占用格数 */
  get used(): number {
    let n = 0;
    for (const v of this.slots) if (v >= 0) n++;
    return n;
  }

  get hasSpace(): boolean {
    return this.used < this.slots.length;
  }

  /** 放入物品,返回放入的格子号;已满返回 -1 */
  add(itemIndex: number): number {
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i] < 0) {
        this.slots[i] = itemIndex;
        return i;
      }
    }
    return -1;
  }

  /** 取出指定格子里的物品,返回物品下标;该格为空返回 -1 */
  take(slotIndex: number): number {
    const v = this.slots[slotIndex];
    if (v === undefined || v < 0) return -1;
    this.slots[slotIndex] = -1;
    return v;
  }

  /** 扩容(看广告获得额外暂存槽时使用) */
  addSlot(): void {
    this.slots.push(-1);
  }

  /**
   * 撤销一格扩容(加槽后仍然救不活局面时回滚用)。
   * 只允许删掉"最后一个并且是空的"格子,避免把玩家的物品一起删掉。
   * 返回是否成功。
   */
  removeSlot(): boolean {
    if (this.slots.length === 0) return false;
    if (this.slots[this.slots.length - 1] >= 0) return false;
    this.slots.pop();
    return true;
  }
}
