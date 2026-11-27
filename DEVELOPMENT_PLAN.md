# 《连猫一起收》开发实施方案(v0.1 草案,待确认)

## 1. 项目一句话
手机竖屏 2D 俯视收纳消除游戏。玩家把杂物收进分类箱,暂存槽周转,偶尔应付一只会捣乱的猫。
首发微信小游戏,IAA 广告变现。引擎 Cocos Creator 3.8.8 + TypeScript。

## 2. 已锁定的决定(不再讨论)
- 2D 平面俯视,程序控制的层级遮挡,不用物理。
- 猫咪轻度捣乱:20~30 秒判定一次,每次最多 1 件,每关最多 3 次,先有动作预警,点击可驱赶。
- 简约手绘风,低饱和暖色。
- 首版只做 1 只猫,4 个动作(待机/走动/扒拉/逃跑),状态机 IDLE/WALK/PREPARE_MISCHIEF/MISCHIEF/RUN_AWAY。
- 10 关客厅主题,JSON 配置关卡。

## 3. 需要先和你确认的玩法歧义(最重要)
原方案里有一处规则互相冲突,不解决就没法写核心逻辑:

> "三个分类箱同时可用,点击物品如果对应箱存在就直接归位"

如果三个箱子是固定的、永远能收,那么每件物品点一下就进箱,暂存槽永远用不上,也不可能失败,游戏没有策略。

**推荐方案 A(类似"商品分类/三消收纳"):**
- 一个关卡有 N 种分类(如 4~6 种),但**同一时间只有 3 个箱子在场**。
- 每个箱子有容量(如收满 3 件或 6 件),收满后"封箱"消失,换上下一个分类。
- 点击物品:对应分类正好在某个箱子里且未满 → 直接归位;否则 → 进暂存槽。
- 暂存槽里的物品,等它的分类箱出现后可再点击归位。
- 失败 = 暂存槽满 且 (暂存槽物品无一能入箱) 且 (场上可点击物品也无一能入箱 / 点了只能进满槽)。这正是你要求的"有有效操作就不判负"。

方案 B:箱子固定 3 类,但有容量上限,满了需要玩家点"清空"(更像模拟经营,策略弱)。

**我推荐 A。**请你确认(见文末问题 1)。

## 4. 环境检查结论(任务 2)
| 项目 | 结论 |
|---|---|
| Mac mini M4 / 16GB | 运行 Cocos Creator 3.8.8 完全足够,2D 小游戏无压力 |
| Cocos Creator 3.8.8 | 官方支持微信小游戏构建,TypeScript 为主要语言。选用稳定,不升级 |
| 微信小游戏 | 需要微信开发者工具(Mac 版)预览;主包体积限制 4MB(分包可更大),必须控制素材体积 |
| macOS 版本 | 你写的是 "Golden Gate 27.2.1",我无法核实这个版本名,请在"关于本机"里看一下截图给我。一般不影响开发 |

**一个必须说清楚的事实:**我现在运行的环境是一台 Linux 服务器(`/home/h-youmimier/code/youmimi_lianmaoiqishou`,目前是空目录,没有 Node、没有 Cocos、没有图形界面),**不是你的 Mac mini**。这意味着:
1. 我可以在这里写 TypeScript 代码、JSON 关卡、文档、纯逻辑的单元测试。
2. 我**不能**在这里打开 Cocos Creator、运行游戏、构建微信包、截图。这些需要在你的 Mac 上完成。
3. 解决办法见第 5 节(核心逻辑与 Cocos 解耦,逻辑可单独测试)。
如果你的 Hearth 能直连 Mac 文件夹,则建议在 Hearth 里继续执行后续阶段;这份文档可以直接拷过去。

## 5. 技术架构建议
**核心原则:把"游戏规则"和"Cocos 界面"分开。**
- `core/logic/`:纯 TypeScript,不 import `cc`。包含:物品遮挡关系、分类箱、暂存槽、胜负判定、"是否还有有效操作"、猫咪状态机、猫咪捣乱的安全检查。
- `ui/`、`cat/` 的节点脚本:只负责显示、点击、动画,调用 logic。
- 好处:规则最容易出 Bug,纯逻辑可以用 Node 自动化测试(几千局随机模拟),不用每次手点;猫咪与物品管理天然分离。

模块对应你给的清单:GameManager / LevelManager / ItemManager / CategoryManager / SlotManager / CatManager / UIManager / SaveManager / AudioManager,保持你定的职责。

### 关键算法
1. **遮挡**:每件物品有 `layer` 与矩形;"被压住" = 存在 layer 更高、未收纳且矩形相交的物品。可点击 = 未被压住。关卡加载时预计算 `blockedBy` 列表,移除时递减。
2. **有效操作判定**:存在一个可点击物品,满足 (它的分类在场上某个未满箱子) 或 (暂存槽有空位);或存在暂存槽物品满足入箱。
3. **关卡可解性**:离线工具(Node 脚本)对每个 JSON 关卡做搜索/随机模拟,保证至少存在一条通关路径。**猫咪扒拉不能破坏可解性**:只能把"未收纳"物品移到不会压住别人的最底层位置,或不改变可解性的位置,并在扒拉后重新跑一次可解性检查,不通过则取消该次捣乱。
4. **存档**:微信用 `wx.setStorageSync`,开发预览用 `sys.localStorage`,封装在 SaveManager 一层。

