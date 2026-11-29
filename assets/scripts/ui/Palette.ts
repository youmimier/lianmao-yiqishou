// 占位美术用的颜色与文字。正式美术到位后,这个文件会被图片素材替代。
// 配色遵循 ART_GUIDE.md:低饱和、暖色。

/** 分类 → 显示名称与颜色(RGB) */
export const CATEGORY_STYLE: { [category: string]: { name: string; color: [number, number, number] } } = {
  toy: { name: '玩具箱', color: [226, 160, 120] },
  stationery: { name: '文具箱', color: [140, 165, 175] },
  tableware: { name: '餐具箱', color: [170, 190, 140] },
  // 备用分类(4~6 种分类时使用)
  book: { name: '书本箱', color: [190, 150, 160] },
  tool: { name: '工具箱', color: [180, 165, 120] },
  cloth: { name: '衣物箱', color: [150, 150, 190] },
};

/** 物品种类 → 中文名(占位图上显示的文字) */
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
  // 书本箱
  novel: '小说',
  comic: '漫画',
  album: '相册',
  magazine: '杂志',
  // 工具箱
  hammer: '锤子',
  screwdriver: '螺丝刀',
  wrench: '扳手',
  tape: '胶带',
  // 衣物箱
  tshirt: 'T恤',
  sock: '袜子',
  scarf: '围巾',
  cap: '帽子',
};

export const COLOR = {
  cream: [251, 246, 234] as [number, number, number],
  beige: [235, 221, 184] as [number, number, number],
  wood: [201, 165, 122] as [number, number, number],
  sage: [156, 175, 154] as [number, number, number],
  brown: [138, 107, 79] as [number, number, number],
  text: [90, 70, 50] as [number, number, number],
};

export function styleOf(category: string): { name: string; color: [number, number, number] } {
  return CATEGORY_STYLE[category] || { name: category, color: [200, 200, 200] };
}
