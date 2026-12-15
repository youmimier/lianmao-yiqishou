import { _decorator, Component, Node, Graphics, Label, LabelOutline, Sprite, SpriteFrame, Texture2D, Rect, Size, UITransform, Color, EventTouch, resources, view, ResolutionPolicy, Vec3, UIOpacity, isValid } from 'cc';
import type { LevelData, ItemSpec } from '../logic/Types';
import { itemW, itemH, ROOM_WIDTH, ROOM_HEIGHT } from '../logic/Types';
import { GameState } from '../logic/GameState';
import type { Move } from '../logic/GameState';
import type { BinQueue } from '../logic/BinQueue';
import { getSmartHint, makeSafeSolvableCheck, shuffleBoardSafely, solveState } from '../logic/Solver';
import { CatSystem } from '../logic/cat/CatSystem';
import { CAT_PROFILES, catBondInfo, getCatProfile, isCatUnlocked, partnerSkillCost, pickCatLine, rankForStars } from '../logic/CatCatalog';
import {
  ACHIEVEMENTS,
  FEED_BOND_XP,
  FEED_FISH_COST,
  PET_BOND_XP,
  ROOM_DECORS,
  SHOO_FISH_REWARD,
  WIN_BOND_XP,
  chapterOfLevel,
  computeWinFishReward,
  countClaimableAchievements,
  storyOfLevel,
} from '../logic/ContentSystem';
import type { AchievementStats } from '../logic/ContentSystem';
import { buildDailyLevel, buildEndlessLevel, buildNightmareLevel, buildSpeedRushLevel, todayDateKey } from '../logic/DailyChallenge';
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
const BIN_Y = 446;
const ROOM_SCALE = 0.828; // 530 / 640
const ITEM_DRAW_SCALE = 1.15;
const ROOM_LEFT = -250;
const ROOM_TOP = 232;

const CAT_POSES = ['idle', 'walk', 'mischief', 'runaway', 'face'];
const CAT_IDS = ['cow', 'tux', 'grey', 'silver'];

function roomToDesign(x: number, y: number): { x: number; y: number } {
  return { x: ROOM_LEFT + x * ROOM_SCALE, y: ROOM_TOP - y * ROOM_SCALE };
}

const ROOM_MIN_X = ROOM_LEFT;
const ROOM_MAX_X = ROOM_LEFT + ROOM_WIDTH * ROOM_SCALE;
const ROOM_MIN_Y = ROOM_TOP - ROOM_HEIGHT * ROOM_SCALE;
const ROOM_MAX_Y = ROOM_TOP;
const SLOT_Y = -444;
const ASSIST_Y = -534;
const BIN_W = 200;
const BIN_H = 128;
const SLOT_SIZE = 100;

// ===== 猫咪常量 =====
const CAT_RADIUS = 26;
const CAT_HIT = 112;
const CAT_DRAW_SIZE = 94;

const LEVELS_PER_PAGE = 8;
const MAX_HINTS_PER_LEVEL = 3;
const ACHIEVE_PER_PAGE = 4;
const NAP_WAKE_SECONDS = 14;

function catHomeAt(i: number, n: number): { x: number; y: number } {
  const k = Math.max(1, n);
  // 左侧 x ∈ [-332, -168] 专留给左下角出战猫大招按钮，巡逻猫稳落在地毯前缘右侧区域，绝不遮挡大招按钮和底排物品
  const minX = k === 1 ? 150 : -106;
  const maxX = 278;
  const x = k === 1 ? 220 : minX + ((maxX - minX) * i) / (k - 1);
  return { x, y: -302 };
}

const LEVEL_TIPS: { [levelId: number]: string } = {
  1: '轻点地毯上的物品收进对应箱子，也可以点右下角小猫撸一撸~',
  2: '暂时没有对应箱子时，物品会先放进底部暂存槽',
  3: '箱子装满自动换新，底部「撤回 / 提示 / 整理」随时可用',
  4: '奥利奥首次来巡逻捣乱！它走近或抬爪时，快点猫赶走它！',
  5: '新机关「神秘盲盒」：点问号箱可先摇盒探类别，移开上方物品即可拆箱！',
  6: '新机关「毛线缠绕」：被橙色毛线缠住的物品，往箱子里收其他物品就能解开！',
  7: '新机关「懒猫占箱」：往其它箱收件立刻吵醒，或等倒计时自然醒来！',
  8: '四只小猫全员巡逻 + 随时大暴走！快点任意一只猫就能拦住！',
};

