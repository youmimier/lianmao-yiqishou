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

## 挑战关重做(第 8~10 关,窗口 A)
- 第 8 关「混乱的客厅」30 件 / 5 分类 / 2 层遮挡 / 10 只箱子轮换 / 猫 1 次,最少暂存槽 3 格。
- 第 9 关「猫咪的恶作剧」36 件 / 6 分类 / 3 层遮挡 / 12 只箱子(4+2 两轮)/ 猫 2 次,最少暂存槽 4 格。
- 第 10 关「终极收纳大作战」42 件 / 6 分类 / 3 层遮挡 / 12 只箱子(4+3 两轮)/ 猫 3 次,最少暂存槽 4 格。
- 新增 `ItemSpec.key`(关键物品标记:被压住且属于第一只箱子要收的类别),第 8~10 关共 6/6/7 件;
  `LevelValidator` 增加"标了关键就必须真的被压住"的校验。
- 新增 `tools/audit-levels.ts` 关卡体检:配置、可通关+路线回放、暂存槽余量、星级自洽、箱子轮换、
  猫咪捣乱安全(真跑 `CatSystem` 并检查守恒与可解)、重开恢复初始、关键物品,共 8 项。
- `tests/levels.test.ts` 增加堆叠深度、猫咪配置、关键物品、重新开始四项;测试总数 38 → 42。
- 新增 `docs/requests/A-to-C-界面提示需求.md`(关键物品标记、箱子预告带容量、猫咪接线)。
- 前 7 关未改动。

## 阶段三(猫咪系统接线与性能,窗口 B)
- 猫咪系统改为直接用真实 `GameState` 当 `CatHost`,删除测试替身 `tests/cat/FakeCatHost.ts`;测试走正式代码路径。
- 安全检查拆成两条路:快路(落点不改变任何遮挡关系,可证明不会死局,不跑求解器)+ 慢路(改变遮挡的落点用 `Solver` 预判,默认只试 1 次)。
  原因:原来每个候选落点都跑求解器,30 件物品的关卡上一次判定要 878ms;现在 10 个关卡最慢一帧 3.7ms。
- `CatTiming` 新增 `fallbackAttempts`;`MischiefPlan` 新增 `verified: 'geometry' | 'solver'`,执行前按同样方式复检。
- 猫咪测试 25 → 28 项(快路/慢路/被压住物品不作目标),整套 66 项全部通过;10 个关卡冒烟测试各捣乱 3 次,全部仍可解。

## 阶段五准备(微信平台调研,窗口 D)
- 新增 `docs/wechat/` 8 份文档,只依据微信官方文档与 Cocos 官方手册,查阅日期 2026-11-27,每条结论附链接:
  索引、主体与资质、流量主与广告开通、包体与 Cocos 构建、激励视频与合规、隐私与审核、待办清单、游戏名核查。
- 关键结论:个人主体可发休闲类小游戏;纯 IAA 免版号、走"小游戏备案 + 小程序备案";流量主需累计 UV > 500 且次日刷新;
  主包 ≤ 4MB / 总量 ≤ 30MB;官方设计指南与反作弊文档明确把"复活""看广告得道具帮助"列为激励视频推荐场景。
- 用户已拍板:单机、名称《连猫一起收》、做微信认证、广告奖励做"复活 + 临时暂存槽";复活 +1、每关合计上限 +2。
- 新增 4 份跨窗口请求:`D-to-C-01 广告层与失败流程`、`D-to-C-02 合规页面`、`D-to-C-03 存档与隐私边界`、`D-to-A 临时暂存槽与复活`。
- 7 条无法核实项已在文档中标注(其中"无版号 IAA 的信息标识页三个字段怎么填"是唯一可能卡上线的空白,待用户向平台确认)。
- `COLLAB.md` Git 规则新增第 6~9 条(收工必须提交 / 绝不动别人的未提交改动 / pull 失败先确认是否真落后 / 网络抖动重试而非强推)。

## 规则调整(猫咪:驱赶消耗机会,窗口 B)
- 按用户决定:**玩家在预警阶段点猫驱赶,也消耗一次机会**;每关 3 次机会赶完猫就离场,不能靠一直戳猫把捣乱全躲掉。
- 机会数记为 `CatSystem.spent`(初值取 `GameState.mischiefCount`,重建不重复算);被赶走不写入 `mischiefCount`,所以**不影响星级**(星级仍只看真被扒拉的次数)。
- `isGone` 改为"机会用完且已回待机",逃跑动画播放期间点猫返回 `no-mischief-pending` 而不是 `cat-gone`。
- 测试 28 → 29 项(新增"连续驱赶 3 次"),整套 67 项通过。

## 临时暂存槽与复活(窗口 A,应答窗口 D)
- `GameState` 新增 `bonusSlots` / `canGrantTemporarySlots()` / `canRevive()` / `grantTemporarySlots(n)`:
  游戏中加槽与失败后复活共用一套机制,两个入口各 1 次、每次 +1、每关合计最多 +2。
