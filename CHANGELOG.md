# 更新记录

## 方案阶段
- 新增 DEVELOPMENT_PLAN、README、PROJECT_STATUS、TASK_LIST、BUG_LOG、AI_RULES、ART_GUIDE、CHANGELOG(初稿)。
- 尚未创建 Cocos 工程、未初始化 Git、未安装任何依赖。

## 阶段二(逻辑层与界面原型)
- 新增 `assets/scripts/logic/`(纯 TS 核心规则)、`tests/`(23 项自动测试)、`tools/`(运行脚本、关卡校验)。
- 新增关卡 1、2。新增 `GameView` 占位界面与 `LevelLoader`(未在 Cocos 运行验证)。
- 初始化 Git 仓库,添加 .gitignore / .gitattributes(统一 LF 换行,便于 Mac/Linux/Windows 切换)。

## 阶段三(猫咪系统,窗口 B)
- 新增 `assets/scripts/logic/cat/`(纯 TS):猫咪状态机 IDLE/WALK/PREPARE_MISCHIEF/MISCHIEF/RUN_AWAY,时间由 `update(dt)` 外部推进,随机数外部注入。
- 判定 20~30 秒一次、每次只影响一件物品、每关最多 3 次、捣乱前有预警、点猫可驱赶。
- 安全检查:只扒拉场上未被压住的物品、物品总数与去向不变、用 `Solver` 预判不会死局,不通过就取消。
- 新增 `tests/cat/` 25 项测试(含"捣乱后物品总数不变""捣乱后仍可解"、死局落点被拒绝、随机 15 关 45 次捣乱全部仍可解)。
- 新增 `docs/requests/B-to-A-relocate-item.md`:请 A 给 `GameState` 加 `relocateItem`;在 A 完成前猫咪只用测试替身跑测试,尚未接进界面。
- 新增 `docs/status/B.md`;`BUG_LOG.md` 追加两条 GameState 潜在隐患(blockers 共享、items 与关卡数据同一批对象)。

## 阶段三(第 3~10 关,窗口 A)
- 新增第 3~10 关 JSON:16/20/20/24/24/28/30/30 件,分类 4~6 种,同时 3 个箱子,暂存槽 5 格。
- 第 3 关无遮挡(教"箱子会轮换"),第 4 关起加入遮挡,最深 4 层(第 10 关)。
- 难度用三根杠杆拉开:箱子队列轮换顺序、暂存槽压力(每关"最少要用到几格暂存槽"= 0/1/2/3/3/4/4/4)、遮挡深度。
- 新增 `tools/level-stats.ts`:统计每关物品数、分类数、最大堆叠深度、开局被压件数、遮挡对数、最少暂存槽、路线步数。
- 新增 `tests/levels.test.ts`(10 项):件数表、分类数、可通关、遮挡只在同一堆内(偏移 ≤40px)、难度曲线不倒退、星级条件自洽。测试总数 23 → 33。
- 星级条件改为按"暂存槽峰值占用"初定:三星 = 理论最优,两星 = 最优 +2(封顶 5 格)。
- 新增 `docs/requests/A-to-C-新增占位物品名.md`(新分类的 12 种物品缺中文占位名)。
- 新增 `docs/status/A.md`。

## 阶段三(规则接口:猫咪扒拉,窗口 A)
- `GameState` 新增 `relocateItem(index, x, y)`:猫把场上物品挪位置,只改坐标、不改去向,重算遮挡并重新判定胜负;越界/不在场上/已结束返回 false 且不改状态(应答 `docs/requests/B-to-A-relocate-item.md`)。
- `GameState.items` 改为关卡物品的**副本**,`clone()` 复制当前物品;`relocateItem` 整体替换 `blockers`,修掉 `BUG_LOG.md` 潜在隐患-1 / -2。
- 新增 5 项 `relocateItem` 测试,测试总数 33 → 38。`GameState` 现在结构上满足猫咪系统的 `CatHost`,窗口 B 可直接接线。

## 难度调整(第 8~10 关,窗口 A)
- 按要求调低第 8~10 关:重排布局,单件更多、堆得更少,最少暂存槽从 4 / 4 / 4 降到 3 / 3 / 3(暂存槽余量 1 格 → 2 格)。
- 星级条件同步:第 8~10 关三星 3 格、两星 5 格。第 10 关仍保留唯一的四层堆,第 9 关仍有 4 叠三层。
- `tests/levels.test.ts` 的难度约定表同步更新,10 关全部可通关,38 项测试通过。

## 阶段三(猫咪系统接线与性能,窗口 B)
- 猫咪系统改为直接用真实 `GameState` 当 `CatHost`,删除测试替身 `tests/cat/FakeCatHost.ts`;测试走正式代码路径。
- 安全检查拆成两条路:快路(落点不改变任何遮挡关系,可证明不会死局,不跑求解器)+ 慢路(改变遮挡的落点用 `Solver` 预判,默认只试 1 次)。
  原因:原来每个候选落点都跑求解器,30 件物品的关卡上一次判定要 878ms;现在 10 个关卡最慢一帧 3.7ms。
- `CatTiming` 新增 `fallbackAttempts`;`MischiefPlan` 新增 `verified: 'geometry' | 'solver'`,执行前按同样方式复检。
- 猫咪测试 25 → 28 项(快路/慢路/被压住物品不作目标),整套 66 项全部通过;10 个关卡冒烟测试各捣乱 3 次,全部仍可解。
