// 核心逻辑层的数据类型。
// 注意:logic/ 目录下的文件必须是"纯 TypeScript",不能 import 'cc'(Cocos 引擎),
// 这样才能在没有 Cocos 的环境里自动测试。
// 另外:类型导入请写 `import type`,不要使用 enum 和"构造函数参数属性",
// 这是为了让 Node 能直接运行这些文件做测试,同时 Cocos 也能正常编译。

/** 物品默认尺寸(房间坐标系,单位 px) */
export const DEFAULT_ITEM_SIZE = 110;

/** 房间坐标系尺寸:原点在左上角,x 向右,y 向下 */
export const ROOM_WIDTH = 640;
export const ROOM_HEIGHT = 640;

/** 一件物品的关卡配置 */
export interface ItemSpec {
  /** 关卡内唯一编号,如 "i01" */
  id: string;
  /** 物品种类(对应 items.json 里的素材),如 "block" */
  type: string;
  /** 所属分类,如 "toy"。每个物品的分类固定 */
  category: string;
  /** 物品中心点坐标(房间坐标系) */
  x: number;
  y: number;
  /** 尺寸,不写则用默认值 */
  w?: number;
  h?: number;
  /** 层级:数字越大越在上面,会压住层级更低且重叠的物品 */
  layer: number;
  /**
   * 关键物品:被别的物品压住,而且属于"开局就要收"的分类。
   * 玩家必须先把上面的东西挪开才能推进,拿取顺序很关键。
   * 这个标记只描述关卡设计意图(校验工具会检查它确实被压住),
   * 界面可以据此加一个小提示;不写就是普通物品。
   */
  key?: boolean;
  /**
   * 神秘盲盒纸箱:被上层压住时以封口纸箱隐藏真实物品,
   * 直到上层物品被移开才“啪”地拆箱揭晓(增强中段关卡策略与惊喜感)。
   */
  mystery?: boolean;
  /**
   * 毛线团缠绕层数(1~3):被调皮猫缠住的物品不能直接拿取,
   * 每次成功将任意物品收进箱子都会解开 1 层毛线,解完弹出可点。
   */
  tangle?: number;
  /**
   * 猫薄荷磁吸物品(可选):成功直收进箱时,如果箱子还没满,
   * 会自动从暂存槽或场上再磁吸 1 件同类可拿物品一起入箱(双倍爽收)!
   */
  magnet?: boolean;
  /**
   * 煤球纸箱陷阱(可选):调皮煤球拿纸箱把物品扣住了!
   * 玩家必须先轻点 1 下把纸箱拍飞露出物品,第 2 下才能收进箱子。
   */
  boxTrap?: boolean;
}

/** 分类箱队列里的一项:某个分类的一只箱子 */
export interface BinSpec {
  category: string;
  /** 这只箱子能装几件 */
  capacity: number;
  /**
   * 懒猫占箱(可选,正整数):一只打盹小猫趴在箱子上睡觉,
   * 需要先往其它箱子收进 N 件物品才能吵醒小猫、解锁这只箱子。
   */
  locked?: number;
}

/**
 * 猫咪参数(关卡 JSON 的 cat 字段)。
 * 前四项必填;带 `?` 的是可选节奏参数,不写就用 logic/cat/CatTypes.ts 里的默认值。
 * 读取逻辑在窗口 B 的 `CatTypes.timingFromConfig()`:写成非法值会被忽略并回落默认值,
 * 这里的校验只是为了在编辑关卡时提前报错、给出可读的提示。
 */
export interface CatConfig {
  enabled: boolean;
  /** 两次捣乱判定的间隔范围(秒) */
  intervalMin: number;
  intervalMax: number;
  /** 每关最多捣乱次数 */
  maxMischief: number;

  /** 走到目标物品旁边的时间(默认 0.9 秒,>= 0) */
  walkSeconds?: number;
  /** 抬爪预警时间,玩家只能在这段时间点猫驱赶(默认 1.6 秒,>= 0.5) */
  prepareSeconds?: number;
  /** 扒拉动作时间(默认 0.5 秒,>= 0) */
  mischiefSeconds?: number;
  /** 逃跑动作时间(默认 0.9 秒,>= 0) */
  runAwaySeconds?: number;
  /** 找空位落点最多试几次(默认 40,整数 >= 1) */
  planAttempts?: number;
  /** 兜底落点最多试几次,每次都要跑一次求解器预判(默认 1,整数 >= 0,别调大) */
  fallbackAttempts?: number;
  /** 落点离原位至少多远(px,默认 60,>= 0) */
  minMoveDistance?: number;

