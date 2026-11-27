# 窗口 B:猫咪系统(纯逻辑)进度

最后更新:2025-11-27(阶段三,第二次提交:接到真实 GameState + 性能修复)

## 已完成

猫咪逻辑全部用**纯 TypeScript** 实现,`assets/scripts/logic/cat/` 下没有 `import 'cc'`、没有 enum、类型都用 `import type`,Node 可以直接跑测试。

**已经用真实 `GameState` 跑通**(A 已按 `docs/requests/B-to-A-relocate-item.md` 实现 `relocateItem`),测试替身 `tests/cat/FakeCatHost.ts` 已删除,测试走的就是正式代码路径。

### 1. 状态机(`logic/cat/CatSystem.ts`)

```
IDLE 待机 ──倒计时 20~30s──> WALK 走向目标 ──walkSeconds──> PREPARE_MISCHIEF 抬爪预警
     ──prepareSeconds──> MISCHIEF 扒拉 ──mischiefSeconds──> RUN_AWAY 逃跑 ──runAwaySeconds──> IDLE
```

- **时间完全外部传入**:只有 `update(dt)` 推进,不用 `setTimeout`、不用真实时钟,可以暂停、可以精确测试。
- 一次 `update` 传很大的 dt(切后台回来)会按状态顺序把时间追平;`update(0)`、负数、NaN 直接忽略。
- 状态变化都记成事件(`drainEvents()` 取走),界面窗口 C 按事件播动画即可。
- 默认时长:走动 0.9s、抬爪预警 1.6s、扒拉 0.5s、逃跑 0.9s(都可传入覆盖)。
- 也就是说**从判定到真正挪动物品至少 2.5 秒**,预警足够长。

### 2. 判定节奏与次数

- 间隔取 `level.cat.intervalMin ~ intervalMax`(现在是 20~30 秒),每次判定重新抽。
- 每关最多 `level.cat.maxMischief`(3 次);次数记在 `GameState.mischiefCount` 上(读档也不会超)。
- 次数用完后猫咪自己离场(`isGone`),不再判定;`enabled=false` 或 `maxMischief=0` 的关卡完全不动。
- 游戏胜负已分:猫咪立刻停止,进行中的捣乱取消。

### 3. 预警与驱赶

- 判定成功先进入 WALK + PREPARE_MISCHIEF 两段预警,**这期间点猫 = 驱赶**:猫逃跑、本次捣乱取消、物品一点不动。
- **驱赶也消耗一次机会**(2025-11-27 按你的决定改):每关 3 次机会,赶走一次就少一次,赶完 3 次猫就离场。
  被赶走不算"捣乱过一次",所以不影响星级(`GameState.mischiefCount` 只在真扒拉时 +1);机会数单独记在 `CatSystem.spent` 上。
- 扒拉动作已开始(MISCHIEF)再点就来不及了(`reason: 'too-late'`)。
- 待机时点猫没有反应,而且**不会重置倒计时**——否则玩家一直戳猫就能永远不触发捣乱。

### 4. 安全检查(`logic/cat/CatSafety.ts`)

选目标 + 选落点。三条硬规则:

| 规则 | 实现 |
|---|---|
| 只能扒拉场上、没被压住的物品 | `host.isTappable(i)`,暂存槽里和已入箱的都被排除 |
| 每次只影响一件物品、物品总数与去向不变 | 一次只 `relocateItem` 一件;慢路还会在克隆上比对 `itemStatus` 串 |
| 扒拉后不能死局 | 见下面的"快路 / 慢路" |

**快路(默认,不跑求解器)**:落点既不压住别人、也不被别人压住,也就是**一件遮挡关系都没改变**。
这种搬家之后场上能点的物品只多不少,局面只会更宽松,可以证明不会造成死局,所以不需要求解器。

**慢路(兜底,跑求解器)**:实在找不到空位(密集关卡的极端情况),才允许改变遮挡的落点,
这时用 `solveState()` 预判"搬完以后还能通关",`unsolvable` 和 `unknown`(搜索超限)一律当不安全,放弃本次捣乱。

- 落点随机(外部注入 rng),要求整件物品在房间内、离原位 ≥ 60px。
- 执行前**按同样的方式重新校验一次**:2.5 秒预警里玩家可能已经把目标物品收走了 → 取消(`reason: 'unsafe'`)。
- 找不到安全目标/落点:这次不捣乱,排下一次(`reason: 'no-candidate'`)。

> 为什么加"快路":一开始每个候选落点都跑求解器,实测在 30 件物品的关卡上一次判定要 **878ms**(会明显卡帧)。
> 改成"先找空位(纯几何、可证明安全),找不到才跑求解器"之后,10 个关卡的最慢一帧降到 **3.7ms**。

### 5. 依赖外部注入

- `rng: () => number`:随机数全部外部给,同一 seed 完全可复现,测试可断言每一条时间线。
- `canStillWin: (host) => boolean`:可解性预判,**只允许读、不许改传入的状态**;`unknown` 必须返回 false。
  生产环境写法 `(h) => solveState(h as GameState).verdict === 'solvable'`。

