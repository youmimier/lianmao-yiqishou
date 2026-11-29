# 美术素材位置说明

这里的图片是**源图**,运行时用的是它们的副本。

| 源图(本目录) | 运行时副本(游戏读这里) | 用途 |
|---|---|---|
| `items/*.png` | `assets/resources/images/items/` | 24 种物品,文件名 = 关卡 JSON 的 `type` |
| `bins/*.png` | `assets/resources/images/bins/` | 6 种分类箱,文件名 = `category` |
| `cat/*.png` | `assets/resources/images/cat/` | 奶牛动作:idle / walk / mischief / runaway / face |
| `bg/room.jpg` | `assets/resources/images/bg/` | 客厅背景,720×1280 |

`物品总览.png`、`箱子总览.png`、`奶牛动作总览.png`、`bg/叠图测试.jpg` 只是对照图,游戏不读。

## 改动流程

1. 在这里改源图(或换新图)
2. **同步复制到对应运行时目录**,否则游戏里看到的还是旧图:
   ```bash
   cp docs/art/sprites/items/*.png assets/resources/images/items/
   cp docs/art/sprites/bins/*.png  assets/resources/images/bins/
   cp docs/art/sprites/cat/*.png   assets/resources/images/cat/
   cp docs/art/sprites/bg/room.jpg assets/resources/images/bg/
   ```
3. 在 Cocos 里等它重新导入,然后提交**两边**的改动

> 之所以保留两份而不是挪走:源图要留着改尺寸和加新物品,直接挪进 assets 会让美术改动和运行时耦合。
> 代价是每个文件多占一份体积(当前合计约 1.2MB),可以接受。

## 缺图会怎样

`GameView` 里每一处贴图都有回退:加载不到就退回代码画的色块/手绘图,**不会崩、不会空白**。
所以只替换一部分素材是安全的。