- 复活不是重开:加槽后重新判定胜负,失败状态自动回到 `playing`;加完仍无解则整笔回滚(不白扣次数)。
- `SlotBuffer` 新增 `removeSlot()`;`clone()` 复制临时槽与入口使用情况,猫咪安全预判拿到真实容量。
- 新增 8 个测试覆盖窗口 D 列的 9 项检查,`tests/` 测试总数 42 → 50。
- 详细签名与逐条对照写在 `docs/requests/D-to-A-临时暂存槽与复活.md` 第 9 节。

## 猫咪预判的安全求解入口(窗口 A,应答主控 / 窗口 B)
- `Solver.ts` 新增 `makeSafeSolvableCheck(nodeLimit = 500)`:返回值直接符合 `SolvableCheck`,
  `CatSystem` 的 `canStillWin` 一行接入,不用类型断言。
- 规则:只有 `solvable` 算安全,`unknown`(搜索超限)与 `unsolvable` 一律 false(猫放弃捣乱);非 GameState 也 false。
- 默认值由 15000 降到 **750**:按主控定的门槛(unknown ≤5%、单次 ≤150ms)在真实候选落点上实测,
  500 是 10% 不达标,650 是 6%,750 是 4%、最坏 81~196ms —— 750 是同时满足两条的最小档。
- 测试改成以"真实候选落点"为样本(第 8/9/10 关随机走到中途再按猫的方式随机挪一件物品,216 个局面):
  断言 unknown ≤5%、95% 分位 ≤150ms、最坏 ≤300ms(耗时受 GC 影响,不贴实测值写死)。
- 另测:750 与 90 万节点在 247 个可对比局面上"确定可解/确定无解"结论 100% 一致。
- 新增 7 个测试,tests/ 总数 50 → 57。

## 界面接线:猫咪进 GameView(窗口 B,按用户要求越界改 ui/)
- `assets/scripts/ui/GameView.ts` 接上 `CatSystem`:`startLevel()` 重建、`update(dt)` 每帧推进、`drainEvents()` 处理事件、`onTapCat()` 驱赶、`drawCat()` 按状态画猫。
- 猫用常驻节点 + 三层 Graphics(警报圈/身体/五官),不随 `refresh()` 重建;点击热区 150px 并吞掉冒泡。
- 抬爪预警时套抖动橙色警报圈;驱赶后提示"还剩 N 次机会";扒拉已开始提示"赶不上啦"。
- **未在 Cocos 中运行验证**(本机无 Cocos),只做了语法检查与逻辑层 79 项测试。

## 猫咪时长参数进关卡 JSON(窗口 B,按用户要求)
- 走动/抬爪预警/扒拉/逃跑/落点采样次数等时长,现在可以在关卡 `cat` 字段里写;不写用默认值,非法值自动忽略。
- 优先级:构造时显式传入的 `timing` > 关卡 JSON > 默认值;界面无需改动(C 传的就是 `level.cat`)。
- 新增 `tests/cat/timing.test.ts` 6 项测试;`CatConfig` 的类型字段待 A 补(`docs/requests/B-to-A-猫咪时长参数进关卡配置.md`)。

## 临时调试值:第 8 关猫间隔(窗口 A,应答主控)
- 按主控要求把 `level_08.json` 的 `cat.intervalMin / intervalMax` **临时**改为 5 / 5(设计值 20 / 30),用于真机调试猫咪动作。
- `docs/status/A.md` 顶部新增「⚠ 临时改动清单(上线前必须改回)」;`tools/audit-levels.ts` 增加**警告**(不判失败):
  任何开了猫且 `intervalMin < 10` 的关卡,每次体检都会打印 ⚠ 提醒。
- 四条必检:主测试 57、猫测试 42、check-levels 10 关合格、audit-levels 通过(第 8 关带上面那条警告)。

## 猫咪时长参数进关卡配置(窗口 A,应答窗口 B)
- `Types.ts` 的 `CatConfig` 补上 7 个可选节奏字段(walkSeconds / prepareSeconds / mischiefSeconds /
  runAwaySeconds / planAttempts / fallbackAttempts / minMoveDistance),字段名与 B 的读取完全一致。
- `LevelValidator` 增加范围校验(秒数 >= 0、prepareSeconds >= 0.5、planAttempts 是 >=1 整数、
  fallbackAttempts 是 >=0 整数),拼错或写错值现在会直接报错,不再被静默忽略。
- 10 个关卡都没写这些字段,继续走默认节奏,手感不变。主测试 57 → 58。

## 试玩期调优:猫走位时间(窗口 A,应答主控)
- 第 8/9/10 关 `cat.walkSeconds` 设为 1.8(默认 0.9),给玩家更多时间点猫驱赶;其余 cat 字段未动。
- 第 8 关 `intervalMin/intervalMax` 保持 5/5(主控要求,试玩结束后由它统一决定何时改回 20/30)。
- 四条必检:主测试 58、猫测试 42、check-levels 10 关合格、audit-levels 通过。

