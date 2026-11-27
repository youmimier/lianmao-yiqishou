import { _decorator, Component, Node, Graphics, Label, UITransform, Color, view, ResolutionPolicy, Vec3 } from 'cc';
import type { LevelData } from '../logic/Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../logic/Types';
import { GameState } from '../logic/GameState';
import { loadAllLevels } from '../level/LevelLoader';
import { COLOR, ITEM_NAME, styleOf } from './Palette';

const { ccclass } = _decorator;

// ===== 屏幕布局(设计分辨率 720 x 1280,原点在屏幕中心,y 向上) =====
const DESIGN_W = 720;
const DESIGN_H = 1280;
const BIN_Y = 455; // 分类箱一行的中心高度
const BOARD_CENTER_Y = 0; // 房间区域中心高度
const SLOT_Y = -470; // 暂存槽一行的中心高度
const BIN_W = 200;
const BIN_H = 130;
const SLOT_SIZE = 110;

function rgb(c: [number, number, number], a = 255): Color {
  return new Color(c[0], c[1], c[2], a);
}

/**
 * 游戏界面(阶段二原型)。
 * 挂在场景的 Canvas 节点上即可,所有画面由代码在运行时绘制,无需摆放节点。
 * 职责只有两件事:① 把玩家点击交给 GameState;② 根据 GameState 重新画出画面。
 * 游戏规则全部在 logic/ 里,这里不做任何规则判断。
 */
@ccclass('GameView')
export class GameView extends Component {
  private levels: LevelData[] = [];
  private levelIndex = 0;
  private state: GameState | null = null;
  /** 每次刷新都会清空重建的画面容器 */
  private content: Node | null = null;
  /** 短暂显示的提示文字(操作被拒绝时用),空字符串表示不显示 */
  private hint = '';

  start() {
    // 手机竖屏:按宽度适配
    view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
    this.content = this.makeNode('content', this.node);
    this.showMessage('加载中...');
    loadAllLevels(
      (levels) => {
        this.levels = levels;
        this.startLevel(0);
      },
      (msg) => this.showMessage(msg),
    );
  }

  /** 开始(或重新开始)某一关。重新开始会创建全新的 GameState,所有状态完全重置 */
  private startLevel(index: number) {
    this.levelIndex = index;
    this.state = new GameState(this.levels[index]);
    this.hint = '';
    this.unscheduleAllCallbacks();
    this.refresh();
  }

  /** 显示一条短提示,1.8 秒后自动消失 */
  private flashHint(text: string) {
    this.hint = text;
    this.unscheduleAllCallbacks();
    this.scheduleOnce(() => {
      this.hint = '';
      this.refresh();
    }, 1.8);
  }

  // ===================== 点击处理 =====================

  private onTapItem(i: number) {
    if (!this.state) return;
    const r = this.state.tapItem(i);
    // 操作被拒绝时必须给玩家解释,否则就是"点了没反应",玩家会以为游戏坏了
    if (!r.ok && r.reason === 'slot-full') {
      const name = ITEM_NAME[this.state.items[i].type] || '这件';
      this.flashHint('「' + name + '」暂时没地方放,暂存槽也满了');
    }
    this.refresh();
  }

  private onTapSlot(s: number) {
    if (!this.state) return;
    const r = this.state.tapSlot(s);
    if (!r.ok && r.reason === 'no-bin') {
      this.flashHint('要等对应的箱子出现,才能放进去');
    }
    this.refresh();
  }

  // ===================== 绘制 =====================

  /** 根据当前状态整屏重画(原型阶段物品最多 30 件,重画开销可忽略) */
  private refresh() {
    const state = this.state;
    if (!state || !this.content) return;
    this.clearContent();
    const root = this.content;
    const level = state.level;

    this.drawBackground(root);
    this.drawHeader(root, level, state);
    this.drawBins(root, state);
    this.drawBoard(root, state);
    this.drawSlots(root, state);
    if (this.hint) this.drawHint(root);

    if (state.status === 'won') this.drawResult(root, true, state);
    else if (state.status === 'lost') this.drawResult(root, false, state);
  }

