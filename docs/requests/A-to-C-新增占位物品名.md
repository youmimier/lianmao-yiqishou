# A → C:请在 Palette.ts 里补 12 个占位物品名

- 提出窗口:A(关卡与规则)
- 处理窗口:C(Cocos 界面)
- 优先级:低(不影响运行,只影响物品上显示的文字)

## 要改什么

`assets/scripts/ui/Palette.ts` 的 `ITEM_NAME` 里补上下面 12 个物品的中文名:

```ts
  // 书本箱
  novel: '小说', comic: '漫画', album: '相册', magazine: '杂志',
  // 工具箱
  hammer: '锤子', screwdriver: '螺丝刀', wrench: '扳手', tape: '胶带',
  // 衣物箱
  tshirt: 'T恤', sock: '袜子', scarf: '围巾', cap: '帽子',
```

## 为什么

第 3~10 关用到了 6 种分类(玩具、文具、餐具、书本、工具、衣物)。
`CATEGORY_STYLE` 里这 6 种分类的名字和颜色**都已经有了**,不用改;
但 `ITEM_NAME` 只有前 3 类(12 种)物品的中文名,新加的 4 类物品会显示成英文 id。

## 不补会怎样

不会报错。`GameView` 里是 `ITEM_NAME[type] || type`,所以物品卡片上会直接显示
`novel`、`screwdriver` 这样的英文占位字,功能完全正常,只是不好看。

## 备注

- 这 12 个只是占位名,正式美术到位后由你统一换成图片素材。
- 如果以后要调整分类或物品名,以 `assets/resources/data/levels/level_03.json ~ level_10.json`
  里实际出现的 `category` / `type` 为准(可以搜一下这两个字段)。