## 6. 推荐本地项目目录(任务 3)
Mac 上:`~/Projects/LianMaoGame`(用户目录下,不放在桌面/iCloud 同步目录,避免同步冲突和路径含中文问题)。
当前这个 Linux 目录只放文档和纯逻辑原型,等你确认后再决定是否迁移。

## 7. 文件结构(任务 4)
基于 Cocos 默认工程(`assets/`、`settings/`、`profiles/`、`package.json` 等不手动改):
```
LianMaoGame/
  assets/
    scenes/            Main.scene  Game.scene
    scripts/
      core/            GameManager.ts  EventBus.ts  Constants.ts
      logic/           (纯 TS)  BoardState.ts  OcclusionSolver.ts  SlotLogic.ts  WinLoseChecker.ts
      item/            ItemManager.ts  ItemView.ts
      storage/         SlotManager.ts  CategoryManager.ts  BinView.ts
      cat/             CatStateMachine.ts  CatManager.ts  CatView.ts
      ui/              UIManager.ts  MainPage.ts  PausePage.ts  WinPage.ts  LosePage.ts  LevelSelect.ts
      level/           LevelManager.ts  LevelTypes.ts
      save/            SaveManager.ts
      audio/           AudioManager.ts
    resources/
      images/  audio/  fonts/
    data/levels/       level_01.json ... level_10.json
  tools/               validate-levels.js (可解性检查) / simulate.js
  tests/               逻辑单元测试
  docs: README / PROJECT_STATUS / TASK_LIST / BUG_LOG / CHANGELOG / ART_GUIDE / AI_RULES
```
注:`tools/`、`tests/` 放在 `assets/` 之外,避免 Cocos 导入它们。

## 8. 需要安装或配置的工具(任务 6)
| 工具 | 用途 | 是否必须 | 备注 |
|---|---|---|---|
| Cocos Creator 3.8.8 | 引擎 | 已装 | |
| VS Code | 编辑 | 已装 | 在 Cocos 偏好设置里指定 VS Code 为脚本编辑器 |
| Git | 版本管理 | 已装 | 需配置 user.name/email;建立 .gitignore(忽略 library/ temp/ local/ build/) |
| Node.js(LTS) | 跑逻辑测试和关卡校验脚本 | 强烈建议 | 需要你同意后安装(需联网) |
| 微信开发者工具 | 预览/调试小游戏 | 阶段五必须 | |
| 微信公众平台小游戏账号 + AppID | 真机预览、广告、发布 | 阶段五开始需要 | 个人主体 vs 企业主体影响广告资格,阶段六核实 |
| 图片工具(如 Figma/Procreate/Krita) | 美术 | 阶段四后 | 不急 |
首阶段只需要 Node.js 一项新安装。

## 9. 主要技术风险与易出 Bug 点(任务 7)
| # | 风险 | 对策 |
|---|---|---|
| 1 | **失败判定写错**(槽满即判负,或明明没步却不判负) | 判定函数纯逻辑 + 大量随机局模拟测试 |
| 2 | **关卡不可解**(尤其遮挡 + 暂存槽小) | 离线可解性校验,不通过的关卡不允许合入 |
| 3 | **猫咪扒拉导致死局/物品丢失/重复** | 扒拉只移动未收纳物品,操作后做守恒检查(物品总数不变)+ 可解性检查 |
| 4 | 点击穿透/多个物品重叠点击 | 只响应可点击且最上层物品;点击锁防连点 |
| 5 | 动画进行中重复点击导致物品被收两次 | 先改逻辑状态再播动画,逻辑状态为唯一真相 |
| 6 | 不同手机屏幕比例(刘海屏、短屏)布局错乱 | 使用 Widget 适配 + 安全区;测试 16:9、19.5:9、iPad 比例 |
| 7 | 微信包体积超 4MB | 图片用图集,压缩,音频用 mp3 低码率,必要时分包 |
| 8 | 存档在微信与预览环境 API 不同 | SaveManager 统一封装并做兼容 |
| 9 | 猫咪原创素材耗时(8 只猫、多动作) | 首版只做 1 只,先用占位图,逻辑与美术并行 |
| 10 | 广告审核、资质、备案耗时长 | 阶段五起并行核实,不等到最后 |
| 11 | 我在 Linux 里写的代码未在 Cocos 实际运行过 | 每个阶段交付后由你在 Mac 上运行并反馈截图/报错 |

## 10. 阶段验收标准(任务 8,摘要)
详见 TASK_LIST.md。每个任务都写有"怎么证明做完了"。通用要求:
- 逻辑类:有自动测试,全部通过。
- 画面类:你在 Cocos 里点运行,看到指定现象。
- 每次汇报必须给出测试结果,不只是"已完成"。

## 11. 需要你确认的问题
1. **分类箱规则**:采用方案 A(同时在场 3 箱、箱有容量、收满换新)吗?
2. **工作位置**:接下来是否在你的 Mac 上继续(Hearth)?还是我只在这个 Linux 环境写文档和纯逻辑,你再手动拷过去?
3. **Node.js**:同意在 Mac 上安装 Node.js LTS 用于自动测试吗?
4. **主体**:你准备用个人还是企业主体上架?(影响广告开通资格,我会到阶段六再去核实官方规定。)

确认后,我会从阶段一的"创建工程"开始,每次只给你一个操作步骤。
