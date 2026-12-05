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
/**
 * 四只猫的品种。素材文件名 = 品种_动作.png(英式 grey,和 B 的 catIds 一致)。
 * 关卡里 cat.catIds 写别的名字时,那只会退回老的单猫图或手绘 —— 不会崩。
 */
const CAT_IDS = ['cow', 'tux', 'grey', 'silver'];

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
/** 待机时猫待的位置改了打法:不再是固定一个点,而是按 catCount 沿地毯下沿排开 */
/**
 * 第 i 只猫(一共 n 只)待机的位置(屏幕坐标)。
 * 沿地毯下沿均匀排开,四只时正好一只一个点位,不会叠在一起。
 */
function catHomeAt(i: number, n: number): { x: number; y: number } {
  const k = Math.max(1, n);
  const w = ROOM_MAX_X - ROOM_MIN_X;
  const x = ROOM_MIN_X + (w * (i + 0.5)) / k;
  return {
    x: clamp(x, ROOM_MIN_X + CAT_RADIUS, ROOM_MAX_X - CAT_RADIUS),
    y: ROOM_MIN_Y + CAT_RADIUS + 8,
  };
}

/**
 * 选关页卡片右下角的小插画。**按关卡名绑定**,不按下标 ——
 * 名字是唯一且稳定的,下标会随关卡增删而错位。
 * 素材一律取自已有的 items/ bins/ cat/,不新造图(主控 M 给的对照表)。
 * 末尾的「！」在查表时会被去掉,所以这里不用写。
 */
const CARD_ART: { [name: string]: { kind: 'item' | 'bin' | 'cat'; key: string }[] } = {
  '猫猫只是路过': [{ kind: 'item', key: 'ball' }],
  '先放这里吧': [{ kind: 'bin', key: 'stationery' }],
  '箱子不够用了': [{ kind: 'bin', key: 'toy' }],
  '书山要塌啦': [{ kind: 'item', key: 'novel' }],
  '谁把家弄乱了': [{ kind: 'item', key: 'block' }],
  '越挖越不对劲': [{ kind: 'item', key: 'spoon' }],
  '六箱大作战': [{ kind: 'bin', key: 'book' }],
  '客厅沦陷了': [{ kind: 'bin', key: 'cloth' }],
  '谁又闯祸了': [{ kind: 'cat', key: 'cow_face' }],
  // 第 10 关是"连猫一起收",四种猫头 2×2
  '连猫一起收': [
    { kind: 'cat', key: 'cow_face' },
    { kind: 'cat', key: 'tux_face' },
    { kind: 'cat', key: 'grey_face' },
    { kind: 'cat', key: 'silver_face' },
  ],
};

/** 抬爪预警圈的两层颜色。提成常量:原来每帧每只猫都要 new 两个 Color */
const ALERT_COLOR_IN = new Color(226, 120, 90, 235);
const ALERT_COLOR_OUT = new Color(226, 120, 90, 120);

/** 一只猫的画面数据。位置每帧由 drawCat 算,这里只存节点引用和各段动画的起点 */
interface CatView {
  /** 猫的品种,和素材前缀一致:cow / tux / grey / silver */
  id: string;
  node: Node;
  /** 预警圈 */
  alert: Node;
  /** 身体:nudge 的旋转/缩放加在这一层,不影响预警圈 */
  body: Node;
  /** 手绘兜底的五官 */
  face: Node;
  /** 贴图节点 */
  sprite: Node;
  pos: { x: number; y: number };
  home: { x: number; y: number };
  /** 本段动作的起点(WALK / RUN_AWAY 用) */
  from: { x: number; y: number };
  /** 待机浮动的相位差,四只错开才不会像复制粘贴 */
  bob: number;
  /**
   * 下面全是**性能缓存**。手机端每帧都做 getComponent / 字符串拼接 / new Vec3 会明显掉帧,
   * 这些引用在 buildCatViews 里建节点时拿一次就够,运行期不再查。
   */
  alertG: Graphics;
  bodyG: Graphics;
  faceG: Graphics;
  spriteC: Sprite | null;
  uit: UITransform | null;
  /** 当前贴图与它对应的动作名(动作没变就不重新查表和换图) */
  framePose: string;
  frame: SpriteFrame | null;
  /** 上一帧已经画出来的状态,用来跳过没变化的层 */
  drawnAlert: boolean;
  drawnAngle: number;
  drawnScale: number;
  drawnFaceActive: boolean;
  /** 手绘层当前有没有画东西(有贴图后要把这层清一次,之后就不再碰) */
  drawnHandDrawn: boolean;
}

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
 * 一次最多 5 颗、寿命 0.4 秒,正常玩连 10 个都用不到。**20 是主控给定的大暴走封顶值**。
 */
const PARTICLE_POOL_CAP = 20;

/**
 * ⚠️ **发布前必须改成 false** ⚠️
 *
 * 广告位(AD_CONFIG.rewardedVideoUnitId)还没填时,看广告的入口要不要直接发奖励。
 * true  = 开发期:不发广告、直接把那一格给玩家,**只为了能验证链路**。
 * false = 正式:提示「暂时没有广告,稍后再试」,不发奖。
 *
 * 为什么要有这个闸:如果只靠"adUnitId 是不是空的"来兜底,将来配置广告位的人
 * 只要漏填一次,这条白送奖励的路径就会原样带到线上,而且它"工作正常",没人会发现。
 * 所以用一个显式常量把它锁住,发布核对时逐项过。
 */
const DEV_GRANT_WITHOUT_AD = true;

/**
 * ⚠️ **发布前改成 false** ⚠️
 * 打开后会检测"整屏重画"的耗时,只在超过 16ms(掉一帧)时打一条日志,5 秒内最多一条。
 * 用来判断"点一下卡一下"到底是重画太慢,还是别的原因。
 */
const DEV_PROFILE = true;

// ===== 猫咪的玩家操作反馈(B 的 nudge)=====
/** happy(玩家收纳成功):轻轻胀一下再回来,0.3 秒 */
const NUDGE_HAPPY_DUR = 0.3;
/** curious(操作被拒绝):歪头,0.4 秒 —— 歪过去 0.1、停 0.2、回正 0.1 */
const NUDGE_TILT_DUR = 0.4;
const NUDGE_TILT_DEG = 8;



function rgb(c: [number, number, number], a = 255): Color {
  return new Color(c[0], c[1], c[2], a);
}

