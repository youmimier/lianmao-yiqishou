// 统一日系手绘绘本风色板（与 room.jpg / items / bins / cat 水彩原画严格对齐）。
// 原则：奶白留白 + 蜂蜜暖橘主色 + 淡珊瑚点缀 + 柔和可可墨色文字，克制用线、靠柔和阴影拉层次。

/** 分类 → 显示名称与柔和手绘标识色(RGB) */
export const CATEGORY_STYLE: { [category: string]: { name: string; color: [number, number, number] } } = {
  toy: { name: '玩具箱', color: [242, 168, 92] },
  stationery: { name: '文具箱', color: [124, 174, 194] },
  tableware: { name: '餐具箱', color: [148, 192, 138] },
  book: { name: '书本箱', color: [188, 154, 206] },
  tool: { name: '工具箱', color: [198, 172, 118] },
  cloth: { name: '衣物箱', color: [238, 152, 124] },
};

/** 物品种类 → 中文名 */
export const ITEM_NAME: { [type: string]: string } = {
  block: '积木',
  bear: '小熊',
  ball: '小球',
  car: '小车',
  pencil: '铅笔',
  scissors: '剪刀',
  notebook: '笔记本',
  eraser: '橡皮',
  cup: '杯子',
  plate: '盘子',
  spoon: '勺子',
  bowl: '碗',
  novel: '小说',
  comic: '漫画',
  album: '相册',
  magazine: '杂志',
  hammer: '锤子',
  screwdriver: '螺丝刀',
  wrench: '扳手',
  tape: '胶带',
  tshirt: 'T恤',
  sock: '袜子',
  scarf: '围巾',
  cap: '帽子',
};

export const COLOR = {
  /** 纯净奶白纸面 */
  cream: [255, 251, 244] as [number, number, number],
  /** 暖米杏底色 */
  beige: [248, 236, 216] as [number, number, number],
  /** 温润饼干木色（细描边与次要元素） */
  wood: [212, 178, 140] as [number, number, number],
  /** 薄荷鼠尾草绿（进度条、可收高亮、开状态） */
  sage: [130, 186, 134] as [number, number, number],
  /** 蜂蜜暖橘主色（核心行动按钮） */
  honey: [238, 154, 72] as [number, number, number],
  /** 蜂蜜深焦糖（按钮底托阴影） */
  caramel: [204, 118, 46] as [number, number, number],
  /** 暖桃珊瑚（猫咪提醒、爱心、角标） */
  coral: [234, 128, 108] as [number, number, number],
  /** 柔拿铁棕（副标题与温和提示） */
  brown: [148, 112, 86] as [number, number, number],
  /** 深可可墨色（主标题与正文，和手绘线条色完全一致） */
  text: [91, 58, 41] as [number, number, number],
};

export function styleOf(category: string): { name: string; color: [number, number, number] } {
  return CATEGORY_STYLE[category] || { name: category, color: [200, 188, 174] };
}
