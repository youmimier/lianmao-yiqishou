import { _decorator, Component, Node, Graphics, Label, Sprite, SpriteFrame, Texture2D, Rect, Size, UITransform, Color, EventTouch, resources, view, ResolutionPolicy, Vec3 } from 'cc';
import type { LevelData, ItemSpec } from '../logic/Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../logic/Types';
import { GameState } from '../logic/GameState';
import type { BinQueue } from '../logic/BinQueue';
import { makeSafeSolvableCheck } from '../logic/Solver';
import { CatSystem } from '../logic/cat/CatSystem';
import { loadAllLevels } from '../level/LevelLoader';
import { SaveManager } from '../save/SaveManager';
import { AdManager } from '../ad/AdManager';
import { COLOR, ITEM_NAME, styleOf } from './Palette';

const { ccclass, property } = _decorator;

// ===== 屏幕布局(设计分辨率 720 x 1280,原点在屏幕中心,y 向上) =====
const DESIGN_W = 720;
const DESIGN_H = 1280;
const BIN_Y = 455; // 分类箱一行的中心高度
// ===== 房间区域在屏幕上的位置 =====
// 背景图里那块地毯只有约 530 宽,而房间坐标是 640x640。
// 所以房间区不再横向铺满屏幕,而是按 ROOM_SCALE 缩小后摆在地毯上。
// 【换算只写在这个文件顶部的 roomToDesign / designToRoom 两处,别处一律调用它们】
const ROOM_SCALE = 0.828; // 530 / 640
const ROOM_LEFT = -250; // 房间左上角在设计坐标里的 x(对应屏幕 x = 110)
const ROOM_TOP = 240; // 房间左上角在设计坐标里的 y(对应屏幕 y = 400)

/** 房间坐标(左上原点、y 向下)→ 设计坐标(屏幕中心原点、y 向上) */
function roomToDesign(x: number, y: number): { x: number; y: number } {
  return { x: ROOM_LEFT + x * ROOM_SCALE, y: ROOM_TOP - y * ROOM_SCALE };
}

/**
 * roomToDesign 的逆运算(设计坐标 → 房间坐标)。
 * 物品的触摸命中由 Cocos 按节点包围盒自动处理,不需要手写反算;
 * 这个函数留给以后要做拖动、落点判断之类需要反查房间坐标的功能,请配合 roomToDesign 一起用。
 */
function designToRoom(sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - ROOM_LEFT) / ROOM_SCALE, y: (ROOM_TOP - sy) / ROOM_SCALE };
}

/** 房间区在设计坐标里的四条边 */
const ROOM_MIN_X = ROOM_LEFT;
const ROOM_MAX_X = ROOM_LEFT + ROOM_WIDTH * ROOM_SCALE;
const ROOM_MIN_Y = ROOM_TOP - ROOM_HEIGHT * ROOM_SCALE;
const ROOM_MAX_Y = ROOM_TOP;
const SLOT_Y = -470; // 暂存槽一行的中心高度
const BIN_W = 200;
const BIN_H = 130;
const SLOT_SIZE = 110;

// ===== 猫咪(纯表现,规则全在 logic/cat/ 里)=====
const CAT_RADIUS = 32; // 手绘兜底时的半径(已按 ROOM_SCALE 缩小)
const CAT_HIT = 150; // 点击热区(比画的大一圈,手指好点)
const CAT_DRAW_SIZE = Math.round(118 * ROOM_SCALE); // 奶牛贴图显示边长,随房间缩放一起缩
const PANEL_ALPHA = 210; // 顶部箱子区/底部暂存槽区半透明底板的透明度(0~255)
/** 待机时猫待的位置(房间右下角附近,屏幕坐标) */
const CAT_HOME = roomToDesign(ROOM_WIDTH - 90, ROOM_HEIGHT - 90);

function rgb(c: [number, number, number], a = 255): Color {
  return new Color(c[0], c[1], c[2], a);
}

