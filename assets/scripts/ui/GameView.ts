import { _decorator, Component, Node, Graphics, Label, Sprite, SpriteFrame, Texture2D, Rect, Size, UITransform, Color, EventTouch, resources, view, ResolutionPolicy, Vec3, UIOpacity, isValid } from 'cc';
import type { LevelData, ItemSpec } from '../logic/Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../logic/Types';
import { GameState } from '../logic/GameState';
import type { BinQueue } from '../logic/BinQueue';
import { makeSafeSolvableCheck } from '../logic/Solver';
import { CatSystem } from '../logic/cat/CatSystem';
import { loadAllLevels } from '../level/LevelLoader';
import { SaveManager } from '../save/SaveManager';
import { AudioManager } from '../audio/AudioManager';
import { AdManager } from '../ad/AdManager';
import { COLOR, ITEM_NAME, styleOf, CATEGORY_STYLE } from './Palette';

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
/**
 * 物品在房间缩放之后再放大一点,否则 82.8px 在 720 宽屏幕上偏小、点着累。
 * 取值算过:1.20 倍时最外圈物品刚好贴住地毯边界(余量 0px),留 2px 安全余量后最大只能到 1.15。
 * 1.15 与 1.20 视觉上只差 4%,肉眼几乎看不出,但不至于因一个像素的舍入掉到地毯外。
 */
const ITEM_DRAW_SCALE = 1.15;
const ROOM_LEFT = -250; // 房间左上角在设计坐标里的 x(对应屏幕 x = 110)
const ROOM_TOP = 240; // 房间左上角在设计坐标里的 y(对应屏幕 y = 400)

/** 猫咪整套动作的图片文件名(对应 assets/resources/images/cat/*.png) */
const CAT_POSES = ['idle', 'walk', 'mischief', 'runaway', 'face'];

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
const CAT_RADIUS = 24; // 手绘兜底时的半径;同时决定猫能贴地毯边走多近,跟 CAT_DRAW_SIZE 一起收小
const CAT_HIT = 110; // 点击热区:比 72px 的猫大一圈好点中,又不会大到盖住隔壁物品
// 奶牛贴图显示边长。原来是 118*ROOM_SCALE≈98,比放大后的物品还大,用户反馈"猫太大",收到 72
const CAT_DRAW_SIZE = 72;
const PANEL_ALPHA = 210; // 顶部箱子区/底部暂存槽区半透明底板的透明度(0~255)
/** 待机时猫待的位置(房间右下角附近,屏幕坐标) */
const CAT_HOME = roomToDesign(ROOM_WIDTH - 90, ROOM_HEIGHT - 90);

// ===== 手感特效(全部代码画,不依赖任何美术资源)=====
/** 点一下物品放大到的倍数。1.08 是"看得出来又不会吓一跳"的量 */
const FX_POP_SCALE = 1.08;
/** 点击回弹总时长(秒)。要求 0.12~0.18,取中间偏快 */
const FX_POP_DUR = 0.15;
/** 物品飞进箱子的时长。这次没动,保持原来的手感 */
const FX_FLY_DUR = 0.26;
/** 箱子被"撞"一下:左右各 3px,0.15 秒内衰减到 0 */
const SHAKE_AMP = 3;
const SHAKE_DUR = 0.15;
/** 星星粒子:单颗寿命 0.4 秒,每次放 3~5 颗 */
const PARTICLE_DUR = 0.4;
/**
 * 粒子节点池上限。池子建满之后如果还要放粒子,就直接不放 ——
 * 少几颗星看不出来,但连点时绝不能让节点数一直涨。
 * 一次最多 5 颗、寿命 0.4 秒,正常玩连 10 个都用不到,24 是留足了余量。
 */
const PARTICLE_POOL_CAP = 24;