  // ===== 多猫 + 猫打架(全部可选,不写就走 logic/cat 里的默认值)=====

  /** 同时在场的猫数量(默认 4,1~4 的整数;1 就是原来的单猫) */
  catCount?: number;
  /** 用哪几只猫(默认 ['cow','tux','grey','silver'];必须和素材前缀一致,英式 grey) */
  catIds?: string[];
  /** 本关要不要打架(默认 true;仅当 enabled 为真时有效) */
  catfightEnabled?: boolean;
  /** 每关最多打几次架(默认 1,>= 0 的整数) */
  catfightMaxPerLevel?: number;
  /** 开场后最早什么时候可能开打(秒,默认 45,>= 0) */
  catfightTriggerMin?: number;
  /** 最晚什么时候开打(秒,默认 75,>= catfightTriggerMin) */
  catfightTriggerMax?: number;
  /** 聚集预警时长,这期间点任意一只猫可取消(秒,默认 3,>= 0) */
  catfightWarnSeconds?: number;
  /** 开打动作时长,之后猫散开(秒,默认 0.8,>= 0) */
  catfightSeconds?: number;
  /** 打架打乱的物品件数下限(默认 3,>= 1 的整数) */
  catfightItemsMin?: number;
  /** 上限(默认 4,>= catfightItemsMin 的整数;场上没那么多可挪物品时按实际数量,不报错) */
  catfightItemsMax?: number;
  /** 每件物品最多试几个落点,每个都要过安全检查(默认 6,>= 1 的整数) */
  catfightAttemptsPerItem?: number;

  // ===== 四猫大暴走(全部可选,不写走 logic/cat 里的默认值;规则见 docs/requests/B-to-A-大暴走配置字段.md)=====

  /**
   * 打架方式(默认 'all'):
   * 'all' = 大暴走,打完把场上所有物品重新打乱(保留各自的 layer);
   * 'few' = 旧行为,只挪 3~4 件(件数由 catfightItemsMin/Max 决定)。
   * 'all' 打乱失败时也会回退成 catfightItemsMin/Max 范围内的小范围挪动。
   */
  catfightMode?: 'all' | 'few';
  /** 打乱被判"不可解"时的重试次数上限(默认 3,0~50 的整数;总节点预算会先耗尽,这里只是兜底) */
  catfightShuffleRetries?: number;
  /** 打乱后任意两件物品中心点的最小距离(px,默认 12,0~110;避免叠成一坨看不出是两件) */
  catfightMinCenterDist?: number;
}

/** 星级评价条件。三星要求同时满足,不满足三星再看两星,否则一星 */
export interface StarRule {
  /** 允许的猫咪捣乱次数上限 */
  maxMischief: number;
  /** 允许的暂存槽同时占用数上限(峰值) */
  maxPeakSlots: number;
}

export interface LevelData {
  id: number;
  /** 关卡主标题(选关页大字) */
  name: string;
  /** 关卡副标题(选关页小字说明)。可选:老关卡没写也能正常加载 */
  desc?: string;
  theme: string;
  /** 暂存槽数量 */
  slotCapacity: number;
  /**
   * 猫爪封槽(可选,正整数):开局有 1 格暂存槽被调皮猫爪盖住,
   * 需要先装满 N 只分类箱后猫爪才会缩回、解锁这格暂存槽。
   */
  lockedSlotBins?: number;
  /**
   * 限时挑战秒数(可选,正整数):极速大扫除模式使用,每满 1 箱 +5 秒。
   */
  timeLimitSeconds?: number;
  /** 同时显示的分类箱数量(第一版固定 3) */
  visibleBins: number;
  /** 分类箱队列,按顺序出场:前 visibleBins 只一开始就显示 */
  bins: BinSpec[];
  items: ItemSpec[];
  cat: CatConfig;
  stars: { two: StarRule; three: StarRule };
}

/** 物品当前所在位置 */
export type ItemStatus = 'board' | 'slot' | 'stored';

/** 游戏状态 */
export type GameStatus = 'playing' | 'won' | 'lost';

/** 取物品尺寸 */
export function itemW(spec: ItemSpec): number {
  return spec.w === undefined ? DEFAULT_ITEM_SIZE : spec.w;
}
export function itemH(spec: ItemSpec): number {
  return spec.h === undefined ? DEFAULT_ITEM_SIZE : spec.h;
}