## 新增/修改的文件

```
新增  assets/scripts/logic/cat/CatTypes.ts      类型、CatHost 端口、时间参数、事件
新增  assets/scripts/logic/cat/CatSafety.ts     目标选择、落点采样、快路/慢路安全检查
新增  assets/scripts/logic/cat/CatSystem.ts     状态机 + 捣乱执行
新增  tests/cat/catHelpers.ts                   测试用的组装/推进/统计工具
新增  tests/cat/statemachine.test.ts            状态机与节奏 15 项
新增  tests/cat/mischief.test.ts                捣乱与安全检查 13 项
新增  docs/requests/B-to-A-relocate-item.md     给 A 的接口请求(A 已完成)
新增  docs/status/B.md                          本文件
追加  CHANGELOG.md / BUG_LOG.md
删除  tests/cat/FakeCatHost.ts                  GameState 有了 relocateItem,测试替身正式退休
```

没有改 `logic/` 下 A 的任何文件,没有改 `tests/` 下 A 的测试(只 import 了 `tests/helpers.ts` 里的 `makeLevel/makeItem/makeRng`)。

## 测试结果(真实输出)

```
$ ./tools/run.sh --test tests/*.test.ts tests/cat/*.test.ts
ℹ tests 66
ℹ pass 66
ℹ fail 0
ℹ duration_ms 1528.868154

$ ./tools/run.sh tools/check-levels.ts
全部 10 个关卡合格
```

猫咪部分 28 项,包括:

- 状态顺序 `IDLE → WALK → PREPARE_MISCHIEF → MISCHIEF → RUN_AWAY → IDLE`、判定间隔 20~30 秒、两次判定至少隔 20 秒
- 预警期间物品不动(WALK / PREPARE 两段都能点猫驱赶)、扒拉开始后点猫无效、待机点猫不重置倒计时也不扣机会
- 连续驱赶 3 次:机会 3→2→1→0,猫离场、物品全程没动、捣乱次数 0,之后 200 秒也不再出现
- **捣乱后物品总数不变、每件物品去向不变,只有一件换了位置**
- **捣乱后仍可解**(单项 + 随机关卡 15 个、共 45 次捣乱,每次之后都跑求解器)
- 构造"把 A 拖到 H 下面就会被压死、场上再无有效操作"的关卡,验证这种落点被拒绝、换空地放行
- 快路:空地落点不改变任何遮挡关系,搬完可点的物品只多不少
- 慢路:用 600×600 地毯盖住房间造出"没有空位"的局面,验证走求解器、且仍可解;预判说不可解时一步不动
- 被压住的物品、暂存槽里的物品都不能被扒;每关最多 3 次、用完后离场;关卡没开猫 / maxMischief=0 时不动
- 游戏结束后猫不再行动;一次大 dt 与多步推进结果一致

**真实 10 个关卡的冒烟测试**(把 cat 打开跑一遍,临时脚本,不入库):

```
level_01 捣乱3/3 单帧最慢0.8ms 仍可解=solvable
level_02 …3/3 …2.4ms…   level_03 …3/3 …0.3ms…
level_04 …3/3 …3.7ms…   level_05 …3/3 …0.1ms…
level_06 …3/3 …0.0ms…   level_07 …3/3 …0.1ms…
level_08 …3/3 …0.1ms…   level_09 …3/3 …0.1ms…
level_10 …3/3 …0.1ms…
全部关卡单帧最慢 3.7ms
```

## 需要别人配合

1. **C**:接界面时用 `new CatSystem({ host: game, config: level.cat, rng, canStillWin })`,
   每帧 `cat.update(dt)`,点猫 `cat.tap()`,`drainEvents()` 取事件播动画。细节见 `CatSystem.ts` 文件头注释。
2. **C / A**:`rng` 建议用 `Math.random` 包一层;`canStillWin` 用 `(h) => solveState(h as GameState).verdict === 'solvable'`。
   注意它会**同步**跑求解器,只有慢路(找不到空位)才会调用,正常情况下不花钱。
3. **A**:`COLLAB.md` 第 26 行的提交前检查是 `./tools/run.sh --test tests/*.test.ts`,**不包含 `tests/cat/`**,
   建议改成 `tests/*.test.ts tests/cat/*.test.ts`,否则猫咪测试不会被执行。这属于协作规则文件,我没擅自改。

## 界面接线(B 越界改动,已告知 C / M)

按用户要求,直接改了 `assets/scripts/ui/GameView.ts`(这个文件夹按 `COLLAB.md` 属于窗口 C):

- `startLevel()` 里和 `GameState` 一起建 `CatSystem`(换关/重开都重建)。
- 新增 `update(dt)`:推进猫咪 → 处理事件 → 画猫,每帧执行。
- 新增常驻的 `cat` 节点(在 `content` 之后,画在物品上面、点击先命中),三层 Graphics(警报圈/身体/五官)分开画,避免路径串色。
- `handleCatEvents()`:`mischief` 事件后 `refresh()` 一次,让物品出现在新位置。
- `onTapCat()`:点猫驱赶,提示"还剩 N 次机会";扒拉已经开始时提示"赶不上啦"。
- `drawCat(dt)`:按 `cat.state` 移动/画(待机在房间右下角、走向目标物品左下方、抬爪时套抖动警报圈、逃跑时跑向最近屏幕边缘、`isGone` 后隐藏);结算弹窗出现时隐藏。

