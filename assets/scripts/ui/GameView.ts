import { _decorator, Component, Node, Graphics, Label, Sprite, SpriteFrame, Texture2D, Rect, Size, UITransform, Color, EventTouch, resources, view, ResolutionPolicy, Vec3, UIOpacity, isValid } from 'cc';
import type { LevelData, ItemSpec } from '../logic/Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../logic/Types';
import { GameState } from '../logic/GameState';
import type { Move } from '../logic/GameState';
import type { BinQueue } from '../logic/BinQueue';
import { getSmartHint, makeSafeSolvableCheck, shuffleBoardSafely } from '../logic/Solver';
import { CatSystem } from '../logic/cat/CatSystem';
import { CAT_PROFILES, isCatUnlocked, rankForStars } from '../logic/CatCatalog';
import { buildDailyLevel, todayDateKey } from '../logic/DailyChallenge';
import { loadAllLevels } from '../level/LevelLoader';
import { SaveManager } from '../save/SaveManager';
import { AudioManager } from '../audio/AudioManager';
import { AdManager } from '../ad/AdManager';
import { GAME_CONFIG } from '../config/GameConfig';
import {
  bindLifecycle,
  copyText,
  getSafeBottomInset,
  getSafeTopInset,
  initPassiveShare,
  openPrivacyContract,
  vibrateLight,
} from '../platform/WeChatPlatform';
import { COLOR, ITEM_NAME, styleOf, CATEGORY_STYLE } from './Palette';

const { ccclass } = _decorator;

// ===== 屏幕布局(设计分辨率 720 x 1280,原点在屏幕中心,y 向上) =====
const DESIGN_W = 720;
const DESIGN_H = 1280;
const BIN_Y = 448;
const ROOM_SCALE = 0.828; // 530 / 640
const ITEM_DRAW_SCALE = 1.15;
const ROOM_LEFT = -250;
const ROOM_TOP = 236;

const CAT_POSES = ['idle', 'walk', 'mischief', 'runaway', 'face'];
const CAT_IDS = ['cow', 'tux', 'grey', 'silver'];

function roomToDesign(x: number, y: number): { x: number; y: number } {
  return { x: ROOM_LEFT + x * ROOM_SCALE, y: ROOM_TOP - y * ROOM_SCALE };
}

const ROOM_MIN_X = ROOM_LEFT;
const ROOM_MAX_X = ROOM_LEFT + ROOM_WIDTH * ROOM_SCALE;
const ROOM_MIN_Y = ROOM_TOP - ROOM_HEIGHT * ROOM_SCALE;
const ROOM_MAX_Y = ROOM_TOP;
const SLOT_Y = -454;
const ASSIST_Y = -548;
const BIN_W = 200;
const BIN_H = 130;
const SLOT_SIZE = 104;

// ===== 猫咪常量 =====
const CAT_RADIUS = 24;
const CAT_HIT = 104;
const CAT_DRAW_SIZE = 72;
const PANEL_ALPHA = 228;

const LEVELS_PER_PAGE = 8;
const MAX_HINTS_PER_LEVEL = 3;

function catHomeAt(i: number, n: number): { x: number; y: number } {
  const k = Math.max(1, n);
  const w = ROOM_MAX_X - ROOM_MIN_X;
  const x = ROOM_MIN_X + (w * (i + 0.5)) / k;
  return {
    x: clamp(x, ROOM_MIN_X + CAT_RADIUS, ROOM_MAX_X - CAT_RADIUS),
    y: ROOM_MIN_Y + CAT_RADIUS + 8,
  };
}

const LEVEL_TIPS: { [levelId: number]: string } = {
  1: '点击地毯上的立体卡片，自动收进上方箱子！还可以点右下角小猫撸一撸~',
  2: '没有对应箱子时，物品会先放进底部木质暂存槽',
  3: '箱子装满自动换新，底部「撤回 / 提示 / 整理」随时帮你渡过难关',
  4: '变暗的卡片被压在下面，先收走上层卡片才能解锁！',
  8: '四只小猫开始巡逻啦！它们走近或抬爪时，快点猫把它们赶走！',
};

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
  '连猫一起收': [
    { kind: 'cat', key: 'cow_face' },
    { kind: 'cat', key: 'tux_face' },
    { kind: 'cat', key: 'grey_face' },
    { kind: 'cat', key: 'silver_face' },
  ],
  '床底下的秘密': [{ kind: 'item', key: 'sock' }],
  '大扫除日': [{ kind: 'item', key: 'hammer' }],
  '最后一间屋子': [{ kind: 'cat', key: 'silver_face' }],
};

const ALERT_COLOR_IN = new Color(226, 120, 90, 235);
const ALERT_COLOR_OUT = new Color(226, 120, 90, 120);
const TARGET_RING_COLOR = new Color(236, 112, 76, 225);
const HINT_BEACON_COLOR = new Color(242, 182, 52, 245);

interface CatView {
  id: string;
  node: Node;
  touchNode: Node;
  alert: Node;
  body: Node;
  face: Node;
  sprite: Node;
  bubble: Node;
  bubbleLabel: Label;
  pos: { x: number; y: number };
  home: { x: number; y: number };
  from: { x: number; y: number };
  bob: number;
  alertG: Graphics;
  bodyG: Graphics;
  faceG: Graphics;
  spriteC: Sprite | null;
  framePose: string;
  frame: SpriteFrame | null;
  drawnAlert: boolean;
  drawnAngle: number;
  drawnBodyScale: number;
  drawnSpriteScale: number;
  drawnFaceActive: boolean;
  drawnHandDrawn: boolean;
  drawnBubble: string;
}

interface BoardItemCache {
  node: Node;
  stateKey: string;
}

const FX_POP_SCALE = 1.08;
const FX_POP_DUR = 0.15;
const FX_FLY_DUR = 0.25;
const SHAKE_AMP = 3;
const SHAKE_DUR = 0.15;
const PARTICLE_DUR = 0.46;
const PARTICLE_POOL_CAP = 36;
const NUDGE_HAPPY_DUR = 0.3;
const NUDGE_TILT_DUR = 0.4;
const NUDGE_TILT_DEG = 8;

function rgb(c: [number, number, number], a = 255): Color {
  return new Color(c[0], c[1], c[2], a);
}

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
 * 《连猫一起收》正式商业级主界面组件（挂在 Canvas 上）。
 * 包含 5 大完整页面：
 * 1. splash  微信合规冷启动页（《健康游戏忠告》+ 信息标识）
 * 2. home    温馨主界面（玩家段位、4猫动态迎宾、开始继续主按钮、选关/每日挑战/猫咪图鉴入口）
 * 3. select  宽敞 2 列分页选关页
 * 4. gallery 猫咪图鉴与互动撸猫页
 * 5. play    立体手绘磁贴收纳页（木质箱架、凹槽暂存托盘、1~7关陪伴撸猫、8~13关四猫捣乱/大暴走、撤回/智能提示/整理洗牌三件套）
 */
@ccclass('GameView')
export class GameView extends Component {
  private screen: 'splash' | 'home' | 'select' | 'gallery' | 'play' = 'splash';
  private assetsReady = false;
  private splashElapsed = 0;
  private loadError = '';

  private levels: LevelData[] = [];
  private levelIndex = 0;
  private isDailyMode = false;
  private dailyDateKey = '';
  private selectPage = 0;
  private state: GameState | null = null;
  private hintsLeft = MAX_HINTS_PER_LEVEL;
  private hintMove: Move | null = null;
  private hintBeaconTimer = 0;
  private hintBeaconNode: Node | null = null;
  private hintBeaconG: Graphics | null = null;

  // ===== 常驻分层容器 =====
  private bgLayer: Node | null = null;
  private bgKind: '' | 'home' | 'select' | 'play' = '';
  private content: Node | null = null;
  private boardLayer: Node | null = null;
  private boardCache: Map<number, BoardItemCache> = new Map();
  private fxLayer: Node | null = null;
  private hintLayer: Node | null = null;
  private overlayLayer: Node | null = null;

  /** 底部短提示 */
  private hint = '';
  private hintTimer = 0;

  /** 首页动态动画时钟与按钮引用 */
  private uiClock = 0;
  private homeCtaBtn: Node | null = null;
  private homeCatNodes: { node: Node; baseY: number; phase: number }[] = [];

  /** 第 1~7 关陪伴观战小猫（纯互动撸猫与情绪反馈，不改规则） */
  private companionCatNode: Node | null = null;
  private companionPopT = 0;

  /** 正式捣乱猫咪系统（第 8~13 关与每日挑战） */
  private cat: CatSystem | null = null;
  private catViews: CatView[] = [];
  private lastCatState = 'IDLE';
  private catClock = 0;
  private nudgeKind: 'happy' | 'curious' | '' = '';
  private nudgeT = 0;
  private nudgeDir = 1;
  private nudgeCatIdx = 0;
  private catAnchor: { x: number; y: number } | null = null;
  private targetRingNode: Node | null = null;
  private targetRingG: Graphics | null = null;

  /** 打架与洗牌飞行隐藏列表 */
  private fightPhase: 'none' | 'warn' | 'fight' | 'return' = 'none';
  private fightT = 0;
  private catfightFlying: number[] = [];
  private catfightFlyTimer = 0;

  /** 连击计数与箱子弹入动画 */
  private streak = 0;
  private lastBinEntries: number[] = [];
  private binPopAnims: { binIndex: number; t: number; dur: number }[] = [];

  private lastProfileAt = 0;
  private tmpVec = new Vec3();

  /** 屏幕微震 */
  private shakeOffset = { x: 0, y: 0 };
  private shakeT = 0;
  private shakeDur = 0;
  private shakeAmp = 0;
  private lastInputLocked = false;

  /** 选关星星弹跳 */
  private starSeen: { [levelId: string]: number } | null = null;
  private starPops: { node: Node; t: number; dur: number }[] = [];

  /** 弹窗/生命周期 */
  private adLoading = false;
  private showSettings = false;
  private confirmReset = false;
  private appHidden = false;

  /** 贴图资源 */
  private itemFrames: { [type: string]: SpriteFrame } = {};
  private binFrames: { [category: string]: SpriteFrame } = {};
  private catFrames: { [name: string]: SpriteFrame } = {};
  private bgFrame: SpriteFrame | null = null;

  /** 特效列表 */
  private fxs: {
    kind: 'fly' | 'pop';
    node: Node;
    from: { x: number; y: number };
    to: { x: number; y: number };
    t: number;
    dur: number;
    binIndex: number;
    binCompleted: boolean;
  }[] = [];
  private floatTexts: {
    node: Node;
    op: UIOpacity;
    x: number;
    y: number;
    t: number;
    dur: number;
  }[] = [];
  private shakes: { node: Node; baseX: number; baseY: number; t: number; dur: number }[] = [];
  private particles: {
    node: Node;
    op: UIOpacity;
    x: number;
    y: number;
    vx: number;
    vy: number;
    t: number;
    dur: number;
    scale: number;
  }[] = [];
  private particleFree: Node[] = [];
  private particleTotal = 0;

  // ===================== 屏幕安全区与暂停状态 =====================

  private visibleSize(): { w: number; h: number } {
    const s = view.getVisibleSize();
    return {
      w: s && s.width > 0 ? Math.max(DESIGN_W, s.width) : DESIGN_W,
      h: s && s.height > 0 ? Math.max(DESIGN_H, s.height) : DESIGN_H,
    };
  }

  private safeTopY(defaultY: number): number {
    const vis = this.visibleSize();
    const topInset = getSafeTopInset(vis.w, vis.h);
    return Math.min(defaultY, vis.h / 2 - topInset - 22);
  }

  private safeBottomHintY(): number {
    const vis = this.visibleSize();
    const bottomInset = getSafeBottomInset(vis.w, vis.h);
    return Math.max(-610, -vis.h / 2 + bottomInset + 28);
  }

  private isGamePaused(): boolean {
    if (this.screen !== 'play') return true;
    if (this.showSettings || this.adLoading || this.appHidden) return true;
    if (!this.state || this.state.status !== 'playing') return true;
    return false;
  }

  private canShowAdEntry(): boolean {
    return AdManager.isReady() || GAME_CONFIG.devGrantWithoutAd;
  }

  // ===================== 生命周期 =====================

  start() {
    view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);

    this.bgLayer = this.makeNode('bgLayer', this.node);
    this.content = this.makeNode('content', this.node);
    this.boardLayer = this.makeNode('boardLayer', this.node);
    this.fxLayer = this.makeNode('fxLayer', this.node);
    this.hintLayer = this.makeNode('hintLayer', this.node);
    this.overlayLayer = this.makeNode('overlayLayer', this.node);

    this.targetRingNode = this.makeNode('catTargetRing', this.fxLayer);
    this.targetRingG = this.targetRingNode.addComponent(Graphics);
    this.targetRingNode.active = false;

    this.hintBeaconNode = this.makeNode('hintBeacon', this.fxLayer);
    this.hintBeaconG = this.hintBeaconNode.addComponent(Graphics);
    this.hintBeaconNode.active = false;

    AudioManager.attach(this.node);
    AudioManager.preload();
    AudioManager.playMusic();
    AdManager.setLifecycleHooks(
      () => AudioManager.suspend(),
      () => AudioManager.resume(),
    );

    initPassiveShare(GAME_CONFIG.gameName + '：快来帮我把房间和猫一起收好！');
    bindLifecycle(
      () => {
        this.appHidden = true;
        AudioManager.suspend();
      },
      () => {
        this.appHidden = false;
        AudioManager.resume();
      },
    );

    this.screen = 'splash';
    this.splashElapsed = 0;
    this.renderOverlay();