/** 平滑插值:两端速度为 0,用来代替线性,动作不生硬 */
function smoothStep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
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
  /**
   * 猫的画面:每只猫一套常驻节点,不随 refresh() 重建(动画连续、点击不断)。
   * 逻辑层只有**一个** CatSystem 管四只猫(cat.cats / cat.activeCat),
   * 这里按关卡配置的 catCount 建对应数量的画面。
   */
  private catViews: CatView[] = [];
  /** 上一帧的猫咪状态,用来捕捉状态切换的瞬间(比如 WALK 的起点) */
  private lastCatState = 'IDLE';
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
  /**
   * 打架的表现阶段。逻辑层只给 none/warn/fight,
   * 这里的 'return' 是界面自己加的收尾:打完让四只猫滑回各自点位,而不是瞬移。
   */
  private fightPhase: 'none' | 'warn' | 'fight' | 'return' = 'none';
  /** 打架阶段已经过了多久,用来做猫聚拢的过渡 */
  private fightT = 0;
  /**
   * 打架期间正在"飞"的物品下标。飞行途中不画原位的那件,
   * 否则会看到"一件留在原地 + 一件飞走"的重影。
   * 落地 refresh 时清空。
   */
  private catfightFlying: number[] = [];
  /** 上一次打"重画耗时"日志的时间,用来限流 */
  private lastProfileAt = 0;
  /** nudge 播放期间 body 的缩放不是 1,需要用这个标记在结束时复位一次 */
  private nudgeRestScale = false;
  /** 每帧都要改坐标/缩放,复用同一个 Vec3,避免每帧 new 出一堆小对象触发 GC 卡顿 */
  private tmpVec = new Vec3();
  /** 当前帧的震动偏移,猫节点要跟着一起抖 */
  private shakeOffset = { x: 0, y: 0 };
  /** 屏幕震动的剩余时间/幅度(只震一次,幅度封顶 6px) */
  private shakeT = 0;
  private shakeDur = 0;
  private shakeAmp = 0;
  /** 上一帧的"输入是否被猫锁住"。变化时要重画一次,物品才会跟着变暗/恢复 */
  private lastInputLocked = false;
  /**
   * 上次画选关页时每关的星数。用来判断"这次星星是不是变多了"——
   * 只有变多才弹一下,否则每次重画(关设置面板、切页)都会弹,变成噪音。
   * null 表示还没建立基线:第一次画只记录、不弹。
   */
  private starSeen: { [levelId: string]: number } | null = null;
  /** 正在弹的星级行 */
  private starPops: { node: Node; t: number; dur: number }[] = [];
  /** 上一次报告的"没画出插画的关卡"名单,用来避免每次重画都刷同一条日志 */
  private lastNoArt = '';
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
    // 猫的节点不在这里建:每关按 catCount 现建(catViews),建好后再把 fxLayer 提到最上层
    // 动画层放在猫之上:飞行中的物品影子、星星要盖在一切之上,不会被 refresh() 清掉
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
          ' cat=' + Object.keys(this.catFrames).length + '/' + (CAT_IDS.length * CAT_POSES.length + CAT_POSES.length) +
          ' bg=' + (this.bgFrame ? 1 : 0) + '/1',
        );
        console.log('[GameView] 明细: ' + this.spriteLog.join(' | '));
        onDone();
      }
    };
    this.loadSpritesByName('images/items', Object.keys(ITEM_NAME), (m) => { this.itemFrames = m; }, finish);
    this.loadSpritesByName('images/bins', Object.keys(CATEGORY_STYLE), (m) => { this.binFrames = m; }, finish);
    // 25 个名字:四只猫 × 五个动作(品种_动作),外加老的五个单猫名做兜底
    const catNames: string[] = CAT_POSES.slice();
    for (const id of CAT_IDS) for (const pose of CAT_POSES) catNames.push(id + '_' + pose);
    this.loadSpritesByName('images/cat', catNames, (m) => { this.catFrames = m; }, finish);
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
    for (const v of this.catViews) if (v.node.active) v.node.active = false;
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
    this.fightPhase = 'none';
    this.fightT = 0;
    this.lastInputLocked = false;
    this.catfightFlying = [];
    this.adLoading = false;
    this.showSettings = false;
    this.clearFx();
    // 按本关的 catCount / catIds 重建猫的画面(没开猫就是 0 只)
    this.buildCatViews();
    this.refresh();
  }

  /** 每帧:推进猫咪逻辑 → 处理事件 → 更新画面 */
  update(dt: number) {
    // 特效要一直在跑,哪怕这关没有猫、哪怕在选关页
    this.updateFxs(dt);
    this.updateShakes(dt);
    this.updateParticles(dt);
    this.updateStarPops(dt);
    this.updateShake(dt);
    // 选关页不推进猫咪,也不画它
    if (this.screen !== 'play') {
      for (const v of this.catViews) if (v.node.active) v.node.active = false;
      return;
    }
    if (!this.cat) return;
    this.cat.update(dt);
    this.handleCatEvents();
    this.drawCat(dt);
  }

  /** 显示一条短提示,1.8 秒后自动消失 */
  private flashHint(text: string, seconds = 1.8) {
    this.hint = text;
    this.unscheduleAllCallbacks();
    this.scheduleOnce(() => {
      this.hint = '';
      this.refresh();
    }, seconds);
  }

  // ===================== 点击处理 =====================

  private onTapItem(i: number) {
    // 猫打架期间逻辑层锁住玩家输入(cat.isInputLocked):直接返回,连点击反馈都不播。
    // 画面这边会把物品整体压暗一档当作提示,否则玩家会以为点击坏了、反复戳。
    // 注意:猫自己的点击不锁,驱赶必须一直能用。
    if (this.cat && this.cat.isInputLocked) return;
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
  /**
   * 看广告 → 本关临时暂存槽 +1。
   * 两个入口共用:游戏进行中点「看广告 +1 格」,失败后点「看广告复活」。
   * 奖励由 GameState.grantTemporarySlots(1) 发放 —— **广告层只负责"看完没有",绝不直接改游戏状态**。
   * 加完格子后失败状态会自动重新判定(失败是算出来的,不是标记),所以复活=接着玩,不是重开。
   */
  private onWatchAd() {
    if (this.adLoading) return;
    const state = this.state;
    if (!state || !state.canGrantTemporarySlots()) return;
    this.adLoading = true;
    this.refresh();
    AdManager.showRewardedVideo(
      () => {
        this.adLoading = false;
        this.grantBonusSlot();
      },
      (reason) => {
        this.adLoading = false;
        this.refresh();
        // 玩家自己看到一半关掉的,安静回到原画面,不要弹指责性提示
        if (reason === 'closed-early') return;
        if (reason === 'no-ad-unit') {
          // 广告位还没配。**能不能白送由 DEV_GRANT_WITHOUT_AD 决定,不由"id 是不是空的"决定** ——
          // 后者会在漏填配置时把免费奖励原样带到线上,而且看起来一切正常。
          if (!DEV_GRANT_WITHOUT_AD) {
            this.flashHint('暂时没有广告,稍后再试');
            return;
          }
          console.log('[GameView] 广告位还没配置,DEV_GRANT_WITHOUT_AD=true,本次直接发放奖励(发布前必须改为 false)');
          this.grantBonusSlot(true);
          return;
        }
        this.flashHint('暂时没有广告,稍后再试');
      },
    );
  }

  /** 真正发奖励:本关暂存槽 +1。加不了就说明白为什么,不让玩家白等 */
  private grantBonusSlot(devFallback = false) {
    const state = this.state;
    if (!state) return;
    const wasLost = state.status === 'lost';
    if (state.grantTemporarySlots(1)) {
      AudioManager.play('win');
      this.flashHint((wasLost ? '复活了!多一格继续收' : '多了一格,继续收') + (devFallback ? '(开发期直接发放)' : ''));
      this.refresh();
      return;
    }
    this.refresh();
    this.flashHint('这个局面加一格也解不开,试试重玩本关');
  }

  private onTapSlot(s: number) {
    // 和物品入口同一条规矩:打架期间玩家不能动任何东西。
    // 那 0.8 秒里物品正在被挪,这时从暂存槽把东西放回场上,会和"正在打乱"的位置数据打架。
    if (this.cat && this.cat.isInputLocked) return;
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
      this.flyItem(from, to, spec.type, this.slotLayout().size, r.kind === 'bin' ? r.target : -1);
    }
  }

  // ===================== 猫咪 =====================

  /**
   * 按本关配置建猫的画面节点。
   * 数量取 `cat.catCount`(1~4,默认 4),品种取 `cat.catIds`(默认 cow/tux/grey/silver)。
   * 全部由逻辑层决定,这里不写死 —— 换配置就换猫,不用改界面代码。
   */
  private buildCatViews() {
    for (const v of this.catViews) {
      if (v.node.isValid) {
        v.node.removeFromParent();
        v.node.destroy();
      }
    }
    this.catViews = [];
    const cat = this.cat;
    if (!cat) return;

    const ids = cat.cats && cat.cats.length > 0 ? cat.cats : ['cow'];
    const n = Math.max(1, Math.min(4, ids.length));
    for (let i = 0; i < n; i++) {
      const id = ids[i];
      const home = catHomeAt(i, n);
      const node = this.makeNode('cat' + i, this.node, home.x, home.y, CAT_HIT, CAT_HIT);
      // 三层各用一个 Graphics:预警圈 / 身体 / 五官,每帧只 clear 自己那一层
      const alert = this.makeNode('alert', node);
      const body = this.makeNode('body', node);
      const face = this.makeNode('face', body);
      const alertG = alert.addComponent(Graphics);
      const bodyG = body.addComponent(Graphics);
      const faceG = face.addComponent(Graphics);
      // 贴图层:有图时显示它、隐藏手绘层;没图就反过来
      const sprite = this.makeNode('catSprite', body, 0, 0, CAT_DRAW_SIZE, CAT_DRAW_SIZE);
      const spriteC = sprite.addComponent(Sprite);
      sprite.active = false;
      node.active = false;
      node.on(Node.EventType.TOUCH_END, this.onCatTouch, this);
      this.catViews.push({
        id, node, alert, body, face, sprite,
        pos: { x: home.x, y: home.y },
        home,
        from: { x: home.x, y: home.y },
        bob: i * 1.7,
        alertG, bodyG, faceG, spriteC,
        uit: node.getComponent(UITransform),
        framePose: '',
        frame: null,
        drawnAlert: false,
        drawnAngle: 0,
        drawnScale: 1,
        drawnFaceActive: face.active,
        drawnHandDrawn: false,
      });
    }
    // 猫是新加的子节点,会把星星粒子压到下面 —— 把特效层提回最上层
    if (this.fxLayer && this.fxLayer.isValid && this.fxLayer.parent) {
      this.fxLayer.setSiblingIndex(this.node.children.length - 1);
    }
  }

  /** 来了就给这次点击,别再往下传给物品;没给出去就不吞(理论上也传不到物品,但别自找麻烦) */
  private onCatTouch(ev: EventTouch) {
    if (this.onTapCat()) ev.propagationStopped = true;
  }

  /**
   * 点猫 = 驱赶。返回 true 表示这次点击被猫吃掉了。
   * 只有预警阶段(走过去 + 抬爪)点它才有用:猫逃跑、本次捣乱取消,但会消耗一次机会。
   * 打架预警期间点任意一只 → 整场取消,不消耗次数(B 的规则)。
   */
  private onTapCat(): boolean {
    const cat = this.cat;
    if (!cat) return false;
    const r = cat.tap();
    if (r.cancelled) {
      AudioManager.play('cat');
      this.flashHint(r.catfight ? '猫被你赶走了,这场架没打成' : '猫被你赶走了,还剩 ' + cat.quotaLeft + ' 次机会');
      this.refresh();
      return true;
    }
    if (r.reason === 'too-late') {
      AudioManager.play('cat');
      this.flashHint('它已经扒完了,赶不上啦');
      this.refresh();
      return true;
    }
    return r.hit;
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
      } else if (e.type === 'CATFIGHT_WARN') {
        // 四只猫聚拢,这 3 秒里点任意一只都能拦下来
        this.fightPhase = 'warn';
        this.fightT = 0;
        AudioManager.play('cat');
        this.flashHint('猫要打起来了!点任意一只猫能拦下来');
      } else if (e.type === 'CATFIGHT_FALLBACK') {
        // 逻辑层没在预算内证出"全面打乱"不会死局,退回了温和方案:少挪几件。
        // 紧接着还会来 CATFIGHT_START(items 是回退方案真正挪的那几件),飞行照常播。
        // 文案只用"弄乱了一点",不带任何报错口吻 —— 玩家不需要知道背后有求解器。
        this.flashHint('猫只弄乱了一点', 2);
      } else if (e.type === 'CATFIGHT_START') {
        this.fightPhase = 'fight';
        this.fightT = 0;
        AudioManager.play('cat');
        this.startShake(6, 0.35); // 只震一次,幅度 6px(主控:≤6px 且只震一次)
        this.flyCatfightMoves(e.items);
      } else if (e.type === 'CATFIGHT_END') {
        // 先滑回各自点位再归位,避免"打完瞬间瞬移回家"
        this.fightPhase = 'return';
        this.fightT = 0;
        for (const v of this.catViews) v.from = { x: v.pos.x, y: v.pos.y };
        this.refresh(); // 兜底:飞行若被打断,这里保证物品是最终位置
        if (e.cancelled) this.flashHint('拦住了,猫散了');
        else this.flashHint('猫打了一架,东西全乱了');
      }
      // 'cancelled' 里只有玩家自己驱赶(shooed)需要提示,已经在 onTapCat 里给了;
      // unsafe / no-candidate / game-over 玩家无感,不打扰
    }
  }

  /** 打架时四只猫聚拢的点(屏幕坐标):地毯中间偏下,不压住顶部的箱子 */
  private fightGatherPoint(): { x: number; y: number } {
    return { x: 0, y: ROOM_MIN_Y + 90 };
  }

  /** 第 i 只猫在聚拢圈上的位置:围成一个扁圆,不叠在一起 */
  private fightRingPos(i: number, n: number): { x: number; y: number } {
    const c = this.fightGatherPoint();
    const ang = (Math.PI * 2 * i) / Math.max(1, n) - Math.PI / 2;
    return { x: c.x + Math.cos(ang) * 62, y: c.y + Math.sin(ang) * 42 };
  }

  /**
   * 第 i 只猫在混战里冲去的点。特意放在地毯四角附近 ——
   * 从中央冲出去必然横穿物品堆,这就是需求里"从物品堆穿过"那一段。
   */
  private fightChaosPos(i: number): { x: number; y: number } {
    const w = ROOM_MAX_X - ROOM_MIN_X;
    const h = ROOM_MAX_Y - ROOM_MIN_Y;
    const fx = [0.12, 0.88, 0.22, 0.78];
    const fy = [0.18, 0.28, 0.82, 0.72];
    return {
      x: ROOM_MIN_X + w * fx[i % 4],
      y: ROOM_MIN_Y + h * fy[i % 4],
    };
  }

  /** 屏幕震动:只震一次,幅度封顶 6px,时间到自动归零 */
  private startShake(amp: number, dur: number) {
    this.shakeAmp = Math.min(6, amp);
    this.shakeDur = dur;
    this.shakeT = 0;
  }

  private updateShake(dt: number) {
    if (this.shakeDur <= 0) return;
    this.shakeT += dt;
    const done = this.shakeT >= this.shakeDur;
    const a = done ? 0 : this.shakeAmp * (1 - this.shakeT / this.shakeDur);
    const ox = done ? 0 : Math.sin(this.shakeT * 92) * a;
    const oy = done ? 0 : Math.cos(this.shakeT * 67) * a * 0.6;
    if (this.content && this.content.isValid) this.content.setPosition(this.tmpVec.set(ox, oy, 0));
    if (this.fxLayer && this.fxLayer.isValid) this.fxLayer.setPosition(this.tmpVec.set(ox, oy, 0));
    this.shakeOffset = { x: ox, y: oy };
    if (done) this.shakeDur = 0;
  }

  /**
   * 打架把若干件物品挪走:用现成的飞行影子从旧位置飞到新位置。
   * 这里**先不 refresh**,让画面还停在旧位置;等影子全部落地再重画,
   * 于是"飞过去"和"出现在新位置"是同一瞬间。
   */
  private flyCatfightMoves(moves: { itemIndex: number; from: { x: number; y: number }; to: { x: number; y: number } }[]) {
    const state = this.state;
    if (!state) return;
    for (const m of moves) {
      const spec = state.items[m.itemIndex];
      if (!spec) continue;
      const from = roomToDesign(m.from.x, m.from.y);
      const to = roomToDesign(m.to.x, m.to.y);
      const size = itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
      this.flyItem(from, to, spec.type, size, -1);
      this.catfightFlying.push(m.itemIndex);
    }
    // 飞行时长 0.26 秒(远小于主控要求的 0.6 秒上限),落地后再重画并解除隐藏
    this.scheduleOnce(() => {
      this.catfightFlying = [];
      this.refresh();
    }, FX_FLY_DUR + 0.02);
  }

  /**
   * 把 nudge 的进度画到某只猫身上。**只动旋转和缩放,绝不动位置** ——
   * 位置归 drawCat 的插值管,两边都写会打架(B 的请求里专门提醒过这一点)。
   */
  private applyNudgePose(body: Node) {
    if (!this.nudgeKind) {
      if (body.angle !== 0) body.angle = 0;
      if (this.nudgeRestScale) {
        this.nudgeRestScale = false;
        body.setScale(this.tmpVec.set(1, 1, 1));
      }
      return;
    }
    const dur = this.nudgeKind === 'happy' ? NUDGE_HAPPY_DUR : NUDGE_TILT_DUR;
    const u = clamp(this.nudgeT / dur, 0, 1);
    if (this.nudgeKind === 'happy') {
      // 点头:轻轻胀一下再回来,顺势前倾 4 度
      const e = Math.sin(Math.PI * u);
      const s = 1 + 0.12 * e;
      this.nudgeRestScale = true;
      body.setScale(this.tmpVec.set(s, s, 1));
      body.angle = -4 * e;
    } else {
      // 歪头:先歪过去、停住、再回正。用梯形而不是三角形,才有"歪着头看你"的感觉
      const ramp = Math.min(1, Math.min(u, 1 - u) / 0.25);
      body.angle = NUDGE_TILT_DEG * this.nudgeDir * ramp;
      if (this.nudgeRestScale) {
        this.nudgeRestScale = false;
        body.setScale(this.tmpVec.set(1, 1, 1));
      }
    }
  }

  /** 每帧根据猫咪状态移动并重画所有猫(不碰物品节点,避免整屏重建) */
  private drawCat(dt: number) {
    const cat = this.cat;
    const state = this.state;
    if (!cat || !state || this.catViews.length === 0) return;

    // 关卡没开猫、机会用完、或者结算弹窗出来时不画猫
    const visible = !cat.isGone && state.status === 'playing';
    if (!visible) {
      for (const v of this.catViews) if (v.node.active) v.node.active = false;
      // 猫下场时不保留任何半截姿势,免得下次出现时还歪着头
      this.nudgeKind = '';
      this.nudgeT = 0;
      return;
    }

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
    if (this.fightPhase !== 'none') this.fightT += dt;

    // 打架锁输入的开关要立刻反映到画面上(物品压暗),所以状态一变就重画一次
    const locked = !!cat.isInputLocked;
    if (locked !== this.lastInputLocked) {
      this.lastInputLocked = locked;
      this.refresh();
    }

    const activeIdx = clamp(Math.floor(cat.activeCat), 0, this.catViews.length - 1);
    // 状态刚切换的那一帧记下起点,之后用 cat.progress 在起点与终点之间插值
    if (cat.state !== this.lastCatState) {
      const v = this.catViews[activeIdx];
      if (v && (cat.state === 'WALK' || cat.state === 'RUN_AWAY')) {
        v.from = { x: v.pos.x, y: v.pos.y };
      }
      if (cat.state === 'IDLE') this.catAnchor = null;
      this.lastCatState = cat.state;
    }

    const target = this.catTarget();

    for (let i = 0; i < this.catViews.length; i++) {
      const v = this.catViews[i];
      if (!v.node.active) v.node.active = true;
      const isActive = i === activeIdx;

      let px = v.home.x;
      let py = v.home.y;

      if (this.fightPhase === 'warn') {
        // ① 登场:四只从各自点位围拢到中央一圈(0.45 秒),然后原地蓄势
        const ring = this.fightRingPos(i, this.catViews.length);
        const k = smoothStep(Math.min(1, this.fightT / 0.45));
        px = v.home.x + (ring.x - v.home.x) * k;
        py = v.home.y + (ring.y - v.home.y) * k;
      } else if (this.fightPhase === 'fight') {
        // ② 追逐混战:从围拢点朝各自的混乱点冲出去(0.35 秒),路径横穿物品堆;
        //    冲到位之后再小幅抖,像在撕扯
        const ring = this.fightRingPos(i, this.catViews.length);
        const chaos = this.fightChaosPos(i);
        const e = smoothStep(Math.min(1, this.fightT / 0.35));
        px = ring.x + (chaos.x - ring.x) * e;
        py = ring.y + (chaos.y - ring.y) * e;
        const tail = this.fightT - 0.35;
        if (tail > 0) {
          const ramp = Math.min(1, tail / 0.12);
          px += Math.sin(tail * 42 + v.bob) * 5 * ramp;
          py += Math.cos(tail * 37 + v.bob) * 4 * ramp;
        }
      } else if (this.fightPhase === 'return') {
        // ④ 散场:从打架位置滑回各自点位(0.45 秒),不瞬移
        const k = smoothStep(Math.min(1, this.fightT / 0.45));
        px = v.from.x + (v.home.x - v.from.x) * k;
        py = v.from.y + (v.home.y - v.from.y) * k;
        if (this.fightT >= 0.45) this.fightPhase = 'none';
      } else if (isActive) {
        if (cat.state === 'WALK') {
          // 走多久完全由逻辑层的 timing.walkSeconds 决定,界面不再自己算 px/秒
          const p = cat.progress;
          px = v.from.x + (target.x - v.from.x) * p;
          py = v.from.y + (target.y - v.from.y) * p;
        } else if (cat.state === 'RUN_AWAY') {
          // 猫不再跑出屏幕(机会用完后它还要留在场上等打架),而是跑回自己的点位
          const p = cat.progress;
          px = v.from.x + (v.home.x - v.from.x) * p;
          py = v.from.y + (v.home.y - v.from.y) * p;
        } else if (cat.state !== 'IDLE') {
          // PREPARE_MISCHIEF / MISCHIEF:站在下手的地方
          px = target.x;
          py = target.y;
        }
      }

      v.pos.x = px;
      v.pos.y = py;
      // 待机时轻微上下浮动,幅度很小,不能像抽搐;四只错开相位
      let yy = py;
      if (cat.state === 'IDLE' && this.fightPhase === 'none') {
        yy += Math.sin(this.catClock * 2.2 + v.bob) * 4;
      }
      v.node.setPosition(this.tmpVec.set(px + this.shakeOffset.x, yy + this.shakeOffset.y, 0));

      const preparing = isActive && cat.state === 'PREPARE_MISCHIEF';
      const alertOn = preparing || this.fightPhase === 'warn';
      const pose = this.fightPhase === 'fight'
        ? 'mischief'
        : this.fightPhase === 'return'
          ? 'runaway'
          : isActive ? this.poseOf(cat.state) : 'idle';
      this.paintCatAt(v, pose, alertOn, preparing);

      // 只有"现在点它有用"的时候才把热区放到 CAT_HIT,平时缩到猫本身那么大,
      // 否则四只猫会在地毯上挖出四块点不到物品的死区
      const tappable = preparing || (isActive && cat.state === 'WALK') || this.fightPhase === 'warn';
      const ut = v.uit;
      if (ut) {
        const sz = tappable ? CAT_HIT : CAT_DRAW_SIZE;
        if (ut.width !== sz) ut.setContentSize(sz, sz);
      }
      if (isActive) this.applyNudgePose(v.body);
    }
  }

  /** 猫当前该待的位置(屏幕坐标):预警时站在目标物品旁边 */
  private catTarget(): { x: number; y: number } {
    const cat = this.cat;
    const state = this.state;
    if (!cat || !state || this.catViews.length === 0) return this.catViews.length > 0 ? this.catViews[0].home : { x: 0, y: 0 };
    // 猫只能在地毯范围内活动,不能跑到沙发和地板上
    const loX = ROOM_MIN_X + CAT_RADIUS;
    const hiX = ROOM_MAX_X - CAT_RADIUS;
    const loY = ROOM_MIN_Y + CAT_RADIUS;
    const hiY = ROOM_MAX_Y - CAT_RADIUS;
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
    const v = this.catViews[clamp(Math.floor(cat.activeCat), 0, this.catViews.length - 1)];
    if (cat.state === 'MISCHIEF' && this.catAnchor) return this.catAnchor;
    return v ? v.home : { x: 0, y: 0 };
  }

  /** 逻辑状态 → 动作名(对应素材文件的 pose 后缀) */
  private poseOf(state: string): string {
    if (state === 'WALK') return 'walk';
    if (state === 'PREPARE_MISCHIEF' || state === 'MISCHIEF') return 'mischief';
    if (state === 'RUN_AWAY') return 'runaway';
    return 'idle';
  }

  /**
   * 某只猫某个动作的贴图。
   * 先找 `品种_动作`(cow_idle 这种);没有就退回老的单猫图(idle 这种),
   * 再没有就返回 null 让调用方手绘 —— 换美术的过程中缺几张图也不会崩。
   */
  private catFrameFor(id: string, pose: string): SpriteFrame | null {
    const f = this.catFrames[id + '_' + pose];
    if (f) return f;
    return this.catFrames[pose] || null;
  }

  /**
   * 画一只猫。有美术图就按状态切图,没图退回手绘占位(圆脑袋 + 三角耳朵 + 眼睛 + 胡须)。
   * 三层各用一个 Graphics:预警圈 / 身体 / 五官,每帧只 clear 自己那一层。
   */
  private paintCatAt(v: CatView, pose: string, alertOn: boolean, preparing: boolean) {
    const r = CAT_RADIUS;
    // 贴图只在"动作变了"时查一次。catFrameFor 里要做 `id + '_' + pose` 字符串拼接,
    // 每帧都拼等于每帧分配内存,四只猫 60 帧就是 240 次/秒 —— 手机上会顶出 GC 抖动。
    if (v.framePose !== pose) {
      v.framePose = pose;
      v.frame = this.catFrameFor(v.id, pose);
    }
    const frame = v.frame;
    const useSprite = !!frame;

    // 打架时四只猫一起抖,看着才像在打;角度没变就不写
    const jitter = this.fightPhase === 'fight'
      ? Math.sin(this.catClock * 34 + v.bob) * 8
      : preparing
        ? Math.sin(this.catClock * 18 + v.bob) * 3
        : 0;
    const angle = jitter * 0.6;
    if (v.drawnAngle !== angle) {
      v.drawnAngle = angle;
      v.body.angle = angle;
    }

    // ---- 第一层:预警圈 ----
    // 只有真在预警时才每帧重画(它本身要脉动);不预警时最多清一次,之后完全不碰。
    const ga = v.alertG;
    if (alertOn) {
      ga.clear();
      // 猫 72 之后圈也要跟着收(半身 36):
      //   内圈半径 36+15=51(线宽 10),外圈半径 36+26=62(线宽 5),脉动 ±5,最大触达 70px
      // 内半径 51 > 猫半身 36,不会盖住猫自己;外半径 62 小于相邻物品中心间距(约 108)
      const pulse = Math.sin(this.catClock * 14 + v.bob) * 5;
      ga.lineWidth = 10;
      ga.strokeColor = ALERT_COLOR_IN;
      ga.circle(jitter * 0.5, 0, CAT_DRAW_SIZE / 2 + 15 + pulse);
      ga.stroke();
      ga.lineWidth = 5;
      ga.strokeColor = ALERT_COLOR_OUT;
      ga.circle(jitter * 0.5, 0, CAT_DRAW_SIZE / 2 + 26 + pulse);
      ga.stroke();
      v.drawnAlert = true;
    } else if (v.drawnAlert) {
      ga.clear();
      v.drawnAlert = false;
    }

    // ---- 第二层:身体 ----
    if (useSprite) {
      const sp = v.spriteC;
      if (sp) {
        if (sp.spriteFrame !== frame) sp.spriteFrame = frame;
        if (!v.sprite.active) v.sprite.active = true;
        // 抬爪时略微放大,和预警圈一起提示"该点它了";倍数没变就不写缩放
        const k = alertOn ? 1.12 : 1;
        if (v.drawnScale !== k) {
          v.drawnScale = k;
          v.sprite.setScale(this.tmpVec.set(k, k, 1));
        }
      }
      if (v.drawnFaceActive) {
        v.face.active = false;
        v.drawnFaceActive = false;
      }
      // 从"手绘"切到"贴图"时,把手绘层清一次;之后这个 Graphics 再也不碰
      if (v.drawnHandDrawn) {
        v.bodyG.clear();
        v.drawnHandDrawn = false;
      }
      return; // 有图时耳朵和五官都不用画
    }

    // ---- 没有美术图时的兜底手绘(冷路径:有图时上面已经 return) ----
    if (v.sprite.active) v.sprite.active = false;
    if (!v.drawnFaceActive) {
      v.face.active = true;
      v.drawnFaceActive = true;
    }
    const gb = v.bodyG;
    gb.clear();
    v.drawnHandDrawn = true;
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
    const gf = v.faceG;
    gf.clear();
    gf.fillColor = rgb(COLOR.text);
    gf.strokeColor = rgb(COLOR.text);
    const blinking = !alertOn && Math.sin(this.catClock * 2.2 + v.bob) > 0.985;
    if (blinking) {
      gf.lineWidth = 4;
      gf.moveTo(-r * 0.36, r * 0.12);
      gf.lineTo(-r * 0.16, r * 0.12);
      gf.moveTo(r * 0.16, r * 0.12);
      gf.lineTo(r * 0.36, r * 0.12);
      gf.stroke();
    } else {
      const er = alertOn ? 7 : 5;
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

  /** 暂存槽第 s 格的中心(和 drawSlots 共用 slotLayout()) */
  private slotScreenPos(s: number): { x: number; y: number } {
    const L = this.slotLayout();
    const totalW = L.cap * L.size + (L.cap - 1) * L.gap;
    return { x: -totalW / 2 + L.size / 2 + s * (L.size + L.gap), y: SLOT_Y };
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
        f.node.setScale(this.tmpVec.set(grow, grow, 1));
        if (p >= 1) {
          this.dropFxNode(f.node);
          this.fxs.splice(k, 1);
        }
        continue;
      }

      const e = p * p; // 缓入:先慢后快,像被箱子"吸"进去
      f.node.setPosition(this.tmpVec.set(
        f.from.x + (f.to.x - f.from.x) * e,
        f.from.y + (f.to.y - f.from.y) * e,
        0,
      ));
      const s = grow * (1 - 0.72 * e);
      f.node.setScale(this.tmpVec.set(s, s, 1));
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
      s.node.setPosition(this.tmpVec.set(s.baseX + dx, s.baseY, 0));
      if (p >= 1) {
        s.node.setPosition(this.tmpVec.set(s.baseX, s.baseY, 0));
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
      p.node.setPosition(this.tmpVec.set(p.x, p.y, 0));
      const sc = p.scale * (1 - 0.35 * u);
      p.node.setScale(this.tmpVec.set(sc, sc, 1));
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
    const t0 = DEV_PROFILE ? performance.now() : 0;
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
    if (DEV_PROFILE) this.reportRefreshCost(t0);
  }

  /**
   * 重画耗时自检。整屏重画是每次点击都做的事,一次超过 16ms 就会掉一帧,
   * 手机上表现为"点一下卡一下"。只在超阈值时打日志,且 5 秒内最多一条,不刷屏。
   * 发布前把 DEV_PROFILE 改成 false。
   */
  private reportRefreshCost(t0: number) {
    const ms = performance.now() - t0;
    if (ms < 16) return;
    const now = performance.now();
    if (now - this.lastProfileAt < 5000) return;
    this.lastProfileAt = now;
    console.warn('[GameView] 重画耗时 ' + ms.toFixed(1) + 'ms(超过 16ms 会掉一帧),节点数约 ' + this.content!.children.length);
  }

  /**
   * 选关页的底:铺真背景图,再盖一层奶油色半透明罩。
   * 这样选关页和关卡里是同一个"家",而不是一块死板的纯色。
   * 罩子必须单独一个节点:图片和 Graphics 挂在同一个节点上会互相盖住(踩过的坑)。
   */
  private drawSelectBackdrop(root: Node) {
    const n = this.makeNode('selectBg', root, 0, 0, DESIGN_W, DESIGN_H);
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
    }
    // alpha 210:太透会跟家具花纹打架、卡片读不清;太实又跟纯色底没区别
    const veil = this.makeNode('veil', root, 0, 0, DESIGN_W, DESIGN_H);
    const gv = veil.addComponent(Graphics);
    gv.fillColor = rgb(COLOR.cream, 210);
    gv.rect(-DESIGN_W / 2 - 200, -DESIGN_H / 2 - 400, DESIGN_W + 400, DESIGN_H + 800);
    gv.fill();
  }

  /** 往当前路径上加一颗五角星(不 fill/stroke,由调用方统一决定) */
  private starPoints(g: Graphics, cx: number, cy: number, r: number) {
    g.moveTo(cx, cy + r);
    for (let i = 1; i <= 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.45;
      g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.close();
  }

  /**
   * 一排 total 颗星,前 got 颗实心,其余空心。以 (cx, cy) 为中心水平排开。
   *
   * 为什么不用 "★☆" 字符:微信小游戏的默认字体不一定带这两个字形,
   * 缺字时星级会变成方块或空白,玩家就看不出自己拿了几星。用 Graphics 画永远不依赖字体。
   *
   * 顺序有讲究:先把实心星的路径攒完 fill 一次,再攒空心的路径 stroke 一次。
   * 反过来的话,后一次 fill 会把空心的那颗也涂实。
   */
  private drawStarRow(parent: Node, cx: number, cy: number, r: number, got: number, total: number, gapFactor = 2.5): Node {
    const gap = r * gapFactor;
    // 节点放在中心点、星星以 0 为中心排开:整排缩放时才是"从中间弹",不会往一边跑
    const n = this.makeNode('stars', parent, cx, cy, gap * total + r * 2, r * 2.6);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb([247, 206, 92]);
    g.strokeColor = rgb(COLOR.brown);
    g.lineWidth = 3;
    const xOf = (i: number) => (i - (total - 1) / 2) * gap;
    for (let i = 0; i < got && i < total; i++) this.starPoints(g, xOf(i), 0, r);
    if (got > 0) g.fill();
    for (let i = Math.max(0, got); i < total; i++) this.starPoints(g, xOf(i), 0, r);
    g.stroke();
    return n;
  }

  /**
   * 卡片右下角的小插画。
   *
   * 【为什么只有 48×48,不是 72】卡片 300×168,徽章占左侧(−144~−76),关卡名占
   * x −36~96(最长 6 字 132px),三颗星占 x −22.5~82.5 / y −45~−15。
   * 真正空着的只有右下角 x 92~142(宽 50)、y −76~−10(高 66)这一块,
   * 所以取 48×48、中心 (118,−46):离星星 10px、离卡片右缘 8px、离卡片底 8px。
   * 72×72 会压关卡名 —— 关卡名是这个页面的主要内容,不能为了装饰图缩字或挤位置。
   *
   * 第 10 关有四张猫头,2×2 排、每个 24×24(整体 52×52),用同一块区域。
   */
  private drawCardArt(card: Node, name: string, cardW = 300, cardH = 168): boolean {
    // 关卡名末尾的标点不参与查表。
    // 【踩过的坑】原来只去掉了「!」「！」,漏掉「?」「？」——第 5 关「谁把家弄乱了？」
    // 因此查表失败、插画不显示。教训:做字符串规范化,要么覆盖全部同类字符,要么根本别做。
    const list = CARD_ART[name.replace(/[!！?？。.，,、\s]+$/, '')];
    if (!list || list.length === 0) return false;
    const single = list.length === 1;
    // 位置跟着卡片尺寸走:右下角,离右缘 8、离底 14(300×168 时正好是 (118,-46),和之前一致)
    const kk = Math.min(1, cardH / 168, cardW / 300);
    const size = Math.round((single ? 48 : 24) * kk);
    const cx = cardW / 2 - 8 - size / 2;
    const cy = -cardH / 2 + 14 + size / 2;
    const half = Math.round(size * 0.55);
    const spots = single
      ? [{ x: cx, y: cy }]
      : [{ x: cx - half, y: cy + half }, { x: cx + half, y: cy + half },
         { x: cx - half, y: cy - half }, { x: cx + half, y: cy - half }];
    let drew = false;
    for (let i = 0; i < list.length && i < spots.length; i++) {
      const sf = this.frameForArt(list[i]);
      if (!sf) continue; // 没这张图就不画,不拿别的图凑数
      const n = this.makeNode('art', card, spots[i].x, spots[i].y, size, size);
      const sp = n.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = n.getComponent(UITransform);
      if (t) t.setContentSize(size, size);
      drew = true;
    }
    return drew;
  }

  /** 从三个已加载的图集里取插画用的那张图 */
  private frameForArt(a: { kind: 'item' | 'bin' | 'cat'; key: string }): SpriteFrame | null {
    if (a.kind === 'item') return this.itemFrames[a.key] || null;
    if (a.kind === 'bin') return this.binFrames[a.key] || null;
    return this.catFrames[a.key] || null;
  }

  /**
   * 标题下方的四只猫探头。只用已有素材 `cat/品种_face.png`,**不重画猫**。
   * 四个头像错落摆放(高矮差 ±5),不然四张一模一样高度会像复制粘贴。
   * 尺寸 48:实测这个高度塞得进"副标题下沿 536 ~ 卡片顶 460"这条带,并且不压卡片。
   */
  private drawCatPeek(root: Node) {
    const ids = ['cow', 'tux', 'grey', 'silver'];
    const offs = [-5, 3, 5, -3];
    const size = 48;
    for (let i = 0; i < ids.length; i++) {
      const x = -108 + i * 72;
      const y = 496 + offs[i];
      const n = this.makeNode('peek' + ids[i], root, x, y, size, size);
      const sf = this.catFrames[ids[i] + '_face'];
      if (sf) {
        // 图片单独挂一个节点:和 Graphics 同节点会互相盖住(踩过的坑)
        const sp = n.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = n.getComponent(UITransform);
        if (t) t.setContentSize(size, size);
      } else {
        // 素材没加载到也别留空:画个圆墩占位,不影响排版
        const g = n.addComponent(Graphics);
        g.fillColor = rgb(COLOR.wood);
        g.circle(0, 0, size / 2 - 4);
        g.fill();
        g.strokeColor = rgb(COLOR.brown);
        g.lineWidth = 3;
        g.circle(0, 0, size / 2 - 4);
        g.stroke();
      }
    }
  }

  /**
   * 星星比上次多时才弹一下。
   * 基线在第一次画选关页时建立,所以刚启动不会满屏乱弹;
   * 打完一关回到选关页,只有那关的星星会弹。
   */
  private popStarsIfNew(levelId: number, stars: number, row: Node) {
    const key = String(levelId);
    if (!this.starSeen) {
      this.starSeen = {};
    }
    const before = this.starSeen[key];
    if (before === undefined) {
      // 第一次见这个关卡:只记下来,不弹
      this.starSeen[key] = stars;
      return;
    }
    if (stars > before) {
      this.starSeen[key] = stars;
      this.starPops.push({ node: row, t: 0, dur: 0.45 });
    } else {
      this.starSeen[key] = stars;
    }
  }

  /** 星级弹跳:0.45 秒内从 1 鼓到 1.35 再回到 1 */
  private updateStarPops(dt: number) {
    for (let k = this.starPops.length - 1; k >= 0; k--) {
      const p = this.starPops[k];
      if (!isValid(p.node, true)) {
        this.starPops.splice(k, 1);
        continue;
      }
      p.t += dt;
      const u = Math.min(1, p.t / p.dur);
      const s = 1 + 0.35 * Math.sin(Math.PI * u);
      p.node.setScale(this.tmpVec.set(s, s, 1));
      if (u >= 1) {
        p.node.setScale(this.tmpVec.set(1, 1, 1));
        this.starPops.splice(k, 1);
      }
    }
  }

  /**
   * 选关页。每关一张卡片,显示关卡名和历史最好星级。
   * 原型阶段所有关卡都可点(方便测试任意一关),以后要做进度解锁时,
   * 用 SaveManager.get().unlockedLevel 判断即可。
   */
  private drawLevelSelect(root: Node) {
    this.drawSelectBackdrop(root);

    // 标题、副标题各上移 24:中间腾出 48px 的带,专门放四只探头猫
    this.makeLabel(root, '连猫一起收', 0, 600, 46, COLOR.text);
    this.makeLabel(root, '选一个关卡开始', 0, 548, 24, COLOR.brown);
    this.drawCatPeek(root);

    // 尺寸按 10 关 / 2 列 / 5 行排满算过:
    // 网格宽 300*2+24 = 624(屏幕 720,两侧余 48);
    // 网格高 168*5+22*4 = 928,顶边 460、底边 -468,上下都留出约 170 的空白,不会头重脚轻
    // 网格参数**按关卡数算**,不再写死 2 列 × 5 行。
    // 关卡从 10 增到 13 时,原来那套固定网格会拉到 y=-848(屏幕只有 -640),
    // 直接掉出屏幕还压住「继续」按钮。规则:
    //   ≤10 关:2 列(卡片 300 宽,最宽裕)
    //   >10 关:3 列,行数自然减少
    //   卡片高度按"可用高度 ÷ 行数"算,上限 168;可用高度 = 顶 460 到 底部 -470(给继续按钮留位)
    const n = this.levels.length;
    const cols = n <= 10 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const GAP_X = cols === 2 ? 24 : 16;
    const GAP_Y = cols === 2 ? 22 : 18;
    const topY = 460; // 卡片区顶部
    const AVAIL_H = 930; // 460 → -470
    const CARD_H = Math.min(168, Math.floor((AVAIL_H - (rows - 1) * GAP_Y) / rows));
    const CARD_W = cols === 2
      ? 300
      : Math.floor((686 - (cols - 1) * GAP_X) / cols);
    // 卡片变小,里面的字号/徽章/星星/插画跟着按比例收,免得撑破
    const k = Math.min(1, CARD_H / 168);
    // 字号先看卡片宽度(名字是横向占位的),再看高度
    const nameSize = CARD_W >= 280 ? 22 : CARD_W >= 200 ? 16 : 14;
    const badgeR = Math.round(Math.min(34, CARD_H * 0.2));
    const starR = CARD_W >= 280 ? 15 : Math.max(7, Math.round(12 * k));
    const starGap = CARD_W >= 280 ? 2.5 : 2.2;
    const badgeCX = -CARD_W / 2 + 8 + badgeR;
    const nameX = Math.round((badgeCX + badgeR + (CARD_W / 2 - 8)) / 2);
    // 插画占位:尺寸随卡片等比缩,右下角留 8px 边。
    // 窄卡片(3 列)时星级要避开它 —— 两者都在卡片下半部分,横向一重叠就会糊成一团
    const artK = Math.min(1, CARD_H / 168, CARD_W / 300);
    const artSize = Math.max(18, Math.round(48 * artK));
    const artLeft = CARD_W / 2 - 8 - artSize;
    const starCX = CARD_W >= 280 ? nameX : Math.round((badgeCX + badgeR + artLeft) / 2);
    // 自检用:哪几关没画出插画(名字对不上表 / 图没加载到),只在控制台说一次,不打扰玩家
    const noArt: string[] = [];

    for (let i = 0; i < this.levels.length; i++) {
      const lv = this.levels[i];
      const r = Math.floor(i / cols);
      const c = i % cols;
      const cx = -(cols * CARD_W + (cols - 1) * GAP_X) / 2 + CARD_W / 2 + c * (CARD_W + GAP_X);
      const cy = topY - CARD_H / 2 - r * (CARD_H + GAP_Y);

      const card = this.makeNode('level' + lv.id, root, cx, cy, CARD_W, CARD_H);
      const cg = card.addComponent(Graphics);
      // 柔和投影:整体下移 5px 的一层半透明浅棕,先画,卡片再压上去。
      // 别用真正的阴影偏移算法,原型阶段这一点就够把卡片"托"起来了
      cg.fillColor = rgb(COLOR.brown, 46);
      cg.roundRect(-CARD_W / 2, -CARD_H / 2 - 5, CARD_W, CARD_H, 22);
      cg.fill();

      const stars = SaveManager.getBestStars(lv.id);
      // 已通关:更暖的奶油 + 深褐描边;未通关:降饱和的灰米色 + 浅褐描边,但**照样能点**
      cg.fillColor = rgb(stars > 0 ? [248, 233, 199] : [226, 219, 207]);
      cg.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 20);
      cg.fill();
      cg.strokeColor = rgb(stars > 0 ? COLOR.brown : [188, 176, 160]);
      cg.lineWidth = 4;
      cg.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 20);
      cg.stroke();

      // 左边圆形关卡号徽章:深木色圆底 + 奶油色数字。有了它"第几关"一眼能扫,
      // 右边就只放关卡名,主次分明(原来两行字挤在中间,分不出哪个是重点)
      const badge = this.makeNode('badge', card, badgeCX, CARD_H * 0.05, badgeR * 2, badgeR * 2);
      const bg = badge.addComponent(Graphics);
      // 徽章**不跟着降饱和**:关卡号是导航信息,不是进度信息,任何时候都要一眼能扫到
      bg.fillColor = rgb(COLOR.brown);
      bg.circle(0, 0, badgeR);
      bg.fill();
      bg.strokeColor = rgb(COLOR.cream, 200);
      bg.lineWidth = 3;
      bg.circle(0, 0, badgeR - 5);
      bg.stroke();
      this.makeLabel(badge, String(lv.id), 0, 0, Math.round(badgeR * 0.82), COLOR.cream);

      this.makeLabel(card, lv.name, nameX, CARD_H * 0.15, nameSize, stars > 0 ? COLOR.text : [110, 100, 88]);

      let starRow: Node | null = null;
      if (stars > 0) {
        // 星级用 Graphics 画,不再用 ★/☆ 字符:微信小游戏默认字体可能缺这两个字形
        starRow = this.drawStarRow(card, starCX, -CARD_H * 0.18, starR, stars, 3, starGap);
      } else {
        this.makeLabel(card, '还没通关', starCX, -CARD_H * 0.18, Math.max(12, Math.round(16 * k)), [168, 156, 140]);
      }
      // 右下角小插画(素材来自已有图集,按关卡名绑定)
      if (!this.drawCardArt(card, lv.name, CARD_W, CARD_H)) noArt.push(lv.name);
      // 成绩变好才弹一下(见 popStarsIfNew),否则每次重画都弹就成了噪音
      if (starRow) this.popStarsIfNew(lv.id, stars, starRow);

      // 按下反馈:缩到 0.96,松手/滑走还原。和物品点击的"胀一下"是同一套语言
      card.on(Node.EventType.TOUCH_START, () => card.setScale(new Vec3(0.96, 0.96, 1)));
      card.on(Node.EventType.TOUCH_CANCEL, () => card.setScale(new Vec3(1, 1, 1)));
      card.on(Node.EventType.TOUCH_END, () => {
        card.setScale(new Vec3(1, 1, 1));
        this.startLevel(i);
      });
    }

    // 「继续上次进度」:存档里 unlockedLevel 是"下一关该打的",通到第 3 关它就是 4。
    // 只在一关都没通关时不显示,免得和新玩家抢注意力。
    const next = SaveManager.get().unlockedLevel;
    if (next > 1) {
      const idx = Math.min(next, this.levels.length) - 1;
      const text = next > this.levels.length ? '重新挑战第 ' + this.levels.length + ' 关' : '继续第 ' + next + ' 关';
      this.makeButton(root, text, 0, -530, 340, 76, () => this.startLevel(idx));
    }

    // 自检:漏画插画就在控制台点一次名(同一批只报一次,免得每次重画都刷屏)
    const missKey = noArt.join('|');
    if (noArt.length > 0 && missKey !== this.lastNoArt) {
      this.lastNoArt = missKey;
      console.warn('[GameView] 选关页这几关没画出插画(名字对不上表或图没加载到): ' + noArt.join('、'));
    } else if (noArt.length === 0) {
      this.lastNoArt = '';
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
      // 这里以前是「最好 ★★☆」的纯文字,同样有缺字形风险,改成 文字 + 画出来的三颗小星
      this.makeLabel(root, '最好', 212, 550, 20, COLOR.wood);
      this.drawStarRow(root, 262, 551, 8, best, 3);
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
    // 打架锁输入期间,所有场上物品统一压暗,告诉玩家"现在点不动"
    const locked = !!this.cat && this.cat.isInputLocked;
    const order: number[] = [];
    for (let i = 0; i < state.items.length; i++) {
      if (state.itemStatus[i] !== 'board') continue;
      if (this.catfightFlying.indexOf(i) >= 0) continue; // 正在飞的先不画,避免重影
      order.push(i);
    }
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
      this.drawItemBody(n, spec.category, spec.type, w, h, state.isBlocked(i), spec.key === true, locked);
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
  private drawItemBody(n: Node, category: string, type: string, w: number, h: number,
                       blocked: boolean, isKey = false, locked = false) {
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
      if (locked) {
        // 偏冷灰的一层:和"被压住"的暖褐遮罩区分开,读起来是"暂时不能动"而不是"拿不到"
        g.fillColor = new Color(120, 112, 104, 95);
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
    if (locked) {
      g.fillColor = new Color(120, 112, 104, 95);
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
  /**
   * 暂存槽排布。**绘制、点击反算、飞行动画三处共用这一份**,改一处就全对。
   *
   * 为什么不能写死 110:容量 5 时 5×110 + 4×14 = 606,正好装进 648 宽的底部底板;
   * 看广告加槽后变成 6 格(6×110+5×14 = 730)就会顶出底板和屏幕,
   * 7 格更夸张。所以超过 5 格时按底板内宽 636 等比收小。
   */
  private slotLayout(): { size: number; gap: number; cap: number } {
    const cap = this.state ? this.state.slots.capacity : 5;
    if (cap <= 5) return { size: SLOT_SIZE, gap: 14, cap };
    const gap = 12;
    const size = Math.floor((636 - (cap - 1) * gap) / cap);
    return { size, gap, cap };
  }

  private drawSlots(root: Node, state: GameState) {
    const L = this.slotLayout();
    const cap = L.cap;
    const size = L.size;
    const gap = L.gap;
    const totalW = cap * size + (cap - 1) * gap;
    const labelY = SLOT_Y + size / 2 + 34;
    this.makeLabel(root, '暂存槽', 0, labelY, 24, COLOR.brown);

    // 看广告加一格:只在"还能加"的时候出现,加过就消失(每关只有一次,失败后复活是另一次)
    // 打架期间所有状态变更都锁住,这个入口同样藏起来(和物品/暂存槽点击一致的规矩)
    const fightLocked = !!this.cat && this.cat.isInputLocked;
    if (state.status === 'playing' && state.canGrantTemporarySlots() && !this.adLoading && !fightLocked) {
      // x=235:按钮右缘 315,留在底部底板(±324)里面,不悬空
      this.makeMiniButton(root, '看广告 +1 格', 235, labelY, 160, 40, () => this.onWatchAd());
    }

    for (let s = 0; s < cap; s++) {
      const cx = -totalW / 2 + size / 2 + s * (size + gap);
      const n = this.makeNode('slot' + s, root, cx, SLOT_Y, size, size);
      const idx = state.slots.slots[s];
      if (idx < 0) {
        const g = n.addComponent(Graphics);
        g.fillColor = rgb(COLOR.wood, 70);
        g.roundRect(-size / 2, -size / 2, size, size, 16);
        g.fill();
        g.strokeColor = rgb(COLOR.wood);
        g.lineWidth = 3;
        g.roundRect(-size / 2, -size / 2, size, size, 16);
        g.stroke();
      } else {
        const spec = state.items[idx];
        // 此刻有对应箱子可收的暂存物品正常显示,否则稍暗,提示"还不能放"
        const canPlace = state.bins.canAccept(spec.category);
        this.drawItemBody(n, spec.category, spec.type, size, size, !canPlace, spec.key === true);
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
      // 星级同样用画的,不用 ★/☆ 字符(微信默认字体可能缺字形)
      this.drawStarRow(panel, 0, 70, 26, stars, 3);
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
      // 次按钮:看广告复活 = 本关暂存槽 +1 并**保留当前局面接着玩**(不是重开)。
      // 只描边、更小、更靠下,和主按钮明确区分(微信规范:广告不能伪装成"继续游戏"按钮)。
      // 复活入口每关只有一次,用掉之后这个按钮就不再出现,免得玩家白看广告。
      if (state.canRevive()) {
        this.makeAdButton(panel, '看广告 +1 格,接着玩', 0, -150, 300, 60, () => this.onWatchAd());
      } else if (state.bonusSlots > 0) {
        this.makeLabel(panel, '本关的看广告机会已经用过了', 0, -150, 20, COLOR.wood);
      }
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