**这一部分没在 Cocos 里运行过**(这台机器没有 Cocos),只做了语法检查(`node` 类型擦除)和逻辑层 79 项测试。
首次在 Mac 上跑第 8~10 关时,重点看:猫的画法是否被裁剪、点击是否能命中猫、物品被挪动后位置是否正确。

## 性能实测:第 10 关(42 件物品)猫咪判定要花多久

M 问的"performMischief 里 solveState 会不会卡一帧",用 `tests/cat/perf.test.ts` 量过了(读真实 `level_10.json`,
固定判定间隔 20 秒,`performance.now()` 计时,机器是这台 Linux 开发机):

| 场景 | 实测 |
|---|---|
| **真实路径:跑完整关 3 次捣乱** | 求解器调用 **0 次**;每次判定 0.06~0.07ms(纯几何找空位) |
| 裸求解一次当前局面(`solveState(game)`) | 4~5ms |
| 兜底单次(克隆 + 挪 + 求解),3 个落点 | 最慢 3.1ms |
| 兜底随机 30 个落点(含会被拒的) | 最慢 **33~34.5ms**,平均 3.0ms,被拒 0 个 |
| 若接线时额外做"当前局面可解"预检 | 每次判定额外 2.4~38.4ms(抖动很大) |

**结论**

1. **真实路径不会卡。** 第 10 关很空,猫每次都找得到"不改变遮挡"的空位,so 一次求解器都不用跑,判定成本 0.07ms。
2. **兜底路径(找不到空位才走)典型 2~3ms,偶尔 30~35ms。** 30~35ms ≈ 60fps 下的 2 帧,能感觉到轻微一顿,但每关最多发生 3 次,且只有"整个房间都被塞满"才会走到这条路。当前 10 个关卡都没出现。
3. **30~35ms 的尖峰不是搜索量造成的**:把节点上限从 200000 降到 15000,最慢仍是 35.9ms(见 `perf.test.ts` 第 5 组测量),更像是求解器每个节点都克隆整份 42 件物品状态产生的 GC 抖动。这属于 A 的 `Solver` 优化空间,不是猫咪这边能修的。
4. **理论尾巴还在**:如果兜底落点把局面变成无解/极难判定,DFS 会一直搜到 nodeLimit(200000)。这种情形在旧版 30 件物品的关卡上实测过一次 **878ms**,第 10 关的 30 个抽样里没出现(被拒 0 个)。风险真实存在,但目前触发不到。

**如果要彻底锁死成本,有 3 个方案(我还没改代码,等 M 决定)**

| 方案 | 做法 | 最坏成本 | 代价 |
|---|---|---|---|
| ① 只改接线参数(推荐) | 接线处写 `solveState(h as GameState, 15000)`,`unknown` 会被当不安全 | 最坏从 ~900ms 压到 ~60ms | 极密集关卡上猫会更常"放弃捣乱" |
| ② 兜底彻底不跑求解器 | 找不到空位就这次不捣乱 | 0ms | 猫永远不会改变遮挡,和 DEVELOPMENT_PLAN "只移到不会压住别人的位置"完全一致 |
| ③ 异步求解 | 把求解拆到多帧 | 0 单帧峰值 | 实现复杂、要处理"求解完局面已变",不建议现在做 |

我的建议:**先做 ①(改动只有接线一行,不碰逻辑)**,②留作后手。如果以后 A 优化了 `Solver`(比如不每个节点都克隆),①也可以撤掉。

## 待确认的设计问题(需要你拍板)

1. ~~驱赶可以 100% 躲掉捣乱~~ **已按你的决定改为"驱赶也消耗一次机会"**(2025-11-27)。
   剩下一个小问题:**被驱赶要不要也影响星级?**现在不影响 —— `stars()` 只看 `mischiefCount`(真被扒拉的次数),
   被赶走不扣星。如果你希望"猫来过一次就掉星",那就得让驱赶也 +1 `mischiefCount`(那属于 A 的星级规则,需要 A 同意)。
2. **捣乱现在不改遮挡**(快路优先):搬家不会压住别人,所以对"难度"没有影响,主要是打乱玩家的手感和位置记忆。
   如果希望猫真的能添乱,可以把 `CatTiming.fallbackAttempts` 调大(会更常走慢路),代价是判定那一帧要跑求解器。

## 下一步

- 等 C 接界面后,回来根据实际观感调 `CatTiming` 的几个时长(走动/抬爪/扒拉/逃跑)。
- 如果以后关卡更大、求解更慢,可以给 `canStillWin` 传更小的 nodeLimit(`solveState(game, 30000)`),`unknown` 会自动变成"这次不捣乱"。