## 10 关改名 + 副标题(窗口 A,用户定名)
- 10 个关卡 JSON 的 `name` 换成用户定的主标题(全角标点原样保留);副标题按用户后续要求从关卡里删除,`LevelData.desc` 类型保留为可选。
- `LevelData` 增加可选字段 `desc?: string`;物品、坐标、猫配置、星级一个字没动。
- 四条必检:主测试 58、猫测试 42、check-levels 10 关合格、audit-levels 通过。

## 猫咪操作反馈 nudge()(窗口 B,主控派)
- `CatSystem.nudge('happy' | 'curious')`:界面告诉猫"玩家刚收纳成功 / 刚卡住",猫做个轻反应。
- 只产生 `nudge` 事件(走 `drainEvents()`),不改游戏状态、不动判定倒计时;捣乱进行中、机会用完、游戏结束时不响应。
- 节流 1.5 秒(游戏内时间),连点不会抽筋。新增 9 项测试;四条必检全绿。

## 多猫 + 猫打架的配置字段(窗口 A,应答窗口 B)
- `CatConfig` 新增 11 个可选字段(catCount / catIds / catfight* 全组),不写走 logic/cat 的默认值,现有 10 关照常跑。
- `LevelValidator` 加齐范围校验(catCount 1~4、catIds 白名单、触发窗与件数的 max>=min、整数与下界)。
- 第 8 关临时配测试值:catfightEnabled = true、catfightTriggerMin/Max = 8/12(上线前改回 45/75,已登记临时清单)。
- `tools/audit-levels.ts` 新增警告:触发窗 < 20 秒、打架最坏求解次数 > 12(只警告不判失败)。
- 主测试 58 → 59;四条必检全过。

## 多猫 + 猫打架(窗口 B,主控派)
- 四只猫(奶牛/小黑/灰白/小银)同场、共用同一套捣乱次数;`cat.cats` / `cat.activeCat` 对界面开放。
- 新增猫打架:每关最多 1 次,3 秒聚集预警(点任意一只猫可取消,不消耗次数),开打后挪 3~4 件物品,
  每件单独过安全检查、不合格跳过;只改坐标不改去向,不计入 mischiefCount,单独计数。
- 离场规则变更:机会用完 **且** 打架结束才离场。
- 事件 `CATFIGHT_WARN / CATFIGHT_START / CATFIGHT_END`;`state` 事件带 `cat`;`CatTapResult` 带 `catfight`。
- 性能:打架默认只用"不动遮挡"的空位(预算 0),避免 200~800ms 卡帧;三关实测各挪 4 件、仍可解。
- 新增 `tests/cat/catfight.test.ts` 12 项;修掉"打架触发帧吞掉触发前时间"的 bug。

## 安全预判测试不再卡墙钟时间(窗口 A,主控派)
- `tests/simulation.test.ts`:去掉「95% 分位 ≤ 150ms」「最坏 ≤ 300ms」两条耗时断言(机器一忙就随机飘红),保留确定性的 `unknown ≤ 5%`。
- 耗时改为只打印(平均 / 95% 分位 / 最坏),另留一条 `最坏 < 5000ms` 的粗闸只防死循环;测试名与注释写明「性能数据见 docs/status/A.md」。
- 只动测试与文档,游戏逻辑零改动;四条必检全绿(59 / 63 / 10 关 / 10 关)。

## 四猫大暴走三个字段(窗口 A,应答窗口 B / 主控派)
- `CatConfig` 新增 3 个可选字段:`catfightMode`('all' 大暴走 / 'few' 只挪几件,默认 'all')、`catfightShuffleRetries`(默认 3,0~50 整数)、`catfightMinCenterDist`(默认 12px,0~110)。
- `LevelValidator` 加校验:mode 白名单、retries 0~50 整数、minDist 0~110 有限数;端点放行。
- 三个字段全部可选,现有 10 关一个字没改;新增 1 个测试(不写 / 只写一个 / 三个都写都合法 + 9 种越界报错)。
- 四条必检:主测试 60、猫测试 72、check-levels 10 关合格、audit-levels 10 关通过。

## 第 11~13 关(窗口 A,用户指定方向)
- 新增 3 关:48 / 54 / 60 件,6 分类各 8 / 9 / 10 件,3 层堆叠,12 只箱子,猫咪捣乱 3 / 4 / 4 次,最少暂存槽 4 / 4 / 4。
- 第 1~10 关零改动;`tests/levels.test.ts` 设计表与总数同步扩到 13 关。
- 布局以第 10 关为底每关加 2 个新格子(6 件,6 分类各 1 件),生成器用完已删。
- 四条必检:主测试 60、猫测试 72、check-levels 13 关合格、audit-levels 13 关通过。
- 关卡名为临时名,待用户定名;750 节点下新关 unknown 比例 10%(见 A.md,待主控定口径)。