  private drawBackground(root: Node) {
    const n = this.makeNode('bg', root);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream);
    g.rect(-DESIGN_W / 2 - 200, -DESIGN_H / 2 - 400, DESIGN_W + 400, DESIGN_H + 800);
    g.fill();
    // 房间地面
    g.fillColor = rgb(COLOR.beige);
    g.roundRect(-ROOM_WIDTH / 2 - 10, BOARD_CENTER_Y - ROOM_HEIGHT / 2 - 10, ROOM_WIDTH + 20, ROOM_HEIGHT + 20, 24);
    g.fill();
    g.strokeColor = rgb(COLOR.wood);
    g.lineWidth = 6;
    g.roundRect(-ROOM_WIDTH / 2 - 10, BOARD_CENTER_Y - ROOM_HEIGHT / 2 - 10, ROOM_WIDTH + 20, ROOM_HEIGHT + 20, 24);
    g.stroke();
  }

  private drawHeader(root: Node, level: LevelData, state: GameState) {
    this.makeLabel(root, '第 ' + level.id + ' 关  ' + level.name, 0, 600, 34, COLOR.text);
    const left = state.remaining;
    this.makeLabel(root, '剩余 ' + left + ' 件', 0, 550, 26, COLOR.brown);
  }

  /** 顶部三个分类箱:显示当前出场的箱子与已装数量 */
  private drawBins(root: Node, state: GameState) {
    const q = state.bins;
    const gap = 20;
    const totalW = q.visible * BIN_W + (q.visible - 1) * gap;
    for (let p = 0; p < q.visible; p++) {
      const cx = -totalW / 2 + BIN_W / 2 + p * (BIN_W + gap);
      const e = q.positions[p];
      const n = this.makeNode('bin' + p, root, cx, BIN_Y, BIN_W, BIN_H);
      const g = n.addComponent(Graphics);
      if (e < 0) {
        // 队列用完,该位置空着
        g.strokeColor = rgb(COLOR.wood, 120);
        g.lineWidth = 4;
        g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 18);
        g.stroke();
        continue;
      }
      const spec = q.specs[e];
      const st = styleOf(spec.category);
      g.fillColor = rgb(st.color);
      g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 18);
      g.fill();
      g.strokeColor = rgb(COLOR.brown);
      g.lineWidth = 5;
      g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 18);
      g.stroke();
      this.makeLabel(n, st.name, 0, 28, 32, COLOR.text);
      this.makeLabel(n, q.fills[e] + ' / ' + spec.capacity, 0, -22, 30, COLOR.text);
      // 还在排队等待的箱子数量提示(预设顺序,玩家可以据此规划)
    }
    // 后续箱子的预告
    const upcoming: string[] = [];
    let seen = 0;
    for (let e = 0; e < q.specs.length; e++) {
      if (q.positions.indexOf(e) >= 0 || q.fills[e] >= q.specs[e].capacity) continue;
      seen++;
      if (upcoming.length < 3) upcoming.push(styleOf(q.specs[e].category).name);
    }
    if (seen > 0) this.makeLabel(root, '接下来:' + upcoming.join(' → '), 0, BIN_Y - BIN_H / 2 - 28, 24, COLOR.brown);
  }

  /** 房间:按层级从低到高绘制,高层的盖在低层上面 */
  private drawBoard(root: Node, state: GameState) {
    const order: number[] = [];
    for (let i = 0; i < state.items.length; i++) if (state.itemStatus[i] === 'board') order.push(i);
    order.sort((a, b) => state.items[a].layer - state.items[b].layer);

    for (const i of order) {
      const spec = state.items[i];
      const w = itemW(spec);
      const h = itemH(spec);
      // 房间坐标(左上角为原点、y 向下) → 屏幕坐标(中心为原点、y 向上)
      const sx = spec.x - ROOM_WIDTH / 2;
      const sy = BOARD_CENTER_Y + ROOM_HEIGHT / 2 - spec.y;
      const n = this.makeNode('item' + i, root, sx, sy, w, h);
      this.drawItemBody(n, spec.category, spec.type, w, h, state.isBlocked(i));
      if (!state.isBlocked(i)) {
        n.on(Node.EventType.TOUCH_END, () => this.onTapItem(i));
      }
    }
  }

  /** 画一件物品的占位图:圆角色块 + 名字。被压住时变暗 */
  private drawItemBody(n: Node, category: string, type: string, w: number, h: number, blocked: boolean) {
    const g = n.addComponent(Graphics);
    const st = styleOf(category);
    g.fillColor = rgb(st.color);
    g.roundRect(-w / 2, -h / 2, w, h, 20);
    g.fill();
    g.strokeColor = rgb(COLOR.brown);
    g.lineWidth = 4;
    g.roundRect(-w / 2, -h / 2, w, h, 20);
    g.stroke();
    this.makeLabel(n, ITEM_NAME[type] || type, 0, 0, 28, COLOR.text);
    if (blocked) {
      // 半透明遮罩表示"现在拿不到"
      g.fillColor = new Color(60, 45, 30, 120);
      g.roundRect(-w / 2, -h / 2, w, h, 20);
      g.fill();
    }
  }

  /** 底部暂存槽 */
  private drawSlots(root: Node, state: GameState) {
    const cap = state.slots.capacity;
    const gap = 14;
    const totalW = cap * SLOT_SIZE + (cap - 1) * gap;
    this.makeLabel(root, '暂存槽', 0, SLOT_Y + SLOT_SIZE / 2 + 34, 24, COLOR.brown);
    for (let s = 0; s < cap; s++) {
      const cx = -totalW / 2 + SLOT_SIZE / 2 + s * (SLOT_SIZE + gap);
      const n = this.makeNode('slot' + s, root, cx, SLOT_Y, SLOT_SIZE, SLOT_SIZE);
      const idx = state.slots.slots[s];
      if (idx < 0) {
        const g = n.addComponent(Graphics);
        g.fillColor = rgb(COLOR.wood, 70);
        g.roundRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 16);
        g.fill();
        g.strokeColor = rgb(COLOR.wood);
        g.lineWidth = 3;
        g.roundRect(-SLOT_SIZE / 2, -SLOT_SIZE / 2, SLOT_SIZE, SLOT_SIZE, 16);
        g.stroke();
      } else {
        const spec = state.items[idx];
        // 此刻有对应箱子可收的暂存物品正常显示,否则稍暗,提示"还不能放"
        const canPlace = state.bins.canAccept(spec.category);
        this.drawItemBody(n, spec.category, spec.type, SLOT_SIZE, SLOT_SIZE, !canPlace);
        n.on(Node.EventType.TOUCH_END, () => this.onTapSlot(s));
      }
    }
  }

  /** 底部提示条:告诉玩家刚才那一下为什么没成。放在最下方,不挡任何可点区域 */
  private drawHint(root: Node) {
    const HINT_Y = -580;
    const n = this.makeNode('hint', root, 0, HINT_Y, 640, 46);
    const g = n.addComponent(Graphics);
    g.fillColor = new Color(70, 55, 40, 225);
    g.roundRect(-320, -23, 640, 46, 23);
    g.fill();
    this.makeLabel(n, this.hint, 0, 0, 20, COLOR.cream);
  }

  /** 胜利 / 失败弹窗 */
  private drawResult(root: Node, won: boolean, state: GameState) {
    const mask = this.makeNode('mask', root, 0, 0, DESIGN_W, DESIGN_H);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = new Color(40, 30, 20, 150);
    mg.rect(-DESIGN_W / 2, -DESIGN_H / 2, DESIGN_W, DESIGN_H);
    mg.fill();
    // 吞掉遮罩下面的点击,防止误触
    mask.on(Node.EventType.TOUCH_END, () => {});

    const panel = this.makeNode('panel', root, 0, 40, 560, 460);
    const g = panel.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream);
    g.roundRect(-280, -230, 560, 460, 28);
    g.fill();
    g.strokeColor = rgb(COLOR.wood);
    g.lineWidth = 6;
    g.roundRect(-280, -230, 560, 460, 28);
    g.stroke();

    if (won) {
      const stars = state.stars();
      this.makeLabel(panel, '整理完成!', 0, 150, 52, COLOR.text);
      this.makeLabel(panel, '★'.repeat(stars) + '☆'.repeat(3 - stars), 0, 70, 64, COLOR.brown);
      this.makeLabel(panel, '操作 ' + state.moveCount + ' 次,暂存槽最多用到 ' + state.peakSlots + ' 格', 0, 0, 24, COLOR.brown);
      const hasNext = this.levelIndex + 1 < this.levels.length;
      if (hasNext) {
        this.makeButton(panel, '下一关', -130, -120, 220, 80, () => this.startLevel(this.levelIndex + 1));
        this.makeButton(panel, '重玩', 130, -120, 220, 80, () => this.startLevel(this.levelIndex));
      } else {
        this.makeLabel(panel, '已通关全部关卡!', 0, -50, 30, COLOR.text);
        this.makeButton(panel, '重玩本关', -130, -150, 220, 80, () => this.startLevel(this.levelIndex));
        this.makeButton(panel, '回到第 1 关', 130, -150, 220, 80, () => this.startLevel(0));
      }
    } else {
      this.makeLabel(panel, '没有地方放了', 0, 130, 52, COLOR.text);
      this.makeLabel(panel, '暂存槽满了,也没有物品能归位', 0, 50, 26, COLOR.brown);
      this.makeButton(panel, '重新开始', 0, -90, 260, 90, () => this.startLevel(this.levelIndex));
    }
  }

  /** 立即移除并销毁全部子节点(destroy 是帧末才生效,所以要先 removeFromParent,避免新旧画面叠在一起) */
  private clearContent() {
    if (!this.content) return;
    for (const child of this.content.children.slice()) {
      child.removeFromParent();
      child.destroy();
    }
  }

  private showMessage(text: string) {
    if (!this.content) return;
    this.clearContent();
    this.makeLabel(this.content, text, 0, 0, 36, COLOR.text);
  }

  // ===================== 小工具 =====================

  /** 创建节点并设置位置/大小。layer 必须与父节点一致,否则摄像机可能看不到 */
  private makeNode(name: string, parent: Node, x = 0, y = 0, w = 0, h = 0): Node {
    const n = new Node(name);
    n.layer = this.node.layer;
    parent.addChild(n);
    n.setPosition(new Vec3(x, y, 0));
    const t = n.addComponent(UITransform);
    t.setContentSize(w, h);
    return n;
  }

  private makeLabel(parent: Node, text: string, x: number, y: number, size: number, color: [number, number, number]): Node {
    const n = this.makeNode('label', parent, x, y, 600, size + 10);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = size + 6;
    l.color = rgb(color);
    return n;
  }

  private makeButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('btn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.sage);
    g.roundRect(-w / 2, -h / 2, w, h, 20);
    g.fill();
    g.strokeColor = rgb(COLOR.brown);
    g.lineWidth = 4;
    g.roundRect(-w / 2, -h / 2, w, h, 20);
    g.stroke();
    this.makeLabel(n, text, 0, 0, 34, COLOR.text);
    n.on(Node.EventType.TOUCH_END, onClick);
    return n;
  }
}