const CARD_ART: { [name: string]: { kind: 'item' | 'bin' | 'cat'; key: string }[] } = {
  '猫猫只是路过': [{ kind: 'item', key: 'ball' }],
  '先放这里吧': [{ kind: 'bin', key: 'stationery' }],
  '箱子不够用了': [{ kind: 'bin', key: 'toy' }],
  '书山要塌啦': [{ kind: 'item', key: 'novel' }],
  '神秘纸箱堆': [{ kind: 'bin', key: 'toy' }],
  '毛线团缠住啦': [{ kind: 'cat', key: 'grey_mischief' }],
  '懒猫占箱子': [{ kind: 'cat', key: 'silver_walk' }],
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

const ALERT_COLOR_IN = new Color(234, 118, 92, 235);
const ALERT_COLOR_OUT = new Color(234, 118, 92, 105);
const TARGET_RING_COLOR = new Color(238, 122, 90, 220);
const HINT_BEACON_COLOR = new Color(244, 184, 62, 240);

interface CatView {
  id: string;
  node: Node;
  touchNode: Node;
  shadow: Node;
  alert: Node;
  body: Node;
  face: Node;
  sprite: Node;
  bubble: Node;
  bubbleLabel: Label;
  pos: { x: number; y: number };
  renderPos: { x: number; y: number };
  renderHop: number;
  renderFacing: number;
  renderLean: number;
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
  dirX: number;
  lastX: number;
}

interface BoardItemCache {
  node: Node;
  stateKey: string;
}

const FX_POP_SCALE = 1.1;
const FX_POP_DUR = 0.16;
const FX_FLY_DUR = 0.25;
const SHAKE_AMP = 3;
const SHAKE_DUR = 0.15;
const PARTICLE_DUR = 0.56;
const PARTICLE_POOL_CAP = 56;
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
 * 《连猫一起收》日系手绘治愈绘本风正式主界面组件。
 * 视觉核心原则：
 * 1. 让原画自己说话：物品直接以透明手绘 PNG 落在地毯上，配柔和椭圆投影，绝不用方框/黑块破坏画风；
 * 2. 被压住的物品用 Sprite.color 柔和变暗+微缩，自然拉出层次感；
 * 3. 首页完整透出阳光客厅原画，4只猫直接趴在客厅地毯上任你撸，标题采用绘本白边贴纸字，无笨重框体；
 * 4. 全部卡片与弹窗采用轻盈奶白纸面 + 柔扩散暖阴影 + 极细 1.5px 饼干边线 + 蜂蜜暖橘主按钮。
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
  private isEndlessMode = false;
  private isSpeedRushMode = false;
  private isNightmareMode = false;
  private selectNightmare = false;
  private partnerEnergy = 0;
  private catFreezeTimer = 0;
  private freezeTimerLabel: Label | null = null;
  private partnerBtnNode: Node | null = null;
  private speedTimeLeft = 0;
  private speedElapsed = 0;
  private speedTimerLabel: Label | null = null;
  private endlessRound = 1;
  private lastWinFish = 0;
  private dailyDateKey = '';
  private selectPage = 0;
  private galleryTab: 'cats' | 'achievements' | 'decor' = 'cats';
  private achievePage = 0;
  private catPoseIndex: { [id: string]: number } = { cow: 0, tux: 0, grey: 0, silver: 0 };
  private state: GameState | null = null;
  private hintsLeft = MAX_HINTS_PER_LEVEL;
  private lastWarnedSlots = -1;
  private binNapTimers: number[] = [0, 0, 0];
  private binLockLabels: (Label | null)[] = [null, null, null];
  private hintMove: Move | null = null;
  private hintBeaconTimer = 0;
  private hintBeaconNode: Node | null = null;
  private hintBeaconG: Graphics | null = null;

  private bgLayer: Node | null = null;
  private bgKind: '' | 'home' | 'select' | 'play' = '';
  private content: Node | null = null;
  private boardLayer: Node | null = null;
  private boardCache: Map<number, BoardItemCache> = new Map();
  private fxLayer: Node | null = null;
  private hintLayer: Node | null = null;
  private overlayLayer: Node | null = null;

  private hint = '';
  private hintTimer = 0;

  private uiClock = 0;
  private homeCtaBtn: Node | null = null;
  private homeCatNodes: {
    id: string;
    node: Node;
    artNode: Node | null;
    baseY: number;
    sz: number;
    phase: number;
    popT: number;
  }[] = [];

  private companionCatNode: Node | null = null;
  private companionCatId = 'cow';
  private companionPopT = 0;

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

  private fightPhase: 'none' | 'warn' | 'fight' | 'return' = 'none';
  private fightT = 0;
  private catfightFlying: number[] = [];
  private catfightFlyTimer = 0;

  private streak = 0;
  private lastBinEntries: number[] = [];
  private binPopAnims: { binIndex: number; t: number; dur: number }[] = [];

  private lastProfileAt = 0;
  private tmpVec = new Vec3();

  private shakeOffset = { x: 0, y: 0 };
  private shakeT = 0;
  private shakeDur = 0;
  private shakeAmp = 0;
  private lastInputLocked = false;

  private starSeen: { [levelId: string]: number } | null = null;
  private starPops: { node: Node; t: number; dur: number }[] = [];

  private adLoading = false;
  private showSettings = false;
  private showPrivacy = false;
  private diaryCatId = '';
  private confirmReset = false;
  private appHidden = false;

  private itemFrames: { [type: string]: SpriteFrame } = {};
  private binFrames: { [category: string]: SpriteFrame } = {};
  private catFrames: { [name: string]: SpriteFrame } = {};
  private bgFrame: SpriteFrame | null = null;

  private fxs: {
    kind: 'fly' | 'pop' | 'wiggle';
    node: Node;
    from: { x: number; y: number };
    to: { x: number; y: number };
    t: number;
    dur: number;
    binIndex: number;
    binCompleted: boolean;
    spinDir: number;
  }[] = [];
  private ripples: { node: Node; g: Graphics; t: number; dur: number; maxR: number; color: [number, number, number] }[] = [];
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

  // ===================== 屏幕安全区 =====================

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
    return Math.max(-632, -vis.h / 2 + bottomInset + 36);
  }

  private isGamePaused(): boolean {
    if (this.screen !== 'play') return true;
    if (this.showSettings || this.showPrivacy || this.adLoading || this.appHidden) return true;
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
    this.overlayLayer = this.makeNode('overlayLayer', this.node);
    this.hintLayer = this.makeNode('hintLayer', this.node);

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
    const top = [this.fxLayer, this.overlayLayer, this.hintLayer];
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
    this.showPrivacy = false;
    this.diaryCatId = '';
    this.confirmReset = false;
    this.clearHint();
    this.clearHintBeacon();
    this.clearFx();
    this.clearBoardCache();
    this.catfightFlying = [];
    this.catfightFlyTimer = 0;
    this.hideTargetRing();
    if (this.companionCatNode && isValid(this.companionCatNode, true)) {
      this.companionCatNode.removeFromParent();
      this.companionCatNode.destroy();
    }
    this.companionCatNode = null;
    this.partnerBtnNode = null;
    this.freezeTimerLabel = null;
    this.catFreezeTimer = 0;
    this.lastWarnedSlots = -1;
    this.binNapTimers = [0, 0, 0];
    this.binLockLabels = [null, null, null];
    for (const v of this.catViews) if (v.node.active) v.node.active = false;
  }

  private showHome() {
    this.screen = 'home';
    this.leavePlayCleanup();
    this.ensureBackground('home');
    this.renderOverlay();
    this.refresh();
  }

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

  private showGallery() {
    this.screen = 'gallery';
    this.leavePlayCleanup();
    this.ensureBackground('select');
    this.renderOverlay();
    this.refresh();
  }

  private getAchievementStats(): AchievementStats {
    const s = SaveManager.get();
    return {
      unlockedLevel: s.unlockedLevel,
      totalStars: SaveManager.getTotalStars(),
      clearedCount: SaveManager.getClearedCount(),
      threeStarCount: SaveManager.getThreeStarCount(),
      catsShooed: s.catsShooed,
      catsPetted: s.catsPetted,
      dailyStreak: s.dailyStreak,
      maxCombo: s.maxCombo,
      endlessBestRound: s.endlessBestRound,
      catBond: s.catBond,
      unlockedDecors: s.unlockedDecors,
    };
  }

  private startDailyChallenge() {
    const key = todayDateKey();
    const dailyLv = buildDailyLevel(key);
    this.isDailyMode = true;
    this.isEndlessMode = false;
    this.isSpeedRushMode = false;
    this.isNightmareMode = false;
    this.dailyDateKey = key;
    this.startLevelData(dailyLv);
  }

  private startEndlessChallenge(round = 1) {
    this.isDailyMode = false;
    this.isEndlessMode = true;
    this.isSpeedRushMode = false;
    this.isNightmareMode = false;
    this.endlessRound = Math.max(1, Math.floor(round));
    this.dailyDateKey = '';
    this.startLevelData(buildEndlessLevel(this.endlessRound));
  }

  private startSpeedRush() {
    this.isDailyMode = false;
    this.isEndlessMode = false;
    this.isSpeedRushMode = true;
    this.isNightmareMode = false;
    this.dailyDateKey = '';
    this.startLevelData(buildSpeedRushLevel());
  }

  private startLevel(index: number, forceNightmare?: boolean) {
    if (index < 0 || index >= this.levels.length) return;
    this.isDailyMode = false;
    this.isEndlessMode = false;
    this.isSpeedRushMode = false;
    this.isNightmareMode = forceNightmare !== undefined ? forceNightmare : this.selectNightmare;
    this.dailyDateKey = '';
    this.levelIndex = index;
    const baseLv = this.levels[index];
    this.startLevelData(this.isNightmareMode ? buildNightmareLevel(baseLv) : baseLv);
  }

  private startLevelData(level: LevelData) {
    this.screen = 'play';
    const state = new GameState(level);
    this.state = state;
    this.streak = 0;
    this.partnerEnergy = 0;
    this.catFreezeTimer = 0;
    this.freezeTimerLabel = null;
    this.partnerBtnNode = null;
    this.lastWinFish = 0;
    this.speedTimeLeft = level.timeLimitSeconds || 0;
    this.speedElapsed = 0;
    this.speedTimerLabel = null;
    this.hintsLeft = MAX_HINTS_PER_LEVEL;
    this.lastWarnedSlots = -1;
    this.binNapTimers = state.bins.positions.map((_, p) => (state.bins.lockCount(p) > 0 ? NAP_WAKE_SECONDS : 0));
    this.binLockLabels = [null, null, null];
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
    this.showPrivacy = false;
    this.confirmReset = false;
    if (this.companionCatNode && isValid(this.companionCatNode, true)) {
      this.companionCatNode.removeFromParent();
      this.companionCatNode.destroy();
    }
    this.companionCatNode = null;
    this.companionCatId = this.isDailyMode || this.isEndlessMode ? 'cow' : storyOfLevel(level.id).leadCat;
    this.companionPopT = 0;
    this.clearFx();
    this.hideTargetRing();
    this.ensureBackground('play');
    this.buildCatViews();
    if (!this.cat) this.ensureCompanionCat();
    this.renderOverlay();
    this.refresh();

    if (this.isDailyMode) {
      this.flashHint('今日客厅挑战：通关可累计每日打卡连胜并赢 40 小鱼干！', 3.4);
    } else if (this.isSpeedRushMode) {
      this.flashHint('极速 60 秒大扫除：每装满 1 只箱子奖励 +5 秒，善用磁吸双收！', 3.6);
    } else if (this.isEndlessMode) {
      this.flashHint('无尽客厅第 ' + this.endlessRound + ' 轮：难度递增，看看你能连闯几关！', 3.4);
    } else if (this.isNightmareMode) {
      this.flashHint('噩梦模式：4只小猫专属技能全开 + 额外陷阱！善用左下角出战猫大招，通关双倍小鱼干！', 4.2);
    } else {
      const st = storyOfLevel(state.level.id);
      const tip = LEVEL_TIPS[state.level.id] || st.intro;
      this.flashHint(tip, 3.8);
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

    if (this.screen === 'home') {
      if (this.homeCtaBtn && isValid(this.homeCtaBtn, true)) {
        const s = 1 + 0.022 * Math.sin(this.uiClock * 3.0);
        this.homeCtaBtn.setScale(this.tmpVec.set(s, s, 1));
      }
      for (const c of this.homeCatNodes) {
        if (!isValid(c.node, true)) continue;
        // 坐姿猫保持脚掌贴地毯，仅胸腹柔和呼吸 + 微微歪头，绝不“飘在水上”
        const breathe = Math.sin(this.uiClock * 2.4 + c.phase);
        let sx = 1 + 0.026 * breathe;
        let sy = 1 - 0.026 * breathe;
        let dy = -(1 - sy) * c.sz * 0.28;
        let angle = Math.sin(this.uiClock * 1.15 + c.phase) * 1.6;
        if (c.popT > 0) {
          c.popT = Math.max(0, c.popT - dt);
          const u = 1 - c.popT / 0.46;
          // 压低蓄力 -> 欢快跃起 -> 柔弹落地
          const leap = Math.sin(Math.PI * smoothStep(u));
          const wobble = Math.sin(u * Math.PI * 2.5) * (1 - u);
          sx = 1 + 0.18 * wobble - 0.08 * leap;
          sy = 1 - 0.14 * wobble + 0.15 * leap;
          dy += leap * 20;
          angle = wobble * 7;
          if (c.popT <= 0 && c.artNode && isValid(c.artNode, true)) {
            const sp = c.artNode.getComponent(Sprite);
            const idleF = this.catFrames[c.id + '_idle'] || this.catFrames['idle'];
            if (sp && idleF) sp.spriteFrame = idleF;
          }
        }
        const p = c.node.position;
        c.node.setPosition(this.tmpVec.set(p.x, c.baseY + dy, 0));
        c.node.setScale(this.tmpVec.set(sx, sy, 1));
        c.node.angle = angle;
      }
    }

    if (this.screen === 'play' && this.partnerBtnNode && isValid(this.partnerBtnNode, true)) {
      const partnerId = SaveManager.get().activePartnerCat || 'cow';
      const cost = partnerSkillCost(SaveManager.getCatBond(partnerId));
      if (this.partnerEnergy >= cost) {
        const s = 1 + 0.045 * Math.sin(this.uiClock * 5.0);
        this.partnerBtnNode.setScale(this.tmpVec.set(s, s, 1));
      }
    }

    if (this.screen === 'play' && this.companionCatNode && isValid(this.companionCatNode, true)) {
      const playing = !!(this.state && this.state.status === 'playing');
      if (this.companionCatNode.active !== playing) this.companionCatNode.active = playing;
      if (playing) {
        const baseY = -308;
        if (this.companionPopT > 0) {
          this.companionPopT = Math.max(0, this.companionPopT - dt);
          const u = 1 - this.companionPopT / 0.44;
          const leap = Math.sin(Math.PI * smoothStep(u));
          const wobble = Math.sin(u * Math.PI * 2.2) * (1 - u);
          const sx = 1 + 0.16 * wobble - 0.06 * leap;
          const sy = 1 - 0.12 * wobble + 0.14 * leap;
          this.companionCatNode.setPosition(this.tmpVec.set(282, baseY + leap * 16, 0));
          this.companionCatNode.setScale(this.tmpVec.set(sx, sy, 1));
          this.companionCatNode.angle = wobble * 6;
        } else {
          const b = Math.sin(this.uiClock * 2.4);
          const sy = 1 - 0.028 * b;
          this.companionCatNode.setPosition(this.tmpVec.set(282, baseY - (1 - sy) * 24, 0));
          this.companionCatNode.setScale(this.tmpVec.set(1 + 0.028 * b, sy, 1));
          this.companionCatNode.angle = Math.sin(this.uiClock * 1.2) * 1.5;
        }
      }
    }

    this.updateFxs(dt);
    this.updateRipples(dt);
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

    // 懒猫占箱自然睡醒倒计时：既可往其它箱收件立刻吵醒，也会随倒计时自然翻身醒来
    if (!this.isGamePaused() && this.state && this.state.status === 'playing') {
      const q = this.state.bins;
      let wokeAny = false;
      for (let p = 0; p < q.visible; p++) {
        const lockLeft = q.lockCount(p);
        if (lockLeft > 0) {
          if (!this.binNapTimers[p] || this.binNapTimers[p] <= 0) {
            this.binNapTimers[p] = NAP_WAKE_SECONDS;
          }
          const prevSec = Math.ceil(this.binNapTimers[p]);
          this.binNapTimers[p] = Math.max(0, this.binNapTimers[p] - dt);
          const curSec = Math.ceil(this.binNapTimers[p]);
          const lbl = this.binLockLabels[p];
          if (curSec !== prevSec && lbl && isValid(lbl.node, true)) {
            lbl.string = '收别类' + lockLeft + '件 · ' + curSec + 's';
          }
          if (this.binNapTimers[p] <= 0) {
            const wakeRes = this.state.wakeLockedBinStep(p);
            const bPos = this.binScreenPos(p);
            this.binPopAnims.push({ binIndex: p, t: 0, dur: 0.3 });
            this.spawnRipple(bPos.x, bPos.y, 78, wakeRes.woke ? COLOR.sage : COLOR.honey);
            this.burstParticles(bPos, wakeRes.woke ? 8 : 5);
            this.spawnFloatText(
              bPos.x,
              bPos.y + 44,
              wakeRes.woke ? '懒猫睡醒离开啦!' : '懒猫翻身! 剩' + wakeRes.remainingLock + '件',
              wakeRes.woke ? COLOR.sage : COLOR.honey,
            );
            AudioManager.play('pet');
            this.binNapTimers[p] = wakeRes.remainingLock > 0 ? NAP_WAKE_SECONDS : 0;
            wokeAny = true;
          }
        } else {
          this.binNapTimers[p] = 0;
        }
      }
      if (wokeAny) this.refresh();
    }

    // 极速 60 秒倒计时推进
    if (this.isSpeedRushMode && !this.isGamePaused() && this.state && this.state.status === 'playing' && this.speedTimeLeft > 0) {
      this.speedTimeLeft = Math.max(0, this.speedTimeLeft - dt);
      this.speedElapsed += dt;
      if (this.speedTimerLabel && isValid(this.speedTimerLabel.node, true)) {
        this.speedTimerLabel.string = '倒计时 ' + Math.ceil(this.speedTimeLeft) + 's';
      }
      if (this.speedTimeLeft <= 0) {
        this.state.status = 'lost';
        AudioManager.play('fail');
        this.flashHint('时间到啦！再快一点就能收完~');
        this.refresh();
        return;
      }
    }

    if (!this.cat || this.isGamePaused()) {
      if (this.state && this.state.status !== 'playing') {
        for (const v of this.catViews) if (v.node.active) v.node.active = false;
        this.hideTargetRing();
      }
      return;
    }

    if (this.catFreezeTimer > 0) {
      this.catFreezeTimer = Math.max(0, this.catFreezeTimer - dt);
      if (this.freezeTimerLabel && isValid(this.freezeTimerLabel.node, true)) {
        this.freezeTimerLabel.string = '威压 ' + Math.ceil(this.catFreezeTimer) + 's';
      }
      this.drawCat(dt);
      if (this.catFreezeTimer <= 0) {
        this.flashHint('猫王威压结束，调皮小猫又开始活动啦！', 2.4);
        this.refresh();
      }
      return;
    }

    this.cat.update(dt);
    this.handleCatEvents();
    this.drawCat(dt);
  }

  // ===================== 提示条 & 智能提示光环 =====================

  private flashHint(text: string, seconds = 2.0) {
    const unchanged = this.hint === text && !!(this.hintLayer && this.hintLayer.children.length > 0);
    this.hint = text;
    this.hintTimer = seconds;
    if (!unchanged) this.renderHint();
  }

  private clearHint() {
    if (!this.hint && (!this.hintLayer || this.hintLayer.children.length === 0)) return;
    this.hint = '';
    this.hintTimer = 0;
    this.renderHint();
  }

  private renderHint() {
    if (!this.hintLayer) return;
    this.clearChildren(this.hintLayer);
    if (!this.hint) return;
    const hintY = this.safeBottomHintY();
    const isLong = this.hint.length > 28;
    const boxW = 636;
    const boxH = isLong ? 64 : 44;
    const n = this.makeNode('hintBox', this.hintLayer, 0, hintY + (isLong ? 8 : 0), boxW, boxH);
    const g = n.addComponent(Graphics);
    g.fillColor = new Color(91, 58, 41, 228);
    g.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, boxH / 2);
    g.fill();
    this.makeLabel(n, this.hint, 0, 0, isLong ? 17 : 19, COLOR.cream, boxW - 44, isLong ? 24 : 25, isLong);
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
    let r = 52;
    if (this.hintMove.type === 'item') {
      const spec = this.state.items[this.hintMove.index];
      if (!spec || this.state.itemStatus[this.hintMove.index] !== 'board') {
        this.clearHintBeacon();
        return;
      }
      pos = roomToDesign(spec.x, spec.y);
      r = (itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE) / 2 + 6;
    } else {
      pos = this.slotScreenPos(this.hintMove.index);
      r = this.slotLayout().size / 2 + 6;
    }
    const pulse = Math.sin(this.hintBeaconTimer * 10) * 5;
    this.hintBeaconNode.active = true;
    this.hintBeaconNode.setPosition(this.tmpVec.set(pos.x, pos.y, 0));
    const g = this.hintBeaconG;
    g.clear();
    g.strokeColor = HINT_BEACON_COLOR;
    g.lineWidth = 5;
    g.circle(0, 0, r + pulse);
    g.stroke();
    g.strokeColor = new Color(255, 240, 175, 160);
    g.lineWidth = 3;
    g.circle(0, 0, r + 9 + pulse);
    g.stroke();
  }

  // ===================== 三大策略工具 =====================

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
    this.spawnRipple(-196, ASSIST_Y, 54, [78, 146, 204]);
    this.spawnFloatText(-196, ASSIST_Y + 34, '已撤回! 剩' + state.undosLeft + '次', [54, 108, 156]);
    this.refresh();
    this.checkSlotSpaceWarning();
    const spec = state.items[restoredIdx];
    if (spec && state.itemStatus[restoredIdx] === 'board') {
      const p = this.itemScreenPos(spec);
      this.popItem(p, spec.type, itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE);
      this.spawnFloatText(p.x, p.y + 42, '已撤回', [54, 108, 156]);
    }
    this.flashHint('已撤回上一步，物品已放回原位（剩余 ' + state.undosLeft + ' 次）');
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
    this.spawnRipple(0, ASSIST_Y, 54, [236, 158, 42]);
    this.spawnFloatText(0, ASSIST_Y + 34, '金圈指路! 剩' + this.hintsLeft + '次', [172, 102, 22]);
    if (move.type === 'slot') {
      const idx = state.slots.slots[move.index];
      const name = idx >= 0 ? ITEM_NAME[state.items[idx].type] || '暂存物品' : '暂存物品';
      this.flashHint('提示：把暂存槽里的「' + name + '」收进箱子！（剩 ' + this.hintsLeft + ' 次）', 2.8);
    } else {
      const spec = state.items[move.index];
      const name = ITEM_NAME[spec.type] || '这件物品';
      const toBin = state.bins.canAccept(spec.category);
      this.flashHint('提示：先点金圈里的「' + name + '」' + (toBin ? '直接入箱！' : '腾出下层空间！') + '（剩 ' + this.hintsLeft + ' 次）', 2.8);
    }
    this.refresh();
  }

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
    this.spawnRipple(196, ASSIST_Y, 58, COLOR.sage);
    this.spawnFloatText(196, ASSIST_Y + 34, '安全洗牌! 剩' + state.shufflesLeft + '次', [56, 128, 68]);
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
    this.spawnFloatText(0, 20, '整理洗牌！', COLOR.sage);
    this.flashHint('已重新整理地毯，把需要的物品翻到上层啦！（剩 ' + state.shufflesLeft + ' 次）');
    this.refresh();
  }

  // ===================== 物品与暂存槽点击 =====================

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
      vibrateLight(SaveManager.get().hapticOn, 'light');
      if (r.reason === 'blocked' && this.state.isMysteryHidden(i)) {
        // 问号盲盒零成本摇盒探测：透出局部类别线索并在纸箱上盖类别角标，不再纯靠盲猜！
        this.state.peekMysteryItem(i);
        const catSt = styleOf(spec.category);
        const shortChar = catSt.name.slice(0, 1);
        AudioManager.play('pick');
        this.spawnRipple(from.x, from.y, 58, catSt.color);
        this.wiggleItem(from, spec.type, size);
        this.spawnFloatText(from.x, from.y + 42, '像【' + shortChar + '类】!', catSt.color);
        this.flashHint('摇了摇盲盒…感觉是【' + catSt.name + '】物品！移开红圈物品即可拆箱', 3.4);
        const blockers = this.state.blockers[i] || [];
        for (const bi of blockers) {
          if (this.state.itemStatus[bi] === 'board') {
            const bp = this.itemScreenPos(this.state.items[bi]);
            this.spawnRipple(bp.x, bp.y, 58, COLOR.coral);
          }
        }
        this.refresh();
      } else {
        AudioManager.play('tap');
        this.spawnRipple(from.x, from.y, 44, COLOR.coral);
        if (r.reason === 'blocked') {
          this.flashHint('被压住了，先收走闪红圈的上方物品');
          this.wiggleItem(from, spec.type, size);
          // 高亮真正压住它的上方物品，一眼看清该先拿谁
          const blockers = this.state.blockers[i] || [];
          for (const bi of blockers) {
            if (this.state.itemStatus[bi] === 'board') {
              const bp = this.itemScreenPos(this.state.items[bi]);
              this.spawnRipple(bp.x, bp.y, 58, COLOR.coral);
            }
          }
        } else if (r.reason === 'tangled') {
          const left = this.state.tangleOf(i);
          this.flashHint('被毛线缠住啦！往箱子里再收 ' + left + ' 件物品就能解开~');
          this.wiggleItem(from, spec.type, size);
        } else if (r.reason === 'slot-full') {
          const name = ITEM_NAME[spec.type] || '这件';
          this.flashHint('「' + name + '」没对应箱子，且暂存槽已满');
          this.wiggleItem(from, spec.type, size);
        }
      }
      if (this.cat) this.cat.nudge('curious');
      return;
    }

    if (r.kind === 'unbox') {
      this.clearHintBeacon();
      AudioManager.play('pick');
      vibrateLight(SaveManager.get().hapticOn, 'light');
      this.spawnRipple(from.x, from.y, 64, COLOR.coral);
      this.burstParticles(from, 6);
      this.spawnFloatText(from.x, from.y + 40, '拍飞纸箱!', COLOR.coral);
      this.refresh();
      return;
    }

    this.clearHintBeacon();
    this.spawnRipple(from.x, from.y, 54, r.kind === 'bin' ? COLOR.honey : COLOR.wood);
    this.streak = r.kind === 'bin' ? this.streak + 1 : 0;
    if (r.kind === 'bin') this.chargePartnerEnergy(1);
    if (this.streak >= 3) SaveManager.recordMaxCombo(this.streak);
    if (r.kind === 'bin' && this.streak >= 4 && this.streak % 2 === 0) {
      SaveManager.addFish(2);
    }

    if (this.cat) this.cat.nudge('happy');
    else if (r.kind === 'bin' && (r.binCompleted || this.streak >= 3)) {
      this.companionPopT = 0.42;
      this.spawnFloatText(256, -248, pickCatLine(this.companionCatId, 'cheer', this.streak), COLOR.honey);
    }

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
    this.checkSlotSpaceWarning();

    if (r.target !== undefined) {
      const to = r.kind === 'bin' ? this.binScreenPos(r.target) : this.slotScreenPos(r.target);
      this.flyItem(from, to, spec.type, size, r.kind === 'bin' ? r.target : -1, !!r.binCompleted);
      if (r.kind === 'bin') {
        this.handleBinExtras(r, to);
        this.handleFeverIfReady();
      }
      if (r.kind === 'bin' && this.streak >= 3) {
        const label = this.streak >= 6 ? '收纳之神 ×' + this.streak + '!' : '连收 ×' + this.streak + '!';
        this.spawnFloatText(to.x, to.y + 44, label, COLOR.honey);
      }
    }

    if (r.unlocked && r.unlocked.length > 0 && this.state.status === 'playing') {
      for (const uIdx of r.unlocked) {
        const us = this.state.items[uIdx];
        if (!us) continue;
        const up = this.itemScreenPos(us);
        this.popItem(up, us.type, itemW(us) * ROOM_SCALE * ITEM_DRAW_SCALE);
        this.burstParticles(up, 2);
      }
    }
    if (r.revealed && r.revealed.length > 0 && this.state.status === 'playing') {
      for (const rIdx of r.revealed) {
        const rs = this.state.items[rIdx];
        if (!rs) continue;
        const rp = this.itemScreenPos(rs);
        this.spawnRipple(rp.x, rp.y, 56, COLOR.honey);
        this.burstParticles(rp, 5);
        this.spawnFloatText(rp.x, rp.y + 38, '拆箱啦!', COLOR.honey);
      }
    }
    if (r.untangled && r.untangled.length > 0 && this.state.status === 'playing') {
      for (const tIdx of r.untangled) {
        const ts = this.state.items[tIdx];
        if (!ts) continue;
        const tp = this.itemScreenPos(ts);
        this.popItem(tp, ts.type, itemW(ts) * ROOM_SCALE * ITEM_DRAW_SCALE);
        this.spawnRipple(tp.x, tp.y, 60, COLOR.coral);
        this.burstParticles(tp, 6);
        this.spawnFloatText(tp.x, tp.y + 42, '毛线解开!', COLOR.coral);
      }
    }
    if (r.unlockedBins && r.unlockedBins.length > 0 && this.state.status === 'playing') {
      for (const bp of r.unlockedBins) {
        const bPos = this.binScreenPos(bp);
        this.binPopAnims.push({ binIndex: bp, t: 0, dur: 0.3 });
        this.spawnRipple(bPos.x, bPos.y, 82, COLOR.coral);
        this.burstParticles(bPos, 8);
        this.spawnFloatText(bPos.x, bPos.y + 42, '懒猫醒啦! 喵~', COLOR.coral);
        AudioManager.play('pet');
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
    this.spawnRipple(from.x, from.y, 52, COLOR.sage);
    this.streak += 1;
    this.chargePartnerEnergy(1);
    if (this.streak >= 3) SaveManager.recordMaxCombo(this.streak);
    if (this.streak >= 4 && this.streak % 2 === 0) SaveManager.addFish(2);
    if (this.cat) this.cat.nudge('happy');
    else if (r.binCompleted || this.streak >= 3) {
      this.companionPopT = 0.42;
      this.spawnFloatText(256, -248, pickCatLine(this.companionCatId, 'cheer', this.streak), COLOR.honey);
    }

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
    this.checkSlotSpaceWarning();

    if (r.target !== undefined) {
      const to = this.binScreenPos(r.target);
      this.flyItem(from, to, spec.type, slotSize, r.target, !!r.binCompleted);
      this.handleBinExtras(r, to);
      this.handleFeverIfReady();
      if (this.streak >= 3) {
        this.spawnFloatText(to.x, to.y + 44, '连收 ×' + this.streak + '!', COLOR.honey);
      }
    }
    if (r.untangled && r.untangled.length > 0 && this.state.status === 'playing') {
      for (const tIdx of r.untangled) {
        const ts = this.state.items[tIdx];
        if (!ts) continue;
        const tp = this.itemScreenPos(ts);
        this.popItem(tp, ts.type, itemW(ts) * ROOM_SCALE * ITEM_DRAW_SCALE);
        this.burstParticles(tp, 5);
        this.spawnFloatText(tp.x, tp.y + 42, '毛线解开!', COLOR.coral);
      }
    }
    if (r.unlockedBins && r.unlockedBins.length > 0 && this.state.status === 'playing') {
      for (const bp of r.unlockedBins) {
        const bPos = this.binScreenPos(bp);
        this.binPopAnims.push({ binIndex: bp, t: 0, dur: 0.3 });
        this.burstParticles(bPos, 8);
        this.spawnFloatText(bPos.x, bPos.y + 42, '懒猫醒啦! 喵~', COLOR.coral);
        AudioManager.play('pet');
      }
    }
  }

  /** 5 连收「猫神时刻」热力爆发 */
  private handleFeverIfReady() {
    if (!this.state || this.state.status !== 'playing') return;
    if (this.streak <= 0 || this.streak % 5 !== 0) return;
    const boost = this.state.triggerFeverBoost();
    SaveManager.addFish(5);
    AudioManager.play('combo');
    this.spawnRipple(0, 120, 180, COLOR.honey);
    this.burstParticles({ x: 0, y: 180 }, 12);
    this.spawnFloatText(0, 260, '猫神时刻! 全场解缠 +5鱼干', COLOR.honey);
    for (const ti of boost.untangled) {
      const ts = this.state.items[ti];
      if (ts) this.burstParticles(this.itemScreenPos(ts), 5);
    }
    for (const bp of boost.unlockedBins) {
      this.binPopAnims.push({ binIndex: bp, t: 0, dur: 0.3 });
      this.burstParticles(this.binScreenPos(bp), 6);
    }
  }

  private handleBinExtras(r: import('../logic/GameState').TapResult, to: { x: number; y: number }) {
    if (!this.state) return;
    if (r.binCompleted && this.isSpeedRushMode) {
      this.speedTimeLeft += 5;
      this.spawnFloatText(to.x, to.y + 52, '+5 秒!', COLOR.sage);
    }
    if (r.magnetPulled) {
      const mp = r.magnetPulled;
      this.chargePartnerEnergy(1);
      const pulledSpec = this.state.items[mp.itemIndex];
      if (pulledSpec) {
        const pullFrom = mp.from === 'slot' && mp.slotIndex !== undefined
          ? this.slotScreenPos(mp.slotIndex)
          : this.itemScreenPos(pulledSpec);
        this.flyItem(pullFrom, to, pulledSpec.type, itemW(pulledSpec) * ROOM_SCALE * ITEM_DRAW_SCALE, -1, false);
        this.spawnFloatText(to.x, to.y + 62, '磁力双收!', COLOR.sage);
      }
    }
    if (r.slotUnlocked) {
      this.spawnRipple(0, SLOT_Y, 120, COLOR.honey);
      this.burstParticles({ x: 0, y: SLOT_Y + 12 }, 10);
      this.spawnFloatText(0, SLOT_Y + 64, '猫爪缩回! 暂存槽 +1', COLOR.honey);
      AudioManager.play('win');
    }
  }

  /** 暂存槽提前空间预警：只剩最后 1 格时主动弹出黄色提醒，避免毫无预期地陷入死局 */
  private checkSlotSpaceWarning() {
    if (!this.state || this.state.status !== 'playing') return;
    const used = this.state.slots.used;
    const cap = this.state.slots.capacity;
    if (used < cap - 1) {
      this.lastWarnedSlots = -1;
      return;
    }
    if (used === cap - 1 && this.lastWarnedSlots !== used) {
      this.lastWarnedSlots = used;
      this.spawnRipple(0, SLOT_Y, 108, [236, 174, 42]);
      this.spawnFloatText(0, SLOT_Y + 64, '注意！仅剩最后 1 格!', [206, 128, 18]);
      this.flashHint('暂存槽只剩最后 1 格！优先直收进箱，或用下方撤回 / 整理', 3.4);
    }
  }

  private detectBinSwaps() {
    if (!this.state) return;
    const cur = this.state.bins.positions;
    for (let p = 0; p < cur.length; p++) {
      if (cur[p] !== this.lastBinEntries[p] && cur[p] >= 0) {
        this.binPopAnims.push({ binIndex: p, t: 0, dur: 0.26 });
        this.binNapTimers[p] = this.state.bins.lockCount(p) > 0 ? NAP_WAKE_SECONDS : 0;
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
    for (let i = 0; i < 4; i++) this.burstParticles({ x: -210 + i * 140, y: 270 }, 7);
  }

  private chargePartnerEnergy(amount: number) {
    const partnerId = SaveManager.get().activePartnerCat || 'cow';
    const cost = partnerSkillCost(SaveManager.getCatBond(partnerId));
    const wasReady = this.partnerEnergy >= cost;
    this.partnerEnergy = Math.min(cost, this.partnerEnergy + amount);
    if (!wasReady && this.partnerEnergy >= cost && this.state && this.state.status === 'playing') {
      const prof = getCatProfile(partnerId);
      this.spawnFloatText(-232, -238, prof.name + '大招就绪!', COLOR.honey);
      AudioManager.play('drop');
    }
  }

  private onCastPartnerSkill() {
    if (this.isGamePaused()) return;
    if (this.cat && this.cat.isInputLocked) return;
    const state = this.state;
    if (!state || state.status !== 'playing') return;
    const partnerId = SaveManager.get().activePartnerCat || 'cow';
    const prof = getCatProfile(partnerId);
    const cost = partnerSkillCost(SaveManager.getCatBond(partnerId));
    if (this.partnerEnergy < cost) {
      AudioManager.play('tap');
      const need = cost - this.partnerEnergy;
      this.flashHint('再往箱子收 ' + need + ' 件物品即可释放「' + prof.partnerSkill.name + '」（猫舍可换出战猫）', 2.8);
      return;
    }

    this.clearHintBeacon();
    const res = state.castPartnerSkill(partnerId);
    if (!res.ok) {
      AudioManager.play('tap');
      this.flashHint('当前没有匹配箱子的物品可吸取，大招能量已为你保留！', 2.6);
      return;
    }
    this.partnerEnergy = 0;
    AudioManager.play('win');
    vibrateLight(SaveManager.get().hapticOn, 'medium');
    this.spawnRipple(-252, -312, 130, COLOR.honey);
    this.burstParticles({ x: 0, y: 120 }, 12);
    this.spawnFloatText(0, 210, prof.name + '大招·' + res.skillName + '!', COLOR.honey);

    for (const ac of res.autoCollected) {
      const sp = state.items[ac.itemIndex];
      if (!sp) continue;
      const from = ac.from === 'slot' && ac.slotIndex !== undefined
        ? this.slotScreenPos(ac.slotIndex)
        : this.itemScreenPos(sp);
      const to = this.binScreenPos(ac.binPos);
      this.flyItem(from, to, sp.type, itemW(sp) * ROOM_SCALE * ITEM_DRAW_SCALE, ac.binPos, ac.binCompleted);
    }
    for (const idx of res.unboxed) {
      const sp = state.items[idx];
      if (sp) this.burstParticles(this.itemScreenPos(sp), 5);
    }
    for (const idx of res.revealed) {
      const sp = state.items[idx];
      if (sp) this.burstParticles(this.itemScreenPos(sp), 5);
    }
    for (const idx of res.untangled) {
      const sp = state.items[idx];
      if (sp) this.burstParticles(this.itemScreenPos(sp), 5);
    }
    for (const bp of res.unlockedBins) {
      this.binPopAnims.push({ binIndex: bp, t: 0, dur: 0.3 });
      this.burstParticles(this.binScreenPos(bp), 8);
    }
    if (res.extraUndo) {
      this.spawnFloatText(0, SLOT_Y + 72, '撤回次数 +1!', COLOR.sage);
    }
    if (res.freezeCatSeconds > 0) {
      this.catFreezeTimer = Math.max(this.catFreezeTimer, res.freezeCatSeconds);
      if (this.cat && (this.cat.state === 'WALK' || this.cat.state === 'PREPARE_MISCHIEF' || this.cat.state === 'CATFIGHT_WARN')) {
        this.cat.tap();
      }
      this.spawnFloatText(0, 140, '猫王威压! 全场镇压 ' + res.freezeCatSeconds + ' 秒', COLOR.coral);
    }

    if (res.status === 'won') {
      this.recordWin();
      this.celebrateWinShower();
    }
    this.flashHint(prof.name + '释放【' + res.skillName + '】：' + prof.partnerSkill.desc, 3.2);
    this.detectBinSwaps();
    this.refresh();
    this.checkSlotSpaceWarning();
  }

  private recordWin() {
    const state = this.state;
    if (!state) return;
    const stars = state.stars();
    const isFirstClear = !this.isDailyMode && !this.isEndlessMode && !this.isSpeedRushMode && SaveManager.getBestStars(state.level.id) === 0;
    const fishEarned = computeWinFishReward({
      stars,
      isFirstClear,
      isDaily: this.isDailyMode,
      isEndless: this.isEndlessMode,
      isSpeedRush: this.isSpeedRushMode,
      isNightmare: this.isNightmareMode,
      endlessRound: this.endlessRound,
    });
    this.lastWinFish = fishEarned;
    SaveManager.addFish(fishEarned);
    SaveManager.addCatBond(this.companionCatId, WIN_BOND_XP);

    if (this.isDailyMode) SaveManager.recordDailyWin(this.dailyDateKey || todayDateKey());
    else if (this.isSpeedRushMode) SaveManager.recordSpeedClear(this.speedElapsed);
    else if (this.isEndlessMode) SaveManager.recordEndlessRound(this.endlessRound);
    else {
      SaveManager.recordWin(state.level.id, stars, state.moveCount);
      if (this.isNightmareMode) SaveManager.recordNightmareClear(state.level.id);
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
      this.spawnFloatText(0, SLOT_Y + 70, '+1 暂存槽!', COLOR.sage);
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
      // 接地柔和椭圆投影：猫跳起时投影自然缩小，彻底告别“浮空贴纸感”
      const shadow = this.makeNode('shadow', node, 0, -CAT_DRAW_SIZE * 0.34, 66, 20);
      const sg = shadow.addComponent(Graphics);
      sg.fillColor = new Color(102, 66, 42, 62);
      sg.ellipse(0, 0, 30, 9);
      sg.fill();

      const alert = this.makeNode('alert', node);
      const body = this.makeNode('body', node);
      const face = this.makeNode('face', body);
      const alertG = alert.addComponent(Graphics);
      const bodyG = body.addComponent(Graphics);
      const faceG = face.addComponent(Graphics);

      const sprite = this.makeNode('catSprite', body, 0, 0, CAT_DRAW_SIZE, CAT_DRAW_SIZE);
      const spriteC = sprite.addComponent(Sprite);
      sprite.active = false;

      const bubble = this.makeNode('bubble', node, 0, 62, 168, 34);
      const bg = bubble.addComponent(Graphics);
      bg.fillColor = rgb(COLOR.cream, 248);
      bg.roundRect(-84, -17, 168, 34, 17);
      bg.fill();
      bg.strokeColor = rgb(COLOR.coral, 190);
      bg.lineWidth = 1.8;
      bg.roundRect(-84, -17, 168, 34, 17);
      bg.stroke();
      const bLblNode = this.makeLabel(bubble, '!', 0, 0, 16, COLOR.text, 152);
      const bubbleLabel = bLblNode.getComponent(Label)!;
      bubble.active = false;

      const touchNode = this.makeNode('catTouch', node, 0, 0, CAT_HIT, CAT_HIT);
      touchNode.active = false;
      touchNode.on(Node.EventType.TOUCH_END, this.onCatTouch, this);

      node.active = true;
      this.catViews.push({
        id, node, touchNode, shadow, alert, body, face, sprite, bubble, bubbleLabel,
        pos: { x: home.x, y: home.y },
        renderPos: { x: home.x, y: home.y },
        renderHop: 0,
        renderFacing: i % 2 === 0 ? 1 : -1,
        renderLean: 0,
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
        dirX: i % 2 === 0 ? 1 : -1,
        lastX: home.x,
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
      SaveManager.addFish(SHOO_FISH_REWARD);
      const active = this.catViews[clamp(Math.floor(cat.activeCat), 0, Math.max(0, this.catViews.length - 1))];
      if (active) {
        this.spawnRipple(active.pos.x, active.pos.y, 72, COLOR.coral);
        this.burstParticles({ x: active.pos.x, y: active.pos.y + 18 }, 6);
        this.spawnFloatText(active.pos.x, active.pos.y + 56, pickCatLine(active.id, 'shoo', SaveManager.get().catsShooed), COLOR.coral);
        this.spawnFloatText(active.pos.x, active.pos.y + 22, '+' + SHOO_FISH_REWARD + ' 小鱼干', COLOR.honey);
      }
      this.flashHint(r.catfight ? '成功拦住四猫大暴走！获得 +' + SHOO_FISH_REWARD + ' 小鱼干' : '成功赶走小猫！+' + SHOO_FISH_REWARD + ' 小鱼干，本关剩 ' + cat.quotaLeft + ' 次');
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
        const catId = cat.cats[clamp(Math.floor(cat.activeCat), 0, Math.max(0, cat.cats.length - 1))] || 'cow';
        const prof = getCatProfile(catId);
        const sk = this.state
          ? this.state.applyEnemyCatSkill(catId, (t) => solveState(t, 1200).verdict === 'solvable')
          : null;
        if (sk && (sk.affectedItems.length > 0 || sk.lockedBinPos >= 0)) {
          this.startShake(5, 0.28);
          this.spawnFloatText(0, 120, prof.name + '发动「' + sk.skillName + '」!', COLOR.coral);
          for (const idx of sk.affectedItems) {
            const sp = this.state!.items[idx];
            if (sp) {
              const p = this.itemScreenPos(sp);
              this.spawnRipple(p.x, p.y, 64, COLOR.coral);
              this.burstParticles(p, 5);
            }
          }
          if (sk.lockedBinPos >= 0) {
            this.binNapTimers[sk.lockedBinPos] = NAP_WAKE_SECONDS;
            const bp = this.binScreenPos(sk.lockedBinPos);
            this.spawnRipple(bp.x, bp.y, 84, COLOR.coral);
            this.burstParticles(bp, 8);
          }
          this.flashHint(prof.name + '发动【' + sk.skillName + '】：' + prof.enemySkill.desc, 3.4);
        } else {
          this.flashHint('哎呀！' + prof.name + '把一件物品扒拉走了');
        }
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
    const r = (itemW(spec) * ROOM_SCALE * ITEM_DRAW_SCALE) / 2 + 4 + Math.sin(this.catClock * 12) * 3;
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
          const p = smoothStep(cat.progress);
          px = v.from.x + (target.x - v.from.x) * p;
          py = v.from.y + (target.y - v.from.y) * p;
        } else if (cat.state === 'RUN_AWAY') {
          const p = smoothStep(cat.progress);
          px = v.from.x + (v.home.x - v.from.x) * p;
          py = v.from.y + (v.home.y - v.from.y) * p;
        } else if (cat.state !== 'IDLE') {
          px = target.x;
          py = target.y;
        }
      }

      // 帧率无关指数阻尼插值：彻底消除所有状态切换瞬移、回弹硬切与抖动
      const posEase = 1 - Math.exp(-16 * dt);
      v.renderPos.x += (px - v.renderPos.x) * posEase;
      v.renderPos.y += (py - v.renderPos.y) * posEase;

      const dxMove = v.renderPos.x - v.lastX;
      if (Math.abs(dxMove) > 0.2) v.dirX = dxMove >= 0 ? 1 : -1;
      v.lastX = v.renderPos.x;

      v.pos.x = v.renderPos.x;
      v.pos.y = v.renderPos.y;
      const isMoving =
        this.fightPhase === 'warn' ||
        this.fightPhase === 'return' ||
        (isActive && (cat.state === 'WALK' || cat.state === 'RUN_AWAY'));
      const speedPx = Math.abs(dxMove) / Math.max(0.008, dt);
      const hopPhase = Math.sin(this.catClock * 11.5 + v.bob);
      const targetHop = isMoving ? Math.abs(hopPhase) * 11 : 0;
      const hopEase = 1 - Math.exp(-20 * dt);
      v.renderHop += (targetHop - v.renderHop) * hopEase;

      const targetLean = isMoving ? clamp(-dxMove * 2.2, -10, 10) + Math.sin(this.catClock * 11.5 + v.bob) * 4 : 0;
      v.renderLean += (targetLean - v.renderLean) * (1 - Math.exp(-14 * dt));

      const preparing = isActive && cat.state === 'PREPARE_MISCHIEF';
      const alertOn = preparing || this.fightPhase === 'warn';
      const pose = this.fightPhase === 'fight'
        ? 'mischief'
        : this.fightPhase === 'return'
          ? 'runaway'
          : isActive ? this.poseOf(cat.state) : 'idle';

      const targetFacing = (pose === 'walk' || pose === 'mischief' || pose === 'runaway') ? v.dirX : 1;
      v.renderFacing += (targetFacing - v.renderFacing) * (1 - Math.exp(-18 * dt));
      if (Math.abs(v.renderFacing) < 0.08) v.renderFacing = targetFacing >= 0 ? 0.08 : -0.08;

      // 节点落在地面坐标，身体抬升 renderHop，接地影随跳起高度平滑缩小
      v.node.setPosition(this.tmpVec.set(v.renderPos.x + this.shakeOffset.x, v.renderPos.y + this.shakeOffset.y, 0));
      v.body.setPosition(this.tmpVec.set(0, v.renderHop, 0));
      const shadowScale = clamp(1 - v.renderHop * 0.026, 0.65, 1.05);
      v.shadow.setScale(this.tmpVec.set(shadowScale, shadowScale, 1));

      const applyNudgeHere = cat.state === 'IDLE' && this.fightPhase === 'none' && i === this.nudgeCatIdx;
      let bubbleText = '';
      if (this.fightPhase === 'warn') bubbleText = '要打架啦!!';
      else if (this.fightPhase === 'fight') bubbleText = '喵呜!! 暴走!';
      else if (isActive && cat.state === 'PREPARE_MISCHIEF') bubbleText = pickCatLine(v.id, 'mischief', i);
      else if (isActive && cat.state === 'WALK') bubbleText = '盯上啦~';
      else if (applyNudgeHere && this.nudgeKind === 'curious') bubbleText = '嗯？';
      else if (applyNudgeHere && this.nudgeKind === 'happy') bubbleText = '好整齐喵~';

      const countdownRatio = preparing ? clamp(1 - cat.progress, 0, 1) : -1;
      const hopStretch = isMoving ? (v.renderHop / 11) * 0.09 - 0.03 : 0;
      const moveScaleX = 1 - hopStretch * 0.7;
      const moveScaleY = 1 + hopStretch;
      this.paintCatAt(
        v,
        pose,
        alertOn,
        preparing,
        (applyNudgeHere ? nudgeAngle : 0) + v.renderLean,
        applyNudgeHere ? nudgeScale : 1,
        bubbleText,
        countdownRatio,
        moveScaleX,
        moveScaleY,
        speedPx > 12,
      );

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
    moveScaleX = 1,
    moveScaleY = 1,
    _fastMoving = false,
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
    if (Math.abs(v.drawnAngle - angle) > 0.05) {
      v.drawnAngle = angle;
      v.body.angle = angle;
    }
    if (Math.abs(v.drawnBodyScale - nudgeScale) > 0.002) {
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
      const radIn = CAT_DRAW_SIZE / 2 + 14 + pulse;
      ga.lineWidth = 7;
      ga.strokeColor = ALERT_COLOR_OUT;
      ga.circle(jitter * 0.5, v.renderHop, radIn);
      ga.stroke();

      if (countdownRatio >= 0) {
        const segs = Math.max(4, Math.round(28 * countdownRatio));
        const startA = Math.PI / 2;
        const endA = startA + Math.PI * 2 * countdownRatio;
        ga.lineWidth = 8;
        ga.strokeColor = ALERT_COLOR_IN;
        for (let s = 0; s <= segs; s++) {
          const a = startA + ((endA - startA) * s) / segs;
          const x = jitter * 0.5 + Math.cos(a) * radIn;
          const y = v.renderHop + Math.sin(a) * radIn;
          if (s === 0) ga.moveTo(x, y);
          else ga.lineTo(x, y);
        }
        ga.stroke();
      } else {
        ga.lineWidth = 8;
        ga.strokeColor = ALERT_COLOR_IN;
        ga.circle(jitter * 0.5, v.renderHop, radIn);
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
        const breathe = Math.sin(this.catClock * 2.6 + v.bob) * 0.026;
        const k = alertOn ? 1.12 : 1;
        const sx = k * (1 + breathe) * moveScaleX * v.renderFacing;
        const sy = k * (1 - breathe) * moveScaleY;
        v.sprite.setScale(this.tmpVec.set(sx, sy, 1));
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
  }

  // ===================== 飞行特效（透明原画直飞，不套白方框） =====================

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
    const totalW = L.totalBoxes * L.size + (L.totalBoxes - 1) * L.gap;
    return { x: -totalW / 2 + L.size / 2 + s * (L.size + L.gap), y: SLOT_Y };
  }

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
      g.fillColor = rgb(COLOR.beige, 235);
      g.circle(0, 0, size * 0.44);
      g.fill();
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
    const spinDir = to.x >= from.x ? -1 : 1;
    this.fxs.push({ kind: 'fly', node: n, from, to, t: 0, dur: FX_FLY_DUR, binIndex, binCompleted, spinDir });
  }

  private popItem(at: { x: number; y: number }, type: string, size: number) {
    const n = this.makeFxItemNode(type, size, at.x, at.y);
    if (!n) return;
    this.fxs.push({ kind: 'pop', node: n, from: at, to: at, t: 0, dur: FX_POP_DUR, binIndex: -1, binCompleted: false, spinDir: 1 });
  }

  private wiggleItem(at: { x: number; y: number }, type: string, size: number) {
    const n = this.makeFxItemNode(type, size, at.x, at.y);
    if (!n) return;
    this.fxs.push({ kind: 'wiggle', node: n, from: at, to: at, t: 0, dur: 0.22, binIndex: -1, binCompleted: false, spinDir: 1 });
  }

  private spawnRipple(x: number, y: number, maxR = 54, color: [number, number, number] = COLOR.honey) {
    if (!this.fxLayer) return;
    const n = this.makeNode('ripple', this.fxLayer, x, y, maxR * 2, maxR * 2);
    const g = n.addComponent(Graphics);
    this.ripples.push({ node: n, g, t: 0, dur: 0.34, maxR, color });
  }

  private updateRipples(dt: number) {
    for (let k = this.ripples.length - 1; k >= 0; k--) {
      const rp = this.ripples[k];
      if (!isValid(rp.node, true)) {
        this.ripples.splice(k, 1);
        continue;
      }
      rp.t += dt;
      const u = Math.min(1, rp.t / rp.dur);
      const r = 12 + (rp.maxR - 12) * (1 - (1 - u) * (1 - u));
      rp.g.clear();
      rp.g.strokeColor = rgb(rp.color, Math.round(180 * (1 - u)));
      rp.g.lineWidth = Math.max(1.5, 4 * (1 - u));
      rp.g.circle(0, 0, r);
      rp.g.stroke();
      if (u >= 1) {
        this.dropFxNode(rp.node);
        this.ripples.splice(k, 1);
      }
    }
  }

  private spawnFloatText(x: number, y: number, text: string, color: [number, number, number]) {
    if (!this.fxLayer) return;
    const n = this.makeNode('floatTxt', this.fxLayer, x, y, 260, 42);
    const op = n.addComponent(UIOpacity);
    op.opacity = 255;
    this.makeStickerLabel(n, text, 0, 0, 26, color, COLOR.cream, 3, 260);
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
      const sc = u < 0.2 ? 0.85 + 0.3 * (u / 0.2) : 1.15 - 0.15 * ((u - 0.2) / 0.8);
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

      if (f.kind === 'wiggle') {
        const dx = Math.sin(p * Math.PI * 5) * 9 * (1 - p);
        f.node.setPosition(this.tmpVec.set(f.from.x + dx, f.from.y, 0));
        if (p >= 1) {
          this.dropFxNode(f.node);
          this.fxs.splice(k, 1);
        }
        continue;
      }

      const e = p * p;
      const arc = Math.sin(Math.PI * p) * 44;
      f.node.setPosition(this.tmpVec.set(
        f.from.x + (f.to.x - f.from.x) * e,
        f.from.y + (f.to.y - f.from.y) * e + arc,
        0,
      ));
      f.node.angle = Math.sin(Math.PI * p) * 18 * f.spinDir;
      const s = grow * (1 - 0.64 * e);
      f.node.setScale(this.tmpVec.set(s, s, 1));
      if (p >= 1) {
        this.dropFxNode(f.node);
        this.fxs.splice(k, 1);
        if (f.binIndex >= 0) {
          this.shakeBin(f.binIndex);
          this.spawnRipple(f.to.x, f.to.y, f.binCompleted ? 92 : 58, f.binCompleted ? COLOR.honey : COLOR.sage);
          this.burstParticles(f.to, f.binCompleted ? 12 : 5);
          if (f.binCompleted) this.spawnFloatText(f.to.x, f.to.y + 22, '满箱啦!', COLOR.sage);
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
      const squash = Math.sin(p * Math.PI) * (1 - p * 0.4);
      s.node.setPosition(this.tmpVec.set(s.baseX + dx, s.baseY, 0));
      s.node.setScale(this.tmpVec.set(1 + 0.16 * squash, 1 - 0.14 * squash, 1));
      if (p >= 1) {
        s.node.setPosition(this.tmpVec.set(s.baseX, s.baseY, 0));
        s.node.setScale(this.tmpVec.set(1, 1, 1));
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
    const node = this.makeNode('star', this.fxLayer, 0, 0, 36, 36);
    const g = node.addComponent(Graphics);
    const r = 14;
    g.fillColor = rgb([248, 206, 92]);
    g.strokeColor = rgb(COLOR.cream, 220);
    g.lineWidth = 2;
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
      const x = at.x + (Math.random() - 0.5) * BIN_W * 0.45;
      const y = at.y + (Math.random() - 0.5) * 24;
      const sc = 0.55 + Math.random() * 0.4;
      n.setPosition(this.tmpVec.set(x, y, 0));
      n.setScale(this.tmpVec.set(sc, sc, 1));
      this.particles.push({
        node: n, op, x, y,
        vx: (Math.random() - 0.5) * 250,
        vy: 150 + Math.random() * 140,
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
    for (const rp of this.ripples) this.dropFxNode(rp.node);
    this.ripples.length = 0;
    for (const f of this.floatTexts) this.dropFxNode(f.node);
    this.floatTexts.length = 0;
    for (const s of this.shakes) {
      if (isValid(s.node, true)) {
        s.node.setPosition(this.tmpVec.set(s.baseX, s.baseY, 0));
        s.node.setScale(this.tmpVec.set(1, 1, 1));
      }
    }
    this.shakes.length = 0;
    for (const p of this.particles) this.releaseParticle(p.node);
    this.particles.length = 0;
  }

  // ===================== 常驻背景层（让阳光客厅完整透出！） =====================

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

    if (kind === 'home') {
      // 首页绝不糊满屏厚白布！仅顶部与底部加极轻柔的阳光奶白渐变带，中间客厅地毯原画 100% 通透！
      const mist = this.makeNode('homeMist', this.bgLayer);
      const gm = mist.addComponent(Graphics);
      gm.fillColor = rgb(COLOR.cream, 130);
      gm.rect(-bgW / 2, 340, bgW, bgH / 2 - 340);
      gm.fill();
      gm.fillColor = rgb(COLOR.cream, 70);
      gm.rect(-bgW / 2, 230, bgW, 110);
      gm.fill();
      gm.fillColor = rgb(COLOR.cream, 155);
      gm.rect(-bgW / 2, -bgH / 2, bgW, bgH / 2 - 240);
      gm.fill();
    } else if (kind === 'select') {
      const veil = this.makeNode('veil', this.bgLayer, 0, 0, bgW, bgH);
      const gv = veil.addComponent(Graphics);
      gv.fillColor = rgb(COLOR.cream, 200);
      gv.rect(-bgW / 2, -bgH / 2, bgW, bgH);
      gv.fill();
    } else {
      // 游玩页：去掉笨重的 688×304 顶栏大盒子！改为极轻柔的顶部奶白柔光云带 + 底部温润织布木托盘
      const topCloud = this.makeNode('topCloud', this.bgLayer);
      const g1 = topCloud.addComponent(Graphics);
      g1.fillColor = rgb(COLOR.cream, 175);
      g1.rect(-bgW / 2, 420, bgW, bgH / 2 - 420);
      g1.fill();
      g1.fillColor = rgb(COLOR.cream, 95);
      g1.rect(-bgW / 2, 336, bgW, 84);
      g1.fill();

      // 底部轻盈圆角奶米收纳托盘（柔阴影 + 1.5px 细边，底部与提示条留足 36px 呼吸间距）
      const tray = this.makeNode('slotTray', this.bgLayer, 0, -456, 656, 214);
      this.drawSoftCardGraphics(tray, 656, 214, 30, [255, 250, 240], 238, COLOR.wood, 110);
    }
  }

  // ===================== 顶层弹窗（合规启动页 + 设置面板 + 胜负结算） =====================

  private renderOverlay() {
    if (!this.overlayLayer) return;
    this.clearChildren(this.overlayLayer);

    if (this.screen === 'splash') {
      this.drawSplashCompliance(this.overlayLayer);
      return;
    }
    if (this.showPrivacy) {
      this.drawPrivacyModal(this.overlayLayer);
      return;
    }
    if (this.showSettings) {
      this.drawSettings(this.overlayLayer);
      return;
    }
    if (this.diaryCatId) {
      this.drawDiaryModal(this.overlayLayer, this.diaryCatId);
      return;
    }
    if (this.screen === 'play' && this.state && (this.state.status === 'won' || this.state.status === 'lost')) {
      this.drawResult(this.overlayLayer, this.state.status === 'won', this.state);
    }
  }

  private drawDiaryModal(root: Node, catId: string) {
    const prof = getCatProfile(catId);
    const save = SaveManager.get();
    const bond = catBondInfo(save.catBond[catId] || 0);
    const vis = this.visibleSize();
    const maskW = vis.w + 200;
    const maskH = vis.h + 200;
    const mask = this.makeNode('diaryMask', root, 0, 0, maskW, maskH);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = new Color(64, 46, 34, 130);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    mask.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      this.diaryCatId = '';
      this.renderOverlay();
    });

    const cardW = 604;
    const cardH = 740;
    const card = this.makeNode('diaryCard', root, 0, 8, cardW, cardH);
    this.drawSoftCardGraphics(card, cardW, cardH, 32, [255, 253, 248], 255, COLOR.wood, 100);
    card.on(Node.EventType.TOUCH_END, (ev: EventTouch) => { ev.propagationStopped = true; });

    const sf = this.catFrames[catId + '_idle'] || this.catFrames['idle'];
    if (sf) {
      const icon = this.makeNode('dCat', card, -206, 286, 108, 108);
      const sp = icon.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = icon.getComponent(UITransform);
      if (t) t.setContentSize(108, 108);
    }
    this.makeLabel(card, prof.name + '的私密日记', 56, 314, 28, COLOR.text, 370, 34, false, 'left');
    this.makeLabel(card, prof.breed + ' · Lv.' + bond.level + ' ' + bond.title, 56, 276, 16, COLOR.caramel, 370, 22, false, 'left');
    this.makeLabel(card, '最爱：' + prof.favorite, 56, 246, 15, COLOR.brown, 370, 20, false, 'left');

    for (let i = 0; i < prof.diaries.length; i++) {
      const d = prof.diaries[i];
      const unlocked = bond.level >= d.minLevel;
      const ey = 132 - i * 156;
      const entry = this.makeNode('diary_' + i, card, 0, ey, 536, 136);
      this.drawSoftCardGraphics(
        entry,
        536,
        136,
        22,
        unlocked ? [255, 248, 236] : [244, 238, 230],
        250,
        unlocked ? COLOR.honey : COLOR.wood,
        unlocked ? 140 : 75,
      );
      this.makeLabel(entry, '第 ' + (i + 1) + ' 篇 · 「' + d.title + '」', -12, 38, 19, unlocked ? COLOR.text : COLOR.brown, 480, 24, false, 'left');
      const body = unlocked ? d.text : '亲密度达到 Lv.' + d.minLevel + ' 自动解锁（当前 Lv.' + bond.level + '，喂小鱼干可快速升温~）';
      this.makeLabel(entry, body, -12, -16, 16, unlocked ? COLOR.brown : COLOR.wood, 480, 24, true, 'left');
    }

    this.makeButton(card, '收好日记本', 0, -304, 260, 66, () => {
      AudioManager.play('tap');
      this.diaryCatId = '';
      this.renderOverlay();
    });
  }

  private drawSplashCompliance(root: Node) {
    const vis = this.visibleSize();
    const bg = this.makeNode('splashBg', root, 0, 0, vis.w + 40, vis.h + 40);
    const g = bg.addComponent(Graphics);
    g.fillColor = rgb(COLOR.cream);
    g.rect(-(vis.w + 40) / 2, -(vis.h + 40) / 2, vis.w + 40, vis.h + 40);
    g.fill();
    g.fillColor = rgb(COLOR.beige, 120);
    g.circle(0, 320, 220);
    g.fill();
    bg.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    // 纸箱小猫插画点缀
    const boxCat = this.catFrames['tux_idle'] || this.catFrames['cow_idle'];
    if (boxCat) {
      const icon = this.makeNode('splashCat', root, 0, 412, 146, 146);
      const sp = icon.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = boxCat;
      const t = icon.getComponent(UITransform);
      if (t) t.setContentSize(146, 146);
    }

    this.makeStickerLabel(root, GAME_CONFIG.gameName, 0, 294, 54, COLOR.text, COLOR.cream, 5, 620);
    this.makeLabel(root, '温馨手绘收纳 · 适龄提示 ' + GAME_CONFIG.ageRating, 0, 236, 20, COLOR.brown, 600);

    // 轻盈奶白无重框忠告卡片
    const noticeCard = this.makeNode('noticeCard', root, 0, 46, 608, 250);
    this.drawSoftCardGraphics(noticeCard, 608, 250, 28, [255, 253, 248], 255, COLOR.wood, 90);
    this.makeLabel(noticeCard, '健康游戏忠告', 0, 82, 26, COLOR.text, 540);
    this.makeLabel(noticeCard, GAME_CONFIG.healthNotice, 0, -24, 21, COLOR.brown, 540, 34, true);

    // 底部清爽游戏信息标识
    this.makeLabel(root, '著作权人：' + GAME_CONFIG.copyrightHolder + '   |   备案信息：' + GAME_CONFIG.filingNumber, 0, -138, 17, COLOR.brown, 640);
    this.makeLabel(root, GAME_CONFIG.publishInfo + '   ·   v' + GAME_CONFIG.version + '   ·   适龄 ' + GAME_CONFIG.ageRating, 0, -172, 16, COLOR.wood, 640);

    if (this.loadError) {
      this.makeLabel(root, this.loadError, 0, -310, 22, COLOR.coral, 600);
    } else if (this.assetsReady) {
      this.makeButton(root, '进入客厅', 0, -304, 310, 78, () => {
        AudioManager.play('tap');
        this.showHome();
      });
    } else {
      this.makeLabel(root, '正在阳光里铺开地毯…', 0, -304, 22, COLOR.brown, 600);
    }
  }

  private drawSettings(root: Node) {
    const vis = this.visibleSize();
    const maskW = vis.w + 200;
    const maskH = vis.h + 200;
    const mask = this.makeNode('mask', root, 0, 0, maskW, maskH);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = new Color(64, 46, 34, 120);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    mask.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      this.showSettings = false;
      this.confirmReset = false;
      this.renderOverlay();
    });

    const inPlay = this.screen === 'play';
    const cardH = inPlay ? 760 : 670;
    const card = this.makeNode('settings', root, 0, 10, 568, cardH);
    this.drawSoftCardGraphics(card, 568, cardH, 32, [255, 253, 248], 255, COLOR.wood, 100);
    card.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    let y = cardH / 2 - 50;
    this.makeLabel(card, inPlay ? '暂停与设置' : '设置', 0, y, 32, COLOR.text, 500);

    if (inPlay) {
      y -= 66;
      this.makeMiniButton(card, '继续游戏', -164, y, 148, 48, () => {
        AudioManager.play('tap');
        this.showSettings = false;
        this.confirmReset = false;
        this.renderOverlay();
      }, [236, 246, 234], [78, 134, 82]);
      this.makeMiniButton(card, '重玩本关', 0, y, 148, 48, () => {
        AudioManager.play('tap');
        if (this.isDailyMode) this.startDailyChallenge();
        else if (this.isSpeedRushMode) this.startSpeedRush();
        else if (this.isEndlessMode) this.startEndlessChallenge(this.endlessRound);
        else this.startLevel(this.levelIndex, this.isNightmareMode);
      });
      this.makeMiniButton(card, '返回首页', 164, y, 148, 48, () => {
        AudioManager.play('tap');
        this.showHome();
      });
      y -= 64;
    } else {
      y -= 72;
    }

    this.drawSettingRow(card, '音效', y, AudioManager.soundOn, () => {
      AudioManager.setSoundOn(!AudioManager.soundOn);
      AudioManager.play('tap');
      this.renderOverlay();
    });
    y -= 64;
    this.drawSettingRow(card, '轻音乐', y, AudioManager.musicOn, () => {
      AudioManager.setMusicOn(!AudioManager.musicOn);
      AudioManager.play('tap');
      this.renderOverlay();
    });
    y -= 64;
    const hapticOn = SaveManager.get().hapticOn;
    this.drawSettingRow(card, '震动反馈', y, hapticOn, () => {
      SaveManager.setHapticOn(!hapticOn);
      vibrateLight(!hapticOn, 'light');
      AudioManager.play('tap');
      this.renderOverlay();
    });
    y -= 66;

    this.makeLabel(card, '音量', -164, y, 22, COLOR.text, 180);
    this.makeMiniButton(card, '-', 28, y, 64, 44, () => {
      AudioManager.setVolume(AudioManager.volume - 0.1);
      AudioManager.play('tap');
      this.renderOverlay();
    });
    this.makeLabel(card, Math.round(AudioManager.volume * 100) + '%', 112, y, 22, COLOR.text, 96);
    this.makeMiniButton(card, '+', 196, y, 64, 44, () => {
      AudioManager.setVolume(AudioManager.volume + 0.1);
      AudioManager.play('tap');
      this.renderOverlay();
    });

    y -= 68;
    this.makeMiniButton(card, '用户隐私保护指引', -122, y, 224, 44, () => {
      AudioManager.play('tap');
      openPrivacyContract((ok) => {
        if (!ok) {
          this.showPrivacy = true;
          this.renderOverlay();
        }
      });
    });
    this.makeMiniButton(card, '复制联系邮箱', 122, y, 224, 44, () => {
      AudioManager.play('tap');
      copyText(GAME_CONFIG.contactEmail, (ok) => {
        this.flashHint(ok ? '已复制联系邮箱：' + GAME_CONFIG.contactEmail : '联系邮箱：' + GAME_CONFIG.contactEmail, 2.8);
      });
    });

    y -= 46;
    this.makeLabel(card, '联系邮箱：' + GAME_CONFIG.contactEmail, 0, y, 17, COLOR.brown, 520);

    y -= 50;
    const resetLabel = this.confirmReset ? '再次点击确认清空进度' : '重置游戏进度';
    this.makeMiniButton(card, resetLabel, 0, y, 260, 42, () => {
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
    }, this.confirmReset ? [252, 228, 222] : [248, 242, 232], this.confirmReset ? COLOR.coral : COLOR.brown);

    y -= 44;
    this.makeLabel(card, '版本 v' + GAME_CONFIG.version + ' · 适龄提示 ' + GAME_CONFIG.ageRating, 0, y, 16, COLOR.wood, 500);

    this.makeButton(card, '完成', 0, -cardH / 2 + 54, 260, 66, () => {
      AudioManager.play('tap');
      this.showSettings = false;
      this.showPrivacy = false;
      this.confirmReset = false;
      this.renderOverlay();
    });
  }

  private drawPrivacyModal(root: Node) {
    const vis = this.visibleSize();
    const maskW = vis.w + 200;
    const maskH = vis.h + 200;
    const mask = this.makeNode('privacyMask', root, 0, 0, maskW, maskH);
    const mg = mask.addComponent(Graphics);
    mg.fillColor = new Color(64, 46, 34, 130);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    mask.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      this.showPrivacy = false;
      this.renderOverlay();
    });

    const cardW = 584;
    const cardH = 720;
    const card = this.makeNode('privacyCard', root, 0, 10, cardW, cardH);
    this.drawSoftCardGraphics(card, cardW, cardH, 32, [255, 253, 248], 255, COLOR.wood, 100);
    card.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    this.makeLabel(card, '用户隐私保护指引', 0, cardH / 2 - 52, 30, COLOR.text, 520);
    this.makeLabel(card, '《' + GAME_CONFIG.gameName + '》 · ' + GAME_CONFIG.copyrightHolder, 0, cardH / 2 - 96, 17, COLOR.brown, 520);

    const body =
      '一、不收集个人信息声明\n' +
      '本游戏为纯单机休闲小游戏，不收集、不存储、不上传您的微信号、昵称、头像、手机号、地理位置、相册或好友关系等任何个人隐私信息。\n\n' +
      '二、本地存档说明\n' +
      '您的关卡进度、星级与音效设置仅保存在当前设备的本地缓存中，卸载小游戏或在设置页点击“重置游戏进度”即可全部清除。\n\n' +
      '三、开发者联系方式\n' +
      '如对本隐私保护指引有任何疑问或建议，请联系邮箱：' + GAME_CONFIG.contactEmail;

    this.makeLabel(card, body, 0, 14, 19, COLOR.text, 500, 30, true, 'left');

    this.makeButton(card, '我知道了', 0, -cardH / 2 + 58, 260, 64, () => {
      AudioManager.play('tap');
      this.showPrivacy = false;
      this.renderOverlay();
    });
  }

  private drawSettingRow(card: Node, name: string, y: number, on: boolean, onClick: () => void) {
    this.makeLabel(card, name, -164, y, 22, COLOR.text, 200);
    this.makeMiniButton(
      card,
      on ? '已开启' : '已关闭',
      180,
      y,
      108,
      44,
      onClick,
      on ? [224, 242, 224] : [242, 236, 226],
      on ? [72, 134, 78] : COLOR.brown,
    );
  }

  // ===================== 主画面刷新 =====================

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
      if (state.status === 'playing') {
        this.drawPartnerSkillBtn(root, state);
      }

      const topBtnY = this.safeTopY(604);
      this.makeMiniButton(root, '暂停', -296, topBtnY, 90, 38, () => {
        AudioManager.play('tap');
        this.showSettings = true;
        this.confirmReset = false;
        this.renderOverlay();
      });
      this.makeMiniButton(root, '重玩', -196, topBtnY, 90, 38, () => {
        AudioManager.play('tap');
        if (this.isDailyMode) this.startDailyChallenge();
        else if (this.isSpeedRushMode) this.startSpeedRush();
        else if (this.isEndlessMode) this.startEndlessChallenge(this.endlessRound);
        else this.startLevel(this.levelIndex, this.isNightmareMode);
      });

      this.renderOverlay();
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

  // ===================== 1. 绘本治愈主界面（阳光客厅完整透出！） =====================

  private drawHomeScreen(root: Node) {
    const save = SaveManager.get();
    const totalStars = SaveManager.getTotalStars();
    const maxStars = Math.max(1, this.levels.length) * 3;
    const rank = rankForStars(totalStars);
    const unlocked = save.unlockedLevel;
    const today = todayDateKey();
    const dailyDone = SaveManager.isDailyDone(today);

    const topY = this.safeTopY(598);
    this.makeMiniButton(root, '设置', -290, topY, 96, 40, () => {
      AudioManager.play('tap');
      this.showSettings = true;
      this.confirmReset = false;
      this.renderOverlay();
    });

    // 轻盈奶白段位 + 小鱼干胶囊
    const rankPill = this.makeNode('rankPill', root, -44, topY, 334, 40);
    this.drawSoftCardGraphics(rankPill, 334, 40, 20, [255, 252, 246], 235, COLOR.wood, 90);
    this.makeLabel(rankPill, rank.title + ' · ' + totalStars + '/' + maxStars + '星', 0, 0, 18, COLOR.text, 316);

    const fishPill = this.makeNode('fishPill', root, 212, topY, 144, 40);
    this.drawSoftCardGraphics(fishPill, 144, 40, 20, [255, 246, 224], 242, COLOR.honey, 150);
    this.makeLabel(fishPill, '小鱼干 ' + save.fish, 0, 0, 17, COLOR.caramel, 134);

    // 绘本白边贴纸标题（直接浮在阳光窗前，零笨重方框！）
    this.makeStickerLabel(root, GAME_CONFIG.gameName, 0, 444, 68, COLOR.text, COLOR.cream, 7, 620);
    const subPill = this.makeNode('subPill', root, 0, 368, 464, 38);
    const sg = subPill.addComponent(Graphics);
    sg.fillColor = rgb(COLOR.cream, 215);
    sg.roundRect(-232, -19, 464, 38, 19);
    sg.fill();
    this.makeLabel(subPill, '把凌乱的客厅和调皮的小猫，一起收进箱子', 0, 0, 19, COLOR.brown, 444);

    // 已解锁的客厅装饰小物（直接摆在首页阳光客厅，可点开冒微光！）
    for (const dec of ROOM_DECORS) {
      if (save.unlockedDecors.indexOf(dec.id) < 0) continue;
      const sf = dec.iconKind === 'item' ? this.itemFrames[dec.iconKey] : this.binFrames[dec.iconKey];
      if (!sf) continue;
      const dn = this.makeNode('decor_' + dec.id, root, dec.homeX, dec.homeY, dec.homeSize, dec.homeSize);
      const art = this.makeNode('art', dn, 0, 0, dec.homeSize, dec.homeSize);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(dec.homeSize, dec.homeSize);
      dn.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        ev.propagationStopped = true;
        AudioManager.play('drop');
        this.spawnRipple(dec.homeX, dec.homeY, 48, COLOR.honey);
        this.burstParticles({ x: dec.homeX, y: dec.homeY + 12 }, 4);
        this.spawnFloatText(dec.homeX, dec.homeY + 40, dec.name, COLOR.honey);
      });
    }

    // 4只活生生的小猫直接趴在阳光地毯原画上，点任意一只都能撸（翻肚皮/耍毛线/跳起+加亲密度）！
    const homeSpots: { id: 'cow' | 'tux' | 'grey' | 'silver'; x: number; y: number; sz: number; funPose: string }[] = [
      { id: 'tux', x: 0, y: 120, sz: 162, funPose: 'mischief' },
      { id: 'cow', x: -164, y: 42, sz: 134, funPose: 'walk' },
      { id: 'grey', x: 164, y: 48, sz: 130, funPose: 'mischief' },
      { id: 'silver', x: 10, y: -48, sz: 128, funPose: 'mischief' },
    ];
    for (let i = 0; i < homeSpots.length; i++) {
      const s = homeSpots[i];
      const cn = this.makeNode('rugCat_' + s.id, root, s.x, s.y, s.sz, s.sz);
      const sf = this.catFrames[s.id + '_idle'] || this.catFrames['idle'];
      let artNode: Node | null = null;
      if (sf) {
        artNode = this.makeNode('art', cn, 0, 0, s.sz, s.sz);
        const sp = artNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = artNode.getComponent(UITransform);
        if (t) t.setContentSize(s.sz, s.sz);
      }
      const rec = { id: s.id, node: cn, artNode, baseY: s.y, sz: s.sz, phase: i * 1.5, popT: 0 };
      cn.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        ev.propagationStopped = true;
        SaveManager.recordCatPetted();
        SaveManager.addCatBond(s.id, PET_BOND_XP);
        AudioManager.play('pet');
        vibrateLight(SaveManager.get().hapticOn, 'light');
        rec.popT = 0.46;
        if (artNode && isValid(artNode, true)) {
          const sp = artNode.getComponent(Sprite);
          const funF = this.catFrames[s.id + '_' + s.funPose];
          if (sp && funF) sp.spriteFrame = funF;
        }
        this.spawnRipple(s.x, s.y, 68, COLOR.coral);
        this.burstParticles({ x: s.x, y: s.y + 34 }, 6);
        this.spawnFloatText(s.x, s.y + 72, pickCatLine(s.id, 'pet', SaveManager.get().catsPetted), COLOR.coral);
      });
      this.homeCatNodes.push(rec);
    }

    // 蜂蜜暖橘主按钮（无硬黑边、饱满治愈）
    const targetLevel = Math.min(Math.max(1, unlocked), Math.max(1, this.levels.length));
    const btnText = unlocked > this.levels.length
      ? '重温第 ' + this.levels.length + ' 关'
      : unlocked === 1
        ? '开始整理 · 第 1 关'
        : '继续整理 · 第 ' + targetLevel + ' 关';
    this.homeCtaBtn = this.makeButton(root, btnText, 0, -220, 430, 84, () => {
      AudioManager.play('tap');
      this.startLevel(targetLevel - 1);
    });

    const speedLabel = save.speedBestSec > 0 ? '极速60秒大扫除 · 最快 ' + save.speedBestSec + 's' : '极速60秒大扫除 · 满箱 +5 秒';
    this.makeMiniButton(root, speedLabel, 0, -296, 338, 40, () => {
      AudioManager.play('tap');
      this.startSpeedRush();
    }, [255, 246, 224], COLOR.caramel);

    // 底部一体化奶白悬浮 4 列 Dock（选关 / 每日客厅 / 无尽挑战 / 猫舍·成就）
    const dock = this.makeNode('homeDock', root, 0, -408, 660, 134);
    this.drawSoftCardGraphics(dock, 660, 134, 32, [255, 253, 248], 244, COLOR.wood, 95);

    const clearedLevels = SaveManager.getClearedCount();
    const claimable = countClaimableAchievements(this.getAchievementStats(), save.claimedAchievements);

    this.makeDockItem(dock, -242, '选关', clearedLevels + '/' + this.levels.length + ' 关', this.binFrames['book'] || null, false, () => {
      AudioManager.play('tap');
      this.showLevelSelect();
    });
    this.makeDockItem(dock, -80, '每日客厅', dailyDone ? '连胜' + save.dailyStreak + '天' : '赢40鱼干', this.itemFrames['bear'] || null, !dailyDone, () => {
      AudioManager.play('tap');
      this.startDailyChallenge();
    });
    this.makeDockItem(dock, 80, '无尽挑战', save.endlessBestRound > 0 ? '最高' + save.endlessBestRound + '轮' : '无限客厅', this.binFrames['cloth'] || null, false, () => {
      AudioManager.play('tap');
      this.startEndlessChallenge(1);
    });
    this.makeDockItem(dock, 242, '猫舍成就', claimable > 0 ? claimable + '项可领' : '撸猫喂鱼', this.catFrames['silver_face'] || null, claimable > 0, () => {
      AudioManager.play('tap');
      this.showGallery();
    });

    this.makeLabel(root, '点地毯上的小猫会翻肚皮撒娇，攒小鱼干给它们加餐吧 ~', 0, -514, 17, COLOR.brown, 560);
  }

  private makeDockItem(
    dock: Node,
    x: number,
    title: string,
    sub: string,
    icon: SpriteFrame | null,
    badgeDot: boolean,
    onClick: () => void,
  ) {
    const n = this.makeNode('dockItem', dock, x, 0, 156, 118);
    if (icon) {
      const art = this.makeNode('icon', n, 0, 22, 58, 58);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = icon;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(58, 58);
    }
    if (badgeDot) {
      const dot = this.makeNode('dot', n, 26, 44, 14, 14);
      const dg = dot.addComponent(Graphics);
      dg.fillColor = rgb(COLOR.coral);
      dg.circle(0, 0, 6);
      dg.fill();
    }
    this.makeLabel(n, title, 0, -22, 20, COLOR.text, 148);
    this.makeLabel(n, sub, 0, -45, 15, COLOR.brown, 148);
    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.94, 0.94, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
  }

  // ===================== 2. 猫舍互动 · 成就勋章 · 客厅小物中心 =====================

  private drawGalleryScreen(root: Node) {
    const save = SaveManager.get();
    const topY = this.safeTopY(600);
    this.makeMiniButton(root, '< 首页', -290, topY, 102, 40, () => {
      AudioManager.play('tap');
      this.showHome();
    });
    this.makeStickerLabel(root, '猫舍与成就', -14, topY, 34, COLOR.text, COLOR.cream, 5, 250);

    const fishPill = this.makeNode('fishHeader', root, 232, topY, 152, 38);
    this.drawSoftCardGraphics(fishPill, 152, 38, 19, [255, 246, 224], 246, COLOR.honey, 160);
    this.makeLabel(fishPill, '小鱼干 ' + save.fish, 0, 0, 17, COLOR.caramel, 140);

    // 顶部三页签切换（相对 topY 自适应，彻底杜绝刘海/胶囊屏重叠）
    const stats = this.getAchievementStats();
    const claimable = countClaimableAchievements(stats, save.claimedAchievements);
    const tabY = topY - 64;
    const tabs: { id: 'cats' | 'achievements' | 'decor'; x: number; label: string }[] = [
      { id: 'cats', x: -206, label: '猫咪小窝' },
      { id: 'achievements', x: 0, label: claimable > 0 ? '成就 (' + claimable + ')' : '成就勋章' },
      { id: 'decor', x: 206, label: '客厅小物' },
    ];
    for (const t of tabs) {
      const active = this.galleryTab === t.id;
      this.makeMiniButton(
        root,
        t.label,
        t.x,
        tabY,
        190,
        42,
        () => {
          AudioManager.play('tap');
          this.galleryTab = t.id;
          this.refresh();
        },
        active ? COLOR.honey : [255, 252, 246],
        active ? [255, 253, 249] : COLOR.text,
      );
    }

    if (this.galleryTab === 'cats') this.drawCatHouseTab(root, save, tabY);
    else if (this.galleryTab === 'achievements') this.drawAchievementsTab(root, save, stats, tabY);
    else this.drawDecorTab(root, save, tabY);
  }

  private drawCatHouseTab(root: Node, save: ReturnType<typeof SaveManager.get>, tabY: number) {
    const poses = ['idle', 'walk', 'mischief', 'runaway'];
    const poseNames = ['发呆', '奔跑', '捣蛋', '溜走'];
    const cardW = 644;
    const cardH = 216;
    const gapY = 14;
    const startY = tabY - 142;

    for (let i = 0; i < CAT_PROFILES.length; i++) {
      const p = CAT_PROFILES[i];
      const unlocked = GAME_CONFIG.unlockAllLevels || isCatUnlocked(p, save.unlockedLevel);
      const cy = startY - i * (cardH + gapY);
      const bond = catBondInfo(save.catBond[p.id] || 0);
      const poseIdx = (this.catPoseIndex[p.id] || 0) % poses.length;
      const poseKey = poses[poseIdx];

      const card = this.makeNode('catCard' + p.id, root, 0, cy, cardW, cardH);
      this.drawSoftCardGraphics(card, cardW, cardH, 28, unlocked ? [255, 253, 248] : [244, 238, 230], unlocked ? 250 : 210, COLOR.wood, 85);

      const halo = this.makeNode('halo', card, -228, 14, 124, 124);
      const hg = halo.addComponent(Graphics);
      hg.fillColor = rgb(unlocked ? COLOR.beige : [224, 218, 210], 190);
      hg.circle(0, 0, 56);
      hg.fill();

      const sf = this.catFrames[p.id + '_' + poseKey] || this.catFrames[p.id + '_idle'] || this.catFrames['idle'];
      if (sf) {
        const art = this.makeNode('art', halo, 0, 2, 108, 108);
        const sp = art.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        if (!unlocked) sp.color = new Color(120, 112, 104, 165);
        const t = art.getComponent(UITransform);
        if (t) t.setContentSize(108, 108);
      }

      if (unlocked) {
        halo.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
          ev.propagationStopped = true;
          AudioManager.play('tap');
          this.diaryCatId = p.id;
          this.renderOverlay();
        });
        this.makeMiniButton(card, '姿势:' + poseNames[poseIdx], -248, -72, 86, 32, () => {
          AudioManager.play('tap');
          this.catPoseIndex[p.id] = (poseIdx + 1) % poses.length;
          this.refresh();
        }, [250, 242, 228], COLOR.brown);
        this.makeMiniButton(card, '日记', -172, -72, 56, 32, () => {
          AudioManager.play('tap');
          this.diaryCatId = p.id;
          this.renderOverlay();
        }, [255, 244, 218], COLOR.caramel);

        const bondXp = save.catBond[p.id] || 0;
        const skillCost = partnerSkillCost(bondXp);
        const isPartner = (save.activePartnerCat || 'cow') === p.id;
        // 标题左对齐 [-134, +170]，右侧亲密数值右对齐 [+180, +290]，彻底隔开不重叠
        this.makeLabel(card, p.name + ' · Lv.' + bond.level + ' ' + bond.title, 18, 76, 21, COLOR.text, 304, 26, false, 'left');
        this.makeLabel(card, bond.isMax ? '满级羁绊' : bond.xp + '/' + bond.nextXp, 235, 76, 14, COLOR.wood, 110, 20, false, 'right');

        // 亲密度进度条
        const bar = this.makeNode('bondBar', card, 78, 49, 424, 10);
        const bg = bar.addComponent(Graphics);
        bg.fillColor = rgb(COLOR.beige);
        bg.roundRect(-212, -5, 424, 10, 5);
        bg.fill();
        bg.fillColor = rgb(COLOR.coral);
        bg.roundRect(-212, -5, Math.max(12, 424 * bond.progress), 10, 5);
        bg.fill();

        // 严格单行 Overflow.SHRINK（绝不换行下压导致大招与捣乱两行重叠！）
        this.makeLabel(card, '大招「' + p.partnerSkill.name + '」(' + skillCost + '能)：' + p.partnerSkill.desc, 78, 20, 15, COLOR.caramel, 424, 22, false, 'left');
        this.makeLabel(card, '捣乱「' + p.enemySkill.name + '」：' + p.enemySkill.desc, 78, -16, 15, COLOR.brown, 424, 22, false, 'left');

        this.makeMiniButton(card, '撸一撸 +' + PET_BOND_XP, -66, -72, 126, 36, () => {
          SaveManager.recordCatPetted();
          SaveManager.addCatBond(p.id, PET_BOND_XP);
          AudioManager.play('pet');
          vibrateLight(SaveManager.get().hapticOn, 'light');
          this.burstParticles({ x: -228, y: cy + 20 }, 6);
          this.spawnFloatText(-228, cy + 58, pickCatLine(p.id, 'pet', SaveManager.get().catsPetted), COLOR.coral);
          this.refresh();
        }, [253, 232, 224], COLOR.coral);

        this.makeMiniButton(card, '喂鱼干 -' + FEED_FISH_COST, 72, -72, 134, 36, () => {
          if (!SaveManager.spendFish(FEED_FISH_COST)) {
            AudioManager.play('tap');
            this.flashHint('小鱼干不足！通关、赶猫或领成就都能赢小鱼干~');
            return;
          }
          SaveManager.addCatBond(p.id, FEED_BOND_XP);
          AudioManager.play('combo');
          vibrateLight(SaveManager.get().hapticOn, 'medium');
          this.burstParticles({ x: -228, y: cy + 20 }, 10);
          this.spawnFloatText(-228, cy + 62, pickCatLine(p.id, 'feed', save.fish), COLOR.honey);
          this.flashHint(p.name + ' 吃得超开心！亲密度 +' + FEED_BOND_XP);
          this.refresh();
        }, [254, 238, 206], COLOR.caramel);

        this.makeMiniButton(card, isPartner ? '出战中' : '设为出战', 216, -72, 132, 36, () => {
          SaveManager.setActivePartnerCat(p.id);
          AudioManager.play('combo');
          this.burstParticles({ x: 216, y: cy - 72 }, 6);
          this.flashHint('已切换「' + p.name + '」为出战搭档！大招：' + p.partnerSkill.name);
          this.refresh();
        }, isPartner ? [224, 244, 224] : COLOR.honey, isPartner ? COLOR.sage : [255, 253, 249]);
      } else {
        this.makeLabel(card, '???  神秘小猫', 78, 24, 24, COLOR.brown, 410, 30, false, 'left');
        this.makeLabel(card, '通关至第 ' + p.unlockLevel + ' 关即可解锁猫舍档案与日记', 78, -22, 18, COLOR.wood, 410, 24, false, 'left');
      }
    }
  }

  private drawAchievementsTab(root: Node, save: ReturnType<typeof SaveManager.get>, stats: AchievementStats, tabY: number) {
    const totalPages = Math.max(1, Math.ceil(ACHIEVEMENTS.length / ACHIEVE_PER_PAGE));
    this.achievePage = clamp(this.achievePage, 0, totalPages - 1);
    const start = this.achievePage * ACHIEVE_PER_PAGE;
    const slice = ACHIEVEMENTS.slice(start, start + ACHIEVE_PER_PAGE);

    const cardW = 636;
    const cardH = 182;
    const gapY = 16;
    const startY = tabY - 124;

    for (let i = 0; i < slice.length; i++) {
      const a = slice[i];
      const cy = startY - i * (cardH + gapY);
      const cur = Math.min(a.target, a.valueOf(stats));
      const done = cur >= a.target;
      const claimed = save.claimedAchievements.indexOf(a.id) >= 0;

      const card = this.makeNode('ach_' + a.id, root, 0, cy, cardW, cardH);
      this.drawSoftCardGraphics(card, cardW, cardH, 26, claimed ? [246, 242, 234] : [255, 253, 248], 250, done && !claimed ? COLOR.honey : COLOR.wood, done && !claimed ? 220 : 85, done && !claimed ? 2.5 : 1.5);

      const sf = this.frameForArt({ kind: a.iconKind, key: a.iconKey });
      if (sf) {
        const icon = this.makeNode('icon', card, -238, 0, 76, 76);
        const sp = icon.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = icon.getComponent(UITransform);
        if (t) t.setContentSize(76, 76);
      }

      // 标题/描述严格左对齐 [-170, +126]，进度条 [-170, +46]，进度数值 [+58, +138]，与右侧按钮 [+153, +299] 零重叠
      this.makeLabel(card, a.title, -22, 44, 23, COLOR.text, 296, 28, false, 'left');
      this.makeLabel(card, a.desc, -22, 4, 17, COLOR.brown, 296, 23, false, 'left');

      const bar = this.makeNode('bar', card, -62, -42, 216, 12);
      const bg = bar.addComponent(Graphics);
      bg.fillColor = rgb(COLOR.beige);
      bg.roundRect(-108, -6, 216, 12, 6);
      bg.fill();
      if (cur > 0) {
        bg.fillColor = rgb(done ? COLOR.sage : COLOR.honey);
        bg.roundRect(-108, -6, Math.max(12, 216 * (cur / a.target)), 12, 6);
        bg.fill();
      }
      this.makeLabel(card, cur + '/' + a.target, 98, -42, 16, COLOR.brown, 80, 22, false, 'left');

      if (claimed) {
        this.makeLabel(card, '已领取', 228, 0, 19, COLOR.sage, 110);
      } else if (done) {
        this.makeMiniButton(card, '领 +' + a.rewardFish + '鱼干', 226, 0, 146, 48, () => {
          if (SaveManager.claimAchievement(a.id, a.rewardFish)) {
            AudioManager.play('win');
            this.burstParticles({ x: 226, y: cy + 12 }, 10);
            this.spawnFloatText(0, cy + 44, '+' + a.rewardFish + ' 小鱼干!', COLOR.honey);
            this.refresh();
          }
        }, COLOR.honey, [255, 253, 249]);
      } else {
        this.makeLabel(card, '奖 ' + a.rewardFish + ' 鱼干', 228, 0, 17, COLOR.wood, 126);
      }
    }

    const lastBottom = startY - (Math.max(1, slice.length) - 1) * (cardH + gapY) - cardH / 2;
    const pageY = Math.max(-590, lastBottom - 44);
    if (this.achievePage > 0) {
      this.makeMiniButton(root, '< 上一页', -168, pageY, 134, 42, () => {
        AudioManager.play('tap');
        this.achievePage -= 1;
        this.refresh();
      });
    }
    this.makeLabel(root, (this.achievePage + 1) + ' / ' + totalPages, 0, pageY, 20, COLOR.brown, 120);
    if (this.achievePage + 1 < totalPages) {
      this.makeMiniButton(root, '下一页 >', 168, pageY, 134, 42, () => {
        AudioManager.play('tap');
        this.achievePage += 1;
        this.refresh();
      });
    }
  }

  private drawDecorTab(root: Node, save: ReturnType<typeof SaveManager.get>, tabY: number) {
    this.makeLabel(root, '解锁客厅小物后，会自动摆放到你的首页阳光客厅里哦！', 0, tabY - 46, 17, COLOR.brown, 610);
    const cardW = 636;
    const cardH = 182;
    const gapY = 16;
    const startY = tabY - 166;

    for (let i = 0; i < ROOM_DECORS.length; i++) {
      const dec = ROOM_DECORS[i];
      const cy = startY - i * (cardH + gapY);
      const owned = save.unlockedDecors.indexOf(dec.id) >= 0;

      const card = this.makeNode('decorCard_' + dec.id, root, 0, cy, cardW, cardH);
      this.drawSoftCardGraphics(card, cardW, cardH, 26, [255, 253, 248], 250, owned ? COLOR.sage : COLOR.wood, owned ? 180 : 85);

      const sf = dec.iconKind === 'item' ? this.itemFrames[dec.iconKey] : this.binFrames[dec.iconKey];
      if (sf) {
        const icon = this.makeNode('icon', card, -234, 0, 86, 86);
        const sp = icon.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = sf;
        const t = icon.getComponent(UITransform);
        if (t) t.setContentSize(86, 86);
      }

      this.makeLabel(card, dec.name, -20, 32, 23, COLOR.text, 296, 28, false, 'left');
      this.makeLabel(card, dec.desc, -20, -18, 16, COLOR.brown, 296, 22, true, 'left');

      if (owned) {
        this.makeLabel(card, '已摆放客厅', 224, 0, 18, COLOR.sage, 132);
      } else {
        this.makeMiniButton(card, '兑换 ' + dec.costFish + '鱼干', 222, 0, 152, 48, () => {
          if (!SaveManager.unlockDecor(dec.id, dec.costFish)) {
            AudioManager.play('tap');
            this.flashHint('小鱼干不足，再去整理几关攒点鱼干吧~');
            return;
          }
          AudioManager.play('win');
          this.burstParticles({ x: 0, y: cy + 20 }, 10);
          this.flashHint('已解锁「' + dec.name + '」，回首页客厅看看吧！');
          this.refresh();
        }, [254, 238, 206], COLOR.caramel);
      }
    }
  }

  // ===================== 3. 轻盈奶白选关页 =====================

  private starPoints(g: Graphics, cx: number, cy: number, r: number) {
    g.moveTo(cx, cy + r);
    for (let i = 1; i <= 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.45;
      g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.close();
  }

  private drawStarRow(parent: Node, cx: number, cy: number, r: number, got: number, total: number, gapFactor = 2.45): Node {
    const gap = r * gapFactor;
    const n = this.makeNode('stars', parent, cx, cy, gap * total + r * 2, r * 2.6);
    const g = n.addComponent(Graphics);
    g.fillColor = rgb([246, 190, 64]);
    g.strokeColor = rgb(COLOR.wood, 210);
    g.lineWidth = 2;
    const xOf = (i: number) => (i - (total - 1) / 2) * gap;
    for (let i = 0; i < got && i < total; i++) this.starPoints(g, xOf(i), 0, r);
    if (got > 0) g.fill();
    for (let i = Math.max(0, got); i < total; i++) this.starPoints(g, xOf(i), 0, r);
    g.stroke();
    return n;
  }

  private drawCardArt(card: Node, name: string, cardW = 304, cardH = 172): boolean {
    const list = CARD_ART[name.replace(/[!！?？。.，,、\s]+$/, '')];
    if (!list || list.length === 0) return false;
    const single = list.length === 1;
    const size = single ? 52 : 24;
    const half = Math.round(size * 0.56);
    const cx = single ? cardW / 2 - 14 - size / 2 : cardW / 2 - 16 - size / 2 - half;
    const cy = single ? -cardH / 2 + 16 + size / 2 : -cardH / 2 + 16 + size / 2 + half;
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
    const offs = [-4, 3, 4, -3];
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

    const topY = this.safeTopY(600);
    this.makeMiniButton(root, '< 首页', -290, topY, 102, 40, () => {
      AudioManager.play('tap');
      this.showHome();
    });
    this.makeMiniButton(root, '极速60秒', 252, topY, 134, 40, () => {
      AudioManager.play('tap');
      this.startSpeedRush();
    }, [254, 238, 206], COLOR.caramel);
    this.makeStickerLabel(root, '选择关卡', -8, topY, 38, COLOR.text, COLOR.cream, 5, 290);
    const subRowY = topY - 54;
    this.makeLabel(root, '已收集星级 ' + totalStars + '/' + maxStars, -158, subRowY, 19, COLOR.brown, 250);
    this.makeMiniButton(
      root,
      this.selectNightmare ? '噩梦模式 (×2鱼)' : '难度: 标准',
      174,
      subRowY,
      210,
      36,
      () => {
        AudioManager.play('tap');
        this.selectNightmare = !this.selectNightmare;
        this.flashHint(this.selectNightmare ? '已切换噩梦模式：4猫狂暴+陷阱升级，通关双倍小鱼干！' : '已切回标准模式', 2.6);
        this.refresh();
      },
      this.selectNightmare ? COLOR.coral : [255, 252, 246],
      this.selectNightmare ? [255, 253, 249] : COLOR.text,
    );

    const totalPages = Math.max(1, Math.ceil(this.levels.length / LEVELS_PER_PAGE));
    this.selectPage = clamp(this.selectPage, 0, totalPages - 1);
    const startIdx = this.selectPage * LEVELS_PER_PAGE;
    const endIdx = Math.min(this.levels.length, startIdx + LEVELS_PER_PAGE);

    const firstLv = this.levels[startIdx];
    const chapY = topY - 98;
    if (firstLv) {
      const ch = chapterOfLevel(firstLv.id);
      this.makeLabel(root, ch.title + ' · ' + ch.subtitle, 0, chapY, 17, COLOR.caramel, 620);
    }
    const cols = 2;
    const CARD_W = 304;
    const CARD_H = 168;
    const GAP_X = 24;
    const GAP_Y = 20;
    const topYCards = chapY - 26;
    const badgeR = 30;
    const badgeCX = -CARD_W / 2 + 16 + badgeR;
    const nameX = 28;
    const starCX = 8;

    for (let i = startIdx; i < endIdx; i++) {
      const lv = this.levels[i];
      const local = i - startIdx;
      const r = Math.floor(local / cols);
      const c = local % cols;
      const cx = -(cols * CARD_W + (cols - 1) * GAP_X) / 2 + CARD_W / 2 + c * (CARD_W + GAP_X);
      const cy = topYCards - CARD_H / 2 - r * (CARD_H + GAP_Y);

      const stars = SaveManager.getBestStars(lv.id);
      const nightmareDone = SaveManager.isNightmareCleared(lv.id);
      const unlocked = GAME_CONFIG.unlockAllLevels || SaveManager.isLevelUnlocked(lv.id);
      const isCurrent = lv.id === Math.min(unlockedLevel, this.levels.length) && stars === 0;

      const card = this.makeNode('level' + lv.id, root, cx, cy, CARD_W, CARD_H);
      this.drawSoftCardGraphics(
        card,
        CARD_W,
        CARD_H,
        26,
        unlocked ? (this.selectNightmare ? [255, 246, 242] : [255, 253, 248]) : [244, 238, 230],
        unlocked ? 250 : 190,
        this.selectNightmare && unlocked ? COLOR.coral : isCurrent ? COLOR.honey : COLOR.wood,
        this.selectNightmare && unlocked ? 210 : isCurrent ? 240 : 85,
        this.selectNightmare && unlocked ? 2.5 : isCurrent ? 3 : 1.5,
      );
      if (nightmareDone) {
        const nmTag = this.makeNode('nmTag', card, CARD_W / 2 - 48, CARD_H / 2 - 18, 76, 22);
        const ng = nmTag.addComponent(Graphics);
        ng.fillColor = rgb(COLOR.coral, 235);
        ng.roundRect(-38, -11, 76, 22, 11);
        ng.fill();
        this.makeLabel(nmTag, '噩梦通', 0, 0, 12, COLOR.cream, 72);
      }

      // 柔和圆徽章
      const badge = this.makeNode('badge', card, badgeCX, 10, badgeR * 2, badgeR * 2);
      const bg = badge.addComponent(Graphics);
      bg.fillColor = rgb(isCurrent ? COLOR.honey : unlocked ? COLOR.beige : [224, 218, 210]);
      bg.circle(0, 0, badgeR);
      bg.fill();
      this.makeLabel(badge, String(lv.id), 0, 0, 25, isCurrent ? COLOR.cream : unlocked ? COLOR.text : COLOR.brown, badgeR * 2);

      this.makeLabel(card, lv.name, nameX, 28, 21, unlocked ? COLOR.text : COLOR.brown, 186);
      const gimmick = storyOfLevel(lv.id).gimmick;
      if (gimmick) {
        this.makeLabel(card, gimmick, badgeCX + 12, -44, 14, COLOR.coral, 108);
      } else if (lv.cat && lv.cat.enabled) {
        this.makeLabel(card, '有猫出没', badgeCX, -42, 14, COLOR.coral, 82);
      }

      let starRow: Node | null = null;
      if (stars > 0) {
        starRow = this.drawStarRow(card, starCX, -30, 14, stars, 3, 2.4);
      } else if (isCurrent) {
        this.makeLabel(card, '进行中', starCX, -30, 17, COLOR.honey, 120);
      } else if (unlocked) {
        this.makeLabel(card, '待整理', starCX, -30, 17, COLOR.brown, 120);
      } else {
        this.makeLabel(card, '未解锁', starCX, -30, 16, COLOR.wood, 120);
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
        this.makeMiniButton(root, '< 上一页', -166, pageY, 130, 40, () => {
          AudioManager.play('tap');
          this.selectPage -= 1;
          this.refresh();
        });
      }
      this.makeLabel(root, (this.selectPage + 1) + ' / ' + totalPages, 0, pageY, 20, COLOR.brown, 120);
      if (this.selectPage + 1 < totalPages) {
        this.makeMiniButton(root, '下一页 >', 166, pageY, 130, 40, () => {
          AudioManager.play('tap');
          this.selectPage += 1;
          this.refresh();
        });
      }
    }

    const targetLevel = Math.min(Math.max(1, unlockedLevel), this.levels.length);
    const btnText = unlockedLevel > this.levels.length
      ? '重温第 ' + this.levels.length + ' 关'
      : unlockedLevel === 1
        ? '开始第 1 关'
        : '继续第 ' + targetLevel + ' 关';
    this.makeButton(root, btnText, 0, -526, 340, 74, () => {
      AudioManager.play('tap');
      this.startLevel(targetLevel - 1);
    });
  }

  // ===================== 4. 游玩页（纯手绘无框物品 + 轻盈 HUD） =====================

  private drawPartnerSkillBtn(root: Node, _state: GameState) {
    const partnerId = SaveManager.get().activePartnerCat || 'cow';
    const prof = getCatProfile(partnerId);
    const cost = partnerSkillCost(SaveManager.getCatBond(partnerId));
    const energy = Math.min(cost, this.partnerEnergy);
    const ready = energy >= cost;
    const cx = -252;
    const cy = -312;
    const w = 148;
    const h = 72;

    const btn = this.makeNode('partnerSkillBtn', root, cx, cy, w, h);
    this.drawSoftCardGraphics(
      btn,
      w,
      h,
      24,
      ready ? [255, 242, 206] : [255, 252, 246],
      248,
      ready ? COLOR.honey : COLOR.wood,
      ready ? 255 : 130,
      ready ? 3 : 1.8,
    );

    const sf = this.catFrames[partnerId + '_face'] || this.catFrames[partnerId + '_idle'] || this.catFrames['idle'];
    if (sf) {
      const icon = this.makeNode('pFace', btn, -42, 4, 52, 52);
      const sp = icon.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = icon.getComponent(UITransform);
      if (t) t.setContentSize(52, 52);
    }

    this.makeLabel(btn, prof.partnerSkill.name, 26, 16, 15, ready ? COLOR.caramel : COLOR.text, 88);
    this.makeLabel(btn, ready ? '点我放招!' : energy + ' / ' + cost + ' 充能', 26, -8, 13, ready ? COLOR.coral : COLOR.brown, 88);

    const bar = this.makeNode('pBar', btn, 26, -24, 78, 8);
    const bg = bar.addComponent(Graphics);
    bg.fillColor = rgb(COLOR.beige);
    bg.roundRect(-39, -4, 78, 8, 4);
    bg.fill();
    if (energy > 0) {
      bg.fillColor = rgb(ready ? COLOR.coral : COLOR.honey);
      bg.roundRect(-39, -4, Math.max(8, 78 * (energy / cost)), 8, 4);
      bg.fill();
    }

    btn.on(Node.EventType.TOUCH_START, () => btn.setScale(this.tmpVec.set(0.94, 0.94, 1)));
    btn.on(Node.EventType.TOUCH_CANCEL, () => btn.setScale(this.tmpVec.set(1, 1, 1)));
    btn.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      btn.setScale(this.tmpVec.set(1, 1, 1));
      this.onCastPartnerSkill();
    });
    this.partnerBtnNode = btn;
  }

  private ensureCompanionCat() {
    if (this.companionCatNode && isValid(this.companionCatNode, true)) return;
    const cx = 282;
    const cy = -308;
    const catId = this.companionCatId || 'cow';
    const prof = getCatProfile(catId);
    // 挂在 this.node 上保持常驻（不被每次点击的 content 刷新销毁重置呼吸动画！）
    const n = this.makeNode('companionCat', this.node, cx, cy, 94, 94);
    const sh = this.makeNode('compShadow', n, 0, -34, 62, 18);
    const sg = sh.addComponent(Graphics);
    sg.fillColor = new Color(102, 66, 42, 54);
    sg.ellipse(0, 0, 28, 8);
    sg.fill();
    const sf = this.catFrames[catId + '_idle'] || this.catFrames['cow_idle'] || this.catFrames['idle'];
    if (sf) {
      const art = this.makeNode('art', n, 0, 0, 92, 92);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(92, 92);
    }
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      if (this.isGamePaused()) return;
      ev.propagationStopped = true;
      SaveManager.recordCatPetted();
      SaveManager.addCatBond(catId, PET_BOND_XP);
      AudioManager.play('pet');
      vibrateLight(SaveManager.get().hapticOn, 'light');
      this.companionPopT = 0.44;
      this.spawnRipple(cx, cy, 58, COLOR.coral);
      this.burstParticles({ x: cx, y: cy + 24 }, 5);
      this.spawnFloatText(cx - 46, cy + 54, prof.name + '：' + pickCatLine(catId, 'pet', SaveManager.get().catsPetted), COLOR.coral);
    });
    this.companionCatNode = n;
    this.raiseTopLayers();
  }

  private drawHeader(root: Node, level: LevelData, state: GameState) {
    const titleY = this.safeTopY(604);
    const titleStr = this.isDailyMode || this.isEndlessMode || this.isSpeedRushMode ? level.name : '第 ' + level.id + ' 关 · ' + level.name;
    this.makeStickerLabel(root, titleStr, 74, titleY, 27, COLOR.text, COLOR.cream, 4, 430);

    const total = state.items.length;
    const done = total - state.remaining;
    const pct = total > 0 ? done / total : 0;

    const barW = 200;
    const barH = 12;
    const barY = titleY - 42;
    const barX = -108;
    const bar = this.makeNode('progressBar', root, barX, barY, barW, barH);
    const bg = bar.addComponent(Graphics);
    bg.fillColor = rgb(COLOR.cream, 220);
    bg.roundRect(-barW / 2, -barH / 2, barW, barH, 6);
    bg.fill();
    if (pct > 0) {
      bg.fillColor = rgb(COLOR.sage);
      bg.roundRect(-barW / 2, -barH / 2, Math.max(12, barW * pct), barH, 6);
      bg.fill();
    }
    this.makeStickerLabel(root, '剩' + state.remaining + '件', barX + barW / 2 + 44, barY, 18, COLOR.text, COLOR.cream, 3, 92);

    // 热力连击槽（每 5 连触发猫神时刻）
    const feverStep = this.streak % 5;
    this.makeStickerLabel(root, '热力 ' + feverStep + '/5', 112, barY, 17, feverStep >= 3 ? COLOR.honey : COLOR.brown, COLOR.cream, 3, 106);

    if (this.isSpeedRushMode) {
      const tNode = this.makeStickerLabel(root, '倒计时 ' + Math.ceil(this.speedTimeLeft) + 's', 252, barY, 19, this.speedTimeLeft <= 12 ? COLOR.coral : COLOR.caramel, COLOR.cream, 3, 150);
      this.speedTimerLabel = tNode.getComponent(Label);
      this.freezeTimerLabel = null;
    } else if (this.catFreezeTimer > 0) {
      const fNode = this.makeStickerLabel(root, '威压 ' + Math.ceil(this.catFreezeTimer) + 's', 252, barY, 18, COLOR.sage, COLOR.cream, 3, 138);
      this.freezeTimerLabel = fNode.getComponent(Label);
    } else if (this.cat && level.cat.enabled) {
      this.freezeTimerLabel = null;
      const catText = this.cat.isGone ? '猫咪乖巧' : '猫剩' + this.cat.quotaLeft + '次';
      this.makeStickerLabel(root, catText, 252, barY, 18, this.cat.isGone ? COLOR.sage : COLOR.coral, COLOR.cream, 3, 134);
    } else if (!this.isDailyMode && !this.isEndlessMode) {
      this.freezeTimerLabel = null;
      const best = SaveManager.getBestStars(level.id);
      if (best > 0) {
        this.drawStarRow(root, 260, barY + 1, 9, best, 3);
      }
    }
  }

  private drawBins(root: Node, state: GameState) {
    const q = state.bins;
    this.binLockLabels = [null, null, null];
    const gap = 20;
    const totalW = q.visible * BIN_W + (q.visible - 1) * gap;
    for (let p = 0; p < q.visible; p++) {
      const cx = -totalW / 2 + BIN_W / 2 + p * (BIN_W + gap);
      const e = q.positions[p];
      const n = this.makeNode('bin' + p, root, cx, BIN_Y, BIN_W, BIN_H);
      if (e < 0) {
        const g = n.addComponent(Graphics);
        g.strokeColor = rgb(COLOR.wood, 110);
        g.lineWidth = 3;
        g.roundRect(-BIN_W / 2 + 24, -BIN_H / 2 + 12, BIN_W - 48, BIN_H - 24, 20);
        g.stroke();
        continue;
      }
      const spec = q.specs[e];
      const bf = this.binFrames[spec.category];
      const lockLeft = q.lockCount(p);
      if (bf) {
        const sh = this.makeNode('binShadow', n, 0, -BIN_H / 2 + 18, 128, 22);
        const sg = sh.addComponent(Graphics);
        sg.fillColor = new Color(110, 74, 48, 44);
        sg.ellipse(0, 0, 58, 10);
        sg.fill();

        const art = this.makeNode('binArt', n, 0, 8, BIN_H - 2, BIN_H - 2);
        const sp = art.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = bf;
        if (lockLeft > 0) sp.color = new Color(172, 158, 146, 225);
        const t = art.getComponent(UITransform);
        if (t) t.setContentSize(BIN_H - 2, BIN_H - 2);

        if (lockLeft > 0) {
          if (!this.binNapTimers[p] || this.binNapTimers[p] <= 0) {
            this.binNapTimers[p] = NAP_WAKE_SECONDS;
          }
          const sec = Math.max(1, Math.ceil(this.binNapTimers[p]));
          // 懒猫趴在箱子上打盹！明确展示「睡着啦 Zzz」与双路径唤醒倒计时
          const napSf = this.catFrames['silver_walk'] || this.catFrames['tux_idle'] || this.catFrames['idle'];
          if (napSf) {
            const nap = this.makeNode('napCat', n, 0, 26, 86, 86);
            const nsp = nap.addComponent(Sprite);
            nsp.sizeMode = Sprite.SizeMode.CUSTOM;
            nsp.spriteFrame = napSf;
            const nt = nap.getComponent(UITransform);
            if (nt) nt.setContentSize(86, 86);
          }
          const zzz = this.makeNode('napZzz', n, 46, 56, 76, 22);
          const zg = zzz.addComponent(Graphics);
          zg.fillColor = new Color(255, 248, 232, 242);
          zg.roundRect(-38, -11, 76, 22, 11);
          zg.fill();
          zg.strokeColor = rgb(COLOR.coral, 185);
          zg.lineWidth = 1.4;
          zg.roundRect(-38, -11, 76, 22, 11);
          zg.stroke();
          this.makeLabel(zzz, '打盹 Zzz', 0, 0, 12, COLOR.coral, 70);

          const pill = this.makeNode('lockPill', n, 0, -BIN_H / 2 + 10, 166, 28);
          const pg = pill.addComponent(Graphics);
          pg.fillColor = rgb([255, 242, 232], 252);
          pg.roundRect(-83, -14, 166, 28, 14);
          pg.fill();
          pg.strokeColor = rgb(COLOR.coral, 220);
          pg.lineWidth = 1.8;
          pg.roundRect(-83, -14, 166, 28, 14);
          pg.stroke();
          const lockLblNode = this.makeLabel(pill, '收别类' + lockLeft + '件 · ' + sec + 's', 0, 0, 14, COLOR.coral, 158);
          this.binLockLabels[p] = lockLblNode.getComponent(Label);
          n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
            if (this.isGamePaused()) return;
            ev.propagationStopped = true;
            AudioManager.play('pet');
            this.shakeBin(p);
            this.flashHint(
              '懒猫占着「' + styleOf(spec.category).name + '」打盹！① 往其它箱收 ' + lockLeft + ' 件立刻吵醒 ② 等 ' + Math.max(1, Math.ceil(this.binNapTimers[p])) + ' 秒自然睡醒 ③ 5连收/汤圆大招一键唤醒',
              3.8,
            );
          });
        } else {
          const pill = this.makeNode('count', n, 0, -BIN_H / 2 + 10, 106, 26);
          const pg = pill.addComponent(Graphics);
          pg.fillColor = rgb(COLOR.cream, 248);
          pg.roundRect(-53, -13, 106, 26, 13);
          pg.fill();
          pg.strokeColor = rgb(COLOR.wood, 130);
          pg.lineWidth = 1.5;
          pg.roundRect(-53, -13, 106, 26, 13);
          pg.stroke();
          const ratio = spec.capacity > 0 ? clamp(q.fills[e] / spec.capacity, 0, 1) : 0;
          if (ratio > 0) {
            pg.fillColor = rgb(COLOR.sage, 165);
            pg.roundRect(-49, -9, Math.max(16, 98 * ratio), 18, 9);
            pg.fill();
          }
          this.makeLabel(pill, q.fills[e] + ' / ' + spec.capacity, 0, 0, 17, COLOR.text, 96);
        }
      } else {
        const st = styleOf(spec.category);
        const g = n.addComponent(Graphics);
        g.fillColor = rgb(st.color);
        g.roundRect(-BIN_W / 2, -BIN_H / 2, BIN_W, BIN_H, 20);
        g.fill();
        this.makeLabel(n, st.name, 0, 24, 28, COLOR.cream, BIN_W - 12);
        this.makeLabel(n, q.fills[e] + ' / ' + spec.capacity, 0, -22, 24, COLOR.cream, BIN_W - 12);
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
    const PILL_W = 162;
    const PILL_H = 30;
    const GAP = 12;
    const CAP_W = 56;
    const CAP_GAP = 8;
    const rowY = BIN_Y - BIN_H / 2 - 26;

    const pillsW = queued.length * PILL_W + (queued.length - 1) * GAP;
    const startX = -(CAP_W + CAP_GAP + pillsW) / 2;
    this.makeStickerLabel(root, '接下来', startX + CAP_W / 2, rowY, 17, COLOR.brown, COLOR.cream, 3, CAP_W + 10);

    for (let k = 0; k < queued.length; k++) {
      const e = queued[k];
      const spec = q.specs[e];
      const st = styleOf(spec.category);
      const cx = startX + CAP_W + CAP_GAP + PILL_W / 2 + k * (PILL_W + GAP);
      const n = this.makeNode('queue' + k, root, cx, rowY, PILL_W, PILL_H);
      const g = n.addComponent(Graphics);
      g.fillColor = rgb(COLOR.cream, 232);
      g.roundRect(-PILL_W / 2, -PILL_H / 2, PILL_W, PILL_H, PILL_H / 2);
      g.fill();
      g.strokeColor = rgb(COLOR.wood, 95);
      g.lineWidth = 1.5;
      g.roundRect(-PILL_W / 2, -PILL_H / 2, PILL_W, PILL_H, PILL_H / 2);
      g.stroke();
      g.fillColor = rgb(st.color);
      g.circle(-PILL_W / 2 + 16, 0, 6);
      g.fill();
      const short = st.name.replace('箱', '');
      this.makeLabel(n, short + ' ' + q.fills[e] + '/' + spec.capacity, 8, 0, 17, COLOR.text, PILL_W - 32);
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
      const tangle = state.tangleOf(i);
      const mysteryHidden = state.isMysteryHidden(i);
      const mysteryPeeked = state.isMysteryPeeked(i);
      const boxTrap = state.isBoxTrapped(i);
      const matchable = !blocked && !boxTrap && tangle <= 0 && !locked && state.bins.canAccept(spec.category);
      const key =
        Math.round(spec.x) + ',' + Math.round(spec.y) + ',' + spec.layer + ',' +
        (blocked ? 1 : 0) + ',' + (locked ? 1 : 0) + ',' + (matchable ? 1 : 0) + ',' + tangle + ',' + (mysteryHidden ? 1 : 0) + ',' + (mysteryPeeked ? 1 : 0) + ',' + (boxTrap ? 1 : 0);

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
      this.drawItemBody(n, spec.category, spec.type, w, h, blocked, spec.key === true, locked, false, true, spec.layer, matchable, mysteryHidden, tangle, spec.magnet === true, boxTrap, mysteryPeeked);
      n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        ev.propagationStopped = true;
        this.onTapItem(i);
      });
      n.setSiblingIndex(idx);
      this.boardCache.set(i, { node: n, stateKey: key });
    }
  }

  /**
   * 彻底告别方框！透明手绘物品直接落在地毯上：
   * - 底层：极柔和椭圆地面接触影 (+ 可直收时的暖阳微光圈)；
   * - 中层：原始水彩透明 PNG，被压住时直接用 Sprite.color 柔和压暗并缩至 0.94，完全保留物品自然轮廓；
   * - 顶层：仅关键物品右上角一枚小巧金星。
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
    mysteryHidden = false,
    tangleCount = 0,
    isMagnet = false,
    boxTrap = false,
    mysteryPeeked = false,
  ) {
    // 1. 有机柔和底影 / 光晕（无方形边框！）
    if (withShadow || matchableCue || readyHighlight) {
      const under = this.makeNode('under', n, 0, 0, w, h);
      const ug = under.addComponent(Graphics);
      if (readyHighlight) {
        ug.fillColor = new Color(142, 206, 146, 82);
        ug.circle(0, 0, Math.min(w, h) * 0.46);
        ug.fill();
      } else if (matchableCue) {
        // 对应箱子同色柔光底环：扫一眼就知道能直接入哪只箱子，杜绝分类误判！
        const catCol = styleOf(category).color;
        ug.fillColor = new Color(catCol[0], catCol[1], catCol[2], 78);
        ug.circle(0, -2, Math.min(w, h) * 0.48);
        ug.fill();
        ug.strokeColor = new Color(catCol[0], catCol[1], catCol[2], 185);
        ug.lineWidth = 3;
        ug.circle(0, -2, Math.min(w, h) * 0.48);
        ug.stroke();
      }
      if (withShadow) {
        const sdy = -h * 0.34 - Math.min(2, layer) * 2;
        ug.fillColor = new Color(108, 72, 46, blocked ? 28 : 54);
        ug.ellipse(3, sdy, w * 0.35, h * 0.14);
        ug.fill();
      }
    }

    // 2A. 神秘盲盒纸箱（被压住未揭晓时以暖牛皮封口包裹呈现；点一下可摇盒探测类别并盖彩色提示角标！）
    if (mysteryHidden) {
      const boxSz = Math.round(Math.min(w, h) * 0.78);
      const catSt = styleOf(category);
      const parcel = this.makeNode('mysteryBox', n, 0, 0, boxSz, boxSz);
      const pg = parcel.addComponent(Graphics);
      pg.fillColor = new Color(196, 158, 114, 240);
      pg.roundRect(-boxSz / 2, -boxSz / 2, boxSz, boxSz, 16);
      pg.fill();
      pg.strokeColor = mysteryPeeked ? rgb(catSt.color, 245) : new Color(132, 94, 62, 210);
      pg.lineWidth = mysteryPeeked ? 3 : 2;
      pg.roundRect(-boxSz / 2, -boxSz / 2, boxSz, boxSz, 16);
      pg.stroke();
      // 封箱纸胶带横条（摇盒探测后自动透出对应箱子类别色）
      pg.fillColor = mysteryPeeked ? rgb(catSt.color, 210) : new Color(246, 232, 202, 215);
      pg.rect(-boxSz / 2 + 4, -8, boxSz - 8, 16);
      pg.fill();
      this.makeLabel(parcel, '?', 0, 0, 34, COLOR.text, boxSz);
      if (mysteryPeeked) {
        // 放左上角（上层遮挡物多偏右下，左上角始终露出），一眼看清探测出的类别！
        const clue = this.makeNode('peekClue', n, -boxSz * 0.34, boxSz * 0.34, 30, 30);
        const cg = clue.addComponent(Graphics);
        cg.fillColor = rgb(catSt.color, 250);
        cg.circle(0, 0, 14);
        cg.fill();
        cg.strokeColor = rgb(COLOR.cream, 245);
        cg.lineWidth = 2;
        cg.circle(0, 0, 14);
        cg.stroke();
        this.makeLabel(clue, catSt.name.slice(0, 1), 0, 0, 14, [255, 253, 249], 26);
      }
      return;
    }

    // 2B. 透明手绘贴图直出 + 有机变暗（绝不盖黑方块！）
    const sf = this.spriteOf(type);
    const drawScale = blocked ? 0.93 : 1.0;
    const dw = Math.round(w * drawScale);
    const dh = Math.round(h * drawScale);

    if (sf) {
      const art = this.makeNode('art', n, 0, 0, dw, dh);
      const sp = art.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.CUSTOM;
      sp.spriteFrame = sf;
      if (blocked) sp.color = new Color(142, 126, 114, 222);
      else if (locked) sp.color = new Color(188, 180, 172, 218);
      else sp.color = new Color(255, 255, 255, 255);
      const t = art.getComponent(UITransform);
      if (t) t.setContentSize(dw, dh);
    } else {
      const base = this.makeNode('fallback', n, 0, 0, dw, dh);
      const g = base.addComponent(Graphics);
      g.fillColor = rgb(styleOf(category).color, blocked ? 140 : 235);
      g.circle(0, 0, dw * 0.42);
      g.fill();
      this.makeLabel(n, ITEM_NAME[type] || type, 0, 0, 22, COLOR.text, dw);
    }

    // 3. 毛线团缠绕特效（交叉暖橙毛线丝带 + 剩余层数徽章）
    if (tangleCount > 0) {
      const yarn = this.makeNode('yarnWrap', n, 0, 0, dw, dh);
      const yg = yarn.addComponent(Graphics);
      const rad = dw * 0.36;
      yg.strokeColor = rgb([238, 122, 68], 235);
      yg.lineWidth = tangleCount >= 2 ? 6 : 4.5;
      yg.moveTo(-rad, -rad * 0.65);
      yg.lineTo(rad, rad * 0.65);
      yg.moveTo(-rad, rad * 0.65);
      yg.lineTo(rad, -rad * 0.65);
      if (tangleCount >= 2) {
        yg.moveTo(-rad * 0.9, 0);
        yg.lineTo(rad * 0.9, 0);
      }
      yg.stroke();
      const badge = this.makeNode('yarnBadge', n, -w * 0.3, h * 0.3, 28, 28);
      const bg = badge.addComponent(Graphics);
      bg.fillColor = rgb([238, 122, 68]);
      bg.circle(0, 0, 13);
      bg.fill();
      bg.strokeColor = rgb(COLOR.cream, 240);
      bg.lineWidth = 2;
      bg.circle(0, 0, 13);
      bg.stroke();
      this.makeLabel(badge, String(tangleCount), 0, 0, 15, COLOR.cream, 24);
    }

    // 3B. 猫薄荷磁吸徽章（直收进箱自动双收！）
    if (isMagnet && !mysteryHidden) {
      const mag = this.makeNode('magBadge', n, w * 0.24, -h * 0.3, 46, 20);
      const mg = mag.addComponent(Graphics);
      mg.fillColor = rgb([92, 178, 128], 245);
      mg.roundRect(-23, -10, 46, 20, 10);
      mg.fill();
      mg.strokeColor = rgb(COLOR.cream, 240);
      mg.lineWidth = 1.5;
      mg.roundRect(-23, -10, 46, 20, 10);
      mg.stroke();
      this.makeLabel(mag, '磁吸', 0, 0, 12, COLOR.cream, 44);
    }

    // 3C. 煤球扣盖纸箱陷阱（先点一次拍飞纸箱，再收物品！）
    if (boxTrap && !mysteryHidden) {
      const bxSz = Math.round(Math.min(w, h) * 0.8);
      const lid = this.makeNode('boxTrapLid', n, 0, 2, bxSz, bxSz);
      const lg = lid.addComponent(Graphics);
      lg.fillColor = new Color(214, 172, 122, 232);
      lg.roundRect(-bxSz / 2, -bxSz / 2, bxSz, bxSz * 0.86, 14);
      lg.fill();
      lg.strokeColor = new Color(138, 92, 54, 225);
      lg.lineWidth = 2.2;
      lg.roundRect(-bxSz / 2, -bxSz / 2, bxSz, bxSz * 0.86, 14);
      lg.stroke();
      // 可爱猫耳箱盖装饰
      lg.fillColor = new Color(214, 172, 122, 238);
      lg.moveTo(-bxSz * 0.34, bxSz * 0.34);
      lg.lineTo(-bxSz * 0.18, bxSz * 0.56);
      lg.lineTo(-bxSz * 0.04, bxSz * 0.34);
      lg.close();
      lg.fill();
      lg.moveTo(bxSz * 0.04, bxSz * 0.34);
      lg.lineTo(bxSz * 0.18, bxSz * 0.56);
      lg.lineTo(bxSz * 0.34, bxSz * 0.34);
      lg.close();
      lg.fill();
      const tag = this.makeNode('boxTrapTag', n, 0, -bxSz * 0.12, 52, 22);
      const tg = tag.addComponent(Graphics);
      tg.fillColor = rgb(COLOR.coral, 240);
      tg.roundRect(-26, -11, 52, 22, 11);
      tg.fill();
      this.makeLabel(tag, '拍开', 0, 0, 13, COLOR.cream, 48);
    }

    // 4. 关键物品右上角小巧金星
    if (isKey) {
      const badge = this.makeNode('keyStar', n, w * 0.32, h * 0.32, 24, 24);
      const kg = badge.addComponent(Graphics);
      kg.fillColor = rgb([248, 194, 58]);
      kg.strokeColor = rgb(COLOR.cream, 240);
      kg.lineWidth = 2;
      this.starPoints(kg, 0, 0, 10);
      kg.fill();
      kg.stroke();
    }
  }

  private slotLayout(): { size: number; gap: number; cap: number; totalBoxes: number } {
    const cap = this.state ? this.state.slots.capacity : 5;
    const lockedExtra = this.state && this.state.binsToUnlockSlot > 0 ? 1 : 0;
    const totalBoxes = cap + lockedExtra;
    if (totalBoxes <= 5) return { size: SLOT_SIZE, gap: 16, cap, totalBoxes };
    const gap = 12;
    const size = Math.floor((624 - (totalBoxes - 1) * gap) / totalBoxes);
    return { size, gap, cap, totalBoxes };
  }

  private drawSlots(root: Node, state: GameState) {
    const L = this.slotLayout();
    const cap = L.cap;
    const totalBoxes = L.totalBoxes;
    const size = L.size;
    const gap = L.gap;
    const totalW = totalBoxes * size + (totalBoxes - 1) * gap;
    const labelY = SLOT_Y + size / 2 + 26;

    const used = state.slots.used;
    const isFull = used >= cap;
    const isAlmostFull = used === cap - 1;
    const labelColor: [number, number, number] = isFull
      ? COLOR.coral
      : isAlmostFull
        ? [206, 128, 18]
        : COLOR.brown;
    const pawTip = state.binsToUnlockSlot > 0 ? '  ·  猫爪封槽(满' + state.binsToUnlockSlot + '箱开)' : '';
    const warnTip = isFull ? '（已满!）' : isAlmostFull ? ' · 仅剩最后1格!' : '';
    this.makeLabel(root, '暂存槽  ' + used + ' / ' + cap + warnTip + pawTip, 0, labelY, 19, labelColor, 580);

    const fightLocked = !!this.cat && this.cat.isInputLocked;

    for (let s = 0; s < cap; s++) {
      const cx = -totalW / 2 + size / 2 + s * (size + gap);
      const n = this.makeNode('slot' + s, root, cx, SLOT_Y, size, size);
      // 柔和凹陷米杏口袋（剩余最后 1 格时亮起醒目黄色空间预警！）
      const pocket = this.makeNode('pocket', n, 0, 0, size, size);
      const pg = pocket.addComponent(Graphics);
      const idx = state.slots.slots[s];
      const spec = idx >= 0 ? state.items[idx] : null;
      const canPlace = !!(spec && state.bins.canAccept(spec.category) && !fightLocked);
      const isLastWarnPocket = isAlmostFull && idx < 0;
      pg.fillColor = canPlace
        ? new Color(230, 246, 228, 225)
        : isLastWarnPocket
          ? new Color(255, 246, 198, 244)
          : new Color(242, 229, 208, 195);
      pg.roundRect(-size / 2, -size / 2, size, size, 20);
      pg.fill();
      if (canPlace) {
        pg.strokeColor = rgb(COLOR.sage, 230);
        pg.lineWidth = 2.5;
        pg.roundRect(-size / 2, -size / 2, size, size, 20);
        pg.stroke();
      } else if (isLastWarnPocket) {
        pg.strokeColor = new Color(234, 166, 36, 250);
        pg.lineWidth = 3;
        pg.roundRect(-size / 2, -size / 2, size, size, 20);
        pg.stroke();
        this.makeLabel(n, '最后1格', 0, 0, 15, [196, 120, 14], size - 10);
      } else if (isFull && idx < 0) {
        pg.strokeColor = rgb(COLOR.coral, 160);
        pg.lineWidth = 1.8;
        pg.roundRect(-size / 2, -size / 2, size, size, 20);
        pg.stroke();
      }

      if (spec) {
        this.drawItemBody(n, spec.category, spec.type, size * 0.88, size * 0.88, !canPlace, spec.key === true, fightLocked, false, false);
        if (canPlace) {
          const tag = this.makeNode('readyTag', n, 0, -size / 2 + 10, 48, 20);
          const tg = tag.addComponent(Graphics);
          tg.fillColor = rgb(COLOR.sage);
          tg.roundRect(-24, -10, 48, 20, 10);
          tg.fill();
          this.makeLabel(tag, '可收', 0, 0, 13, COLOR.cream, 46);
        }
        n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
          ev.propagationStopped = true;
          this.onTapSlot(s);
        });
      }
    }

    // 猫爪封印的第 5 格暂存槽
    if (state.binsToUnlockSlot > 0) {
      const cx = -totalW / 2 + size / 2 + cap * (size + gap);
      const lockedNode = this.makeNode('lockedSlot', root, cx, SLOT_Y, size, size);
      const lg = lockedNode.addComponent(Graphics);
      lg.fillColor = new Color(236, 222, 204, 215);
      lg.roundRect(-size / 2, -size / 2, size, size, 20);
      lg.fill();
      lg.strokeColor = rgb(COLOR.coral, 165);
      lg.lineWidth = 2;
      lg.roundRect(-size / 2, -size / 2, size, size, 20);
      lg.stroke();
      const faceSf = this.catFrames['tux_face'] || this.catFrames['cow_face'];
      if (faceSf) {
        const fn = this.makeNode('pawCat', lockedNode, 0, 10, 52, 52);
        const fsp = fn.addComponent(Sprite);
        fsp.sizeMode = Sprite.SizeMode.CUSTOM;
        fsp.spriteFrame = faceSf;
        const ft = fn.getComponent(UITransform);
        if (ft) ft.setContentSize(52, 52);
      }
      this.makeLabel(lockedNode, '满' + state.binsToUnlockSlot + '箱开', 0, -size / 2 + 16, 13, COLOR.coral, size - 6);
      lockedNode.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
        if (this.isGamePaused()) return;
        ev.propagationStopped = true;
        AudioManager.play('cat');
        this.flashHint('这格暂存槽被调皮猫爪盖住啦！装满 ' + state.binsToUnlockSlot + ' 只箱子就会自动缩回~', 2.6);
      });
    }

    if (state.status === 'playing' && !fightLocked) {
      const showAd = state.canGrantTemporarySlots() && this.canShowAdEntry() && !this.adLoading;
      if (showAd) {
        this.makeAssistButton(root, '撤回', state.undosLeft, -234, ASSIST_Y, 144, 42, [234, 245, 254], [116, 170, 214], [54, 108, 156], [78, 146, 204], () => this.onTapUndo());
        this.makeAssistButton(root, '提示', this.hintsLeft, -78, ASSIST_Y, 144, 42, [255, 246, 218], [234, 174, 62], [172, 102, 22], [236, 158, 42], () => this.onTapSmartHint());
        this.makeAssistButton(root, '整理', state.shufflesLeft, 78, ASSIST_Y, 144, 42, [234, 248, 236], [118, 186, 126], [56, 128, 68], [96, 176, 106], () => this.onTapShuffle());
        this.makeMiniButton(root, '广告+1格', 234, ASSIST_Y, 144, 42, () => this.onWatchAd(), [254, 236, 198], COLOR.caramel);
      } else {
        this.makeAssistButton(root, '撤回', state.undosLeft, -196, ASSIST_Y, 176, 44, [234, 245, 254], [116, 170, 214], [54, 108, 156], [78, 146, 204], () => this.onTapUndo());
        this.makeAssistButton(root, '提示', this.hintsLeft, 0, ASSIST_Y, 176, 44, [255, 246, 218], [234, 174, 62], [172, 102, 22], [236, 158, 42], () => this.onTapSmartHint());
        this.makeAssistButton(root, '整理', state.shufflesLeft, 196, ASSIST_Y, 176, 44, [234, 248, 236], [118, 186, 126], [56, 128, 68], [96, 176, 106], () => this.onTapShuffle());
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
    mg.fillColor = new Color(64, 46, 34, 130);
    mg.rect(-maskW / 2, -maskH / 2, maskW, maskH);
    mg.fill();
    mask.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
    });

    const panel = this.makeNode('panel', root, 0, 26, 568, 504);
    this.drawSoftCardGraphics(panel, 568, 504, 32, [255, 253, 248], 255, COLOR.wood, 95);

    if (won) {
      const stars = state.stars();
      const winTitle = this.isDailyMode
        ? '今日客厅完成！'
        : this.isSpeedRushMode
          ? '极速大扫除成功！'
          : this.isEndlessMode
            ? '第 ' + this.endlessRound + ' 轮通过！'
            : this.isNightmareMode
              ? '噩梦通关！(×2鱼干)'
              : '整理完成！';
      this.makeLabel(panel, winTitle, 0, 178, 40, COLOR.text, 500);
      this.drawStarRow(panel, 0, 106, 26, stars, 3);
      const rewardStr = this.lastWinFish > 0 ? '  ·  获得 +' + this.lastWinFish + ' 小鱼干' : '';
      this.makeLabel(panel, '操作 ' + state.moveCount + ' 次 · 峰值 ' + state.peakSlots + ' 格' + rewardStr, 0, 38, 20, COLOR.caramel, 540);

      if (this.isDailyMode) {
        this.makeLabel(panel, '每日打卡连续第 ' + SaveManager.get().dailyStreak + ' 天！明天见~', 0, -10, 19, COLOR.sage, 520);
        this.makeButton(panel, '返回首页', -128, -106, 216, 74, () => { AudioManager.play('tap'); this.showHome(); });
        this.makeMiniButton(panel, '再玩一次', 128, -106, 216, 74, () => { AudioManager.play('tap'); this.startDailyChallenge(); });
      } else if (this.isSpeedRushMode) {
        const bestSec = SaveManager.get().speedBestSec;
        this.makeLabel(panel, '本次用时 ' + this.speedElapsed.toFixed(1) + ' 秒 · 最快纪录 ' + bestSec.toFixed(1) + ' 秒', 0, -10, 19, COLOR.sage, 520);
        this.makeButton(panel, '再来一局', -128, -106, 216, 74, () => { AudioManager.play('tap'); this.startSpeedRush(); });
        this.makeMiniButton(panel, '返回首页', 128, -106, 216, 74, () => { AudioManager.play('tap'); this.showHome(); });
      } else if (this.isEndlessMode) {
        this.makeLabel(panel, '无尽客厅历史最高：第 ' + SaveManager.get().endlessBestRound + ' 轮', 0, -10, 19, COLOR.sage, 520);
        this.makeButton(panel, '挑战第 ' + (this.endlessRound + 1) + ' 轮', -128, -106, 236, 74, () => { AudioManager.play('tap'); this.startEndlessChallenge(this.endlessRound + 1); });
        this.makeMiniButton(panel, '返回首页', 138, -106, 196, 74, () => { AudioManager.play('tap'); this.showHome(); });
      } else {
        const three = state.level.stars.three;
        let starTip = '完美三星，房间一尘不染！';
        if (stars < 3) {
          const reasons: string[] = [];
          if (state.peakSlots > three.maxPeakSlots) reasons.push('暂存槽峰值 ≤ ' + three.maxPeakSlots + ' 格');
          if (state.mischiefCount > three.maxMischief) reasons.push('不被猫捣乱');
          starTip = '三星条件：' + (reasons.length > 0 ? reasons.join(' 且 ') : '更少占用暂存槽');
        }
        this.makeLabel(panel, starTip, 0, -14, 19, stars === 3 ? COLOR.sage : COLOR.brown, 520);

        if (this.levelIndex + 1 < this.levels.length) {
          this.makeButton(panel, '下一关', -128, -104, 216, 74, () => { AudioManager.play('tap'); this.startLevel(this.levelIndex + 1, this.isNightmareMode); });
          this.makeMiniButton(panel, '重玩本关', 128, -104, 216, 74, () => { AudioManager.play('tap'); this.startLevel(this.levelIndex, this.isNightmareMode); });
        } else {
          this.makeLabel(panel, '已通关全部主线关卡！', 0, -54, 24, COLOR.sage, 500);
          this.makeButton(panel, '每日客厅', -128, -120, 216, 72, () => { AudioManager.play('tap'); this.startDailyChallenge(); });
          this.makeMiniButton(panel, '重玩本关', 128, -120, 216, 72, () => { AudioManager.play('tap'); this.startLevel(this.levelIndex, this.isNightmareMode); });
        }
      }
      this.makeMiniButton(panel, '返回首页', -100, -196, 166, 42, () => { AudioManager.play('tap'); this.showHome(); });
      this.makeMiniButton(panel, '选关页', 100, -196, 166, 42, () => { AudioManager.play('tap'); this.showLevelSelect(); });
    } else {
      const timeOut = this.isSpeedRushMode && this.speedTimeLeft <= 0;
      this.makeLabel(panel, timeOut ? '时间到啦！' : '没有地方放了', 0, 162, 42, COLOR.text, 500);
      this.makeLabel(panel, timeOut ? '差一点点就收完了，多触发满箱 +5 秒！' : '暂存槽已满，暂时没有可入箱的物品', 0, 92, 21, COLOR.brown, 520);
      if (this.adLoading) {
        this.makeLabel(panel, '正在加载广告…', 0, -34, 24, COLOR.text, 460);
        return;
      }
      this.makeButton(panel, '重玩本关', 0, -2, 290, 78, () => {
        AudioManager.play('tap');
        if (this.isDailyMode) this.startDailyChallenge();
        else if (this.isSpeedRushMode) this.startSpeedRush();
        else if (this.isEndlessMode) this.startEndlessChallenge(this.endlessRound);
        else this.startLevel(this.levelIndex, this.isNightmareMode);
      });
      if (!timeOut && state.canRevive() && this.canShowAdEntry()) {
        this.makeAdButton(panel, '看广告 +1 格，接着玩', 0, -104, 290, 56, () => this.onWatchAd());
      } else if (!timeOut && state.bonusSlots > 0 && this.canShowAdEntry()) {
        this.makeLabel(panel, '本关的看广告复活机会已用完', 0, -104, 19, COLOR.wood, 480);
      }
      this.makeMiniButton(panel, '返回首页', -100, -192, 166, 42, () => { AudioManager.play('tap'); this.showHome(); });
      this.makeMiniButton(panel, '选关页', 100, -192, 166, 42, () => { AudioManager.play('tap'); this.showLevelSelect(); });
    }
  }

  // ===================== 柔美手绘 UI 绘制工具 =====================

  /** 轻盈奶白卡片：双层柔和暖影 + 纸面圆角 + 1.5px 极细温润边线（彻底告别粗棕框） */
  private drawSoftCardGraphics(
    node: Node,
    w: number,
    h: number,
    r: number,
    fill: [number, number, number],
    fillAlpha = 250,
    border: [number, number, number] = COLOR.wood,
    borderAlpha = 95,
    borderW = 1.5,
  ) {
    const g = node.addComponent(Graphics);
    g.fillColor = new Color(110, 72, 44, 22);
    g.roundRect(-w / 2 - 2, -h / 2 - 9, w + 4, h + 4, r + 2);
    g.fill();
    g.fillColor = new Color(110, 72, 44, 34);
    g.roundRect(-w / 2, -h / 2 - 4, w, h, r);
    g.fill();
    g.fillColor = rgb(fill, fillAlpha);
    g.roundRect(-w / 2, -h / 2, w, h, r);
    g.fill();
    if (borderAlpha > 0) {
      g.strokeColor = rgb(border, borderAlpha);
      g.lineWidth = borderW;
      g.roundRect(-w / 2, -h / 2, w, h, r);
      g.stroke();
    }
  }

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
    wrap = false,
    align: 'center' | 'left' | 'right' = 'center',
  ): Node {
    const lh = lineHeight || size + 6;
    const n = this.makeNode('label', parent, x, y, maxWidth, wrap ? lh * 2 + 4 : lh + 4);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = lh;
    l.color = rgb(color);
    // 彻底禁止 Cocos 默认 Overflow.NONE 导致长文本冲出按钮/卡片/屏幕！
    if (wrap) {
      l.overflow = Label.Overflow.RESIZE_HEIGHT;
      l.enableWrapText = true;
    } else {
      l.overflow = Label.Overflow.SHRINK;
      l.enableWrapText = false;
    }
    if (align === 'left') l.horizontalAlign = Label.HorizontalAlign.LEFT;
    else if (align === 'right') l.horizontalAlign = Label.HorizontalAlign.RIGHT;
    else l.horizontalAlign = Label.HorizontalAlign.CENTER;
    return n;
  }

  /** 绘本贴纸描边字：暖白描边让标题直接浮在风景画上依然极清晰 */
  private makeStickerLabel(
    parent: Node,
    text: string,
    x: number,
    y: number,
    size: number,
    color: [number, number, number],
    outlineColor: [number, number, number],
    outlineW = 4,
    maxWidth = 600,
  ): Node {
    const n = this.makeLabel(parent, text, x, y, size, color, maxWidth);
    const ol = n.addComponent(LabelOutline);
    ol.color = rgb(outlineColor);
    ol.width = outlineW;
    return n;
  }

  /** 分色层次感策略按钮（独立底色 + 圆形剩余次数角标，区分撤回/提示/整理三大功能） */
  private makeAssistButton(
    parent: Node,
    title: string,
    count: number,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: [number, number, number],
    borderCol: [number, number, number],
    textCol: [number, number, number],
    badgeCol: [number, number, number],
    onClick: () => void,
  ): Node {
    const active = count > 0;
    const bgFill: [number, number, number] = active ? fill : [242, 237, 230];
    const bdCol: [number, number, number] = active ? borderCol : [198, 188, 176];
    const lblCol: [number, number, number] = active ? textCol : [162, 150, 138];
    const dotCol: [number, number, number] = active ? badgeCol : [188, 178, 166];

    const n = this.makeNode('assist_' + title, parent, x, y, w, h);
    this.drawSoftCardGraphics(n, w, h, h / 2, bgFill, 246, bdCol, active ? 195 : 115, active ? 1.8 : 1.4);
    this.makeLabel(n, title, -16, 0, 19, lblCol, w - 58);

    const badge = this.makeNode('countBadge', n, w / 2 - 26, 0, 26, 26);
    const bg = badge.addComponent(Graphics);
    bg.fillColor = rgb(dotCol, 245);
    bg.circle(0, 0, 12.5);
    bg.fill();
    this.makeLabel(badge, String(count), 0, 0, 14, [255, 253, 249], 22);

    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.94, 0.94, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
    return n;
  }

  private makeMiniButton(
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    onClick: () => void,
    fill: [number, number, number] = [255, 252, 246],
    textCol: [number, number, number] = COLOR.text,
  ): Node {
    const n = this.makeNode('miniBtn', parent, x, y, w, h);
    this.drawSoftCardGraphics(n, w, h, h / 2, fill, 240, COLOR.wood, 105, 1.5);
    this.makeLabel(n, text, 0, 0, 18, textCol, w - 10);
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
    this.drawSoftCardGraphics(n, w, h, h / 2, [255, 248, 232], 250, COLOR.honey, 210, 2);
    this.makeLabel(n, text, 0, 0, 22, COLOR.caramel, w - 12);
    n.on(Node.EventType.TOUCH_START, () => n.setScale(this.tmpVec.set(0.96, 0.96, 1)));
    n.on(Node.EventType.TOUCH_CANCEL, () => n.setScale(this.tmpVec.set(1, 1, 1)));
    n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => {
      ev.propagationStopped = true;
      n.setScale(this.tmpVec.set(1, 1, 1));
      onClick();
    });
    return n;
  }

  /** 蜂蜜暖橘饱满胶囊主按钮（柔和焦糖底座 + 顶部微高光 + 纯白字，无硬黑边框） */
  private makeButton(parent: Node, text: string, x: number, y: number, w: number, h: number, onClick: () => void): Node {
    const n = this.makeNode('btn', parent, x, y, w, h);
    const g = n.addComponent(Graphics);
    // 柔扩散暖影
    g.fillColor = new Color(186, 102, 34, 48);
    g.roundRect(-w / 2, -h / 2 - 9, w, h, h / 2);
    g.fill();
    // 焦糖底托
    g.fillColor = rgb(COLOR.caramel);
    g.roundRect(-w / 2, -h / 2 - 5, w, h, h / 2);
    g.fill();
    // 蜂蜜暖橘主体
    g.fillColor = rgb(COLOR.honey);
    g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    g.fill();
    // 顶部柔和奶油高光条
    g.fillColor = new Color(255, 245, 224, 72);
    g.roundRect(-w / 2 + 18, 6, w - 36, h * 0.34, h * 0.18);
    g.fill();

    this.makeLabel(n, text, 0, 1, 29, [255, 253, 249], w - 20);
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
