# 窗口 B:猫咪系统(纯逻辑)进度

最后更新:2025-11-27(阶段三,第一次交付)

## 已完成

猫咪逻辑全部用**纯 TypeScript** 实现,`assets/scripts/logic/cat/` 下没有 `import 'cc'`、没有 enum、类型都用 `import type`,Node 可以直接跑测试。

### 1. 状态机(`logic/cat/CatSystem.ts`)

```
IDLE 待机 ──倒计时 20~30s──> WALK 走向目标 ──walkSeconds──> PREPARE_MISCHIEF 抬爪预警
     ──prepareSeconds──> MISCHIEF 扒拉 ──mischiefSeconds──> RUN_AWAY 逃跑 ──runAwaySeconds──> IDLE
```

- **时间完全外部传入**:只有 `update(dt)` 推进,不用 `setTimeout`、不用真实时钟,可以暂停、可以精确测试。
- 一次 `update` 传很大的 dt(切后台回来)会按状态顺序把时间追平,不会丢状态。
- `update(0)`、负数、NaN 直接忽略。
- 状态变化都记成事件(`drainEvents()` 取走),界面窗口 C 按事件播动画即可。
- 默认时长:走动 0.9s、抬爪预警 1.6s、扒拉 0.5s、逃跑 0.9s(都可传入覆盖)。
- 也就是说**从判定到真正挪动物品至少 2.5 秒**,预警足够长。

### 2. 判定节奏与次数

- 间隔取 `level.cat.intervalMin ~ intervalMax`(关卡配置,现在是 20~30 秒),每次判定重新抽。
- 每关最多 `level.cat.maxMischief`(3 次);次数记在 `GameState.mischiefCount` 上(读档也不会超)。
- 次数用完后猫咪自己离场(`isGone` 为真),不再判定。
- `enabled=false` 或 `maxMischief=0` 的关卡完全不动。
- 游戏胜负已分:猫咪立刻停止,进行中的捣乱取消。

### 3. 预警与驱赶

- 判定成功先进入 WALK + PREPARE_MISCHIEF 两段预警,**这期间点猫 = 驱赶**:猫逃跑、本次捣乱取消、不计数、物品一点不动。
- 扒拉动作已开始(MISCHIEF)再点就来不及了(`reason: 'too-late'`)。
- 待机时点猫没有反应,而且**不会重置倒计时**——否则玩家一直戳猫就能永远不触发捣乱。

### 4. 安全检查(`logic/cat/CatSafety.ts`)

选目标 + 选落点,四条硬规则,任何一条不满足就取消这次捣乱(不计数):

| 规则 | 实现 |
|---|---|
| 只能扒拉场上、没被压住的物品 | `host.isTappable(i)`,暂存槽里和已入箱的都被排除 |
| 每次只影响一件物品 | 一次只 `relocateItem` 一件 |
| 物品总数/去向不变 | 预判前后比 `itemStatus` 串,一件不差才放行 |
| 扒拉后不能死局 | 在**复制出来的状态**上先试,再 `solveState()` 校验;`unsolvable` 和 `unknown`(搜索超限)都当不安全 |

- 落点随机(外部注入 rng),要求整件物品在房间内、离原位 ≥ 60px。
- 执行前**再校验一次**:预警 2.5 秒里玩家可能已经把目标物品收走了,那就取消(`reason: 'unsafe'`)。
- 找不到安全目标/落点时这次不捣乱,排下一次(`reason: 'no-candidate'`)。

### 5. 依赖外部注入

- `rng: () => number`:随机数全部外部给,同一 seed 完全可复现,测试可断言每一条时间线。
- `canStillWin: (host) => boolean`:可解性预判。正式接 `Solver`,`unknown` 一律当不安全。

## 新增/修改的文件

```
新增  assets/scripts/logic/cat/CatTypes.ts      类型、CatHost 端口、时间参数、事件
新增  assets/scripts/logic/cat/CatSafety.ts     目标选择、落点采样、安全检查
新增  assets/scripts/logic/cat/CatSystem.ts     状态机 + 捣乱执行
新增  tests/cat/FakeCatHost.ts                  测试替身(GameState 还没有 relocateItem)
新增  tests/cat/catHelpers.ts                   测试用的组装/推进/统计工具
新增  tests/cat/statemachine.test.ts            状态机与节奏 15 项
新增  tests/cat/mischief.test.ts                捣乱与安全检查 10 项
新增  docs/requests/B-to-A-relocate-item.md     给 A 的接口请求
新增  docs/status/B.md                          本文件
追加  CHANGELOG.md / BUG_LOG.md
```

