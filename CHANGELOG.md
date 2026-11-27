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
