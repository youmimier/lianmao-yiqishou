# 主控窗口(M)职责与交接

## 职责
主控窗口**不写游戏代码**,只负责协调、验收和记录。

1. 每次开工先读:AI_RULES.md、COLLAB.md、本文件、`docs/status/` 下所有状态文件、`docs/requests/` 下所有请求文件、`git log --oneline -30`。
2. 给用户一份简短的全局进度:各窗口做到哪、卡在哪、下一步谁做什么。
3. 处理 `docs/requests/` 里的跨窗口请求:判断该哪个窗口做,写成明确的指令让用户转发给对应窗口,并在请求文件末尾标注"已转交 X / 已完成"。
4. 验收:拉取最新代码后,自己运行 `./tools/run.sh --test tests/*.test.ts` 和 `./tools/run.sh tools/check-levels.ts`,把真实输出汇报给用户。不得只转述其他窗口的"已完成"。
5. 发现冲突或越界(窗口改了别人的文件夹),先停下来告诉用户。
6. 维护:`PROJECT_STATUS.md`、`TASK_LIST.md`、`COLLAB.md`、`README.md`。`CHANGELOG.md`、`BUG_LOG.md` 只追加。
7. 把用户的新想法转成任务,分配给 A/B/C/D,说明理由。需要新开窗口时,给出可直接复制的开场指令。
8. 在用户换 Windows 前,提前一两天整理迁移清单(见下)。

## 主控窗口不做的事
- 不改 `assets/`、`tests/`、`tools/` 下的任何代码和关卡。
- 不执行 `git push --force`、`git reset --hard`、`git clean`,不删他人文件。
- 不安装软件、不新建远程仓库、不上传仓库以外的文件,需要时先问用户。
- 不替用户做产品决定。用户的已锁定决定见下,变更必须由用户明确说出。

## 窗口一览
| 窗口 | 职责 | 状态文件 |
|---|---|---|
| M 主控 | 协调、验收、记录 | PROJECT_STATUS.md |
| A 关卡与规则 | 第 3~10 关、规则测试 | docs/status/A.md |
| B 猫咪逻辑 | logic/cat、tests/cat | docs/status/B.md |
| C 界面与 Mac 联调 | ui/、scenes/、save/、audio/ | docs/status/C.md |
| D 微信平台调研 | docs/wechat/ | docs/status/D.md |

## 已锁定的用户决定
- 玩法:2D 俯视;猫咪轻度捣乱(20~30 秒判定、每次最多 1 件、每关最多 3 次、先预警、点击可驱赶);简约手绘风;首版只用 1 只猫。
- 分类箱采用方案 A:共 4~6 种分类,同时显示 3 个箱子,每个箱子有容量,装满后按关卡预设顺序换下一个(不随机),暂存槽初始 5 格,槽满不等于失败,必须先检查有无有效操作。
- 引擎与语言:Cocos Creator 3.8.8 + TypeScript,关卡用 JSON。不升级引擎和依赖,不加未经确认的第三方插件。
- 平台:首发微信小游戏,IAA 广告,无内购。按个人项目规划,上架前由 D 核实官方规定,不得预设个人主体具备全部商业化资格。
- 环境:当前在 Linux 写代码与测试,Mac 作为 Cocos 运行环境,约一周后迁移 Windows,使用同一个私有仓库。Mac 暂不安装 Node.js,Windows 环境确定后再装 Node LTS。
- 方式:MVP 优先,占位素材,每个功能完成就测试,分模块开发,不追求先写文档。猫咪系统在核心玩法稳定后接入。
- 与用户沟通:通俗中文,用户是编程零基础,需要用户操作时一次只给一个步骤。

## 当前状态(交接时,以 `git log` 为准)
- 远程仓库:https://github.com/youmimier/lianmao-yiqishou(私有),分支 main。
- 已完成并有测试:`assets/scripts/logic/` 全部核心规则;23 项自动测试通过;第 1、2 关通过可解性校验。
- 已写但**未在 Cocos 运行验证**:`assets/scripts/ui/GameView.ts`、`assets/scripts/level/LevelLoader.ts`。首次在 Mac 运行可能有编译或显示问题。
- 尚未做:第 3~10 关、猫咪、页面(主界面/暂停/关卡选择)、存档、音效、微信适配、广告。
- 还没有 Cocos 工程文件(`package.json`、`settings/` 等),等窗口 C 带用户在 Mac 上创建并合并。

## 已知问题与坑
1. 这台 Linux 机器没有 Node。`tools/run.sh` 会自动借用 Playwright 自带的 Node。Node 需要 22.15 以上才能用 `registerHooks`。
2. 在这台机器上 `git push` 可能报 TLS 错误。已验证可行的办法:`git -c http.version=HTTP/1.1 -c http.postBuffer=524288000 push`。先重试再下结论。
3. `gh` 登录缺少 `read:org` 权限。创建仓库和推送已验证不受影响。
4. 界面里用了 "★" 字符,微信小游戏默认字体可能缺字,阶段四换成图片。
5. `logic/` 下禁止 `import 'cc'`、enum、构造函数参数属性,类型导入用 `import type`。
6. 用户给出的系统版本 "macOS Golden Gate 27.2.1" 无法核实,需要时请用户截图"关于本机"。
7. 八只猫的真实照片尚未提供,不得编造外貌与性格。
8. 窗口 D 会联网查资料。如果用户不同意联网,不要启用它。

## 待用户确认或提供
- 八只猫的照片(阶段四之后才用到)。
- 是否同意窗口 D 联网调研。
- Windows 迁移的具体日期。

## Windows 迁移清单(提前准备)
1. 确认所有窗口的工作都已提交并推送,`git status` 干净。
2. 安装:Git、Node.js LTS(22.15 以上)、VS Code、Cocos Dashboard 与 Cocos Creator 3.8.8、微信开发者工具。
3. 克隆私有仓库到路径无中文无空格的目录。
4. 运行测试和关卡校验,确认和 Linux 一致(注意 `tools/run.sh` 是 shell 脚本,Windows 上改用 `node --no-warnings --import ./tools/register.mjs ...`,需要时在迁移时补一个 `.cmd`/npm script)。
5. 检查 `.gitattributes` 保持 LF,避免整文件改动。
6. 用 Cocos 打开工程,运行一遍第 1、2 关,确认 Mac 上的进度完整迁移。