没有改 `logic/` 下 A 的任何文件,没有改 `tests/` 下 A 的测试(只是 import 了 `tests/helpers.ts` 里的 `makeLevel/makeItem/makeRng`)。

## 测试结果(真实输出)

```
$ ./tools/run.sh --test tests/*.test.ts tests/cat/*.test.ts
ℹ tests 48
ℹ pass 48
ℹ fail 0
ℹ duration_ms 3589.115032
```

其中猫咪部分 25 项,包括:

- 状态顺序 `IDLE → WALK → PREPARE_MISCHIEF → MISCHIEF → RUN_AWAY → IDLE`
- 20 秒前不判定、判定间隔落在 20~30 秒、两次判定至少隔 20 秒
- 预警期间物品不动;预警中点猫可驱赶(WALK 和 PREPARE 两段都测了)
- 扒拉开始后点猫无效
- **捣乱后物品总数不变、每件物品去向不变,只有一件换了位置**
- **捣乱后仍可解**(单项 + 随机关卡 15 个、共 45 次捣乱,每次之后都跑求解器)
- 构造了一个"把 A 拖到 H 下面就会被压死、场上再无有效操作"的关卡,验证这种落点会被拒绝、换空地就放行
- 被压住的物品、暂存槽里的物品都不能被扒
- 预判函数恒为 false(模拟搜索超限)时,猫一次都不捣乱
- 预警期间目标被玩家收走 → 执行时取消
- 每关最多 3 次、用完后离场;关卡没开猫 / maxMischief=0 时不动
- 游戏结束后猫不再行动;一次大 dt 与多步推进结果一致

```
$ ./tools/run.sh tools/check-levels.ts
✔ level_01.json:8 件物品,3 只箱子 可通关(最短找到 8 步,搜索 8 个状态)
✔ level_02.json:12 件物品,4 只箱子 可通关(最短找到 12 步,搜索 12 个状态)
全部 2 个关卡合格
```

另外用真实关卡 JSON(把 cat 打开)跑过 smoke test:两关各捣乱 3 次,结束后都仍可解;**单帧最慢 4.2ms**(level_01,那一帧要试若干候选落点,每个跑一次求解器),其余帧 <0.1ms。手机上 20~30 秒才出现一次,可以先接受;如果觉得卡,把 `planAttempts` 从 12 调小即可。

## 需要别人配合

1. **A**:`GameState` 加 `relocateItem(index, x, y)`,见 `docs/requests/B-to-A-relocate-item.md`。在 A 完成前,猫咪只在测试里跑(用 `tests/cat/FakeCatHost.ts` 替身),**尚未接进正式代码**,界面还看不到猫。
2. **A / 你**:`COLLAB.md` 第 26 行的提交前检查是 `./tools/run.sh --test tests/*.test.ts`,**不包含 `tests/cat/`**。建议改成 `tests/*.test.ts tests/cat/*.test.ts`,否则以后合并时猫咪测试不会被执行。这属于协作规则文件,我没擅自改。
3. **C**:接界面时的用法写在 `CatSystem.ts` 文件头注释里,`update(dt)` + `tap()` + `drainEvents()` 三件事。

## 待确认的设计问题(需要你拍板)

1. **驱赶可以 100% 躲掉捣乱**:取消不计数、之后重新等 20~30 秒。如果玩家每次都盯着屏幕戳猫,本关可以做到 0 次捣乱 → 白拿三星。要不要"驱赶也消耗一次机会"或"驱赶后 5 秒内再来"?**我没有擅自改规则**,现在完全按锁定的设计实现。
2. **现有两关所有物品都是 layer 0**:同层永远不会互相压住,所以现阶段猫咪捣乱只是"换个位置",不改变难度。等 A 做出有层级的关卡,安全检查才会真正起过滤作用(测试里已经用手工关卡验证过)。
3. **`unknown` 一律当不安全**:复杂关卡搜索超限时猫会"变懒"。现在的关卡很小,不会出现;以后关卡变大可以考虑放宽。

## 下一步

- 等 A 补 `relocateItem` → 删掉测试替身,改用真实 `GameState` 跑一遍(测试文件里换成 `host: game` 即可),再交给 C 接界面。
- 你确认上面第 1 条设计问题后,如需调整我再改(改动只在 `CatSystem.tap()`/`reschedule()` 几行)。
