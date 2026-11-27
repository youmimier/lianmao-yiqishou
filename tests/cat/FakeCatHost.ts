// 测试替身,只用于测试。
//
// 背景:猫咪需要"把场上物品挪到另一个位置"的能力,GameState 还没有
// (请求写在 docs/requests/B-to-A-relocate-item.md,由 A 窗口实现)。
// 在 A 完成之前,这里用包装类临时提供这个能力,让猫咪逻辑可以先开发、先测试。
// A 完成后,正式的接线是 new CatSystem({ host: game, ... }),不再需要本文件。

import { GameState } from '../../assets/scripts/logic/GameState';
import { computeBlockers } from '../../assets/scripts/logic/Occlusion';
import type { CatHost } from '../../assets/scripts/logic/cat/CatTypes';
import type { GameStatus, ItemSpec, ItemStatus } from '../../assets/scripts/logic/Types';

export class FakeCatHost implements CatHost {
  game: GameState;

  constructor(game: GameState) {
    this.game = game;
  }

  get status(): GameStatus {
    return this.game.status;
  }

  get items(): readonly ItemSpec[] {
    return this.game.items;
  }

  get itemStatus(): readonly ItemStatus[] {
    return this.game.itemStatus;
  }

  get mischiefCount(): number {
    return this.game.mischiefCount;
  }

  set mischiefCount(v: number) {
    this.game.mischiefCount = v;
  }

  isTappable(index: number): boolean {
    return this.game.isTappable(index);
  }

  /**
   * 取证:GameState.clone() 里 items 和 level.items 是同一批对象,直接改坐标会污染原状态。
   * 所以替身的 clone() 先深拷贝物品,再复制其余状态。
   */
  clone(): FakeCatHost {
    const source = this.game;
    const level = { ...source.level, items: source.items.map((it) => ({ ...it })) };
    const g = new GameState(level);
    g.itemStatus = source.itemStatus.slice();
    g.bins = source.bins.clone();
    g.slots = source.slots.clone();
    g.status = source.status;
    g.moveCount = source.moveCount;
    g.peakSlots = source.peakSlots;
    g.mischiefCount = source.mischiefCount;
    return new FakeCatHost(g);
  }

  relocateItem(index: number, x: number, y: number): boolean {
    if (!(index >= 0 && index < this.game.items.length)) return false;
    if (this.game.itemStatus[index] !== 'board') return false;
    const spec = this.game.items[index];
    spec.x = x;
    spec.y = y;
    // blockers 在 GameState 里是只读字段;替身只能强行替换整个数组。
    // 正式实现应该由 A 在 GameState.relocateItem 里正确重算(见请求文件)。
    (this.game as unknown as { blockers: number[][] }).blockers = computeBlockers(this.game.items);
    // 位置变了,遮挡和有效操作都可能变,重新判定一次胜负
    this.game.updateStatus();
    return true;
  }
}