function clamp(v: number, lo: number, hi: number): number {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/**
 * 游戏界面(阶段二原型)。
 * 挂在场景的 Canvas 节点上即可,所有画面由代码在运行时绘制,无需摆放节点。
 * 职责只有三件事:① 把玩家点击交给 GameState;② 根据 GameState 重新画出画面;
 * ③ 每帧推进猫咪系统并按事件播动画。
 * 游戏规则全部在 logic/ 里,这里不做任何规则判断。
 */
@ccclass('GameView')
export class GameView extends Component {
  /** 当前显示哪一屏:选关页 / 关卡内 */
  private screen: 'select' | 'play' = 'select';

  private levels: LevelData[] = [];
  private levelIndex = 0;
  private state: GameState | null = null;
  /** 每次刷新都会清空重建的画面容器 */
  private content: Node | null = null;
  /** 短暂显示的提示文字(操作被拒绝时用),空字符串表示不显示 */
  private hint = '';
  /** 猫咪逻辑(关卡没开猫时也不会行动,isGone 为真) */
  private cat: CatSystem | null = null;
  /** 猫的画面节点:常驻,不随 refresh() 重建,保证动画连续、点击不断 */
  private catNode: Node | null = null;
  /** 猫的三层画布:警报圈 / 身体 / 五官。分层是为了各用一种颜色,互不串色 */
  private catAlertNode: Node | null = null;
  private catBodyNode: Node | null = null;
  private catFaceNode: Node | null = null;
  /** 奶牛贴图节点;有图时用它,没有才退回手绘 */
  private catSpriteNode: Node | null = null;
  /** 上一帧的猫咪状态,用来捕捉状态切换的瞬间(比如 WALK 的起点) */
  private lastCatState = 'IDLE';
  /** 本次 WALK 的起点,配合 cat.progress 做插值 */
  private walkFrom = { x: CAT_HOME.x, y: CAT_HOME.y };
  private runFrom = { x: CAT_HOME.x, y: CAT_HOME.y };
  /** 猫当前画面位置(屏幕坐标) */
  private catPos = { x: CAT_HOME.x, y: CAT_HOME.y };
  /** 猫的表现计时(只用于抖动/眨眼这类小动画) */
  private catClock = 0;
  /** 上一次瞄准的物品旁边的屏幕坐标;扒拉动画期间猫要停在这里,不能立刻往家走 */
  private catAnchor: { x: number; y: number } | null = null;
  /** 正在等广告拉起。true 时失败页显示"正在加载广告",按钮暂时收起,避免重复点击 */
  private adLoading = false;
  /** 收纳动画专用的图层,和 content 平级,refresh() 清不到它 */
  private fxLayer: Node | null = null;
  /** 物品种类 → 美术图。没加载到就退回色块占位,所以缺图也不会崩 */
  private itemFrames: { [type: string]: SpriteFrame } = {};
  /** 分类 → 箱子图 */
  private binFrames: { [category: string]: SpriteFrame } = {};
  /** 动作名(idle/walk/mischief/runaway/face)→ 奶牛图 */
  private catFrames: { [name: string]: SpriteFrame } = {};
  /** 客厅背景图 */
  private bgFrame: SpriteFrame | null = null;
  /** 【临时调试】贴图加载结果的文字,画在画面最下方 */
  private spriteDebug = '';
  private spriteDebug2 = '';
  /** 【临时调试】每个目录的加载细节(成功几张 / 失败原因) */
  private spriteLog: string[] = [];
  /** 背景铺满用的节点 */
  private bgNode: Node | null = null;
  /** 正在飞的"物品影子"。纯表现,不参与任何规则计算 */
  private ghosts: { node: Node; from: { x: number; y: number }; to: { x: number; y: number }; t: number; dur: number }[] = [];

  start() {
    // 手机竖屏:按宽度适配
    view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
    this.content = this.makeNode('content', this.node);
    // 猫的节点放在 content 之后:画在物品上面,点击也先命中它
    this.catNode = this.makeNode('cat', this.node, this.catPos.x, this.catPos.y, CAT_HIT, CAT_HIT);
    this.catAlertNode = this.makeNode('alert', this.catNode);
    this.catBodyNode = this.makeNode('body', this.catNode);
    this.catFaceNode = this.makeNode('face', this.catNode);
    // 各层先各自建好 Graphics,之后每帧只 clear + 重画,不用反复 addComponent
    this.catAlertNode.addComponent(Graphics);
    this.catBodyNode.addComponent(Graphics);
    this.catFaceNode.addComponent(Graphics);
    // 奶牛贴图层:有图时显示它、隐藏手绘层;没图就反过来
    this.catSpriteNode = this.makeNode('catSprite', this.catBodyNode, 0, 0, CAT_DRAW_SIZE, CAT_DRAW_SIZE);
    this.catSpriteNode.addComponent(Sprite);
    this.catSpriteNode.active = false;
    this.catNode.active = false;
    this.catNode.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      // 吞掉这次点击,免得穿透到下面的物品
      ev.propagationStopped = true;
      this.onTapCat();
    });
    // 动画层放在猫之后:飞行中的物品影子盖在一切之上,不会被 refresh() 清掉
    this.fxLayer = this.makeNode('fx', this.node);
    this.showMessage('加载中...');
    loadAllLevels(
      (levels) => {
        this.levels = levels;
        // 图没加载到也不影响开局,drawItemBody 会自动退回色块占位
        this.loadItemSprites(() => this.showLevelSelect());
      },
      (msg) => this.showMessage(msg),
    );
  }

  /**
   * 加载 assets/resources/images/items 下的物品图(文件名 = 物品 type)。
   * 失败不拦路:没有图就继续用色块占位,游戏照常能玩。
   */
  /** 去掉扩展名,统一成「文件名即键」 */
  private static assetKey(name: string): string {
    return name.replace(/\.(png|jpg|jpeg)$/i, '');
  }

  /**
   * 从资源里取出「真实文件名」。
   *
   * 为什么不能用 asset.name:实测(用户 Mac 上的画面日志)24 张图确实都读进来了,
   * 但 `loadDir(..., Texture2D)` 返回的每个 Texture2D 的 `name` 是同一个值,
   * 于是 map[名字] 反复覆盖,24 张只剩 1 张 —— 表现就是"背景能显示、物品全是色块",
   * 因为背景目录只有 1 张图,覆盖不覆盖都一样。
   *
   * 改用 `nativeUrl`(形如 db://assets/resources/images/items/block.png)取最后一段,
   * 才能拿到各不相同、真正对应文件名的键。
   */
  private static assetKeyOf(a: any): string {
    // nativeUrl 可能是 db://assets/resources/images/items/block.png,
    // 也可能带子资源后缀 .../block.png/texture。后者直接取最后一段会拿到 "texture",
    // 24 张图又会全部撞成同一个键,所以这里要把子资源那一段跳过去。
    const url: string = ((a && a.nativeUrl) || '').split('?')[0];
    const parts = url.split('/').filter((s: string) => s.length > 0);
    let last = parts.length > 0 ? parts[parts.length - 1] : '';
    const SUB = ['texture', 'spriteframe'];
    if (SUB.indexOf(last.toLowerCase()) >= 0 && parts.length >= 2) last = parts[parts.length - 2];
    const fromUrl = GameView.assetKey(last);
    if (fromUrl && fromUrl !== '' && fromUrl.indexOf('db:') !== 0) return fromUrl;
    return GameView.assetKey((a && a.name) || '');
  }

  /**
   * 加载一个目录下的全部图,交给 onMap 一张 文件名 → SpriteFrame 的映射。
   * 先按 SpriteFrame 取;取不到再退回 Texture2D 自己包一层。
   * 为什么要两级:图片在 Cocos 里的导入类型默认可能是 texture 而不是 sprite-frame,
   * 那种情况下 loadDir(..., SpriteFrame) 会一个都拿不到(踩过一次)。
   */
  private loadSpriteDir(dir: string, onMap: (map: { [k: string]: SpriteFrame }) => void, onDone: () => void) {
    resources.loadDir(dir, SpriteFrame, (err, frames) => {
      if (!err && frames && frames.length > 0) {
        const map: { [k: string]: SpriteFrame } = {};
        for (const f of frames) map[GameView.assetKeyOf(f)] = f;
        this.spriteLog.push(dir + ': SF×' + frames.length);
        onMap(map);
        onDone();
        return;
      }
      const e1 = err ? String((err as Error).message || err) : '空数组';
      resources.loadDir(dir, Texture2D, (err2, texs) => {
        const n = !err2 && texs ? texs.length : 0;
        this.spriteLog.push(dir + ': SF失败(' + e1 + ') T2D×' + n + (err2 ? '(' + String((err2 as Error).message || err2) + ')' : ''));
        if (n > 0) {
          const map: { [k: string]: SpriteFrame } = {};
          for (const t of texs!) {
            const sf = new SpriteFrame();
            sf.texture = t;
            // 只设 texture 不够:不设 rect 的话精灵是 0 尺寸,函数不报错但什么都画不出来
            sf.rect = new Rect(0, 0, t.width, t.height);
            sf.originalSize = new Size(t.width, t.height);
            sf.packable = false;
            // 用 nativeUrl 取文件名,不能用 t.name(见 assetKeyOf 的注释:会全部撞成同一个键)
            map[GameView.assetKeyOf(t)] = sf;
          }
          this.spriteLog.push('键[' + Object.keys(map).slice(0, 2).join(',') + '…' + Object.keys(map).length + '个]');
          onMap(map);
        }
        onDone();
      });
    });
  }

  private loadItemSprites(onDone: () => void) {
    // 四个目录各加载一次,全部结束(成功或失败)才继续。
    // 任何一组失败都只是少了贴图,对应位置自动回退成代码画法,不会崩也不会卡住。
    let pending = 4;
    const finish = () => {
      pending -= 1;
      if (pending === 0) {
        // 同时打到控制台和画面最下方:用户截图就能看到加载了几张,不用去翻控制台
        this.spriteDebug =
          '图 items ' + Object.keys(this.itemFrames).length + '/24' +
          '  bins ' + Object.keys(this.binFrames).length + '/6' +
          '  cat ' + Object.keys(this.catFrames).length + '/5' +
          '  bg ' + (this.bgFrame ? 1 : 0) + '/1';
        // 第二行:哪个目录取不到、报什么错,直接显示出来,省得靠猜
        this.spriteDebug2 = this.spriteLog.join(' | ').slice(0, 110);
        console.log('[GameView] ' + this.spriteDebug);
        console.log('[GameView] 明细: ' + this.spriteLog.join(' | '));
        onDone();
      }
    };
    this.loadSpriteDir('images/items', (m) => { this.itemFrames = m; }, finish);
    this.loadSpriteDir('images/bins', (m) => { this.binFrames = m; }, finish);
    this.loadSpriteDir('images/cat', (m) => { this.catFrames = m; }, finish);
    this.loadSpriteDir('images/bg', (m) => {
      const keys = Object.keys(m);
      if (keys.length > 0) this.bgFrame = m[keys[0]];
    }, finish);
  }

  /** 取某类物品的图;没有就返回 null,由调用方退回色块 */
  private spriteOf(type: string): SpriteFrame | null {
    return this.itemFrames[type] || null;
  }

  /** 回到选关页。同时把猫藏起来,免得它挂在屏幕上 */
  private showLevelSelect() {
    this.screen = 'select';
    this.hint = '';
    this.clearGhosts();
    this.unscheduleAllCallbacks();
    if (this.catNode) this.catNode.active = false;
    this.refresh();
  }

  /** 开始(或重新开始)某一关。重新开始会创建全新的 GameState,所有状态完全重置 */
  private startLevel(index: number) {
    this.screen = 'play';
    this.levelIndex = index;
    const state = new GameState(this.levels[index]);
    this.state = state;
    this.hint = '';
    this.unscheduleAllCallbacks();
    // 猫咪和 GameState 一起重建。GameState 本身就是 CatHost,不需要适配层。
    // 只有关卡开了猫才创建实例;第 1~7 关 cat.enabled 为 false,连对象都不存在,
    // 也就不会有任何计时器、随机数或求解器调用在后台跑。
    this.cat = state.level.cat && state.level.cat.enabled
      ? new CatSystem({
          host: state,
          config: state.level.cat,
          rng: () => Math.random(),
          // 只在"找不到空位"的兜底路径才会真的跑求解器,正常不花钱。
          // 用 A 提供的安全入口:只有 solvable 算安全,unknown(超限)和 unsolvable 都算不安全,
          // 猫会放弃这次捣乱——宁可猫不动,也不能让它把局面改成死局。
          canStillWin: makeSafeSolvableCheck(),
        })
      : null;
    this.catClock = 0;
    this.catAnchor = null;
    this.lastCatState = 'IDLE';
    this.walkFrom = { x: CAT_HOME.x, y: CAT_HOME.y };
    this.runFrom = { x: CAT_HOME.x, y: CAT_HOME.y };
    this.adLoading = false;
    this.clearGhosts();
    this.catPos = { x: CAT_HOME.x, y: CAT_HOME.y };
    if (this.catNode) {
      this.catNode.setPosition(new Vec3(this.catPos.x, this.catPos.y, 0));
      this.catNode.active = false; // 先在 update 里根据 isGone 决定显示
    }
    this.refresh();
  }

  /** 每帧:推进猫咪逻辑 → 处理事件 → 更新画面 */
  update(dt: number) {
    // 收纳动画要一直在跑,哪怕这关没有猫
    this.updateGhosts(dt);
    // 选关页不推进猫咪,也不画它
    if (this.screen !== 'play') {
      if (this.catNode && this.catNode.active) this.catNode.active = false;
      return;
    }
    if (!this.cat) return;
    this.cat.update(dt);
    this.handleCatEvents();
    this.drawCat(dt);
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
    const spec = this.state.items[i];
    // 起点要在改状态之前算:入箱后物品就不在场上,坐标也就没意义了
    const from = this.itemScreenPos(spec);
    const size = itemW(spec) * ROOM_SCALE;
    const r = this.state.tapItem(i);
    // 操作被拒绝时必须给玩家解释,否则就是"点了没反应",玩家会以为游戏坏了
    if (!r.ok && r.reason === 'slot-full') {
      const name = ITEM_NAME[spec.type] || '这件';
      this.flashHint('「' + name + '」暂时没地方放,暂存槽也满了');
    }
    if (r.status === 'won') this.recordWin();
    this.refresh();
    if (r.ok && r.target !== undefined) {
      const to = r.kind === 'bin' ? this.binScreenPos(r.target) : this.slotScreenPos(r.target);
      this.flyItem(from, to, spec.type, size);
    }
  }

  /** 通关瞬间记一次成绩。放在点击处理里而不是 refresh() 里,免得每次重画都写一次盘 */
  private recordWin() {
    const state = this.state;
    if (!state) return;
    SaveManager.recordWin(state.level.id, state.stars(), state.moveCount);
  }

  /**
   * 点「看广告再来一次」。
   * 没有 adUnitId 或没广告库存时,只提示"暂时没有广告",然后安静退回失败页,
   * 玩家仍然可以点「重玩本关」继续——绝不能卡在加载中。
   */
  private onWatchAd() {
    if (this.adLoading) return;
    this.adLoading = true;
    this.refresh();
    AdManager.showRewardedVideo(
      () => {
        // 奖励内容还没定(要不要给临时暂存槽 / 复活保留进度),首版按 D 的建议先做成"直接重开本关"
        this.adLoading = false;
        this.startLevel(this.levelIndex);
      },
      (reason) => {
        this.adLoading = false;
        this.refresh();
        // 玩家自己看到一半关掉的,安静回到失败页,不要弹指责性提示
        if (reason === 'closed-early') return;
        this.flashHint('暂时没有广告,稍后再试');
      },
    );
  }

  private onTapSlot(s: number) {
    if (!this.state) return;
    const idx = this.state.slots.slots[s];
    if (idx < 0) return;
    const spec = this.state.items[idx];
    const from = this.slotScreenPos(s);
    const r = this.state.tapSlot(s);
    if (!r.ok && r.reason === 'no-bin') {
      this.flashHint('要等对应的箱子出现,才能放进去');
    }
    if (r.status === 'won') this.recordWin();
    this.refresh();
    if (r.ok && r.target !== undefined) {
      const to = r.kind === 'bin' ? this.binScreenPos(r.target) : this.slotScreenPos(r.target);
      this.flyItem(from, to, spec.type, SLOT_SIZE);
    }
  }

  // ===================== 猫咪 =====================

  /**
   * 点猫 = 驱赶。
   * 只有预警阶段(猫走过去 + 抬爪)点它才有用:猫逃跑、本次捣乱取消,但会消耗一次机会。
   */
  private onTapCat() {
    const cat = this.cat;
    if (!cat) return;
    const r = cat.tap();
    if (r.cancelled) {
      this.flashHint('猫被你赶走了,还剩 ' + cat.quotaLeft + ' 次机会');
      this.refresh();
    } else if (r.reason === 'too-late') {
      this.flashHint('它已经扒完了,赶不上啦');
      this.refresh();
    }
  }

  /** 把猫咪事件翻译成画面动作。逻辑状态已经是唯一真相,这里只负责表现 */
  private handleCatEvents() {
    const cat = this.cat;
    if (!cat) return;
    for (const e of cat.drainEvents()) {
      if (e.type === 'mischief') {
        // 物品在逻辑上已经被挪走了,重画一次让它出现在新位置
        this.refresh();
      }
      // 'cancelled' 里只有玩家自己驱赶(shooed)需要提示,已经在 onTapCat 里给了;
      // unsafe / no-candidate / game-over 玩家无感,不打扰
    }
  }

  /** 每帧根据猫咪状态移动并重画猫本身(不碰物品节点,避免整屏重建) */
  private drawCat(dt: number) {
    const cat = this.cat;
    const node = this.catNode;
    const state = this.state;
    if (!cat || !node) return;
    // 关卡没开猫、机会用完、或者结算弹窗出来时不画猫
    const visible = !cat.isGone && state !== null && state.status === 'playing';
    if (!visible) {
      if (node.active) node.active = false;
      return;
    }
    if (!node.active) node.active = true;

    this.catClock += dt;
    const target = this.catTarget();

    // 状态刚切换的那一帧记下起点,之后用 cat.progress 在起点与终点之间插值
    if (cat.state !== this.lastCatState) {
      if (cat.state === 'WALK') this.walkFrom = { x: this.catPos.x, y: this.catPos.y };
      if (cat.state === 'RUN_AWAY') this.runFrom = { x: this.catPos.x, y: this.catPos.y };
      this.lastCatState = cat.state;
    }

    if (cat.state === 'WALK') {
      // 走多久完全由逻辑层的 timing.walkSeconds 决定,界面不再自己算 px/秒,
      // 否则会出现"0.2 秒滑完、剩下 0.7 秒干站着"的观感问题
      const p = cat.progress;
      this.catPos.x = this.walkFrom.x + (target.x - this.walkFrom.x) * p;
      this.catPos.y = this.walkFrom.y + (target.y - this.walkFrom.y) * p;
    } else if (cat.state === 'RUN_AWAY') {
      const p = cat.progress;
      this.catPos.x = this.runFrom.x + (target.x - this.runFrom.x) * p;
      this.catPos.y = this.runFrom.y + (target.y - this.runFrom.y) * p;
    } else {
      this.catPos.x = target.x;
      this.catPos.y = target.y;
    }

    // 待机时轻微上下浮动,幅度很小,不能像抽搐
    let vy = this.catPos.y;
    if (cat.state === 'IDLE') vy += Math.sin(this.catClock * 2.2) * 4;
    node.setPosition(new Vec3(this.catPos.x, vy, 0));
    this.paintCat();
  }

  /** 猫当前该待的位置(屏幕坐标):预警时站在目标物品旁边,逃跑时跑向最近的屏幕边缘 */
  private catTarget(): { x: number; y: number } {
    const cat = this.cat;
    const state = this.state;
    if (!cat || !state) return CAT_HOME;
    // 猫只能在地毯范围内活动,不能跑到沙发和地板上
    const loX = ROOM_MIN_X + CAT_RADIUS;
    const hiX = ROOM_MAX_X - CAT_RADIUS;
    const loY = ROOM_MIN_Y + CAT_RADIUS;
    const hiY = ROOM_MAX_Y - CAT_RADIUS;
    if (cat.state === 'RUN_AWAY') {
      const dir = this.catPos.x < 0 ? -1 : 1;
      return { x: dir * (DESIGN_W / 2 + 240), y: this.catPos.y };
    }
    const i = cat.targetItem;
    if (i >= 0) {
      const spec = state.items[i];
      const p = roomToDesign(spec.x, spec.y);
      const sx = p.x;
      const sy = p.y;
      // 站在物品左下方,别把物品整个挡住
      const off = (itemW(spec) * ROOM_SCALE) / 2 + CAT_RADIUS - 10;
      // 记住这个点:扒拉动作一开始,cat.targetItem 就会变回 -1,
      // 那时猫应该还站在原处做动作,而不是立刻掉头往家走
      this.catAnchor = { x: clamp(sx - off, loX, hiX), y: clamp(sy - off, loY, hiY) };
      return this.catAnchor;
    }
    // 扒拉中的 0.5 秒:停在刚才下手的地方
    if (cat.state === 'MISCHIEF' && this.catAnchor) return this.catAnchor;
    return CAT_HOME;
  }

  /** 状态 → 奶牛贴图。没有对应图就返回 null,由调用方退回手绘 */
  private catFrameFor(state: string): SpriteFrame | null {
    const map: { [k: string]: string } = {
      IDLE: 'idle',
      WALK: 'walk',
      PREPARE_MISCHIEF: 'mischief',
      MISCHIEF: 'mischief',
      RUN_AWAY: 'runaway',
    };
    const name = map[state];
    return name ? this.catFrames[name] || null : null;
  }

  /**
   * 画奶牛。有美术图就按状态切图,没图退回手绘占位(圆脑袋 + 三角耳朵 + 眼睛 + 胡须)。
   * 三层各用一个 Graphics:预警圈 / 身体 / 五官,每帧只 clear 自己那一层。
   */
  private paintCat() {
    const cat = this.cat;
    const alert = this.catAlertNode;
    const body = this.catBodyNode;
    const face = this.catFaceNode;
    const spriteNode = this.catSpriteNode;
    if (!cat || !alert || !body || !face) return;
    const r = CAT_RADIUS;
    const preparing = cat.state === 'PREPARE_MISCHIEF';
    const frame = this.catFrameFor(cat.state);
    const useSprite = !!frame && !!spriteNode;

    // 第一层:抬爪预警圈。玩家只有 1.6 秒能点它,所以做成会呼吸的双圈,尽量显眼
    const ga = alert.getComponent(Graphics)!;
    ga.clear();
    if (preparing) {
      // 数字按缩放后的 CAT_DRAW_SIZE(=97) 重算过:
      //   内圈半径 48+26=74(线宽 12),外圈半径 48+52=100(线宽 6),脉动 ±10
      //   最大触达 114px。房间 530 宽,圈直径 227 约占 43%。
      // 圈是空心描边,压过隔壁物品也不会遮住它;内半径 74 远大于奶牛半身 48,不会盖住猫本身。
      const pulse = Math.sin(this.catClock * 14) * 10;
      ga.lineWidth = 12;
      ga.strokeColor = new Color(226, 120, 90, 235);
      ga.circle(0, 0, CAT_DRAW_SIZE / 2 + 26 + pulse);
      ga.stroke();
      ga.lineWidth = 6;
      ga.strokeColor = new Color(226, 120, 90, 120);
      ga.circle(0, 0, CAT_DRAW_SIZE / 2 + 52 + pulse);
      ga.stroke();
    }

    // 第二层:身体。有图用图,没图手绘
    const gb = body.getComponent(Graphics)!;
    gb.clear();
    if (spriteNode) {
      if (useSprite) {
        const sp = spriteNode.getComponent(Sprite)!;
        if (sp.spriteFrame !== frame) sp.spriteFrame = frame;
        if (!spriteNode.active) spriteNode.active = true;
        // 抬爪时略微放大,和预警圈一起提示"该点它了"
        const k = preparing ? 1.12 : 1;
        spriteNode.setScale(new Vec3(k, k, 1));
      } else if (spriteNode.active) {
        spriteNode.active = false;
      }
    }
    face.active = !useSprite;
    if (useSprite) return; // 有图时不再画耳朵和五官

    gb.fillColor = rgb(COLOR.wood);
    gb.moveTo(-r * 0.78, r * 0.42);
    gb.lineTo(-r * 0.30, r * 1.30);
    gb.lineTo(-r * 0.02, r * 0.50);
    gb.close();
    gb.moveTo(r * 0.78, r * 0.42);
    gb.lineTo(r * 0.30, r * 1.30);
    gb.lineTo(r * 0.02, r * 0.50);
    gb.close();
    gb.circle(0, 0, r);
    gb.fill();
    gb.strokeColor = rgb(COLOR.brown);
    gb.lineWidth = 4;
    gb.circle(0, 0, r);
    gb.stroke();

    // 第三层:眼睛(预警时瞪大,平时偶尔眨一下)+ 胡须
    const gf = face.getComponent(Graphics)!;
    gf.clear();
    gf.fillColor = rgb(COLOR.text);
    gf.strokeColor = rgb(COLOR.text);
    const blinking = !preparing && Math.sin(this.catClock * 2.2) > 0.985;
    if (blinking) {
      gf.lineWidth = 4;
      gf.moveTo(-r * 0.36, r * 0.12);
      gf.lineTo(-r * 0.16, r * 0.12);
      gf.moveTo(r * 0.16, r * 0.12);
      gf.lineTo(r * 0.36, r * 0.12);
      gf.stroke();
    } else {
      const er = preparing ? 7 : 5;
      gf.circle(-r * 0.26, r * 0.12, er);
      gf.fill();
      gf.circle(r * 0.26, r * 0.12, er);
      gf.fill();
    }
    gf.lineWidth = 3;
    gf.moveTo(-r * 0.45, -r * 0.22);
    gf.lineTo(-r * 0.95, -r * 0.30);
    gf.moveTo(-r * 0.45, -r * 0.34);
    gf.lineTo(-r * 0.92, -r * 0.46);
    gf.moveTo(r * 0.45, -r * 0.22);
    gf.lineTo(r * 0.95, -r * 0.30);
    gf.moveTo(r * 0.45, -r * 0.34);
    gf.lineTo(r * 0.92, -r * 0.46);
    gf.stroke();
  }

  // ===================== 收纳动画(纯表现,不改任何状态) =====================

  /** 场上物品中心 → 屏幕坐标(和 drawBoard 同一套换算) */
  private itemScreenPos(spec: ItemSpec): { x: number; y: number } {
    return roomToDesign(spec.x, spec.y);
  }

  /** 分类箱第 p 个显示位的中心(和 drawBins 同一套算式,改一处必须改两处) */
  private binScreenPos(p: number): { x: number; y: number } {
    const q = this.state!.bins;
    const gap = 20;
    const totalW = q.visible * BIN_W + (q.visible - 1) * gap;
    return { x: -totalW / 2 + BIN_W / 2 + p * (BIN_W + gap), y: BIN_Y };
  }

  /** 暂存槽第 s 格的中心(和 drawSlots 同一套算式) */
  private slotScreenPos(s: number): { x: number; y: number } {
    const cap = this.state!.slots.capacity;
    const gap = 14;
    const totalW = cap * SLOT_SIZE + (cap - 1) * gap;
    return { x: -totalW / 2 + SLOT_SIZE / 2 + s * (SLOT_SIZE + gap), y: SLOT_Y };
  }

  /** 让一个"影子"从起点飞到终点并缩小消失。状态在调用前早就改完了,这里只补视觉 */
  private flyItem(from: { x: number; y: number }, to: { x: number; y: number }, type: string, size: number) {
    if (!this.fxLayer) return;
    const n = this.makeNode('fx', this.fxLayer, from.x, from.y, size, size);
    const sf = this.spriteOf(type);
    if (sf) {
      const sp = n.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = n.getComponent(UITransform);
      if (t) t.setContentSize(size, size);
    } else {
      const g = n.addComponent(Graphics);
      g.fillColor = rgb(COLOR.wood, 235);
      g.roundRect(-size / 2, -size / 2, size, size, 18);
      g.fill();
      g.strokeColor = rgb(COLOR.brown);
      g.lineWidth = 3;
      g.roundRect(-size / 2, -size / 2, size, size, 18);
      g.stroke();
      this.makeLabel(n, ITEM_NAME[type] || type, 0, 0, 24, COLOR.text);
    }
    this.ghosts.push({ node: n, from, to, t: 0, dur: 0.26 });
  }

  /** 每帧推进所有影子,飞完销毁 */
  private updateGhosts(dt: number) {
    for (let k = this.ghosts.length - 1; k >= 0; k--) {
      const gh = this.ghosts[k];
      gh.t += dt;
      const p = Math.min(1, gh.t / gh.dur);
      const e = p * p; // 缓入:先慢后快,像被箱子"吸"进去
      gh.node.setPosition(new Vec3(gh.from.x + (gh.to.x - gh.from.x) * e, gh.from.y + (gh.to.y - gh.from.y) * e, 0));
      const s = 1 - 0.72 * e;
      gh.node.setScale(new Vec3(s, s, 1));
      if (p >= 1) {
        gh.node.removeFromParent();
        gh.node.destroy();
        this.ghosts.splice(k, 1);
      }
    }
  }

  /** 清掉所有还在飞的影子(换关、回选关页时用,免得飞到新画面上) */
  private clearGhosts() {
    for (const gh of this.ghosts) {
      gh.node.removeFromParent();
      gh.node.destroy();
    }
    this.ghosts.length = 0;
  }

  // ===================== 绘制 =====================

  /** 根据当前状态整屏重画(原型阶段物品最多 30 件,重画开销可忽略) */
  private refresh() {
    if (!this.content) return;
    this.clearContent();
    const root = this.content;

    if (this.screen === 'select') {
      this.drawLevelSelect(root);
      this.drawSpriteDebug(root);
      return;
    }

    const state = this.state;
    if (!state) return;
    const level = state.level;

    this.drawBackground(root);
    this.drawHeader(root, level, state);
    this.drawBins(root, state);
    this.drawBoard(root, state);
    this.drawSlots(root, state);
    if (this.hint) this.drawHint(root);
    // 随时能回选关页。放在右上角,避开居中的标题和左侧的「最好 ★★☆」
    this.makeMiniButton(root, '选关', 290, 610, 110, 36, () => this.showLevelSelect());

    if (state.status === 'won') this.drawResult(root, true, state);
    else if (state.status === 'lost') this.drawResult(root, false, state);
    this.drawSpriteDebug(root);
  }

  /**
   * 【临时调试】把贴图加载结果显示在画面最下方。
   * 用户在 Mac 上截一张图,就能看出四个目录各加载到几张,不用去翻控制台。
   * 排查结束后整段删掉即可。
   */
  private drawSpriteDebug(root: Node) {
    if (!this.spriteDebug) return;
    const n = this.makeNode('spriteDebug', root, 0, -604, 700, 20);
    const l = n.addComponent(Label);
    l.string = this.spriteDebug;
    l.fontSize = 15;
    l.lineHeight = 18;
    l.color = new Color(180, 40, 40, 255);

    if (this.spriteDebug2) {
      const n2 = this.makeNode('spriteDebug2', root, 0, -626, 700, 20);
      const l2 = n2.addComponent(Label);
      l2.string = this.spriteDebug2;
      l2.fontSize = 12;
      l2.lineHeight = 16;
      l2.color = new Color(150, 60, 60, 255);
    }
  }

  /**
   * 选关页。每关一张卡片,显示关卡名和历史最好星级。
   * 原型阶段所有关卡都可点(方便测试任意一关),以后要做进度解锁时,
   * 用 SaveManager.get().unlockedLevel 判断即可。
   */
  private drawLevelSelect(root: Node) {
    const n = this.makeNode('selectBg', root);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream);
    g.rect(-DESIGN_W / 2 - 200, -DESIGN_H / 2 - 400, DESIGN_W + 400, DESIGN_H + 800);
    g.fill();

    this.makeLabel(root, '连猫一起收', 0, 576, 46, COLOR.text);
    this.makeLabel(root, '选一个关卡开始', 0, 520, 24, COLOR.brown);

    // 尺寸按 10 关 / 2 列 / 5 行排满算过:
    // 网格宽 300*2+24 = 624(屏幕 720,两侧余 48);
    // 网格高 168*5+22*4 = 928,顶边 460、底边 -468,上下都留出约 170 的空白,不会头重脚轻
    const cols = 2;
    const CARD_W = 300;
    const CARD_H = 168;
    const GAP_X = 24;
    const GAP_Y = 22;
    const topY = 460; // 卡片区顶部

    for (let i = 0; i < this.levels.length; i++) {
      const lv = this.levels[i];
      const r = Math.floor(i / cols);
      const c = i % cols;
      const cx = -(cols * CARD_W + (cols - 1) * GAP_X) / 2 + CARD_W / 2 + c * (CARD_W + GAP_X);
      const cy = topY - CARD_H / 2 - r * (CARD_H + GAP_Y);

      const card = this.makeNode('level' + lv.id, root, cx, cy, CARD_W, CARD_H);
      const cg = card.addComponent(Graphics);
      cg.fillColor = rgb(COLOR.beige);
      cg.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 20);
      cg.fill();
      cg.strokeColor = rgb(COLOR.wood);
      cg.lineWidth = 4;
      cg.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 20);
      cg.stroke();

      this.makeLabel(card, '第 ' + lv.id + ' 关', 0, 44, 26, COLOR.text);
      this.makeLabel(card, lv.name, 0, 4, 16, COLOR.brown);

      const stars = SaveManager.getBestStars(lv.id);
      const starsText = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '还没通关';
      this.makeLabel(card, starsText, 0, -40, 18, stars > 0 ? COLOR.brown : COLOR.wood);

      card.on(Node.EventType.TOUCH_END, () => this.startLevel(i));
    }
  }

  /**
   * 最底层:客厅背景(有图就铺满 720x1280,没图就是纯米色)。
   * 有背景时不再画米色地面块,物品直接落在背景的地毯区域上;
   * 上下两条半透明底板是用来"托住"UI 的,否则箱子文字压在满屏家具上会花。
   */
  private drawBackground(root: Node) {
    const n = this.makeNode('bg', root, 0, 0, DESIGN_W, DESIGN_H);
    if (this.bgFrame) {
      const sp = n.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = this.bgFrame;
      const t = n.getComponent(UITransform);
      if (t) t.setContentSize(DESIGN_W, DESIGN_H);
    } else {
      const g = n.addComponent(Graphics);
      g.fillColor = rgb(COLOR.cream);
      g.rect(-DESIGN_W / 2 - 200, -DESIGN_H / 2 - 400, DESIGN_W + 400, DESIGN_H + 800);
      g.fill();
      // 没有背景图时保留原来的米色地面,物品才有"房间"的边界
      const rw = ROOM_WIDTH * ROOM_SCALE;
      const rh = ROOM_HEIGHT * ROOM_SCALE;
      g.fillColor = rgb(COLOR.beige);
      g.roundRect(ROOM_MIN_X - 10, ROOM_MIN_Y - 10, rw + 20, rh + 20, 24);
      g.fill();
      g.strokeColor = rgb(COLOR.wood);
      g.lineWidth = 6;
      g.roundRect(ROOM_MIN_X - 10, ROOM_MIN_Y - 10, rw + 20, rh + 20, 24);
      g.stroke();
    }
    this.drawPanels(root);
  }

  /** 顶部(标题 + 分类箱 + 预告)与底部(暂存槽)的半透明圆角底板 */
  private drawPanels(root: Node) {
    if (!this.bgFrame) return; // 没背景就不需要,纯色本来就能看清

    const top = this.makeNode('panelTop', root);
    const g1 = top.addComponent(Graphics);
    g1.fillColor = rgb(COLOR.cream, PANEL_ALPHA);
    // 上板 y 338~628:盖住标题、剩余件数、分类箱、箱子预告,下沿离房间边框留 8px
    g1.roundRect(-344, 338, 688, 290, 26);
    g1.fill();

    const bottom = this.makeNode('panelBottom', root);
    const g2 = bottom.addComponent(Graphics);
    g2.fillColor = rgb(COLOR.cream, PANEL_ALPHA);
    // 下板 y -540~-360:盖住暂存槽标题和 5 个格子,上沿离房间下边框留 30px
    g2.roundRect(-324, -540, 648, 180, 26);
    g2.fill();
  }

  private drawHeader(root: Node, level: LevelData, state: GameState) {
    this.makeLabel(root, '第 ' + level.id + ' 关  ' + level.name, 0, 600, 34, COLOR.text);
    const left = state.remaining;
    this.makeLabel(root, '剩余 ' + left + ' 件', 0, 550, 26, COLOR.brown);
    // 历史最好成绩(存在本地存档里)。刷新纪录时数字会变,玩家能看出自己进步了
    const best = SaveManager.getBestStars(level.id);
    if (best > 0) {
      this.makeLabel(root, '最好 ' + '★'.repeat(best) + '☆'.repeat(3 - best), 255, 550, 20, COLOR.wood);
    }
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
      const bf = this.binFrames[spec.category];
      if (bf) {
        // 箱子的美术图里已经自带「玩具箱」这类文字,所以代码不再重复画箱名,
        // 只把「已装 / 容量」做成底部的小圆角底片叠上去,保证箱名只出现一次
        const sp = n.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = bf;
        const t = n.getComponent(UITransform);
        if (t) t.setContentSize(BIN_H, BIN_H);

        const pill = this.makeNode('count', n, 0, -BIN_H / 2 + 18, 86, 28);
        const pg = pill.addComponent(Graphics);
        pg.fillColor = rgb(COLOR.cream, 235);
        pg.roundRect(-43, -14, 86, 28, 14);
        pg.fill();
        this.makeLabel(pill, q.fills[e] + ' / ' + spec.capacity, 0, 0, 20, COLOR.text);
      } else {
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
      }
      // 还在排队等待的箱子数量提示(预设顺序,玩家可以据此规划)
    }
    // 后续箱子的预告。原来是一整行长句「接下来:书本箱 0/3 → 工具箱 0/3」,
    // 3 个箱子并排时挤成一团。现在拆成 3 个独立的小药丸,信息量不变、一眼能扫。
    const queued: number[] = [];
    for (let e = 0; e < q.specs.length; e++) {
      if (q.positions.indexOf(e) >= 0 || q.fills[e] >= q.specs[e].capacity) continue;
      if (queued.length < 3) queued.push(e);
    }
    if (queued.length > 0) this.drawQueuedBins(root, q, queued);
  }

  /**
   * 箱子预告条:左边一个小标题,右边最多 3 个圆角药丸。
   * 尺寸是算过的,不是估的(WORST 是最宽的箱子名「餐具」+ 最多的计数「10/10」):
   *   药丸宽 180,内文 21px,「餐具 10/10」约 130px,两侧各留 25px 余量。
   *   三个药丸 180*3 + 14*2 = 568,加标题 54 + 间距 8 = 630,屏幕 720,两侧各余 45px。
   */
  private drawQueuedBins(root: Node, q: BinQueue, queued: number[]) {
    const PILL_W = 180;
    const PILL_H = 34;
    const GAP = 14;
    const CAP_W = 58;
    const CAP_GAP = 10;
    const rowY = BIN_Y - BIN_H / 2 - 29;

    const pillsW = queued.length * PILL_W + (queued.length - 1) * GAP;
    const startX = -(CAP_W + CAP_GAP + pillsW) / 2;
    this.makeLabel(root, '接下来', startX + CAP_W / 2, rowY, 18, COLOR.brown);

    for (let k = 0; k < queued.length; k++) {
      const e = queued[k];
      const spec = q.specs[e];
      const cx = startX + CAP_W + CAP_GAP + PILL_W / 2 + k * (PILL_W + GAP);
      const n = this.makeNode('queue' + k, root, cx, rowY, PILL_W, PILL_H);
      const g = n.addComponent(Graphics);
      g.fillColor = rgb(COLOR.wood, 50);
      g.roundRect(-PILL_W / 2, -PILL_H / 2, PILL_W, PILL_H, PILL_H / 2);
      g.fill();
      g.strokeColor = rgb(COLOR.wood, 160);
      g.lineWidth = 2;
      g.roundRect(-PILL_W / 2, -PILL_H / 2, PILL_W, PILL_H, PILL_H / 2);
      g.stroke();
      // 药丸里省掉"箱"字,把空间留给数字
      const short = styleOf(spec.category).name.replace('箱', '');
      this.makeLabel(n, short + ' ' + q.fills[e] + '/' + spec.capacity, 0, 0, 21, COLOR.text);
    }
  }

  /** 房间:按层级从低到高绘制,高层的盖在低层上面 */
  private drawBoard(root: Node, state: GameState) {
    const order: number[] = [];
    for (let i = 0; i < state.items.length; i++) if (state.itemStatus[i] === 'board') order.push(i);
    order.sort((a, b) => state.items[a].layer - state.items[b].layer);

    for (const i of order) {
      const spec = state.items[i];
      // 物品尺寸也要跟着房间一起缩放,否则会互相压到一起、看着像溢出地毯
      const w = itemW(spec) * ROOM_SCALE;
      const h = itemH(spec) * ROOM_SCALE;
      const p = roomToDesign(spec.x, spec.y);
      const sx = p.x;
      const sy = p.y;
      const n = this.makeNode('item' + i, root, sx, sy, w, h);
      this.drawItemBody(n, spec.category, spec.type, w, h, state.isBlocked(i), spec.key === true);
      if (!state.isBlocked(i)) {
        n.on(Node.EventType.TOUCH_END, () => this.onTapItem(i));
      }
    }
  }

  /**
   * 画一件物品。有美术图就贴图,没图自动退回"色块 + 名字"占位,所以缺图也不会崩。
   * 被压住时压暗;关键物品右上角带标记。
   * 绘制顺序有讲究:Sprite 组件先加、Graphics 后加,Graphics 才会盖在图上,
   * 否则压暗遮罩会被图挡住。
   */
  private drawItemBody(n: Node, category: string, type: string, w: number, h: number, blocked: boolean, isKey = false) {
    const sf = this.spriteOf(type);

    if (sf) {
      const sp = n.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = n.getComponent(UITransform);
      if (t) t.setContentSize(w, h);

      const g = n.addComponent(Graphics);
      // 细描边:浅色物品放在米色地面上也有边界
      g.strokeColor = rgb(COLOR.brown, 110);
      g.lineWidth = 2;
      g.roundRect(-w / 2, -h / 2, w, h, 16);
      g.stroke();
      if (blocked) {
        g.fillColor = new Color(60, 45, 30, 130);
        g.roundRect(-w / 2, -h / 2, w, h, 16);
        g.fill();
      }
      if (isKey) this.drawKeyMark(g, w, h);
      return;
    }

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
    if (isKey) this.drawKeyMark(g, w, h);
  }

  /**
   * 关键物品标记:右上角一个带浅色描边的小圆点。
   * 画在遮罩之后,所以物品被压暗时依然清楚可见——它本来就是给
   * "被压住、又属于第一只箱子要收的类别"的物品用的。
   */
  private drawKeyMark(g: Graphics, w: number, h: number) {
    const kx = w / 2 - 16;
    const ky = h / 2 - 16;
    g.fillColor = rgb(COLOR.brown);
    g.circle(kx, ky, 10);
    g.fill();
    g.strokeColor = rgb(COLOR.cream);
    g.lineWidth = 3;
    g.circle(kx, ky, 10);
    g.stroke();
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
        this.drawItemBody(n, spec.category, spec.type, SLOT_SIZE, SLOT_SIZE, !canPlace, spec.key === true);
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
      if (this.adLoading) {
        // 等广告期间收起按钮,防止重复点击;没广告时下面会很快回到按钮状态
        this.makeLabel(panel, '正在加载广告…', 0, -80, 28, COLOR.text);
        return;
      }
      // 主按钮:重玩本关。绿色实心、更大、更靠上,视觉上明显是"正常继续游戏"的入口
      this.makeButton(panel, '重玩本关', 0, -30, 300, 88, () => this.startLevel(this.levelIndex));
      // 次按钮:看广告再来一次。只描边、更小、更靠下,和主按钮明确区分
      // (微信规范:广告不能遮挡或伪装成"继续游戏"按钮)
      this.makeAdButton(panel, '看广告再来一次', 0, -150, 260, 60, () => this.onWatchAd());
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

  /** 小号按钮:浅底 + 细描边,用于「选关」这类辅助入口 */
  private makeMiniButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('miniBtn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.wood, 70);
    g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    g.fill();
    g.strokeColor = rgb(COLOR.wood, 190);
    g.lineWidth = 2;
    g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    g.stroke();
    this.makeLabel(n, text, 0, 0, 18, COLOR.brown);
    n.on(Node.EventType.TOUCH_END, onClick);
    return n;
  }

  /**
   * 广告按钮:浅底 + 细描边,没有实心色块。
   * 和绿色实心的主按钮在颜色、大小、视觉重量上都不同,避免被误认成"继续游戏"。
   */
  private makeAdButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('adBtn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream, 210);
    g.roundRect(-w / 2, -h / 2, w, h, 18);
    g.fill();
    g.strokeColor = rgb(COLOR.brown);
    g.lineWidth = 3;
    g.roundRect(-w / 2, -h / 2, w, h, 18);
    g.stroke();
    this.makeLabel(n, text, 0, 0, 26, COLOR.brown);
    n.on(Node.EventType.TOUCH_END, onClick);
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
