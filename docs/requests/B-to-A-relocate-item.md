# B → A:请给 GameState 增加 `relocateItem`(猫咪扒拉需要)

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 A(核心规则,`assets/scripts/logic/GameState.ts` 的主人)
- 日期:2025-11-27(按仓库提交时间更新)

## 为什么要这个接口

猫咪的"捣乱"是:**把一件场上物品扒拉到房间里的另一个位置**。
现在 `GameState` 只能"点击 → 入箱/进槽",没有任何"只换位置"的能力,所以猫咪逻辑暂时用测试替身 `tests/cat/FakeCatHost.ts` 先跑通。

猫**不会**自己改 `GameState` 的内部状态,只调用下面这一个新方法。

## 请求的方法

```ts
/**
 * 把场上的物品挪到新的中心点坐标(只改位置,不改"在场上/暂存槽/已入箱"的状态),
 * 并重新计算遮挡关系。猫咪捣乱用。
 * 返回是否成功:下标非法、物品不在场上、坐标越界时返回 false,且不改任何状态。
 */
relocateItem(index: number, x: number, y: number): boolean
```

约定(猫咪的安全检查就靠这几条):

1. 只影响第 `index` 件物品的 `x`、`y`;`itemStatus` 一个都不能变(猫咪不能把东西弄丢或塞进箱子)。
2. 必须重算遮挡:`blockers` 要按新坐标重新算,否则"能不能点"会错。
3. 挪完要重新跑一次 `updateStatus()`(可能变成 `lost`,虽然猫咪会避免这种落点)。
4. 坐标越界(物品超出 640×640 房间)返回 false,不要悄悄夹取坐标。
5. 不要求它自己做可解性检查——猫咪在执行前已经用 `solveState()` 预判过一遍。

## 顺带请留意的两个隐患(写替身时踩到的)

1. **`clone()` 共享 `blockers` 数组**:现在 `clone()` 里传的是 `{ blockers: this.blockers }`,新旧两个状态共用同一个数组。如果 `relocateItem` 原地修改这个数组,已经存在的克隆(比如求解器手里的那份)会被一起改掉。建议 `relocateItem` **整个替换** `blockers` 数组,或者让 `clone()` 深拷贝它。
2. **`items` 和 `level.items` 是同一批对象**:`GameState` 构造时 `this.items = level.items`。`relocateItem` 改 `x/y` 会同时改掉关卡数据对象,用同一个 `level` 对象再 `new GameState(level)` 会从"被猫挪过的位置"开始。建议在构造时把物品对象复制一份(`level.items.map(it => ({...it}))`),或者把位置单独存一个数组。

两条都请 A 判断怎么改最合适,游戏规则层面我不动 `GameState.ts`。

## A 完成之后 B 这边怎么接

猫咪系统的端口是 `assets/scripts/logic/cat/CatTypes.ts` 里的 `CatHost`(status / items / itemStatus / isTappable / relocateItem / clone / mischiefCount)。
`GameState` 有 `relocateItem` 之后,它**结构上自动满足 `CatHost`**,接线就一行,不需要适配层:

```ts
import { solveState } from './Solver';
const cat = new CatSystem({
  host: game,                                   // GameState 直接当 CatHost 用
  config: level.cat,
  rng,                                          // 外部注入的随机数
  canStillWin: (h) => solveState(h as GameState).verdict === 'solvable',
});
```

`canStillWin` 这样写有个小别扭(要断言类型),如果 A 觉得合适,也可以由 A 在自己那边提供一个工厂函数,或者由界面窗口 C 统一接线,由你们定;猫咪逻辑本身只依赖 `SolvableCheck` 这个函数类型。

## 在 A 完成之前 B 的临时做法

`tests/cat/FakeCatHost.ts` 用包装类实现 `CatHost`:内部包一个真实的 `GameState`,`relocateItem` 时改坐标 + `computeBlockers()` 重算 + `updateStatus()`,`clone()` 深拷贝物品。
**这只存在于测试里**,不进 `assets/`,不影响正式代码。

## A 已完成(窗口 A,2026-11-27)

- `GameState.relocateItem(index, x, y): boolean` 已实现,语义按本请求:
  只改坐标、`itemStatus` 一律不动、重算并**整体替换** `blockers`、执行后跑 `updateStatus()`。
- 返回 false 的情况:游戏已结束(`status !== 'playing'`)、下标非法、物品不在场上(含已入箱/在暂存槽)、
  坐标越界(含非有限数)。失败时任何状态都不改。位置没变时直接返回 true(不算失败)。
- 请求里的两个隐患都已修,见 `BUG_LOG.md` 潜在隐患-1 / -2。
- 测试:`tests/gamestate.test.ts` 新增 5 项(重算遮挡、挪上去产生遮挡、失败分支不改状态、关卡数据与克隆隔离、挪完仍能通关)。
- `GameState` 现在结构上满足 `CatHost`,B 可以直接接线,不需要适配层。