// ===== 猫咪的玩家操作反馈(B 的 nudge)=====
/** happy(玩家收纳成功):轻轻胀一下再回来,0.3 秒 */
const NUDGE_HAPPY_DUR = 0.3;
/** curious(操作被拒绝):歪头,0.4 秒 —— 歪过去 0.1、停 0.2、回正 0.1 */
const NUDGE_TILT_DUR = 0.4;
const NUDGE_TILT_DEG = 8;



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
  /**
   * 玩家操作反馈(B 的 nudge)播放进度。'' = 没在播。
   * 只在 handleCatEvents 收到 'nudge' 事件时置位 —— 不要在 nudge() 调用处直接播,
   * 那里的调用会被 1.5 秒节流拦掉一部分,直接播就会出现"猫在抽筋"。
   */
  private nudgeKind: 'happy' | 'curious' | '' = '';
  private nudgeT = 0;
  /** 每次歪头换一边,免得看着像卡住 */
  private nudgeDir = 1;
  /** 上一次瞄准的物品旁边的屏幕坐标;扒拉动画期间猫要停在这里,不能立刻往家走 */
  private catAnchor: { x: number; y: number } | null = null;
  /** 正在等广告拉起。true 时失败页显示"正在加载广告",按钮暂时收起,避免重复点击 */
  private adLoading = false;
  /** 设置面板有没有开。开关状态由 refresh() 重画即可,不需要单独一层节点 */
  private showSettings = false;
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
  /** 每个目录的贴图加载细节,只在控制台输出,方便以后排查 */
  private spriteLog: string[] = [];
  /** 背景铺满用的节点 */
  private bgNode: Node | null = null;
  /**
   * 纯表现的特效列表,两类:
   *   fly —— 物品缩小飞进箱子/暂存槽(收纳动画)
   *   pop —— 点一下物品先胀到 1.08 再弹回(点击反馈)
   * 都自己按 dt 推进,不用 tween:refresh() 会把 content 整个重建,
   * 在被销毁的节点上继续跑 tween 会报错,自己算就能随时丢。
   * 这些节点全挂在 fxLayer 上,refresh() 清不到,所以不会"动画跑到一半节点没了"。
   */
  private fxs: {
    kind: 'fly' | 'pop';
    node: Node;
    from: { x: number; y: number };
    to: { x: number; y: number };
    t: number;
    dur: number;
    /** 飞进箱子时记下是第几个箱子,落地后让它晃一下;-1 = 不晃(进暂存槽) */
    binIndex: number;
  }[] = [];
  /**
   * 正在晃的箱子。存的是"当下那个节点"的引用:
   * 一旦 refresh() 把它销毁重建,isValid 就为假,记录自动丢弃,不会往销毁节点上写坐标。
   */
  private shakes: { node: Node; baseX: number; baseY: number; t: number; dur: number }[] = [];
  /** 正在飞的星星粒子 */
  private particles: {
    node: Node;
    op: UIOpacity;
    x: number; y: number;
    vx: number; vy: number;
    t: number; dur: number; scale: number;
  }[] = [];
  /**
   * 粒子节点池(数组取/还,不每次 new)。
   * 上限 PARTICLE_POOL_CAP:建满后再要就直接返回空,宁可少画一颗星,也不无限建节点。
   */
  private particleFree: Node[] = [];
  private particleTotal = 0;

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
    // 音频:没有音频文件时整条链路都是空转,不会报错、不会卡帧
    AudioManager.attach(this.node);
    AudioManager.preload();
    AudioManager.playMusic();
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
   * 按「已知文件名清单」逐个加载,不依赖 loadDir 返回资源的 name。
   *
   * 为什么不用 loadDir(实测结论,来自用户 Mac 上的画面日志):
   *   - loadDir(..., SpriteFrame) 在所有目录都返回空数组;
   *   - loadDir(..., Texture2D) 能拿到全部文件,但每个 Texture2D 的 name 是同一个值,
   *     用它当映射表的键会互相覆盖,24 张塌成 1 张 —— 表现就是"背景能显示、物品全色块"
   *     (背景目录只有 1 张,覆盖不覆盖都一样)。
   * 所以改成:文件名我们自己知道(关卡 JSON 的 type / 分类 / 猫的动作),
   * 直接按路径取,键就是文件名本身,不可能撞。
   *
   * 先取 spriteFrame 子资源;取不到再取 texture 自己包一层。
   * 单张失败只少一张图,不影响其他,也不会卡住。
   */
  private loadSpritesByName(dir: string, names: string[],
                            onMap: (m: { [k: string]: SpriteFrame }) => void,
                            onDone: () => void) {
    const map: { [k: string]: SpriteFrame } = {};
    let left = names.length;
    if (left === 0) { onDone(); return; }
    let failed = 0;
    const finishOne = () => {
      left -= 1;
      if (left === 0) {
        this.spriteLog.push(dir + ' ' + Object.keys(map).length + '/' + names.length +
          (failed > 0 ? '(失败' + failed + ')' : ''));
        onMap(map);
        onDone();
      }
    };
    for (const nm of names) {
      const base = dir + '/' + nm;
      resources.load(base + '/spriteFrame', SpriteFrame, (err, sf) => {
        if (!err && sf) { map[nm] = sf; finishOne(); return; }
        resources.load(base + '/texture', Texture2D, (err2, tex) => {
          if (!err2 && tex) {
            const f = new SpriteFrame();
            f.texture = tex;
            f.rect = new Rect(0, 0, tex.width, tex.height);
            f.originalSize = new Size(tex.width, tex.height);
            f.packable = false;
            map[nm] = f;
          } else {
            failed += 1;
          }
          finishOne();
        });
      });
    }
  }

  private loadItemSprites(onDone: () => void) {
    // 四个目录各自按已知文件名逐个加载,全部结束(成功或失败)才继续。
    // 任何一张失败都只是少了那张贴图,对应位置自动回退成代码画法,不会崩也不会卡住。
    let pending = 4;
    const finish = () => {
      pending -= 1;
      if (pending === 0) {
        // 只打控制台,不再占用画面。以后图出问题,看一眼这行就知道加载了几张
        console.log(
          '[GameView] 贴图 items=' + Object.keys(this.itemFrames).length + '/' + Object.keys(ITEM_NAME).length +
          ' bins=' + Object.keys(this.binFrames).length + '/' + Object.keys(CATEGORY_STYLE).length +
          ' cat=' + Object.keys(this.catFrames).length + '/' + CAT_POSES.length +
          ' bg=' + (this.bgFrame ? 1 : 0) + '/1',
        );
        console.log('[GameView] 明细: ' + this.spriteLog.join(' | '));
        onDone();
      }
    };
    this.loadSpritesByName('images/items', Object.keys(ITEM_NAME), (m) => { this.itemFrames = m; }, finish);
    this.loadSpritesByName('images/bins', Object.keys(CATEGORY_STYLE), (m) => { this.binFrames = m; }, finish);
    this.loadSpritesByName('images/cat', CAT_POSES, (m) => { this.catFrames = m; }, finish);
    this.loadSpritesByName('images/bg', ['room'], (m) => {
      this.bgFrame = m['room'] || null;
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
    this.clearFx();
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
    this.nudgeKind = '';
    this.nudgeT = 0;
    this.nudgeDir = 1;
    this.catAnchor = null;
    this.lastCatState = 'IDLE';
    this.walkFrom = { x: CAT_HOME.x, y: CAT_HOME.y };
    this.runFrom = { x: CAT_HOME.x, y: CAT_HOME.y };
    this.adLoading = false;
    this.showSettings = false;
    this.clearFx();
    this.catPos = { x: CAT_HOME.x, y: CAT_HOME.y };
    if (this.catNode) {
      this.catNode.setPosition(new Vec3(this.catPos.x, this.catPos.y, 0));
      this.catNode.active = false; // 先在 update 里根据 isGone 决定显示
    }
    this.refresh();
  }

  /** 每帧:推进猫咪逻辑 → 处理事件 → 更新画面 */
  update(dt: number) {
    // 特效要一直在跑,哪怕这关没有猫、哪怕在选关页
    this.updateFxs(dt);
    this.updateShakes(dt);
    this.updateParticles(dt);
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
    const size = itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
    const r = this.state.tapItem(i);
    // 操作被拒绝时必须给玩家解释,否则就是"点了没反应",玩家会以为游戏坏了
    if (!r.ok && r.reason === 'slot-full') {
      const name = ITEM_NAME[spec.type] || '这件';
      this.flashHint('「' + name + '」暂时没地方放,暂存槽也满了');
    }
    // 只报告,不在这里播动画:被 1.5 秒节流拦掉的调用不会发事件,动画统一走 handleCatEvents
    if (this.cat) this.cat.nudge(r.ok ? 'happy' : 'curious');
    if (r.status === 'won') this.recordWin();
    // 音效:点下去一声,成功了再补一声(进箱子 / 进暂存槽不一样),通关另有一声
    AudioManager.play('tap');
    if (r.ok) AudioManager.play(r.kind === 'bin' ? 'drop' : 'pick');
    if (r.status === 'won') AudioManager.play('win');
    this.refresh();
    if (r.ok && r.target !== undefined) {
      const to = r.kind === 'bin' ? this.binScreenPos(r.target) : this.slotScreenPos(r.target);
      this.flyItem(from, to, spec.type, size, r.kind === 'bin' ? r.target : -1);
    } else if (!r.ok) {
      // 被拒绝(比如暂存槽满了)也要有反馈:物品原地涨一下再弹回,玩家才知道"这次点了、但放不进去"
      this.popItem(from, spec.type, size);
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
    // 暂存槽里的物品成功归位,同样让猫高兴一下;被拒绝则歪头
    if (this.cat) this.cat.nudge(r.ok ? 'happy' : 'curious');
    AudioManager.play('tap');
    if (r.ok) AudioManager.play(r.kind === 'bin' ? 'drop' : 'pick');
    if (r.status === 'won') AudioManager.play('win');
    this.refresh();
    if (r.ok && r.target !== undefined) {
      const to = r.kind === 'bin' ? this.binScreenPos(r.target) : this.slotScreenPos(r.target);
      this.flyItem(from, to, spec.type, SLOT_SIZE, r.kind === 'bin' ? r.target : -1);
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
      AudioManager.play('cat');
      this.flashHint('猫被你赶走了,还剩 ' + cat.quotaLeft + ' 次机会');
      this.refresh();
    } else if (r.reason === 'too-late') {
      AudioManager.play('cat');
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
        AudioManager.play('cat');
        this.refresh();
      } else if (e.type === 'nudge') {
        // 走到这里才播动画:被节流拦下的 nudge() 不会有事件,猫也就不会抽筋
        this.nudgeKind = e.kind;
        this.nudgeT = 0;
        if (e.kind === 'curious') this.nudgeDir = -this.nudgeDir;
      }
      // 'cancelled' 里只有玩家自己驱赶(shooed)需要提示,已经在 onTapCat 里给了;
      // unsafe / no-candidate / game-over 玩家无感,不打扰
    }
  }

  /**
   * 把 nudge 的进度画到猫身上。**只动旋转和缩放,绝不动位置** ——
   * 位置归 drawCat 的插值管,两边都写会打架(B 的请求里专门提醒过这一点)。
   */
  private applyNudgePose() {
    const body = this.catBodyNode;
    if (!body) return;
    if (!this.nudgeKind) {
      body.angle = 0;
      body.setScale(new Vec3(1, 1, 1));
      return;
    }
    const dur = this.nudgeKind === 'happy' ? NUDGE_HAPPY_DUR : NUDGE_TILT_DUR;
    const u = clamp(this.nudgeT / dur, 0, 1);
    if (this.nudgeKind === 'happy') {
      // 点头:轻轻胀一下再回来,顺势前倾 4 度
      const e = Math.sin(Math.PI * u);
      const s = 1 + 0.12 * e;
      body.setScale(new Vec3(s, s, 1));
      body.angle = -4 * e;
    } else {
      // 歪头:先歪过去、停住、再回正。用梯形而不是三角形,才有"歪着头看你"的感觉
      const ramp = Math.min(1, Math.min(u, 1 - u) / 0.25);
      body.angle = NUDGE_TILT_DEG * this.nudgeDir * ramp;
      body.setScale(new Vec3(1, 1, 1));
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
      // 猫下场时不保留任何半截姿势,免得下次出现时还歪着头
      this.nudgeKind = '';
      this.nudgeT = 0;
      return;
    }
    if (!node.active) node.active = true;

    // nudge 的计时:播完就停,别让角度/缩放留在最后那一帧
    if (this.nudgeKind) {
      this.nudgeT += dt;
      const dur = this.nudgeKind === 'happy' ? NUDGE_HAPPY_DUR : NUDGE_TILT_DUR;
      if (this.nudgeT >= dur) {
        this.nudgeKind = '';
        this.nudgeT = 0;
      }
    }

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
    // 画完再叠姿势:姿势只改 body 的旋转/缩放,不会覆盖 paintCat 画的任何东西
    this.applyNudgePose();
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
      const off = (itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE) / 2 + CAT_RADIUS - 6;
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
      // 猫缩到 72 之后圈也要跟着收(半身 36):
      //   内圈半径 36+15=51(线宽 10),外圈半径 36+26=62(线宽 5),脉动 ±5,最大触达 70px
      // 内半径 51 > 奶牛半身 36,不会盖住猫自己;
      // 外半径 62 小于相邻物品中心间距(约 108),不会把隔壁那件圈进去,玩家能看清被盯上的是哪件。
      const pulse = Math.sin(this.catClock * 14) * 5;
      ga.lineWidth = 10;
      ga.strokeColor = new Color(226, 120, 90, 235);
      ga.circle(0, 0, CAT_DRAW_SIZE / 2 + 15 + pulse);
      ga.stroke();
      ga.lineWidth = 5;
      ga.strokeColor = new Color(226, 120, 90, 120);
      ga.circle(0, 0, CAT_DRAW_SIZE / 2 + 26 + pulse);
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

  /**
   * 在 fx 层造一个"物品外观"的临时节点:有图贴图,没图退回色块 + 名字。
   * 飞行影子和点击回弹都用它,免得两处各写一遍画法。
   */
  private makeFxItemNode(type: string, size: number, x: number, y: number): Node | null {
    if (!this.fxLayer) return null;
    const n = this.makeNode('fxItem', this.fxLayer, x, y, size, size);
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
    return n;
  }

  /**
   * 收纳成功:物品缩小飞进箱子/暂存槽。
   * binIndex >= 0 表示进了箱子,落地时箱子晃一下 + 冒几颗星星(进暂存槽不算"收纳完成",不放庆祝)。
   * 状态在调用前早就改完了,这里只补视觉。
   */
  private flyItem(from: { x: number; y: number }, to: { x: number; y: number },
                  type: string, size: number, binIndex: number) {
    const n = this.makeFxItemNode(type, size, from.x, from.y);
    if (!n) return;
    this.fxs.push({ kind: 'fly', node: n, from, to, t: 0, dur: FX_FLY_DUR, binIndex });
  }

  /** 点击反馈:原地放一个"长得一样的副本",0.15 秒内胀到 1.08 再弹回,然后消失 */
  private popItem(at: { x: number; y: number }, type: string, size: number) {
    const n = this.makeFxItemNode(type, size, at.x, at.y);
    if (!n) return;
    this.fxs.push({ kind: 'pop', node: n, from: at, to: at, t: 0, dur: FX_POP_DUR, binIndex: -1 });
  }

  private dropFxNode(n: Node) {
    if (!isValid(n, true)) return;
    n.removeFromParent();
    n.destroy();
  }

  /** 每帧推进飞行影子和点击回弹 */
  private updateFxs(dt: number) {
    for (let k = this.fxs.length - 1; k >= 0; k--) {
      const f = this.fxs[k];
      // 节点被别处销毁了就只丢记录,绝不往死节点上写东西
      if (!isValid(f.node, true)) {
        this.fxs.splice(k, 1);
        continue;
      }
      f.t += dt;
      const p = Math.min(1, f.t / f.dur);
      // 点击反馈的"涨一下":sin 的半段弧,0 → 1.08 → 1,比线性像真的按下去
      // 飞行时也叠这半段弧,所以"点下去胀一下"和"被吸进箱子"是连着的,不是两段动画
      const grow = 1 + (FX_POP_SCALE - 1) * Math.sin(Math.PI * Math.min(1, f.t / FX_POP_DUR));

      if (f.kind === 'pop') {
        f.node.setScale(new Vec3(grow, grow, 1));
        if (p >= 1) {
          this.dropFxNode(f.node);
          this.fxs.splice(k, 1);
        }
        continue;
      }

      const e = p * p; // 缓入:先慢后快,像被箱子"吸"进去
      f.node.setPosition(new Vec3(
        f.from.x + (f.to.x - f.from.x) * e,
        f.from.y + (f.to.y - f.from.y) * e,
        0,
      ));
      const s = grow * (1 - 0.72 * e);
      f.node.setScale(new Vec3(s, s, 1));
      if (p >= 1) {
        this.dropFxNode(f.node);
        this.fxs.splice(k, 1);
        if (f.binIndex >= 0) {
          this.shakeBin(f.binIndex);
          this.burstParticles(f.to);
        }
      }
    }
  }

  // ===================== 箱子晃动 + 星星粒子(纯表现) =====================

  /**
   * 让第 p 个箱子晃一下。
   * 箱子节点每次 refresh() 都会重建,所以这里按名字现找当前那个;
   * 同一个箱子连续被撞时只重置计时,不重复入列(两条记录会抢着改同一个节点,画面会抖成两倍幅度)。
   */
  private shakeBin(p: number) {
    if (!this.content) return;
    const n = this.content.getChildByName('bin' + p);
    if (!n || !isValid(n, true)) return;
    for (const s of this.shakes) {
      if (s.node === n) {
        s.t = 0;
        return;
      }
    }
    const pos = n.position;
    this.shakes.push({ node: n, baseX: pos.x, baseY: pos.y, t: 0, dur: SHAKE_DUR });
  }

  private updateShakes(dt: number) {
    for (let k = this.shakes.length - 1; k >= 0; k--) {
      const s = this.shakes[k];
      if (!isValid(s.node, true)) {
        this.shakes.splice(k, 1);
        continue;
      }
      s.t += dt;
      const p = Math.min(1, s.t / s.dur);
      // 衰减的正弦:左右各 3px 抖两个来回,到 0.15 秒刚好停在 0
      const dx = SHAKE_AMP * (1 - p) * Math.sin(p * Math.PI * 4);
      s.node.setPosition(new Vec3(s.baseX + dx, s.baseY, 0));
      if (p >= 1) {
        s.node.setPosition(new Vec3(s.baseX, s.baseY, 0));
        this.shakes.splice(k, 1);
      }
    }
  }

  /** 从池子取一个星星节点;池满就返回 null(宁可少一颗星,也不无限建节点) */
  private acquireParticle(): Node | null {
    const n = this.particleFree.pop();
    if (n) {
      n.active = true;
      return n;
    }
    if (this.particleTotal >= PARTICLE_POOL_CAP || !this.fxLayer) return null;
    const node = this.makeNode('star', this.fxLayer, 0, 0, 40, 40);
    // 星星形状是固定的,建的时候画一次就够;复用只改位置/大小/透明度,不再重画
    const g = node.addComponent(Graphics);
    const r = 16;
    g.fillColor = rgb([247, 206, 92]);
    g.strokeColor = rgb(COLOR.brown, 190);
    g.lineWidth = 3;
    g.moveTo(0, r);
    for (let i = 1; i <= 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.45;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.close();
    g.fill();
    g.stroke();
    node.addComponent(UIOpacity);
    this.particleTotal++;
    return node;
  }

  private releaseParticle(n: Node) {
    if (!isValid(n, true)) return;
    n.active = false;
    this.particleFree.push(n);
  }

  /** 收纳成功时在箱子口冒 3~5 颗星星 */
  private burstParticles(at: { x: number; y: number }) {
    const count = 3 + Math.floor(Math.random() * 3); // 3、4 或 5
    for (let i = 0; i < count; i++) {
      const n = this.acquireParticle();
      if (!n) return;
      const op = n.getComponent(UIOpacity);
      if (!op) return;
      op.opacity = 255;
      const x = at.x + (Math.random() - 0.5) * BIN_W * 0.45;
      const y = at.y + (Math.random() - 0.5) * 24;
      const sc = 0.55 + Math.random() * 0.35;
      n.setPosition(new Vec3(x, y, 0));
      n.setScale(new Vec3(sc, sc, 1));
      this.particles.push({
        node: n, op, x, y,
        vx: (Math.random() - 0.5) * 220,
        vy: 150 + Math.random() * 130,
        t: 0, dur: PARTICLE_DUR, scale: sc,
      });
    }
  }

  private updateParticles(dt: number) {
    for (let k = this.particles.length - 1; k >= 0; k--) {
      const p = this.particles[k];
      if (!isValid(p.node, true)) {
        this.particles.splice(k, 1);
        continue;
      }
      p.t += dt;
      const u = Math.min(1, p.t / p.dur);
      p.vy -= 900 * dt; // 上抛后自由落体
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.node.setPosition(new Vec3(p.x, p.y, 0));
      const sc = p.scale * (1 - 0.35 * u);
      p.node.setScale(new Vec3(sc, sc, 1));
      p.op.opacity = Math.round(255 * (1 - u * u));
      if (u >= 1) {
        this.releaseParticle(p.node);
        this.particles.splice(k, 1);
      }
    }
  }

  /** 清掉所有还在跑的特效(换关、回选关页时用,免得飞到新画面上) */
  private clearFx() {
    for (const f of this.fxs) this.dropFxNode(f.node);
    this.fxs.length = 0;
    // 晃到一半的箱子:先把坐标还原,再丢记录(随后 refresh() 会把它重建回原位)
    for (const s of this.shakes) {
      if (isValid(s.node, true)) s.node.setPosition(new Vec3(s.baseX, s.baseY, 0));
    }
    this.shakes.length = 0;
    for (const p of this.particles) this.releaseParticle(p.node);
    this.particles.length = 0;
  }

  // ===================== 绘制 =====================

  /** 根据当前状态整屏重画(原型阶段物品最多 30 件,重画开销可忽略) */
  private refresh() {
    if (!this.content) return;
    this.clearContent();
    const root = this.content;

    if (this.screen === 'select') {
      this.drawLevelSelect(root);
    } else {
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
      // 设置放左上角,和「选关」对称,不挤标题
      this.makeMiniButton(root, '设置', -290, 610, 110, 36, () => {
        this.showSettings = true;
        this.refresh();
      });

      if (state.status === 'won') this.drawResult(root, true, state);
      else if (state.status === 'lost') this.drawResult(root, false, state);
    }

    // 设置面板永远画在最上层,压在结算弹窗之上
    if (this.showSettings) this.drawSettings(root);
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

    // 「继续上次进度」:存档里 unlockedLevel 是"下一关该打的",通到第 3 关它就是 4。
    // 只在一关都没通关时不显示,免得和新玩家抢注意力。
    const next = SaveManager.get().unlockedLevel;
    if (next > 1) {
      const idx = Math.min(next, this.levels.length) - 1;
      const text = next > this.levels.length ? '重新挑战第 ' + this.levels.length + ' 关' : '继续第 ' + next + ' 关';
      this.makeButton(root, text, 0, -530, 340, 76, () => this.startLevel(idx));
    }

    // 选关页也给一个设置入口,不用先进关卡才能关声音
    this.makeMiniButton(root, '设置', 290, 600, 110, 36, () => {
      this.showSettings = true;
      this.refresh();
    });
  }

  /**
   * 设置面板。做得极简:音效开关 / 音乐开关 / 音量,全部存在 SaveManager 里,下次进来还记得。
   * 现在仓库里没有任何音频文件,所以这里点开是"能调但听不到"—— 面板底部有一行说明,
   * 免得玩家以为是坏了。文件放进 assets/resources/audio/ 后自动生效。
   */
  private drawSettings(root: Node) {
    const maskW = DESIGN_W + 400;
    const maskH = DESIGN_H + 800;
    const mask = this.makeNode('mask', root, 0, 0, maskW, maskH);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = rgb([0, 0, 0], 120);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    // 点面板外的空白处 = 关掉,这是手机上最常见的习惯
    mask.on(Node.EventType.TOUCH_END, () => {
      this.showSettings = false;
      this.refresh();
    });

    const card = this.makeNode('settings', root, 0, 20, 560, 520);
    const cg = card.addComponent(Graphics);
    cg.fillColor = rgb(COLOR.cream);
    cg.roundRect(-280, -260, 560, 520, 28);
    cg.fill();
    cg.strokeColor = rgb(COLOR.brown);
    cg.lineWidth = 4;
    cg.roundRect(-280, -260, 560, 520, 28);
    cg.stroke();
    // 点在卡片上要吞掉,否则会穿到遮罩上把面板关掉
    card.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    this.makeLabel(card, '设置', 0, 210, 30, COLOR.text);

    this.drawSettingRow(card, '音效', 110, AudioManager.soundOn, () => {
      AudioManager.setSoundOn(!AudioManager.soundOn);
      this.refresh();
    });
    this.drawSettingRow(card, '音乐', 20, AudioManager.musicOn, () => {
      AudioManager.setMusicOn(!AudioManager.musicOn);
      this.refresh();
    });

    // 音量:10% 一档。没有滑条就没有拖动,少一类触摸问题
    this.makeLabel(card, '音量', -170, -70, 24, COLOR.brown);
    this.makeMiniButton(card, '-', 10, -70, 70, 56, () => {
      AudioManager.setVolume(AudioManager.volume - 0.1);
      this.refresh();
    });
    this.makeLabel(card, Math.round(AudioManager.volume * 100) + '%', 105, -70, 24, COLOR.text);
    this.makeMiniButton(card, '+', 200, -70, 70, 56, () => {
      AudioManager.setVolume(AudioManager.volume + 0.1);
      this.refresh();
    });

    this.makeLabel(card, '还没有音频文件时,听不到声音是正常的', 0, -140, 16, COLOR.wood);
    this.makeButton(card, '关闭', 0, -200, 300, 76, () => {
      this.showSettings = false;
      this.refresh();
    });
  }

  /** 设置面板里的一行:左边名字,右边开/关 */
  private drawSettingRow(card: Node, name: string, y: number, on: boolean, onClick: () => void) {
    this.makeLabel(card, name, -170, y, 24, COLOR.brown);
    this.makeMiniButton(card, on ? '开' : '关', 200, y, 90, 56, onClick);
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
        // 只把「已装 / 容量」做成底部的小圆角底片叠上去,保证箱名只出现一次。
        //
        // 【踩过的坑】图片必须挂在**子节点**上,不能和 Graphics 挂在同一个节点:
        // 这个节点上面已经 addComponent(Graphics) 了,再 addComponent(Sprite),
        // 结果是一张都画不出来(计数小片在、箱子图不见)。
        // 猫的贴图一直是挂子节点(catSpriteNode),所以猫从来没出过这个问题。
        const art = this.makeNode('binArt', n, 0, 0, BIN_H, BIN_H);
        const sp = art.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = bf;
        const t = art.getComponent(UITransform);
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
      // 物品尺寸 = 房间缩放 × 显示倍数。节点尺寸同时也是触摸命中框,所以这里改一次就够
      const w = itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
      const h = itemH(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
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