    loadAllLevels(
      (levels) => {
        this.levels = levels;
        const unlocked = Math.min(Math.max(1, SaveManager.get().unlockedLevel), Math.max(1, levels.length));
        this.selectPage = Math.floor((unlocked - 1) / LEVELS_PER_PAGE);
        this.loadItemSprites(() => {
          this.assetsReady = true;
          if (this.screen === 'splash') this.renderOverlay();
        });
      },
      (msg) => {
        this.loadError = msg;
        this.renderOverlay();
      },
    );
  }

  private loadSpritesByName(
    dir: string,
    names: string[],
    onMap: (m: { [k: string]: SpriteFrame }) => void,
    onDone: () => void,
  ) {
    const map: { [k: string]: SpriteFrame } = {};
    let left = names.length;
    if (left === 0) {
      onDone();
      return;
    }
    const finishOne = () => {
      left -= 1;
      if (left === 0) {
        onMap(map);
        onDone();
      }
    };
    for (const nm of names) {
      const base = dir + '/' + nm;
      resources.load(base + '/spriteFrame', SpriteFrame, (err, sf) => {
        if (!err && sf) {
          map[nm] = sf;
          finishOne();
          return;
        }
        resources.load(base + '/texture', Texture2D, (err2, tex) => {
          if (!err2 && tex) {
            const f = new SpriteFrame();
            f.texture = tex;
            f.rect = new Rect(0, 0, tex.width, tex.height);
            f.originalSize = new Size(tex.width, tex.height);
            f.packable = false;
            map[nm] = f;
          }
          finishOne();
        });
      });
    }
  }

  private loadItemSprites(onDone: () => void) {
    let pending = 4;
    const finish = () => {
      pending -= 1;
      if (pending === 0) onDone();
    };
    this.loadSpritesByName('images/items', Object.keys(ITEM_NAME), (m) => { this.itemFrames = m; }, finish);
    this.loadSpritesByName('images/bins', Object.keys(CATEGORY_STYLE), (m) => { this.binFrames = m; }, finish);
    const catNames: string[] = CAT_POSES.slice();
    for (const id of CAT_IDS) for (const pose of CAT_POSES) catNames.push(id + '_' + pose);
    this.loadSpritesByName('images/cat', catNames, (m) => { this.catFrames = m; }, finish);
    this.loadSpritesByName('images/bg', ['room'], (m) => {
      this.bgFrame = m['room'] || null;
    }, finish);
  }

  private spriteOf(type: string): SpriteFrame | null {
    return this.itemFrames[type] || null;
  }

  private raiseTopLayers() {
    const top = [this.fxLayer, this.hintLayer, this.overlayLayer];
    for (const layer of top) {
      if (layer && layer.isValid && layer.parent) {
        layer.setSiblingIndex(this.node.children.length - 1);
      }
    }
  }

  private clearBoardCache() {
    if (this.boardLayer) this.clearChildren(this.boardLayer);
    this.boardCache.clear();
  }

  private leavePlayCleanup() {
    this.showSettings = false;
    this.confirmReset = false;
    this.clearHint();
    this.clearHintBeacon();
    this.clearFx();
    this.clearBoardCache();
    this.catfightFlying = [];
    this.catfightFlyTimer = 0;
    this.hideTargetRing();
    this.companionCatNode = null;
    for (const v of this.catViews) if (v.node.active) v.node.active = false;
  }

  /** 进入温馨主界面 */
  private showHome() {
    this.screen = 'home';
    this.leavePlayCleanup();
    this.ensureBackground('home');
    this.renderOverlay();
    this.refresh();
  }

  /** 进入分页选关页 */
  private showLevelSelect() {
    this.screen = 'select';
    this.leavePlayCleanup();
    if (this.levels.length > 0) {
      const unlocked = Math.min(Math.max(1, SaveManager.get().unlockedLevel), this.levels.length);
      const maxPage = Math.max(0, Math.ceil(this.levels.length / LEVELS_PER_PAGE) - 1);
      this.selectPage = clamp(Math.floor((unlocked - 1) / LEVELS_PER_PAGE), 0, maxPage);
    }
    this.ensureBackground('select');
    this.renderOverlay();
    this.refresh();
  }

  /** 进入猫咪图鉴页 */
  private showGallery() {
    this.screen = 'gallery';
    this.leavePlayCleanup();
    this.ensureBackground('select');
    this.renderOverlay();
    this.refresh();
  }

  /** 开始今日每日挑战 */
  private startDailyChallenge() {
    const key = todayDateKey();
    const dailyLv = buildDailyLevel(key);
    this.isDailyMode = true;
    this.dailyDateKey = key;
    this.startLevelData(dailyLv);
  }

  /** 开始主线第 index 关 */
  private startLevel(index: number) {
    if (index < 0 || index >= this.levels.length) return;
    this.isDailyMode = false;
    this.dailyDateKey = '';
    this.levelIndex = index;
    this.startLevelData(this.levels[index]);
  }

  private startLevelData(level: LevelData) {
    this.screen = 'play';
    const state = new GameState(level);
    this.state = state;
    this.streak = 0;
    this.hintsLeft = MAX_HINTS_PER_LEVEL;
    this.lastBinEntries = state.bins.positions.slice();
    this.binPopAnims = [];
    this.clearHint();
    this.clearHintBeacon();
    this.clearBoardCache();

    this.cat = state.level.cat && state.level.cat.enabled
      ? new CatSystem({
          host: state,
          config: state.level.cat,
          rng: () => Math.random(),
          canStillWin: makeSafeSolvableCheck(),
        })
      : null;
    this.catClock = 0;
    this.nudgeKind = '';
    this.nudgeT = 0;
    this.nudgeDir = 1;
    this.nudgeCatIdx = 0;
    this.catAnchor = null;
    this.lastCatState = 'IDLE';
    this.fightPhase = 'none';
    this.fightT = 0;
    this.lastInputLocked = false;
    this.catfightFlying = [];
    this.catfightFlyTimer = 0;
    this.adLoading = false;
    this.showSettings = false;
    this.confirmReset = false;
    this.companionCatNode = null;
    this.companionPopT = 0;
    this.clearFx();
    this.hideTargetRing();
    this.ensureBackground('play');
    this.buildCatViews();
    this.renderOverlay();
    this.refresh();

    if (this.isDailyMode) {
      this.flashHint('今日客厅挑战：通关可累计每日打卡连胜！', 3.2);
    } else {
      const tip = LEVEL_TIPS[state.level.id];
      if (tip) this.flashHint(tip, 3.8);
    }
  }

  update(rawDt: number) {
    const dt = clamp(rawDt, 0, 0.1);
    this.uiClock += dt;

    if (this.screen === 'splash') {
      this.splashElapsed += dt;
      if (this.assetsReady && !this.loadError && this.splashElapsed >= GAME_CONFIG.splashAutoSeconds) {
        this.showHome();
      }
      return;
    }

    // 首页主按钮轻微呼吸感 + 4只猫轻盈起伏
    if (this.screen === 'home') {
      if (this.homeCtaBtn && isValid(this.homeCtaBtn, true)) {
        const s = 1 + 0.025 * Math.sin(this.uiClock * 3.2);
        this.homeCtaBtn.setScale(this.tmpVec.set(s, s, 1));
      }
      for (const c of this.homeCatNodes) {
        if (!isValid(c.node, true)) continue;
        const p = c.node.position;
        c.node.setPosition(this.tmpVec.set(p.x, c.baseY + Math.sin(this.uiClock * 2.6 + c.phase) * 5, 0));
      }
    }

    // 第 1~7 关陪伴小猫呼吸与撸猫弹跳
    if (this.screen === 'play' && this.companionCatNode && isValid(this.companionCatNode, true)) {
      if (this.companionPopT > 0) {
        this.companionPopT = Math.max(0, this.companionPopT - dt);
        const u = 1 - this.companionPopT / 0.35;
        const s = 1 + 0.22 * Math.sin(Math.PI * u);
        this.companionCatNode.setScale(this.tmpVec.set(s, s, 1));
      } else {
        const s = 1 + 0.03 * Math.sin(this.uiClock * 2.8);
        this.companionCatNode.setScale(this.tmpVec.set(s, s, 1));
      }
    }

    this.updateFxs(dt);
    this.updateFloatTexts(dt);
    this.updateShakes(dt);
    this.updateBinPops(dt);
    this.updateParticles(dt);
    this.updateStarPops(dt);
    this.updateShake(dt);
    this.updateHintBeacon(dt);

    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.clearHint();
    }

    if (this.catfightFlyTimer > 0) {
      this.catfightFlyTimer -= dt;
      if (this.catfightFlyTimer <= 0) {
        this.catfightFlying = [];
        if (this.screen === 'play') this.refresh();
      }
    }

    if (this.screen !== 'play') {
      for (const v of this.catViews) if (v.node.active) v.node.active = false;
      this.hideTargetRing();
      return;
    }

    if (!this.cat || this.isGamePaused()) {
      if (this.state && this.state.status !== 'playing') {
        for (const v of this.catViews) if (v.node.active) v.node.active = false;
        this.hideTargetRing();
      }
      return;
    }

    this.cat.update(dt);
    this.handleCatEvents();
    this.drawCat(dt);
  }

  // ===================== 底部短提示 & 智能提示光环 =====================

  private flashHint(text: string, seconds = 2.0) {
    this.hint = text;
    this.hintTimer = seconds;
    this.renderHint();
  }

  private clearHint() {
    this.hint = '';
    this.hintTimer = 0;
    this.renderHint();
  }

  private renderHint() {
    if (!this.hintLayer) return;
    this.clearChildren(this.hintLayer);
    if (!this.hint) return;
    const hintY = this.safeBottomHintY();
    const n = this.makeNode('hintBox', this.hintLayer, 0, hintY, 648, 44);
    const g = n.addComponent(Graphics);
    g.fillColor = new Color(68, 52, 38, 236);
    g.roundRect(-324, -22, 648, 44, 22);
    g.fill();
    g.strokeColor = rgb(COLOR.cream, 95);
    g.lineWidth = 2;
    g.roundRect(-324, -22, 648, 44, 22);
    g.stroke();
    this.makeLabel(n, this.hint, 0, 0, 19, COLOR.cream, 624);
  }

  private clearHintBeacon() {
    this.hintMove = null;
    this.hintBeaconTimer = 0;
    if (this.hintBeaconNode && this.hintBeaconNode.active) this.hintBeaconNode.active = false;
  }

  private updateHintBeacon(dt: number) {
    if (!this.hintMove || this.hintBeaconTimer <= 0 || !this.state || this.state.status !== 'playing') {
      if (this.hintBeaconNode && this.hintBeaconNode.active) this.hintBeaconNode.active = false;
      return;
    }
    this.hintBeaconTimer -= dt;
    if (this.hintBeaconTimer <= 0) {
      this.clearHintBeacon();
      return;
    }
    if (!this.hintBeaconNode || !this.hintBeaconG) return;
    let pos: { x: number; y: number };
    let r = 56;
    if (this.hintMove.type === 'item') {
      const spec = this.state.items[this.hintMove.index];
      if (!spec || this.state.itemStatus[this.hintMove.index] !== 'board') {
        this.clearHintBeacon();
        return;
      }
      pos = roomToDesign(spec.x, spec.y);
      r = (itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE) / 2 + 8;
    } else {
      pos = this.slotScreenPos(this.hintMove.index);
      r = this.slotLayout().size / 2 + 8;
    }
    const pulse = Math.sin(this.hintBeaconTimer * 10) * 5;
    this.hintBeaconNode.active = true;
    this.hintBeaconNode.setPosition(this.tmpVec.set(pos.x, pos.y, 0));
    const g = this.hintBeaconG;
    g.clear();
    g.strokeColor = HINT_BEACON_COLOR;
    g.lineWidth = 6;
    g.circle(0, 0, r + pulse);
    g.stroke();
    g.strokeColor = new Color(255, 240, 170, 175);
    g.lineWidth = 3;
    g.circle(0, 0, r + 10 + pulse);
    g.stroke();
  }

  // ===================== 三大策略工具：撤回 / 提示 / 整理洗牌 =====================

  private onTapUndo() {
    if (this.isGamePaused()) return;
    if (this.cat && this.cat.isInputLocked) return;
    const state = this.state;
    if (!state || !state.canUndo()) {
      AudioManager.play('tap');
      this.flashHint(state && state.undosLeft <= 0 ? '本关撤回次数已用完' : '当前没有可撤回的步骤');
      return;
    }
    this.clearHintBeacon();
    const restoredIdx = state.undo();
    if (restoredIdx < 0) return;
    this.streak = 0;
    this.lastBinEntries = state.bins.positions.slice();
    AudioManager.play('pick');
    vibrateLight(SaveManager.get().hapticOn, 'light');
    this.refresh();
    const spec = state.items[restoredIdx];
    if (spec && state.itemStatus[restoredIdx] === 'board') {
      const p = this.itemScreenPos(spec);
      this.popItem(p, spec.type, itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE);
      this.spawnFloatText(p.x, p.y + 42, '已撤回', COLOR.brown);
    }
    this.flashHint('已撤回上一步（剩余 ' + state.undosLeft + ' 次）');
  }

  private onTapSmartHint() {
    if (this.isGamePaused()) return;
    if (this.cat && this.cat.isInputLocked) return;
    const state = this.state;
    if (!state || state.status !== 'playing') return;
    if (this.hintsLeft <= 0) {
      AudioManager.play('tap');
      this.flashHint('本关提示次数已用完');
      return;
    }
    const move = getSmartHint(state);
    if (!move) {
      AudioManager.play('tap');
      this.flashHint('暂时没有推荐操作');
      return;
    }
    this.hintsLeft -= 1;
    this.hintMove = move;
    this.hintBeaconTimer = 3.2;
    AudioManager.play('drop');
    vibrateLight(SaveManager.get().hapticOn, 'light');
    if (move.type === 'slot') {
      const idx = state.slots.slots[move.index];
      const name = idx >= 0 ? ITEM_NAME[state.items[idx].type] || '暂存物品' : '暂存物品';
      this.flashHint('提示：把暂存槽里的「' + name + '」收进箱子！', 2.8);
    } else {
      const spec = state.items[move.index];
      const name = ITEM_NAME[spec.type] || '这件物品';
      const toBin = state.bins.canAccept(spec.category);
      this.flashHint('提示：先点金圈里的「' + name + '」' + (toBin ? '直接入箱！' : '腾出下层空间！'), 2.8);
    }
    this.refresh();
  }

  /** 道具「整理洗牌」：求解器保底仍可解，优先把当前可收物品翻到上层 */
  private onTapShuffle() {
    if (this.isGamePaused()) return;
    if (this.cat && this.cat.isInputLocked) return;
    const state = this.state;
    if (!state || !state.canShuffle()) {
      AudioManager.play('tap');
      this.flashHint(state && state.shufflesLeft <= 0 ? '本关整理次数已用完' : '场上物品太少，不需要整理啦');
      return;
    }
    this.clearHintBeacon();
    const moves = shuffleBoardSafely(state);
    if (moves.length === 0) {
      AudioManager.play('tap');
      this.flashHint('当前布局已经很合适啦，继续整理吧');
      return;
    }
    AudioManager.play('combo');
    vibrateLight(SaveManager.get().hapticOn, 'medium');
    this.catfightFlying = [];
    for (const m of moves) {
      const spec = state.items[m.itemIndex];
      if (!spec) continue;
      this.flyItem(
        roomToDesign(m.from.x, m.from.y),
        roomToDesign(m.to.x, m.to.y),
        spec.type,
        itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE,
        -1,
        false,
      );
      this.catfightFlying.push(m.itemIndex);
    }
    this.catfightFlyTimer = FX_FLY_DUR + 0.03;
    this.spawnFloatText(0, 20, '整理洗牌！', [102, 146, 98]);
    this.flashHint('已重新整理地毯，把需要的物品翻到上层啦！');
    this.refresh();
  }

  // ===================== 物品与暂存槽点击处理 =====================

  private onTapItem(i: number) {
    if (this.isGamePaused()) return;
    if (this.cat && this.cat.isInputLocked) return;
    if (!this.state) return;
    const spec = this.state.items[i];
    if (!spec) return;

    const from = this.itemScreenPos(spec);
    const size = itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
    const r = this.state.tapItem(i);

    if (!r.ok) {
      AudioManager.play('tap');
      vibrateLight(SaveManager.get().hapticOn, 'light');
      if (r.reason === 'blocked') {
        this.flashHint('被压住了，先收走压在上面的物品');
        this.popItem(from, spec.type, size);
      } else if (r.reason === 'slot-full') {
        const name = ITEM_NAME[spec.type] || '这件';
        this.flashHint('「' + name + '」没对应箱子，且暂存槽已满');
        this.popItem(from, spec.type, size);
      }
      if (this.cat) this.cat.nudge('curious');
      return;
    }

    this.clearHintBeacon();
    this.streak = r.kind === 'bin' ? this.streak + 1 : 0;

    if (this.cat) this.cat.nudge('happy');
    else if (r.kind === 'bin' && (r.binCompleted || this.streak >= 3)) this.companionPopT = 0.35;

    vibrateLight(SaveManager.get().hapticOn, r.binCompleted ? 'medium' : 'light');

    if (r.status === 'won') {
      this.recordWin();
      AudioManager.play('win');
      this.celebrateWinShower();
    } else if (r.status === 'lost') {
      AudioManager.play('fail');
    } else if (r.binCompleted) {
      AudioManager.play('binfull');
    } else if (r.kind === 'bin' && this.streak >= 3) {
      AudioManager.play('combo');
    } else {
      AudioManager.play(r.kind === 'bin' ? 'drop' : 'pick');
    }

    this.detectBinSwaps();
    this.refresh();

    if (r.target !== undefined) {
      const to = r.kind === 'bin' ? this.binScreenPos(r.target) : this.slotScreenPos(r.target);
      this.flyItem(from, to, spec.type, size, r.kind === 'bin' ? r.target : -1, !!r.binCompleted);
      if (r.kind === 'bin' && this.streak >= 3) {
        const label = this.streak >= 6 ? '收纳之神 ×' + this.streak + '!' : '连收 ×' + this.streak + '!';
        this.spawnFloatText(to.x, to.y + 44, label, [218, 122, 46]);
      }
    }

    if (r.unlocked && r.unlocked.length > 0 && this.state.status === 'playing') {
      for (const uIdx of r.unlocked) {
        const us = this.state.items[uIdx];
        if (!us) continue;
        this.popItem(this.itemScreenPos(us), us.type, itemW(us) * ROOM_SCALE * ITEM_DRAW_SCALE);
      }
    }
  }

  private onTapSlot(s: number) {
    if (this.isGamePaused()) return;
    if (this.cat && this.cat.isInputLocked) return;
    if (!this.state) return;
    const idx = this.state.slots.slots[s];
    if (idx < 0) return;
    const spec = this.state.items[idx];
    const from = this.slotScreenPos(s);
    const slotSize = this.slotLayout().size;
    const r = this.state.tapSlot(s);

    if (!r.ok) {
      AudioManager.play('tap');
      vibrateLight(SaveManager.get().hapticOn, 'light');
      if (r.reason === 'no-bin') {
        this.flashHint('需要等「' + styleOf(spec.category).name + '」出现才能收进去');
      }
      this.popItem(from, spec.type, slotSize);
      if (this.cat) this.cat.nudge('curious');
      return;
    }

    this.clearHintBeacon();
    this.streak += 1;
    if (this.cat) this.cat.nudge('happy');
    else if (r.binCompleted || this.streak >= 3) this.companionPopT = 0.35;

    vibrateLight(SaveManager.get().hapticOn, r.binCompleted ? 'medium' : 'light');

    if (r.status === 'won') {
      this.recordWin();
      AudioManager.play('win');
      this.celebrateWinShower();
    } else if (r.status === 'lost') {
      AudioManager.play('fail');
    } else if (r.binCompleted) {
      AudioManager.play('binfull');
    } else if (this.streak >= 3) {
      AudioManager.play('combo');
    } else {
      AudioManager.play('drop');
    }

    this.detectBinSwaps();
    this.refresh();

    if (r.target !== undefined) {
      const to = this.binScreenPos(r.target);
      this.flyItem(from, to, spec.type, slotSize, r.target, !!r.binCompleted);
      if (this.streak >= 3) {
        this.spawnFloatText(to.x, to.y + 44, '连收 ×' + this.streak + '!', [218, 122, 46]);
      }
    }
  }

  private detectBinSwaps() {
    if (!this.state) return;
    const cur = this.state.bins.positions;
    for (let p = 0; p < cur.length; p++) {
      if (cur[p] !== this.lastBinEntries[p] && cur[p] >= 0) {
        this.binPopAnims.push({ binIndex: p, t: 0, dur: 0.26 });
      }
    }
    this.lastBinEntries = cur.slice();
  }

  private updateBinPops(dt: number) {
    for (let k = this.binPopAnims.length - 1; k >= 0; k--) {
      const a = this.binPopAnims[k];
      a.t += dt;
      const u = Math.min(1, a.t / a.dur);
      const n = this.content ? this.content.getChildByName('bin' + a.binIndex) : null;
      if (n && isValid(n, true)) {
        const s = u < 0.65 ? 0.72 + 0.35 * (u / 0.65) : 1.07 - 0.07 * ((u - 0.65) / 0.35);
        n.setScale(this.tmpVec.set(s, s, 1));
      }
      if (u >= 1) {
        if (n && isValid(n, true)) n.setScale(this.tmpVec.set(1, 1, 1));
        this.binPopAnims.splice(k, 1);
      }
    }
  }

  private celebrateWinShower() {
    for (let i = 0; i < 3; i++) {
      this.burstParticles({ x: -180 + i * 180, y: 260 }, 6);
    }
  }

  private recordWin() {
    const state = this.state;
    if (!state) return;
    if (this.isDailyMode) {
      SaveManager.recordDailyWin(this.dailyDateKey || todayDateKey());
    } else {
      SaveManager.recordWin(state.level.id, state.stars(), state.moveCount);
    }
  }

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
        if (reason === 'closed-early') return;
        if (reason === 'no-ad-unit') {
          if (!GAME_CONFIG.devGrantWithoutAd) {
            this.flashHint('暂时没有可用广告，请稍后再试');
            return;
          }
          this.grantBonusSlot(true);
          return;
        }
        this.flashHint('暂时没有可用广告，请稍后再试');
      },
    );
  }

  private grantBonusSlot(devFallback = false) {
    const state = this.state;
    if (!state) return;
    const wasLost = state.status === 'lost';
    if (state.grantTemporarySlots(1)) {
      AudioManager.play('win');
      vibrateLight(SaveManager.get().hapticOn, 'medium');
      this.flashHint((wasLost ? '复活成功！多一格继续整理' : '获得临时暂存槽 +1') + (devFallback ? '（调试）' : ''));
      this.spawnFloatText(0, SLOT_Y + 70, '+1 暂存槽!', [104, 146, 98]);
      this.refresh();
      return;
    }
    this.refresh();
    this.flashHint('当前局面加一格也解不开，建议重玩本关');
  }

  // ===================== 猫咪表现 =====================

  private buildCatViews() {
    for (const v of this.catViews) {
      if (v.node.isValid) {
        v.node.removeFromParent();
        v.node.destroy();
      }
    }
    this.catViews = [];
    const cat = this.cat;
    if (!cat) {
      this.raiseTopLayers();
      return;
    }

    const ids = cat.cats && cat.cats.length > 0 ? cat.cats : ['cow'];
    const n = Math.max(1, Math.min(4, ids.length));
    for (let i = 0; i < n; i++) {
      const id = ids[i];
      const home = catHomeAt(i, n);
      const node = this.makeNode('cat' + i, this.node, home.x, home.y, 0, 0);
      const alert = this.makeNode('alert', node);
      const body = this.makeNode('body', node);
      const face = this.makeNode('face', body);
      const alertG = alert.addComponent(Graphics);
      const bodyG = body.addComponent(Graphics);
      const faceG = face.addComponent(Graphics);

      const sprite = this.makeNode('catSprite', body, 0, 0, CAT_DRAW_SIZE, CAT_DRAW_SIZE);
      const spriteC = sprite.addComponent(Sprite);
      sprite.active = false;

      const bubble = this.makeNode('bubble', node, 28, 42, 34, 30);
      const bg = bubble.addComponent(Graphics);
      bg.fillColor = rgb(COLOR.cream, 248);
      bg.roundRect(-17, -15, 34, 30, 12);
      bg.fill();
      bg.strokeColor = rgb(COLOR.brown, 210);
      bg.lineWidth = 2;
      bg.roundRect(-17, -15, 34, 30, 12);
      bg.stroke();
      const bLblNode = this.makeLabel(bubble, '!', 0, 0, 19, [216, 86, 62], 32);
      const bubbleLabel = bLblNode.getComponent(Label)!;
      bubble.active = false;

      const touchNode = this.makeNode('catTouch', node, 0, 0, CAT_HIT, CAT_HIT);
      touchNode.active = false;
      touchNode.on(Node.EventType.TOUCH_END, this.onCatTouch, this);

      node.active = false;
      this.catViews.push({
        id, node, touchNode, alert, body, face, sprite, bubble, bubbleLabel,
        pos: { x: home.x, y: home.y },
        home,
        from: { x: home.x, y: home.y },
        bob: i * 1.7,
        alertG, bodyG, faceG, spriteC,
        framePose: '',
        frame: null,
        drawnAlert: false,
        drawnAngle: 0,
        drawnBodyScale: 1,
        drawnSpriteScale: 1,
        drawnFaceActive: face.active,
        drawnHandDrawn: false,
        drawnBubble: '',
      });
    }
    this.raiseTopLayers();
  }

  private onCatTouch(ev: EventTouch) {
    if (this.isGamePaused()) return;
    if (this.onTapCat()) ev.propagationStopped = true;
  }

  private onTapCat(): boolean {
    const cat = this.cat;
    if (!cat) return false;
    const r = cat.tap();
    if (r.cancelled) {
      AudioManager.play('cat');
      vibrateLight(SaveManager.get().hapticOn, 'medium');
      SaveManager.recordCatShooed();
      const active = this.catViews[clamp(Math.floor(cat.activeCat), 0, Math.max(0, this.catViews.length - 1))];
      if (active) this.spawnFloatText(active.pos.x, active.pos.y + 46, '赶走啦!', [226, 120, 90]);
      this.flashHint(r.catfight ? '拦住猫咪打架啦！' : '成功赶走猫咪！本关还剩 ' + cat.quotaLeft + ' 次捣乱机会');
      this.refresh();
      return true;
    }
    if (r.reason === 'too-late') {
      AudioManager.play('cat');
      this.flashHint('已经来不及拦住啦');
      return true;
    }
    return false;
  }

  private handleCatEvents() {
    const cat = this.cat;
    if (!cat) return;
    for (const e of cat.drainEvents()) {
      if (e.type === 'mischief') {
        AudioManager.play('cat');
        vibrateLight(SaveManager.get().hapticOn, 'medium');
        this.clearHintBeacon();
        this.flashHint('哎呀！猫咪把一件物品扒拉走了');
        this.refresh();
      } else if (e.type === 'nudge') {
        this.nudgeKind = e.kind;
        this.nudgeT = 0;
        if (e.kind === 'curious') this.nudgeDir = -this.nudgeDir;
        if (this.catViews.length > 0) this.nudgeCatIdx = Math.floor(Math.random() * this.catViews.length);
      } else if (e.type === 'CATFIGHT_WARN') {
        this.fightPhase = 'warn';
        this.fightT = 0;
        AudioManager.play('cat');
        vibrateLight(SaveManager.get().hapticOn, 'medium');
        this.flashHint('猫咪要打架了！快点任意一只猫拦下来！', 3.0);
      } else if (e.type === 'CATFIGHT_FALLBACK') {
        this.flashHint('猫咪只弄乱了一点点', 2.0);
      } else if (e.type === 'CATFIGHT_START') {
        this.fightPhase = 'fight';
        this.fightT = 0;
        this.clearHintBeacon();
        AudioManager.play('cat');
        vibrateLight(SaveManager.get().hapticOn, 'medium');
        this.startShake(6, 0.35);
        this.flyCatfightMoves(e.items);
      } else if (e.type === 'CATFIGHT_END') {
        this.fightPhase = 'return';
        this.fightT = 0;
        for (const v of this.catViews) v.from = { x: v.pos.x, y: v.pos.y };
        this.catfightFlying = [];
        this.catfightFlyTimer = 0;
        this.refresh();
        if (e.cancelled) this.flashHint('拦住啦，猫咪散开了');
        else this.flashHint('猫咪打了一架，物品位置变乱了！');
      }
    }
  }

  private fightGatherPoint(): { x: number; y: number } {
    return { x: 0, y: ROOM_MIN_Y + 90 };
  }

  private fightRingPos(i: number, n: number): { x: number; y: number } {
    const c = this.fightGatherPoint();
    const ang = (Math.PI * 2 * i) / Math.max(1, n) - Math.PI / 2;
    return { x: c.x + Math.cos(ang) * 62, y: c.y + Math.sin(ang) * 42 };
  }

  private fightChaosPos(i: number): { x: number; y: number } {
    const w = ROOM_MAX_X - ROOM_MIN_X;
    const h = ROOM_MAX_Y - ROOM_MIN_Y;
    const fx = [0.12, 0.88, 0.22, 0.78];
    const fy = [0.18, 0.28, 0.82, 0.72];
    return { x: ROOM_MIN_X + w * fx[i % 4], y: ROOM_MIN_Y + h * fy[i % 4] };
  }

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
    if (this.boardLayer && this.boardLayer.isValid) this.boardLayer.setPosition(this.tmpVec.set(ox, oy, 0));
    if (this.fxLayer && this.fxLayer.isValid) this.fxLayer.setPosition(this.tmpVec.set(ox, oy, 0));
    this.shakeOffset = { x: ox, y: oy };
    if (done) this.shakeDur = 0;
  }

  private flyCatfightMoves(moves: { itemIndex: number; from: { x: number; y: number }; to: { x: number; y: number } }[]) {
    const state = this.state;
    if (!state) return;
    this.catfightFlying = [];
    for (const m of moves) {
      const spec = state.items[m.itemIndex];
      if (!spec) continue;
      this.flyItem(
        roomToDesign(m.from.x, m.from.y),
        roomToDesign(m.to.x, m.to.y),
        spec.type,
        itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE,
        -1,
        false,
      );
      this.catfightFlying.push(m.itemIndex);
    }
    this.syncBoard();
    this.catfightFlyTimer = FX_FLY_DUR + 0.03;
  }

  private hideTargetRing() {
    if (this.targetRingNode && this.targetRingNode.active) this.targetRingNode.active = false;
  }

  private updateTargetRing(cat: CatSystem, state: GameState) {
    if (!this.targetRingNode || !this.targetRingG) return;
    const idx = cat.targetItem;
    const show = idx >= 0 && (cat.state === 'WALK' || cat.state === 'PREPARE_MISCHIEF') && this.fightPhase === 'none';
    if (!show || !state.items[idx] || state.itemStatus[idx] !== 'board') {
      this.hideTargetRing();
      return;
    }
    const spec = state.items[idx];
    const p = roomToDesign(spec.x, spec.y);
    const r = (itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE) / 2 + 6 + Math.sin(this.catClock * 12) * 3;
    this.targetRingNode.active = true;
    this.targetRingNode.setPosition(this.tmpVec.set(p.x, p.y, 0));
    const g = this.targetRingG;
    g.clear();
    g.strokeColor = TARGET_RING_COLOR;
    g.lineWidth = 4;
    g.circle(0, 0, r);
    g.stroke();
  }

  private drawCat(dt: number) {
    const cat = this.cat;
    const state = this.state;
    if (!cat || !state || this.catViews.length === 0) return;

    const visible = !cat.isGone && state.status === 'playing';
    if (!visible) {
      for (const v of this.catViews) if (v.node.active) v.node.active = false;
      this.hideTargetRing();
      this.nudgeKind = '';
      this.nudgeT = 0;
      return;
    }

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

    const locked = !!cat.isInputLocked;
    if (locked !== this.lastInputLocked) {
      this.lastInputLocked = locked;
      this.refresh();
    }

    const hasActiveCat = cat.activeCat >= 0 && cat.state !== 'IDLE';
    const activeIdx = hasActiveCat ? clamp(Math.floor(cat.activeCat), 0, this.catViews.length - 1) : -1;

    if (cat.state !== this.lastCatState) {
      if (activeIdx >= 0 && (cat.state === 'WALK' || cat.state === 'RUN_AWAY')) {
        const v = this.catViews[activeIdx];
        if (v) v.from = { x: v.pos.x, y: v.pos.y };
      }
      if (cat.state === 'WALK') this.flashHint('猫咪盯上东西了！快点它赶走！', 2.2);
      if (cat.state === 'IDLE') this.catAnchor = null;
      this.lastCatState = cat.state;
    }

    const target = this.catTarget();
    this.updateTargetRing(cat, state);

    let nudgeAngle = 0;
    let nudgeScale = 1;
    if (this.nudgeKind && cat.state === 'IDLE' && this.fightPhase === 'none') {
      const dur = this.nudgeKind === 'happy' ? NUDGE_HAPPY_DUR : NUDGE_TILT_DUR;
      const u = clamp(this.nudgeT / dur, 0, 1);
      if (this.nudgeKind === 'happy') {
        const e = Math.sin(Math.PI * u);
        nudgeScale = 1 + 0.12 * e;
        nudgeAngle = -4 * e;
      } else {
        const ramp = Math.min(1, Math.min(u, 1 - u) / 0.25);
        nudgeAngle = NUDGE_TILT_DEG * this.nudgeDir * ramp;
      }
    }

    for (let i = 0; i < this.catViews.length; i++) {
      const v = this.catViews[i];
      if (!v.node.active) v.node.active = true;
      const isActive = i === activeIdx;

      let px = v.home.x;
      let py = v.home.y;

      if (this.fightPhase === 'warn') {
        const ring = this.fightRingPos(i, this.catViews.length);
        const k = smoothStep(Math.min(1, this.fightT / 0.45));
        px = v.home.x + (ring.x - v.home.x) * k;
        py = v.home.y + (ring.y - v.home.y) * k;
      } else if (this.fightPhase === 'fight') {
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
        const k = smoothStep(Math.min(1, this.fightT / 0.45));
        px = v.from.x + (v.home.x - v.from.x) * k;
        py = v.from.y + (v.home.y - v.from.y) * k;
        if (this.fightT >= 0.45) this.fightPhase = 'none';
      } else if (isActive) {
        if (cat.state === 'WALK') {
          const p = cat.progress;
          px = v.from.x + (target.x - v.from.x) * p;
          py = v.from.y + (target.y - v.from.y) * p;
        } else if (cat.state === 'RUN_AWAY') {
          const p = cat.progress;
          px = v.from.x + (v.home.x - v.from.x) * p;
          py = v.from.y + (v.home.y - v.from.y) * p;
        } else if (cat.state !== 'IDLE') {
          px = target.x;
          py = target.y;
        }
      }

      v.pos.x = px;
      v.pos.y = py;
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

      const applyNudgeHere = cat.state === 'IDLE' && this.fightPhase === 'none' && i === this.nudgeCatIdx;
      let bubbleText = '';
      if (this.fightPhase === 'warn' || this.fightPhase === 'fight') bubbleText = '!!';
      else if (isActive && (cat.state === 'WALK' || cat.state === 'PREPARE_MISCHIEF')) bubbleText = '!';
      else if (applyNudgeHere && this.nudgeKind === 'curious') bubbleText = '?';

      const countdownRatio = preparing ? clamp(1 - cat.progress, 0, 1) : -1;
      this.paintCatAt(v, pose, alertOn, preparing, applyNudgeHere ? nudgeAngle : 0, applyNudgeHere ? nudgeScale : 1, bubbleText, countdownRatio);

      const tappable =
        (isActive && (cat.state === 'WALK' || cat.state === 'PREPARE_MISCHIEF' || cat.state === 'MISCHIEF')) ||
        this.fightPhase === 'warn' ||
        this.fightPhase === 'fight';
      if (v.touchNode.active !== tappable) v.touchNode.active = tappable;
    }
  }

  private catTarget(): { x: number; y: number } {
    const cat = this.cat;
    const state = this.state;
    if (!cat || !state || this.catViews.length === 0) return { x: 0, y: 0 };
    const loX = ROOM_MIN_X + CAT_RADIUS;
    const hiX = ROOM_MAX_X - CAT_RADIUS;
    const loY = ROOM_MIN_Y + CAT_RADIUS;
    const hiY = ROOM_MAX_Y - CAT_RADIUS;
    const i = cat.targetItem;
    if (i >= 0 && state.items[i]) {
      const spec = state.items[i];
      const p = roomToDesign(spec.x, spec.y);
      const off = (itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE) / 2 + CAT_RADIUS - 6;
      this.catAnchor = { x: clamp(p.x - off, loX, hiX), y: clamp(p.y - off, loY, hiY) };
      return this.catAnchor;
    }
    const v = this.catViews[clamp(Math.floor(cat.activeCat), 0, this.catViews.length - 1)];
    if (cat.state === 'MISCHIEF' && this.catAnchor) return this.catAnchor;
    return v ? v.home : { x: 0, y: 0 };
  }

  private poseOf(state: string): string {
    if (state === 'WALK') return 'walk';
    if (state === 'PREPARE_MISCHIEF' || state === 'MISCHIEF') return 'mischief';
    if (state === 'RUN_AWAY') return 'runaway';
    return 'idle';
  }

  private catFrameFor(id: string, pose: string): SpriteFrame | null {
    return this.catFrames[id + '_' + pose] || this.catFrames[pose] || null;
  }

  private paintCatAt(
    v: CatView,
    pose: string,
    alertOn: boolean,
    preparing: boolean,
    nudgeAngle: number,
    nudgeScale: number,
    bubbleText: string,
    countdownRatio: number,
  ) {
    const r = CAT_RADIUS;
    if (v.framePose !== pose) {
      v.framePose = pose;
      v.frame = this.catFrameFor(v.id, pose);
    }
    const frame = v.frame;
    const useSprite = !!frame;

    const jitter = this.fightPhase === 'fight'
      ? Math.sin(this.catClock * 34 + v.bob) * 8
      : preparing
        ? Math.sin(this.catClock * 18 + v.bob) * 3
        : 0;
    const angle = jitter * 0.6 + nudgeAngle;
    if (v.drawnAngle !== angle) {
      v.drawnAngle = angle;
      v.body.angle = angle;
    }
    if (v.drawnBodyScale !== nudgeScale) {
      v.drawnBodyScale = nudgeScale;
      v.body.setScale(this.tmpVec.set(nudgeScale, nudgeScale, 1));
    }

    if (v.drawnBubble !== bubbleText) {
      v.drawnBubble = bubbleText;
      v.bubble.active = bubbleText.length > 0;
      if (bubbleText.length > 0) v.bubbleLabel.string = bubbleText;
    }

    const ga = v.alertG;
    if (alertOn) {
      ga.clear();
      const pulse = Math.sin(this.catClock * 14 + v.bob) * 4;
      const radIn = CAT_DRAW_SIZE / 2 + 15 + pulse;
      ga.lineWidth = 8;
      ga.strokeColor = ALERT_COLOR_OUT;
      ga.circle(jitter * 0.5, 0, radIn);
      ga.stroke();

      if (countdownRatio >= 0) {
        const segs = Math.max(4, Math.round(28 * countdownRatio));
        const startA = Math.PI / 2;
        const endA = startA + Math.PI * 2 * countdownRatio;
        ga.lineWidth = 9;
        ga.strokeColor = ALERT_COLOR_IN;
        for (let s = 0; s <= segs; s++) {
          const a = startA + ((endA - startA) * s) / segs;
          const x = jitter * 0.5 + Math.cos(a) * radIn;
          const y = Math.sin(a) * radIn;
          if (s === 0) ga.moveTo(x, y);
          else ga.lineTo(x, y);
        }
        ga.stroke();
      } else {
        ga.lineWidth = 9;
        ga.strokeColor = ALERT_COLOR_IN;
        ga.circle(jitter * 0.5, 0, radIn);
        ga.stroke();
      }
      v.drawnAlert = true;
    } else if (v.drawnAlert) {
      ga.clear();
      v.drawnAlert = false;
    }

    if (useSprite) {
      const sp = v.spriteC;
      if (sp) {
        if (sp.spriteFrame !== frame) sp.spriteFrame = frame;
        if (!v.sprite.active) v.sprite.active = true;
        const k = alertOn ? 1.12 : 1;
        if (v.drawnSpriteScale !== k) {
          v.drawnSpriteScale = k;
          v.sprite.setScale(this.tmpVec.set(k, k, 1));
        }
      }
      if (v.drawnFaceActive) {
        v.face.active = false;
        v.drawnFaceActive = false;
      }
      if (v.drawnHandDrawn) {
        v.bodyG.clear();
        v.drawnHandDrawn = false;
      }
      return;
    }

    if (v.sprite.active) v.sprite.active = false;
    if (!v.drawnFaceActive) {
      v.face.active = true;
      v.drawnFaceActive = true;
    }
    const gb = v.bodyG;
    gb.clear();
    v.drawnHandDrawn = true;
    gb.fillColor = rgb(COLOR.wood);
    gb.circle(0, 0, r);
    gb.fill();
    gb.strokeColor = rgb(COLOR.brown);
    gb.lineWidth = 4;
    gb.circle(0, 0, r);
    gb.stroke();
  }

  // ===================== 收纳动画 / 飘字 / 粒子 =====================

  private itemScreenPos(spec: ItemSpec): { x: number; y: number } {
    return roomToDesign(spec.x, spec.y);
  }

  private binScreenPos(p: number): { x: number; y: number } {
    const q = this.state!.bins;
    const gap = 20;
    const totalW = q.visible * BIN_W + (q.visible - 1) * gap;
    return { x: -totalW / 2 + BIN_W / 2 + p * (BIN_W + gap), y: BIN_Y };
  }

  private slotScreenPos(s: number): { x: number; y: number } {
    const L = this.slotLayout();
    const totalW = L.cap * L.size + (L.cap - 1) * L.gap;
    return { x: -totalW / 2 + L.size / 2 + s * (L.size + L.gap), y: SLOT_Y };
  }

  private makeFxItemNode(type: string, size: number, x: number, y: number): Node | null {
    if (!this.fxLayer) return null;
    const n = this.makeNode('fxItem', this.fxLayer, x, y, size, size);
    const tile = this.makeNode('fxTile', n, 0, 0, size, size);
    const tg = tile.addComponent(Graphics);
    tg.fillColor = new Color(255, 253, 246, 245);
    tg.roundRect(-size / 2, -size / 2, size, size, 16);
    tg.fill();
    tg.strokeColor = rgb(COLOR.brown, 160);
    tg.lineWidth = 2;
    tg.roundRect(-size / 2, -size / 2, size, size, 16);
    tg.stroke();

    const sf = this.spriteOf(type);
    if (sf) {
      const art = this.makeNode('fxArt', n, 0, 2, size * 0.84, size * 0.84);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(size * 0.84, size * 0.84);
    } else {
      this.makeLabel(n, ITEM_NAME[type] || type, 0, 0, 22, COLOR.text, size);
    }
    return n;
  }

  private flyItem(
    from: { x: number; y: number },
    to: { x: number; y: number },
    type: string,
    size: number,
    binIndex: number,
    binCompleted = false,
  ) {
    const n = this.makeFxItemNode(type, size, from.x, from.y);
    if (!n) return;
    this.fxs.push({ kind: 'fly', node: n, from, to, t: 0, dur: FX_FLY_DUR, binIndex, binCompleted });
  }

  private popItem(at: { x: number; y: number }, type: string, size: number) {
    const n = this.makeFxItemNode(type, size, at.x, at.y);
    if (!n) return;
    this.fxs.push({ kind: 'pop', node: n, from: at, to: at, t: 0, dur: FX_POP_DUR, binIndex: -1, binCompleted: false });
  }

  private spawnFloatText(x: number, y: number, text: string, color: [number, number, number]) {
    if (!this.fxLayer) return;
    const n = this.makeNode('floatTxt', this.fxLayer, x, y, 260, 42);
    const op = n.addComponent(UIOpacity);
    op.opacity = 255;
    this.makeLabel(n, text, 0, 0, 26, color, 260);
    this.floatTexts.push({ node: n, op, x, y, t: 0, dur: 0.78 });
  }

  private updateFloatTexts(dt: number) {
    for (let k = this.floatTexts.length - 1; k >= 0; k--) {
      const f = this.floatTexts[k];
      if (!isValid(f.node, true)) {
        this.floatTexts.splice(k, 1);
        continue;
      }
      f.t += dt;
      const u = Math.min(1, f.t / f.dur);
      f.node.setPosition(this.tmpVec.set(f.x, f.y + u * 52, 0));
      const sc = u < 0.2 ? 0.85 + 0.32 * (u / 0.2) : 1.17 - 0.17 * ((u - 0.2) / 0.8);
      f.node.setScale(this.tmpVec.set(sc, sc, 1));
      f.op.opacity = Math.round(255 * (1 - u * u));
      if (u >= 1) {
        this.dropFxNode(f.node);
        this.floatTexts.splice(k, 1);
      }
    }
  }

  private dropFxNode(n: Node) {
    if (!isValid(n, true)) return;
    n.removeFromParent();
    n.destroy();
  }

  private updateFxs(dt: number) {
    for (let k = this.fxs.length - 1; k >= 0; k--) {
      const f = this.fxs[k];
      if (!isValid(f.node, true)) {
        this.fxs.splice(k, 1);
        continue;
      }
      f.t += dt;
      const p = Math.min(1, f.t / f.dur);
      const grow = 1 + (FX_POP_SCALE - 1) * Math.sin(Math.PI * Math.min(1, f.t / FX_POP_DUR));

      if (f.kind === 'pop') {
        f.node.setScale(this.tmpVec.set(grow, grow, 1));
        if (p >= 1) {
          this.dropFxNode(f.node);
          this.fxs.splice(k, 1);
        }
        continue;
      }

      const e = p * p;
      const arc = Math.sin(Math.PI * p) * 32;
      f.node.setPosition(this.tmpVec.set(
        f.from.x + (f.to.x - f.from.x) * e,
        f.from.y + (f.to.y - f.from.y) * e + arc,
        0,
      ));
      const s = grow * (1 - 0.72 * e);
      f.node.setScale(this.tmpVec.set(s, s, 1));
      if (p >= 1) {
        this.dropFxNode(f.node);
        this.fxs.splice(k, 1);
        if (f.binIndex >= 0) {
          this.shakeBin(f.binIndex);
          this.burstParticles(f.to, f.binCompleted ? 9 : 4);
          if (f.binCompleted) this.spawnFloatText(f.to.x, f.to.y + 18, '满箱!', [96, 154, 92]);
        }
      }
    }
  }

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
      const dx = SHAKE_AMP * (1 - p) * Math.sin(p * Math.PI * 4);
      s.node.setPosition(this.tmpVec.set(s.baseX + dx, s.baseY, 0));
      if (p >= 1) {
        s.node.setPosition(this.tmpVec.set(s.baseX, s.baseY, 0));
        this.shakes.splice(k, 1);
      }
    }
  }

  private acquireParticle(): Node | null {
    const n = this.particleFree.pop();
    if (n) {
      n.active = true;
      return n;
    }
    if (this.particleTotal >= PARTICLE_POOL_CAP || !this.fxLayer) return null;
    const node = this.makeNode('star', this.fxLayer, 0, 0, 40, 40);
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

  private burstParticles(at: { x: number; y: number }, count = 4) {
    for (let i = 0; i < count; i++) {
      const n = this.acquireParticle();
      if (!n) return;
      const op = n.getComponent(UIOpacity);
      if (!op) return;
      op.opacity = 255;
      const x = at.x + (Math.random() - 0.5) * BIN_W * 0.5;
      const y = at.y + (Math.random() - 0.5) * 26;
      const sc = 0.55 + Math.random() * 0.42;
      n.setPosition(this.tmpVec.set(x, y, 0));
      n.setScale(this.tmpVec.set(sc, sc, 1));
      this.particles.push({
        node: n, op, x, y,
        vx: (Math.random() - 0.5) * 260,
        vy: 155 + Math.random() * 145,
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
      p.vy -= 900 * dt;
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

  private clearFx() {
    for (const f of this.fxs) this.dropFxNode(f.node);
    this.fxs.length = 0;
    for (const f of this.floatTexts) this.dropFxNode(f.node);
    this.floatTexts.length = 0;
    for (const s of this.shakes) {
      if (isValid(s.node, true)) s.node.setPosition(this.tmpVec.set(s.baseX, s.baseY, 0));
    }
    this.shakes.length = 0;
    for (const p of this.particles) this.releaseParticle(p.node);
    this.particles.length = 0;
  }

  // ===================== 常驻背景层 =====================

  private ensureBackground(kind: 'home' | 'select' | 'play') {
    if (!this.bgLayer) return;
    if (this.bgKind === kind && this.bgLayer.children.length > 0) return;
    this.bgKind = kind;
    this.clearChildren(this.bgLayer);

    const vis = this.visibleSize();
    const scale = Math.max(vis.w / DESIGN_W, vis.h / DESIGN_H);
    const bgW = Math.ceil(DESIGN_W * scale) + 4;
    const bgH = Math.ceil(DESIGN_H * scale) + 4;

    const bg = this.makeNode('bg', this.bgLayer, 0, 0, bgW, bgH);
    if (this.bgFrame) {
      const sp = bg.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = this.bgFrame;
      const t = bg.getComponent(UITransform);
      if (t) t.setContentSize(bgW, bgH);
    } else {
      const g = bg.addComponent(Graphics);
      g.fillColor = rgb(COLOR.cream);
      g.rect(-bgW / 2, -bgH / 2, bgW, bgH);
      g.fill();
    }

    if (kind === 'home' || kind === 'select') {
      const veil = this.makeNode('veil', this.bgLayer, 0, 0, bgW, bgH);
      const gv = veil.addComponent(Graphics);
      gv.fillColor = rgb(COLOR.cream, kind === 'home' ? 196 : 216);
      gv.rect(-bgW / 2, -bgH / 2, bgW, bgH);
      gv.fill();
    } else {
      // 顶部木质收纳架面板
      const top = this.makeNode('panelTop', this.bgLayer);
      const g1 = top.addComponent(Graphics);
      g1.fillColor = rgb(COLOR.cream, PANEL_ALPHA);
      g1.roundRect(-344, 330, 688, 304, 28);
      g1.fill();
      g1.strokeColor = rgb(COLOR.wood, 150);
      g1.lineWidth = 3;
      g1.roundRect(-344, 330, 688, 304, 28);
      g1.stroke();
      // 分类箱下方的木搁板横条
      g1.fillColor = new Color(214, 184, 144, 210);
      g1.roundRect(-324, 378, 648, 12, 6);
      g1.fill();

      // 底部木质暂存托盘面板
      const bottom = this.makeNode('panelBottom', this.bgLayer);
      const g2 = bottom.addComponent(Graphics);
      g2.fillColor = rgb(COLOR.cream, PANEL_ALPHA);
      g2.roundRect(-336, -578, 672, 232, 28);
      g2.fill();
      g2.strokeColor = rgb(COLOR.wood, 160);
      g2.lineWidth = 3;
      g2.roundRect(-336, -578, 672, 232, 28);
      g2.stroke();
    }
  }

  // ===================== 顶层弹窗（合规启动页 + 暂停/设置） =====================

  private renderOverlay() {
    if (!this.overlayLayer) return;
    this.clearChildren(this.overlayLayer);

    if (this.screen === 'splash') {
      this.drawSplashCompliance(this.overlayLayer);
      return;
    }
    if (this.showSettings) {
      this.drawSettings(this.overlayLayer);
    }
  }

  private drawSplashCompliance(root: Node) {
    const vis = this.visibleSize();
    const bg = this.makeNode('splashBg', root, 0, 0, vis.w + 40, vis.h + 40);
    const g = bg.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream);
    g.rect(-(vis.w + 40) / 2, -(vis.h + 40) / 2, vis.w + 40, vis.h + 40);
    g.fill();
    bg.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    this.makeLabel(root, GAME_CONFIG.gameName, 0, 390, 56, COLOR.text, 640);
    this.makeLabel(root, '温馨手绘收纳 · 适龄提示 ' + GAME_CONFIG.ageRating, 0, 326, 22, COLOR.brown, 640);

    const noticeCard = this.makeNode('noticeCard', root, 0, 126, 620, 260);
    const ng = noticeCard.addComponent(Graphics);
    ng.fillColor = rgb([247, 238, 218]);
    ng.roundRect(-310, -130, 620, 260, 24);
    ng.fill();
    ng.strokeColor = rgb(COLOR.wood);
    ng.lineWidth = 4;
    ng.roundRect(-310, -130, 620, 260, 24);
    ng.stroke();

    this.makeLabel(noticeCard, '健康游戏忠告', 0, 86, 30, COLOR.text, 560);
    this.makeLabel(noticeCard, GAME_CONFIG.healthNotice, 0, -24, 24, COLOR.brown, 560, 38);

    const infoCard = this.makeNode('infoCard', root, 0, -142, 620, 200);
    const ig = infoCard.addComponent(Graphics);
    ig.fillColor = rgb([250, 243, 228]);
    ig.roundRect(-310, -100, 620, 200, 20);
    ig.fill();
    ig.strokeColor = rgb(COLOR.wood, 150);
    ig.lineWidth = 3;
    ig.roundRect(-310, -100, 620, 200, 20);
    ig.stroke();

    this.makeLabel(infoCard, '著作权人：' + GAME_CONFIG.copyrightHolder, 0, 56, 20, COLOR.brown, 580);
    this.makeLabel(infoCard, '备案信息：' + GAME_CONFIG.filingNumber, 0, 16, 20, COLOR.brown, 580);
    this.makeLabel(infoCard, '游戏类型：' + GAME_CONFIG.publishInfo, 0, -24, 20, COLOR.brown, 580);
    this.makeLabel(infoCard, '版本号：v' + GAME_CONFIG.version + '  |  适龄提示：' + GAME_CONFIG.ageRating, 0, -64, 19, COLOR.wood, 580);

    if (this.loadError) {
      this.makeLabel(root, this.loadError, 0, -340, 22, [196, 82, 68], 620);
    } else if (this.assetsReady) {
      this.makeButton(root, '开始整理', 0, -350, 320, 84, () => {
        AudioManager.play('tap');
        this.showHome();
      });
    } else {
      this.makeLabel(root, '正在整理房间，请稍候…', 0, -350, 24, COLOR.brown, 600);
    }
  }

  private drawSettings(root: Node) {
    const vis = this.visibleSize();
    const maskW = vis.w + 200;
    const maskH = vis.h + 200;
    const mask = this.makeNode('mask', root, 0, 0, maskW, maskH);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = rgb([0, 0, 0], 135);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    mask.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      this.showSettings = false;
      this.confirmReset = false;
      this.renderOverlay();
    });

    const inPlay = this.screen === 'play';
    const cardH = inPlay ? 780 : 690;
    const card = this.makeNode('settings', root, 0, 10, 580, cardH);
    const cg = card.addComponent(Graphics);
    cg.fillColor = rgb(COLOR.cream);
    cg.roundRect(-290, -cardH / 2, 580, cardH, 28);
    cg.fill();
    cg.strokeColor = rgb(COLOR.brown);
    cg.lineWidth = 4;
    cg.roundRect(-290, -cardH / 2, 580, cardH, 28);
    cg.stroke();
    card.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    let y = cardH / 2 - 52;
    this.makeLabel(card, inPlay ? '暂停与设置' : '设置', 0, y, 34, COLOR.text, 520);

    if (inPlay) {
      y -= 68;
      this.makeMiniButton(card, '继续游戏', -168, y, 152, 52, () => {
        AudioManager.play('tap');
        this.showSettings = false;
        this.confirmReset = false;
        this.renderOverlay();
      });
      this.makeMiniButton(card, '重玩本关', 0, y, 152, 52, () => {
        AudioManager.play('tap');
        if (this.isDailyMode) this.startDailyChallenge();
        else this.startLevel(this.levelIndex);
      });
      this.makeMiniButton(card, '返回首页', 168, y, 152, 52, () => {
        AudioManager.play('tap');
        this.showHome();
      });
      y -= 66;
    } else {
      y -= 74;
    }

    this.drawSettingRow(card, '音效', y, AudioManager.soundOn, () => {
      AudioManager.setSoundOn(!AudioManager.soundOn);
      AudioManager.play('tap');
      this.renderOverlay();
    });
    y -= 68;
    this.drawSettingRow(card, '音乐', y, AudioManager.musicOn, () => {
      AudioManager.setMusicOn(!AudioManager.musicOn);
      AudioManager.play('tap');
      this.renderOverlay();
    });
    y -= 68;
    const hapticOn = SaveManager.get().hapticOn;
    this.drawSettingRow(card, '震动反馈', y, hapticOn, () => {
      SaveManager.setHapticOn(!hapticOn);
      vibrateLight(!hapticOn, 'light');
      AudioManager.play('tap');
      this.renderOverlay();
    });
    y -= 68;

    this.makeLabel(card, '音量', -170, y, 24, COLOR.brown, 200);
    this.makeMiniButton(card, '-', 20, y, 68, 50, () => {
      AudioManager.setVolume(AudioManager.volume - 0.1);
      AudioManager.play('tap');
      this.renderOverlay();
    });
    this.makeLabel(card, Math.round(AudioManager.volume * 100) + '%', 110, y, 24, COLOR.text, 100);
    this.makeMiniButton(card, '+', 200, y, 68, 50, () => {
      AudioManager.setVolume(AudioManager.volume + 0.1);
      AudioManager.play('tap');
      this.renderOverlay();
    });

    y -= 72;
    this.makeMiniButton(card, '用户隐私保护指引', -126, y, 232, 48, () => {
      AudioManager.play('tap');
      openPrivacyContract((ok) => {
        if (!ok) this.flashHint('微信小游戏真机环境中可打开平台隐私保护指引');
      });
    });
    this.makeMiniButton(card, '复制联系邮箱', 126, y, 232, 48, () => {
      AudioManager.play('tap');
      copyText(GAME_CONFIG.contactEmail, (ok) => {
        this.flashHint(ok ? '已复制联系邮箱：' + GAME_CONFIG.contactEmail : '联系邮箱：' + GAME_CONFIG.contactEmail, 2.8);
      });
    });

    y -= 50;
    this.makeLabel(card, '联系邮箱：' + GAME_CONFIG.contactEmail, 0, y, 18, COLOR.wood, 540);

    y -= 52;
    const resetLabel = this.confirmReset ? '再次点击确认清空全部进度' : '重置游戏进度';
    this.makeMiniButton(card, resetLabel, 0, y, 290, 44, () => {
      AudioManager.play('tap');
      if (!this.confirmReset) {
        this.confirmReset = true;
        this.renderOverlay();
        return;
      }
      SaveManager.reset();
      this.starSeen = null;
      this.confirmReset = false;
      this.showSettings = false;
      this.flashHint('游戏进度已重置');
      this.showHome();
    });

    y -= 48;
    this.makeLabel(card, '版本 v' + GAME_CONFIG.version + ' · 适龄提示 ' + GAME_CONFIG.ageRating, 0, y, 17, COLOR.wood, 520);

    this.makeButton(card, '关闭', 0, -cardH / 2 + 56, 280, 72, () => {
      AudioManager.play('tap');
      this.showSettings = false;
      this.confirmReset = false;
      this.renderOverlay();
    });
  }

  private drawSettingRow(card: Node, name: string, y: number, on: boolean, onClick: () => void) {
    this.makeLabel(card, name, -170, y, 24, COLOR.brown, 220);
    this.makeMiniButton(card, on ? '开' : '关', 190, y, 96, 48, onClick);
  }

  // ===================== 主画面刷新路由 =====================

  private refresh() {
    if (!this.content) return;
    const t0 = GAME_CONFIG.devProfile ? performance.now() : 0;
    this.clearChildren(this.content);
    this.homeCtaBtn = null;
    this.homeCatNodes = [];
    const root = this.content;

    if (this.screen === 'home') {
      this.drawHomeScreen(root);
    } else if (this.screen === 'select') {
      this.drawLevelSelect(root);
    } else if (this.screen === 'gallery') {
      this.drawGalleryScreen(root);
    } else if (this.screen === 'play') {
      const state = this.state;
      if (!state) return;
      const level = state.level;

      this.drawHeader(root, level, state);
      this.drawBins(root, state);
      this.syncBoard();
      this.drawSlots(root, state);
      // 第 1~7 关未开启捣乱时，展示一只可爱的陪伴小猫在角落互动撸猫
      if (!this.cat && state.status === 'playing') {
        this.drawCompanionCat(root);
      }

      const topBtnY = this.safeTopY(606);
      this.makeMiniButton(root, '暂停', -296, topBtnY, 96, 38, () => {
        AudioManager.play('tap');
        this.showSettings = true;
        this.confirmReset = false;
        this.renderOverlay();
      });
      this.makeMiniButton(root, '重玩', -192, topBtnY, 96, 38, () => {
        AudioManager.play('tap');
        if (this.isDailyMode) this.startDailyChallenge();
        else this.startLevel(this.levelIndex);
      });

      if (state.status === 'won') this.drawResult(root, true, state);
      else if (state.status === 'lost') this.drawResult(root, false, state);
    }

    if (GAME_CONFIG.devProfile) this.reportRefreshCost(t0);
  }

  private reportRefreshCost(t0: number) {
    const ms = performance.now() - t0;
    if (ms < 16) return;
    const now = performance.now();
    if (now - this.lastProfileAt < 5000) return;
    this.lastProfileAt = now;
    console.warn('[GameView] 重画耗时 ' + ms.toFixed(1) + 'ms');
  }

  // ===================== 1. 温馨主界面（Home Screen） =====================

  private drawHomeScreen(root: Node) {
    const save = SaveManager.get();
    const totalStars = SaveManager.getTotalStars();
    const maxStars = Math.max(1, this.levels.length) * 3;
    const rank = rankForStars(totalStars);
    const unlocked = save.unlockedLevel;
    const today = todayDateKey();
    const dailyDone = SaveManager.isDailyDone(today);

    // 左上角安全区：设置按钮 + 段位徽章
    const topY = this.safeTopY(598);
    this.makeMiniButton(root, '设置', -290, topY, 102, 40, () => {
      AudioManager.play('tap');
      this.showSettings = true;
      this.confirmReset = false;
      this.renderOverlay();
    });

    // 玩家段位 + 星级铭牌
    const rankPill = this.makeNode('rankPill', root, 0, 488, 430, 50);
    const rg = rankPill.addComponent(Graphics);
    rg.fillColor = rgb(COLOR.cream, 240);
    rg.roundRect(-215, -25, 430, 50, 25);
    rg.fill();
    rg.strokeColor = rgb(rank.badgeColor);
    rg.lineWidth = 3;
    rg.roundRect(-215, -25, 430, 50, 25);
    rg.stroke();
    this.makeLabel(rankPill, rank.title + '  ·  总星级 ' + totalStars + ' / ' + maxStars, 0, 0, 22, COLOR.text, 410);

    // 木质手绘标题招牌
    const plaque = this.makeNode('titlePlaque', root, 0, 326, 540, 174);
    const pg = plaque.addComponent(Graphics);
    pg.fillColor = rgb(COLOR.brown, 56);
    pg.roundRect(-270, -94, 540, 174, 34);
    pg.fill();
    pg.fillColor = rgb([253, 244, 224]);
    pg.roundRect(-270, -87, 540, 174, 32);
    pg.fill();
    pg.strokeColor = rgb(COLOR.brown);
    pg.lineWidth = 5;
    pg.roundRect(-270, -87, 540, 174, 32);
    pg.stroke();
    this.makeLabel(plaque, GAME_CONFIG.gameName, 0, 20, 62, COLOR.text, 500);
    this.makeLabel(plaque, '把凌乱的客厅和调皮的小猫，一起收进箱子！', 0, -44, 21, COLOR.brown, 500);

    // 4 只探头猫在招牌上方轻轻晃动
    const xs = [-174, -58, 58, 174];
    for (let i = 0; i < CAT_IDS.length; i++) {
      const id = CAT_IDS[i];
      const baseY = 426 + (i % 2 === 0 ? -4 : 4);
      const cn = this.makeNode('homeCat' + id, root, xs[i], baseY, 74, 74);
      const sf = this.catFrames[id + '_face'] || this.catFrames['face'];
      if (sf) {
        const art = this.makeNode('art', cn, 0, 0, 74, 74);
        const sp = art.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = art.getComponent(UITransform);
        if (t) t.setContentSize(74, 74);
      }
      this.homeCatNodes.push({ node: cn, baseY, phase: i * 1.4 });
    }

    // 中央治愈互动展台（收纳箱 + 奶牛猫奥利奥，点一下可撸猫！）
    const stage = this.makeNode('homeStage', root, 0, 86, 460, 216);
    const sg = stage.addComponent(Graphics);
    sg.fillColor = rgb([246, 234, 208], 225);
    sg.roundRect(-230, -108, 460, 216, 30);
    sg.fill();
    sg.strokeColor = rgb(COLOR.wood, 180);
    sg.lineWidth = 3;
    sg.roundRect(-230, -108, 460, 216, 30);
    sg.stroke();

    const binSf = this.binFrames['toy'];
    if (binSf) {
      const bn = this.makeNode('heroBin', stage, -78, 8, 134, 134);
      const sp = bn.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = binSf;
      const t = bn.getComponent(UITransform);
      if (t) t.setContentSize(134, 134);
    }
    const catSf = this.catFrames['cow_idle'] || this.catFrames['idle'];
    if (catSf) {
      const heroCat = this.makeNode('heroCat', stage, 74, 8, 136, 136);
      const sp = heroCat.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = catSf;
      const t = heroCat.getComponent(UITransform);
      if (t) t.setContentSize(136, 136);
    }
    this.makeLabel(stage, '点点奥利奥撸一撸 ~ （已撸 ' + save.catsPetted + ' 次）', 0, -76, 19, COLOR.brown, 430);
    stage.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      SaveManager.recordCatPetted();
      AudioManager.play('pet');
      vibrateLight(SaveManager.get().hapticOn, 'light');
      this.burstParticles({ x: 74, y: 120 }, 5);
      this.spawnFloatText(74, 146, '喵~ 好舒服!', [226, 114, 118]);
      this.refresh();
    });

    // 主按钮：开始 / 继续第 N 关
    const targetLevel = Math.min(Math.max(1, unlocked), Math.max(1, this.levels.length));
    const btnText = unlocked > this.levels.length
      ? '重温第 ' + this.levels.length + ' 关'
      : unlocked === 1
        ? '开始第 1 关'
        : '继续第 ' + targetLevel + ' 关';
    this.homeCtaBtn = this.makeButton(root, btnText, 0, -118, 420, 96, () => {
      AudioManager.play('tap');
      this.startLevel(targetLevel - 1);
    });

    // 下方三大玩法/收藏卡片（选关 / 每日挑战 / 猫咪图鉴）
    const unlockedCats = CAT_PROFILES.filter((p) => isCatUnlocked(p, unlocked)).length;
    const clearedLevels = Object.keys(save.levels).length;
    this.makeHomeCard(
      root, -214, -310, 196, 196,
      '选择关卡',
      '已通 ' + clearedLevels + ' / ' + this.levels.length + ' 关',
      this.binFrames['book'] || null,
      [246, 234, 206],
      () => {
        AudioManager.play('tap');
        this.showLevelSelect();
      },
    );
    this.makeHomeCard(
      root, 0, -310, 196, 196,
      '每日客厅',
      dailyDone ? '今日已通关 · 连胜' + save.dailyStreak + '天' : '每日限定挑战',
      this.itemFrames['bear'] || null,
      dailyDone ? [232, 245, 224] : [252, 238, 212],
      () => {
        AudioManager.play('tap');
        this.startDailyChallenge();
      },
    );
    this.makeHomeCard(
      root, 214, -310, 196, 196,
      '猫咪图鉴',
      '已解锁 ' + unlockedCats + ' / ' + CAT_PROFILES.length + ' 只',
      this.catFrames['silver_face'] || null,
      [244, 232, 224],
      () => {
        AudioManager.play('tap');
        this.showGallery();
      },
    );

    // 底部温馨小贴士
    this.makeLabel(root, '单机休闲 · 无内购 · 随时暂停', 0, -476, 20, COLOR.wood, 500);
  }

  private makeHomeCard(
    parent: Node,
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    sub: string,
    icon: SpriteFrame | null,
    bgCol: [number, number, number],
    onClick: () => void,
  ) {
    const n = this.makeNode('homeCard', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.brown, 52);
    g.roundRect(-w / 2, -h / 2 - 6, w, h, 24);
    g.fill();
    g.fillColor = rgb(bgCol);
    g.roundRect(-w / 2, -h / 2, w, h, 24);
    g.fill();
    g.strokeColor = rgb(COLOR.brown, 190);
    g.lineWidth = 3;
    g.roundRect(-w / 2, -h / 2, w, h, 24);
    g.stroke();

    if (icon) {
      const art = this.makeNode('icon', n, 0, 26, 74, 74);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = icon;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(74, 74);
    }
    this.makeLabel(n, title, 0, -34, 24, COLOR.text, w - 16);
    this.makeLabel(n, sub, 0, -68, 16, COLOR.brown, w - 14);

    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.95, 0.95, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
  }

  // ===================== 2. 猫咪图鉴页（Cat Gallery） =====================

  private drawGalleryScreen(root: Node) {
    const save = SaveManager.get();
    const topY = this.safeTopY(600);
    this.makeMiniButton(root, '< 首页', -290, topY, 108, 40, () => {
      AudioManager.play('tap');
      this.showHome();
    });
    this.makeLabel(root, '猫咪图鉴', 0, 594, 42, COLOR.text, 400);
    this.makeLabel(
      root,
      '累计驱赶 ' + save.catsShooed + ' 次  ·  累计撸猫 ' + save.catsPetted + ' 次',
      0,
      538,
      22,
      COLOR.brown,
      540,
    );

    const cardW = 636;
    const cardH = 216;
    const gapY = 20;
    const startY = 390;

    for (let i = 0; i < CAT_PROFILES.length; i++) {
      const p = CAT_PROFILES[i];
      const unlocked = GAME_CONFIG.unlockAllLevels || isCatUnlocked(p, save.unlockedLevel);
      const cy = startY - i * (cardH + gapY);

      const card = this.makeNode('catCard' + p.id, root, 0, cy, cardW, cardH);
      const cg = card.addComponent(Graphics);
      cg.fillColor = rgb(COLOR.brown, 42);
      cg.roundRect(-cardW / 2, -cardH / 2 - 5, cardW, cardH, 24);
      cg.fill();
      cg.fillColor = rgb(unlocked ? [252, 244, 224] : [224, 218, 208]);
      cg.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 24);
      cg.fill();
      cg.strokeColor = rgb(unlocked ? p.accent : [182, 172, 160]);
      cg.lineWidth = 4;
      cg.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 24);
      cg.stroke();

      // 左侧猫咪头像框
      const frame = this.makeNode('portrait', card, -220, 0, 132, 132);
      const fg = frame.addComponent(Graphics);
      fg.fillColor = rgb(COLOR.cream);
      fg.circle(0, 0, 62);
      fg.fill();
      fg.strokeColor = rgb(p.accent, 180);
      fg.lineWidth = 4;
      fg.circle(0, 0, 62);
      fg.stroke();

      const sf = this.catFrames[p.id + '_idle'] || this.catFrames['idle'];
      if (sf) {
        const art = this.makeNode('art', frame, 0, 0, 108, 108);
        const sp = art.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = art.getComponent(UITransform);
        if (t) t.setContentSize(108, 108);
        if (!unlocked) {
          const ov = this.makeNode('lockOv', frame, 0, 0, 114, 114);
          const og = ov.addComponent(Graphics);
          og.fillColor = new Color(60, 52, 44, 155);
          og.circle(0, 0, 56);
          og.fill();
        }
      }

      if (unlocked) {
        this.makeLabel(card, p.name + '  (' + p.breed + ')', 36, 62, 25, COLOR.text, 370);
        this.makeLabel(card, p.bio, 36, 6, 18, COLOR.brown, 370, 26);
        this.makeLabel(card, '最爱：' + p.favorite, -10, -56, 17, COLOR.wood, 290);
        this.makeMiniButton(card, '撸一撸', 236, -62, 116, 42, () => {
          SaveManager.recordCatPetted();
          AudioManager.play('pet');
          vibrateLight(SaveManager.get().hapticOn, 'light');
          this.burstParticles({ x: -220, y: cy + 20 }, 5);
          this.spawnFloatText(-220, cy + 56, p.name + ' 喵~', [226, 114, 118]);
          this.refresh();
        });
      } else {
        this.makeLabel(card, '???  （神秘猫咪）', 50, 32, 26, [130, 120, 108], 360);
        this.makeLabel(card, '通关至第 ' + p.unlockLevel + ' 关即可解锁档案', 50, -26, 20, [156, 146, 134], 360);
      }
    }
  }

  // ===================== 3. 选关页（宽敞 2 列分页） =====================

  private starPoints(g: Graphics, cx: number, cy: number, r: number) {
    g.moveTo(cx, cy + r);
    for (let i = 1; i <= 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.45;
      g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.close();
  }

  private drawStarRow(parent: Node, cx: number, cy: number, r: number, got: number, total: number, gapFactor = 2.5): Node {
    const gap = r * gapFactor;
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

  private drawCardArt(card: Node, name: string, cardW = 304, cardH = 176): boolean {
    const list = CARD_ART[name.replace(/[!！?？。.，,、\s]+$/, '')];
    if (!list || list.length === 0) return false;
    const single = list.length === 1;
    const size = single ? 50 : 24;
    const cx = cardW / 2 - 10 - size / 2;
    const cy = -cardH / 2 + 16 + size / 2;
    const half = Math.round(size * 0.55);
    const spots = single
      ? [{ x: cx, y: cy }]
      : [{ x: cx - half, y: cy + half }, { x: cx + half, y: cy + half },
         { x: cx - half, y: cy - half }, { x: cx + half, y: cy - half }];
    let drew = false;
    for (let i = 0; i < list.length && i < spots.length; i++) {
      const sf = this.frameForArt(list[i]);
      if (!sf) continue;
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

  private frameForArt(a: { kind: 'item' | 'bin' | 'cat'; key: string }): SpriteFrame | null {
    if (a.kind === 'item') return this.itemFrames[a.key] || null;
    if (a.kind === 'bin') return this.binFrames[a.key] || null;
    return this.catFrames[a.key] || null;
  }

  private drawCatPeek(root: Node) {
    const offs = [-5, 3, 5, -3];
    const size = 48;
    for (let i = 0; i < CAT_IDS.length; i++) {
      const x = -108 + i * 72;
      const y = 492 + offs[i];
      const n = this.makeNode('peek' + CAT_IDS[i], root, x, y, size, size);
      const sf = this.catFrames[CAT_IDS[i] + '_face'];
      if (sf) {
        const sp = n.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = n.getComponent(UITransform);
        if (t) t.setContentSize(size, size);
      }
    }
  }

  private popStarsIfNew(levelId: number, stars: number, row: Node) {
    const key = String(levelId);
    if (!this.starSeen) this.starSeen = {};
    const before = this.starSeen[key];
    if (before === undefined) {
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

  private drawLevelSelect(root: Node) {
    const totalStars = SaveManager.getTotalStars();
    const maxStars = this.levels.length * 3;
    const unlockedLevel = SaveManager.get().unlockedLevel;

    this.makeLabel(root, '选择关卡', 0, 598, 44, COLOR.text, 400);
    this.makeLabel(root, '已收集星级  ' + totalStars + ' / ' + maxStars, 0, 546, 22, COLOR.brown, 440);
    this.drawCatPeek(root);

    const topY = this.safeTopY(600);
    this.makeMiniButton(root, '< 首页', -290, topY, 106, 38, () => {
      AudioManager.play('tap');
      this.showHome();
    });

    const totalPages = Math.max(1, Math.ceil(this.levels.length / LEVELS_PER_PAGE));
    this.selectPage = clamp(this.selectPage, 0, totalPages - 1);
    const startIdx = this.selectPage * LEVELS_PER_PAGE;
    const endIdx = Math.min(this.levels.length, startIdx + LEVELS_PER_PAGE);

    const cols = 2;
    const CARD_W = 304;
    const CARD_H = 176;
    const GAP_X = 24;
    const GAP_Y = 24;
    const topYCards = 446;
    const badgeR = 34;
    const badgeCX = -CARD_W / 2 + 12 + badgeR;
    const nameX = 32;
    const starCX = 12;

    for (let i = startIdx; i < endIdx; i++) {
      const lv = this.levels[i];
      const local = i - startIdx;
      const r = Math.floor(local / cols);
      const c = local % cols;
      const cx = -(cols * CARD_W + (cols - 1) * GAP_X) / 2 + CARD_W / 2 + c * (CARD_W + GAP_X);
      const cy = topYCards - CARD_H / 2 - r * (CARD_H + GAP_Y);

      const stars = SaveManager.getBestStars(lv.id);
      const unlocked = GAME_CONFIG.unlockAllLevels || SaveManager.isLevelUnlocked(lv.id);
      const isCurrent = lv.id === Math.min(unlockedLevel, this.levels.length) && stars === 0;

      const card = this.makeNode('level' + lv.id, root, cx, cy, CARD_W, CARD_H);
      const cg = card.addComponent(Graphics);
      // 3D 卡片底座厚度
      cg.fillColor = rgb(COLOR.brown, unlocked ? 58 : 28);
      cg.roundRect(-CARD_W / 2, -CARD_H / 2 - 6, CARD_W, CARD_H, 22);
      cg.fill();

      const fillCol: [number, number, number] = stars > 0
        ? [251, 238, 206]
        : isCurrent
          ? [242, 248, 232]
          : unlocked
            ? [238, 230, 216]
            : [218, 212, 202];
      const strokeCol: [number, number, number] = isCurrent
        ? [106, 154, 102]
        : stars > 0
          ? COLOR.brown
          : [186, 174, 158];

      cg.fillColor = rgb(fillCol);
      cg.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 20);
      cg.fill();
      cg.strokeColor = rgb(strokeCol);
      cg.lineWidth = isCurrent ? 5 : 4;
      cg.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 20);
      cg.stroke();

      const badge = this.makeNode('badge', card, badgeCX, 6, badgeR * 2, badgeR * 2);
      const bg = badge.addComponent(Graphics);
      bg.fillColor = rgb(unlocked ? (isCurrent ? [106, 154, 102] : COLOR.brown) : [168, 158, 146]);
      bg.circle(0, 0, badgeR);
      bg.fill();
      bg.strokeColor = rgb(COLOR.cream, 200);
      bg.lineWidth = 3;
      bg.circle(0, 0, badgeR - 5);
      bg.stroke();
      this.makeLabel(badge, String(lv.id), 0, 0, 28, COLOR.cream, badgeR * 2);

      this.makeLabel(card, lv.name, nameX, 26, 22, unlocked ? COLOR.text : [132, 122, 110], 190);
      if (lv.cat && lv.cat.enabled) {
        this.makeLabel(card, '有猫捣乱', badgeCX, -44, 15, [202, 104, 72], 82);
      }

      let starRow: Node | null = null;
      if (stars > 0) {
        starRow = this.drawStarRow(card, starCX, -30, 15, stars, 3, 2.4);
      } else if (isCurrent) {
        this.makeLabel(card, '当前挑战', starCX, -30, 18, [96, 144, 92], 140);
      } else if (unlocked) {
        this.makeLabel(card, '待挑战', starCX, -30, 18, [156, 142, 126], 120);
      } else {
        this.makeLabel(card, '未解锁', starCX, -30, 17, [158, 148, 138], 120);
      }

      this.drawCardArt(card, lv.name, CARD_W, CARD_H);
      if (starRow) this.popStarsIfNew(lv.id, stars, starRow);

      card.on(Node.EventType.TOUCH_START, () => card.setScale(this.tmpVec.set(0.96, 0.96, 1)));
      card.on(Node.EventType.TOUCH_CANCEL, () => card.setScale(this.tmpVec.set(1, 1, 1)));
      card.on(Node.EventType.TOUCH_END, () => {
        card.setScale(this.tmpVec.set(1, 1, 1));
        AudioManager.play('tap');
        if (!unlocked) {
          this.flashHint('先通关第 ' + (lv.id - 1) + ' 关即可解锁本关');
          return;
        }
        this.startLevel(i);
      });
    }

    if (totalPages > 1) {
      const pageY = -436;
      if (this.selectPage > 0) {
        this.makeMiniButton(root, '< 上一页', -170, pageY, 136, 42, () => {
          AudioManager.play('tap');
          this.selectPage -= 1;
          this.refresh();
        });
      }
      this.makeLabel(root, '第 ' + (this.selectPage + 1) + ' / ' + totalPages + ' 页', 0, pageY, 21, COLOR.brown, 160);
      if (this.selectPage + 1 < totalPages) {
        this.makeMiniButton(root, '下一页 >', 170, pageY, 136, 42, () => {
          AudioManager.play('tap');
          this.selectPage += 1;
          this.refresh();
        });
      }
    }

    const targetLevel = Math.min(Math.max(1, unlockedLevel), this.levels.length);
    const targetIdx = targetLevel - 1;
    const btnText = unlockedLevel > this.levels.length
      ? '重温第 ' + this.levels.length + ' 关'
      : unlockedLevel === 1
        ? '开始第 1 关'
        : '继续第 ' + targetLevel + ' 关';
    this.makeButton(root, btnText, 0, -526, 340, 74, () => {
      AudioManager.play('tap');
      this.startLevel(targetIdx);
    });
  }

  // ===================== 4. 关卡内 HUD / 箱子 / 3D 磁贴棋盘 / 陪伴猫 / 暂存槽 =====================

  /** 第 1~7 关右下角陪伴小猫（可撸猫互动，让玩家从第 1 关第 1 秒就能见到活生生的小猫！） */
  private drawCompanionCat(root: Node) {
    const cx = 290;
    const cy = -316;
    const n = this.makeNode('companionCat', root, cx, cy, 76, 76);
    const sf = this.catFrames['cow_idle'] || this.catFrames['idle'];
    if (sf) {
      const art = this.makeNode('art', n, 0, 0, 70, 70);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(70, 70);
    }
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      SaveManager.recordCatPetted();
      AudioManager.play('pet');
      vibrateLight(SaveManager.get().hapticOn, 'light');
      this.companionPopT = 0.35;
      this.burstParticles({ x: cx, y: cy + 20 }, 4);
      this.spawnFloatText(cx - 24, cy + 48, '奥利奥 喵~', [226, 114, 118]);
    });
    this.companionCatNode = n;
  }

  private drawHeader(root: Node, level: LevelData, state: GameState) {
    const titleY = this.safeTopY(606);
    const titleStr = this.isDailyMode ? level.name : '第 ' + level.id + ' 关  ' + level.name;
    this.makeLabel(root, titleStr, 78, titleY, 29, this.isDailyMode ? [184, 116, 42] : COLOR.text, 430);

    const total = state.items.length;
    const done = total - state.remaining;
    const pct = total > 0 ? done / total : 0;

    const barW = 240;
    const barH = 14;
    const barY = titleY - 46;
    const barX = -86;
    const bar = this.makeNode('progressBar', root, barX, barY, barW, barH);
    const bg = bar.addComponent(Graphics);
    bg.fillColor = rgb(COLOR.wood, 95);
    bg.roundRect(-barW / 2, -barH / 2, barW, barH, 7);
    bg.fill();
    if (pct > 0) {
      bg.fillColor = rgb([114, 166, 108]);
      bg.roundRect(-barW / 2, -barH / 2, Math.max(14, barW * pct), barH, 7);
      bg.fill();
    }
    this.makeLabel(root, '剩余 ' + state.remaining + ' 件', barX + barW / 2 + 78, barY, 22, COLOR.brown, 150);

    if (this.cat && level.cat.enabled) {
      const catText = this.cat.isGone ? '猫咪已乖巧' : '猫捣乱 剩' + this.cat.quotaLeft + '次';
      this.makeLabel(root, catText, 246, barY, 19, this.cat.isGone ? [104, 154, 98] : [206, 98, 68], 170);
    } else if (!this.isDailyMode) {
      const best = SaveManager.getBestStars(level.id);
      if (best > 0) {
        this.makeLabel(root, '最好', 214, barY, 19, COLOR.wood, 60);
        this.drawStarRow(root, 268, barY + 1, 8, best, 3);
      }
    }
  }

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
        g.strokeColor = rgb(COLOR.wood, 120);
        g.lineWidth = 4;
        g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 18);
        g.stroke();
        continue;
      }
      const spec = q.specs[e];
      const bf = this.binFrames[spec.category];
      if (bf) {
        const art = this.makeNode('binArt', n, 0, 8, BIN_H - 6, BIN_H - 6);
        const sp = art.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = bf;
        const t = art.getComponent(UITransform);
        if (t) t.setContentSize(BIN_H - 6, BIN_H - 6);

        const pill = this.makeNode('count', n, 0, -BIN_H / 2 + 16, 122, 30);
        const pg = pill.addComponent(Graphics);
        pg.fillColor = rgb(COLOR.cream, 246);
        pg.roundRect(-61, -15, 122, 30, 15);
        pg.fill();
        pg.strokeColor = rgb(COLOR.brown, 145);
        pg.lineWidth = 2;
        pg.roundRect(-61, -15, 122, 30, 15);
        pg.stroke();
        const ratio = spec.capacity > 0 ? clamp(q.fills[e] / spec.capacity, 0, 1) : 0;
        if (ratio > 0) {
          pg.fillColor = rgb([128, 178, 120], 185);
          pg.roundRect(-57, -11, Math.max(18, 114 * ratio), 22, 11);
          pg.fill();
        }
        this.makeLabel(pill, q.fills[e] + ' / ' + spec.capacity, 0, 0, 19, COLOR.text, 110);
      } else {
        const st = styleOf(spec.category);
        g.fillColor = rgb(st.color);
        g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 18);
        g.fill();
        g.strokeColor = rgb(COLOR.brown);
        g.lineWidth = 5;
        g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 18);
        g.stroke();
        this.makeLabel(n, st.name, 0, 28, 32, COLOR.text, BIN_W - 12);
        this.makeLabel(n, q.fills[e] + ' / ' + spec.capacity, 0, -22, 30, COLOR.text, BIN_W - 12);
      }
    }

    const queued: number[] = [];
    for (let e = 0; e < q.specs.length; e++) {
      if (q.positions.indexOf(e) >= 0 || q.fills[e] >= q.specs[e].capacity) continue;
      if (queued.length < 3) queued.push(e);
    }
    if (queued.length > 0) this.drawQueuedBins(root, q, queued);
  }

  private drawQueuedBins(root: Node, q: BinQueue, queued: number[]) {
    const PILL_W = 180;
    const PILL_H = 34;
    const GAP = 14;
    const CAP_W = 58;
    const CAP_GAP = 10;
    const rowY = BIN_Y - BIN_H / 2 - 28;

    const pillsW = queued.length * PILL_W + (queued.length - 1) * GAP;
    const startX = -(CAP_W + CAP_GAP + pillsW) / 2;
    this.makeLabel(root, '接下来', startX + CAP_W / 2, rowY, 18, COLOR.brown, CAP_W + 10);

    for (let k = 0; k < queued.length; k++) {
      const e = queued[k];
      const spec = q.specs[e];
      const st = styleOf(spec.category);
      const cx = startX + CAP_W + CAP_GAP + PILL_W / 2 + k * (PILL_W + GAP);
      const n = this.makeNode('queue' + k, root, cx, rowY, PILL_W, PILL_H);
      const g = n.addComponent(Graphics);
      g.fillColor = rgb(COLOR.cream, 225);
      g.roundRect(-PILL_W / 2, -PILL_H / 2, PILL_W, PILL_H, PILL_H / 2);
      g.fill();
      g.strokeColor = rgb(st.color, 220);
      g.lineWidth = 2.5;
      g.roundRect(-PILL_W / 2, -PILL_H / 2, PILL_W, PILL_H, PILL_H / 2);
      g.stroke();
      // 左侧分类色圆点
      g.fillColor = rgb(st.color);
      g.circle(-PILL_W / 2 + 18, 0, 7);
      g.fill();
      const short = st.name.replace('箱', '');
      this.makeLabel(n, short + ' ' + q.fills[e] + '/' + spec.capacity, 8, 0, 20, COLOR.text, PILL_W - 36);
    }
  }

  private syncBoard() {
    if (!this.boardLayer || !this.state) return;
    const state = this.state;
    const locked = !!this.cat && this.cat.isInputLocked;

    const visibleOrder: number[] = [];
    for (let i = 0; i < state.items.length; i++) {
      const onBoard = state.itemStatus[i] === 'board' && this.catfightFlying.indexOf(i) < 0;
      if (onBoard) {
        visibleOrder.push(i);
      } else {
        const cached = this.boardCache.get(i);
        if (cached && cached.node.isValid && cached.node.active) cached.node.active = false;
      }
    }
    visibleOrder.sort((a, b) => state.items[a].layer - state.items[b].layer || a - b);

    for (let idx = 0; idx < visibleOrder.length; idx++) {
      const i = visibleOrder[idx];
      const spec = state.items[i];
      const blocked = state.isBlocked(i);
      const matchable = !blocked && !locked && state.bins.canAccept(spec.category);
      const key =
        Math.round(spec.x) + ',' + Math.round(spec.y) + ',' + spec.layer + ',' +
        (blocked ? 1 : 0) + ',' + (locked ? 1 : 0) + ',' + (matchable ? 1 : 0);

      const entry = this.boardCache.get(i);
      if (entry && entry.node.isValid && entry.stateKey === key) {
        if (!entry.node.active) entry.node.active = true;
        entry.node.setSiblingIndex(idx);
        continue;
      }

      if (entry && entry.node.isValid) {
        entry.node.removeFromParent();
        entry.node.destroy();
      }
      const w = itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
      const h = itemH(spec) * ROOM_SCALE * ITEM_DRAW_SCALE;
      const p = roomToDesign(spec.x, spec.y);
      const n = this.makeNode('item' + i, this.boardLayer, p.x, p.y, w, h);
      this.drawItemBody(n, spec.category, spec.type, w, h, blocked, spec.key === true, locked, false, true, spec.layer, matchable);
      n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        ev.propagationStopped = true;
        this.onTapItem(i);
      });
      n.setSiblingIndex(idx);
      this.boardCache.set(i, { node: n, stateKey: key });
    }
  }

  /**
   * 立体手绘奶油磁贴风物品绘制（绝不把两个 UIRenderer 挂在同一节点）：
   * 1. base 子节点画：分层地面阴影 + 3D 底部木质厚边 + 象牙白卡片底 + 底部 4px 分类色条；
   * 2. art  子节点贴：透明手绘物品 PNG（缩到 84% 留出精致白边，绝不挤边）；
   * 3. overlay 子节点画：可收高亮边 / 压暗遮罩 / 打架冷灰遮罩 / 金星关键物品徽章。
   */
  private drawItemBody(
    n: Node,
    category: string,
    type: string,
    w: number,
    h: number,
    blocked: boolean,
    isKey = false,
    locked = false,
    readyHighlight = false,
    withShadow = false,
    layer = 0,
    matchableCue = false,
  ) {
    const st = styleOf(category);

    // 1. 立体磁贴底座（阴影 + 3D 厚边 + 暖象牙卡片面 + 底部分类色提示条）
    const base = this.makeNode('tileBase', n, 0, 0, w, h);
    const bg = base.addComponent(Graphics);
    if (withShadow) {
      const sdy = -5 - Math.min(3, layer) * 2;
      bg.fillColor = new Color(72, 50, 30, blocked ? 34 : 68);
      bg.roundRect(-w / 2 + 2, -h / 2 + sdy, w, h, 18);
      bg.fill();
    }
    // 3D 底部厚度边
    bg.fillColor = blocked ? new Color(172, 156, 138, 255) : new Color(216, 194, 162, 255);
    bg.roundRect(-w / 2, -h / 2 - 4, w, h, 17);
    bg.fill();
    // 象牙白正面
    bg.fillColor = blocked ? new Color(224, 214, 198, 255) : new Color(255, 252, 245, 255);
    bg.roundRect(-w / 2, -h / 2, w, h, 16);
    bg.fill();
    // 底部 5px 柔和分类色条（帮助色觉快速分类，不抢手绘画主体）
    bg.fillColor = rgb(st.color, blocked ? 130 : 215);
    bg.roundRect(-w / 2 + 12, -h / 2 + 4, w - 24, 5, 2.5);
    bg.fill();

    // 2. 手绘贴图
    const sf = this.spriteOf(type);
    if (sf) {
      const artSz = Math.round(Math.min(w, h) * 0.8);
      const art = this.makeNode('art', n, 0, 3, artSz, artSz);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(artSz, artSz);
    } else {
      this.makeLabel(n, ITEM_NAME[type] || type, 0, 2, 24, COLOR.text, w);
    }

    // 3. 顶层状态遮罩与边框
    const ov = this.makeNode('overlay', n, 0, 0, w, h);
    const g = ov.addComponent(Graphics);
    if (readyHighlight) {
      g.strokeColor = new Color(86, 168, 86, 250);
      g.lineWidth = 5;
      g.roundRect(-w / 2, -h / 2, w, h, 16);
      g.stroke();
    } else if (matchableCue) {
      g.strokeColor = new Color(110, 174, 102, 215);
      g.lineWidth = 3.5;
      g.roundRect(-w / 2, -h / 2, w, h, 16);
      g.stroke();
    } else {
      g.strokeColor = rgb(COLOR.brown, blocked ? 105 : 155);
      g.lineWidth = 2.2;
      g.roundRect(-w / 2, -h / 2, w, h, 16);
      g.stroke();
    }
    if (blocked) {
      g.fillColor = new Color(56, 40, 26, 132);
      g.roundRect(-w / 2, -h / 2, w, h, 16);
      g.fill();
    }
    if (locked) {
      g.fillColor = new Color(120, 112, 104, 100);
      g.roundRect(-w / 2, -h / 2, w, h, 16);
      g.fill();
    }
    if (isKey) this.drawKeyMark(g, w, h);
  }

  /** 关键物品右上角金星徽章（被压住时依然闪耀醒目） */
  private drawKeyMark(g: Graphics, w: number, h: number) {
    const kx = w / 2 - 15;
    const ky = h / 2 - 15;
    g.fillColor = rgb([244, 186, 56]);
    g.circle(kx, ky, 11);
    g.fill();
    g.strokeColor = rgb(COLOR.cream);
    g.lineWidth = 2.5;
    g.circle(kx, ky, 11);
    g.stroke();
  }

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
    const labelY = SLOT_Y + size / 2 + 28;

    const used = state.slots.used;
    const danger = used >= cap - 1;
    const labelColor: [number, number, number] = used >= cap
      ? [196, 72, 58]
      : danger
        ? [212, 122, 48]
        : COLOR.brown;
    this.makeLabel(root, '暂存槽  ' + used + ' / ' + cap + (used >= cap ? '（已满!）' : ''), 0, labelY, 22, labelColor, 340);

    const fightLocked = !!this.cat && this.cat.isInputLocked;

    for (let s = 0; s < cap; s++) {
      const cx = -totalW / 2 + size / 2 + s * (size + gap);
      const n = this.makeNode('slot' + s, root, cx, SLOT_Y, size, size);
      const idx = state.slots.slots[s];
      if (idx < 0) {
        // 凹陷木质空槽质感
        const g = n.addComponent(Graphics);
        g.fillColor = new Color(192, 164, 128, 95);
        g.roundRect(-size / 2, -size / 2, size, size, 16);
        g.fill();
        g.strokeColor = danger ? new Color(216, 124, 72, 200) : rgb(COLOR.wood, 210);
        g.lineWidth = 3;
        g.roundRect(-size / 2, -size / 2, size, size, 16);
        g.stroke();
      } else {
        const spec = state.items[idx];
        const canPlace = state.bins.canAccept(spec.category);
        this.drawItemBody(n, spec.category, spec.type, size, size, !canPlace, spec.key === true, fightLocked, canPlace && !fightLocked, false);
        if (canPlace && !fightLocked) {
          const tag = this.makeNode('readyTag', n, 0, -size / 2 + 12, 58, 22);
          const tg = tag.addComponent(Graphics);
          tg.fillColor = new Color(86, 168, 86, 245);
          tg.roundRect(-29, -11, 58, 22, 11);
          tg.fill();
          this.makeLabel(tag, '可收', 0, 0, 14, COLOR.cream, 54);
        }
        n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
          ev.propagationStopped = true;
          this.onTapSlot(s);
        });
      }
    }

    // 底部三件套策略工具栏：撤回 / 智能提示 / 整理洗牌 (+ 看广告加槽)
    if (state.status === 'playing' && !fightLocked) {
      const showAd = state.canGrantTemporarySlots() && this.canShowAdEntry() && !this.adLoading;
      const undoText = '撤回 (' + state.undosLeft + ')';
      const hintText = '提示 (' + this.hintsLeft + ')';
      const shufText = '整理 (' + state.shufflesLeft + ')';
      if (showAd) {
        this.makeMiniButton(root, undoText, -242, ASSIST_Y, 150, 40, () => this.onTapUndo());
        this.makeMiniButton(root, hintText, -82, ASSIST_Y, 150, 40, () => this.onTapSmartHint());
        this.makeMiniButton(root, shufText, 78, ASSIST_Y, 150, 40, () => this.onTapShuffle());
        this.makeMiniButton(root, '广告+1格', 238, ASSIST_Y, 150, 40, () => this.onWatchAd());
      } else {
        this.makeMiniButton(root, undoText, -206, ASSIST_Y, 184, 42, () => this.onTapUndo());
        this.makeMiniButton(root, hintText, 0, ASSIST_Y, 184, 42, () => this.onTapSmartHint());
        this.makeMiniButton(root, shufText, 206, ASSIST_Y, 184, 42, () => this.onTapShuffle());
      }
    }
  }

  // ===================== 胜利 / 失败弹窗 =====================

  private drawResult(root: Node, won: boolean, state: GameState) {
    const vis = this.visibleSize();
    const maskW = vis.w + 200;
    const maskH = vis.h + 200;
    const mask = this.makeNode('mask', root, 0, 0, maskW, maskH);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = new Color(40, 30, 20, 158);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    mask.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    const panel = this.makeNode('panel', root, 0, 30, 584, 520);
    const g = panel.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream);
    g.roundRect(-292, -260, 584, 520, 28);
    g.fill();
    g.strokeColor = rgb(COLOR.wood);
    g.lineWidth = 6;
    g.roundRect(-292, -260, 584, 520, 28);
    g.stroke();

    if (won) {
      const stars = state.stars();
      this.makeLabel(panel, this.isDailyMode ? '今日挑战完成！' : '整理完成！', 0, 184, 46, COLOR.text, 520);
      this.drawStarRow(panel, 0, 106, 26, stars, 3);
      this.makeLabel(
        panel,
        '操作 ' + state.moveCount + ' 次 · 暂存槽峰值 ' + state.peakSlots + ' 格',
        0,
        36,
        23,
        COLOR.brown,
        540,
      );

      if (this.isDailyMode) {
        this.makeLabel(
          panel,
          '每日打卡连续第 ' + SaveManager.get().dailyStreak + ' 天！明天再来整理新客厅~',
          0,
          -14,
          20,
          [98, 148, 94],
          540,
        );
        this.makeButton(panel, '返回首页', -132, -112, 224, 78, () => {
          AudioManager.play('tap');
          this.showHome();
        });
        this.makeButton(panel, '再玩一次', 132, -112, 224, 78, () => {
          AudioManager.play('tap');
          this.startDailyChallenge();
        });
      } else {
        const three = state.level.stars.three;
        let starTip = '完美三星，房间一尘不染！';
        if (stars < 3) {
          const reasons: string[] = [];
          if (state.peakSlots > three.maxPeakSlots) reasons.push('暂存槽峰值 ≤ ' + three.maxPeakSlots + ' 格');
          if (state.mischiefCount > three.maxMischief) reasons.push('不被猫捣乱');
          starTip = '三星条件：' + (reasons.length > 0 ? reasons.join(' 且 ') : '更少占用暂存槽');
        }
        this.makeLabel(panel, starTip, 0, -14, 20, stars === 3 ? [98, 148, 94] : COLOR.wood, 540);

        const hasNext = this.levelIndex + 1 < this.levels.length;
        if (hasNext) {
          this.makeButton(panel, '下一关', -132, -108, 224, 78, () => {
            AudioManager.play('tap');
            this.startLevel(this.levelIndex + 1);
          });
          this.makeButton(panel, '重玩', 132, -108, 224, 78, () => {
            AudioManager.play('tap');
            this.startLevel(this.levelIndex);
          });
        } else {
          this.makeLabel(panel, '已通关全部主线关卡！', 0, -56, 26, [98, 148, 94], 520);
          this.makeButton(panel, '每日挑战', -132, -124, 224, 76, () => {
            AudioManager.play('tap');
            this.startDailyChallenge();
          });
          this.makeButton(panel, '重玩本关', 132, -124, 224, 76, () => {
            AudioManager.play('tap');
            this.startLevel(this.levelIndex);
          });
        }
      }
      this.makeMiniButton(panel, '返回首页', -105, -204, 174, 44, () => {
        AudioManager.play('tap');
        this.showHome();
      });
      this.makeMiniButton(panel, '选关页', 105, -204, 174, 44, () => {
        AudioManager.play('tap');
        this.showLevelSelect();
      });
    } else {
      this.makeLabel(panel, '没有地方放了', 0, 168, 48, COLOR.text, 520);
      this.makeLabel(panel, '暂存槽已满，且暂时没有可入箱的物品', 0, 94, 23, COLOR.brown, 540);
      if (this.adLoading) {
        this.makeLabel(panel, '正在加载广告…', 0, -40, 26, COLOR.text, 480);
        return;
      }
      this.makeButton(panel, '重玩本关', 0, -4, 300, 84, () => {
        AudioManager.play('tap');
        if (this.isDailyMode) this.startDailyChallenge();
        else this.startLevel(this.levelIndex);
      });
      if (state.canRevive() && this.canShowAdEntry()) {
        this.makeAdButton(panel, '看广告 +1 格，接着玩', 0, -110, 300, 58, () => this.onWatchAd());
      } else if (state.bonusSlots > 0 && this.canShowAdEntry()) {
        this.makeLabel(panel, '本关的看广告复活机会已用完', 0, -110, 20, COLOR.wood, 500);
      }
      this.makeMiniButton(panel, '返回首页', -105, -198, 174, 44, () => {
        AudioManager.play('tap');
        this.showHome();
      });
      this.makeMiniButton(panel, '选关页', 105, -198, 174, 44, () => {
        AudioManager.play('tap');
        this.showLevelSelect();
      });
    }
  }

  // ===================== 节点与立体控件工具 =====================

  private clearChildren(parent: Node) {
    for (const child of parent.children.slice()) {
      child.removeFromParent();
      child.destroy();
    }
  }

  private makeNode(name: string, parent: Node, x = 0, y = 0, w = 0, h = 0): Node {
    const n = new Node(name);
    n.layer = this.node.layer;
    parent.addChild(n);
    n.setPosition(this.tmpVec.set(x, y, 0));
    const t = n.addComponent(UITransform);
    t.setContentSize(w, h);
    return n;
  }

  private makeLabel(
    parent: Node,
    text: string,
    x: number,
    y: number,
    size: number,
    color: [number, number, number],
    maxWidth = 600,
    lineHeight?: number,
  ): Node {
    const lh = lineHeight || size + 6;
    const n = this.makeNode('label', parent, x, y, maxWidth, lh + 4);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = lh;
    l.color = rgb(color);
    return n;
  }

  private makeMiniButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('miniBtn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.brown, 44);
    g.roundRect(-w / 2, -h / 2 - 3, w, h, h / 2);
    g.fill();
    g.fillColor = rgb([247, 238, 218]);
    g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    g.fill();
    g.strokeColor = rgb(COLOR.wood, 220);
    g.lineWidth = 2.5;
    g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    g.stroke();
    this.makeLabel(n, text, 0, 0, 18, COLOR.brown, w - 8);
    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.95, 0.95, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
    return n;
  }

  private makeAdButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('adBtn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream, 235);
    g.roundRect(-w / 2, -h / 2, w, h, 18);
    g.fill();
    g.strokeColor = rgb(COLOR.brown);
    g.lineWidth = 3;
    g.roundRect(-w / 2, -h / 2, w, h, 18);
    g.stroke();
    this.makeLabel(n, text, 0, 0, 24, COLOR.brown, w - 12);
    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.96, 0.96, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
    return n;
  }

  private makeButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('btn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    // 3D 立体按键底座
    g.fillColor = rgb([112, 134, 110]);
    g.roundRect(-w / 2, -h / 2 - 6, w, h, 22);
    g.fill();
    g.fillColor = rgb(COLOR.sage);
    g.roundRect(-w / 2, -h / 2, w, h, 22);
    g.fill();
    g.strokeColor = rgb(COLOR.brown);
    g.lineWidth = 4;
    g.roundRect(-w / 2, -h / 2, w, h, 22);
    g.stroke();
    this.makeLabel(n, text, 0, 0, 32, COLOR.text, w - 16);
    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.96, 0.96, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
    return n;
  }
}
