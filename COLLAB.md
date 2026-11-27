# 多窗口并发协作规则

所有窗口(AI 会话)开工前必须先读:AI_RULES.md、本文件、PROJECT_STATUS.md。

## 主控窗口 M
另有一个主控窗口 M,不写游戏代码,只负责协调、验收、维护 PROJECT_STATUS.md / TASK_LIST.md / COLLAB.md / README.md,并处理 `docs/requests/`。职责详见 `docs/COORDINATOR.md`。其他窗口遇到跨窗口问题,写请求文件,用户会让 M 处理。

## 窗口分工与文件归属
每个文件夹只有一个"主人窗口"。**不是自己的文件夹,不要改**;需要别人改,就在 `docs/requests/` 下新建一个说明文件(写给哪个窗口、要改什么、为什么),由对方处理。

| 窗口 | 职责 | 独占的文件/文件夹 |
|---|---|---|
| A 关卡与规则 | 核心规则维护、第 3~10 关设计与校验、规则测试 | `assets/scripts/logic/`(除 `logic/cat/`)、`assets/resources/data/levels/`、`tests/`(除 `tests/cat/`)、`tools/` |
| B 猫咪系统(纯逻辑) | 猫咪状态机、捣乱选择、安全检查、猫咪测试 | `assets/scripts/logic/cat/`、`tests/cat/` |
| C Cocos 界面与 Mac 联调 | 界面、场景、页面、存档、音效、占位素材,指导用户在 Mac 上运行 | `assets/scripts/ui/`、`assets/scripts/level/`、`assets/scripts/save/`、`assets/scripts/audio/`、`assets/scenes/`、`assets/resources/images/` |
| D 微信平台调研 | 广告/备案/资质/包体/审核规则调研 | `docs/wechat/` |

共享文件(只能"追加",不得改写别人的内容):`BUG_LOG.md`、`CHANGELOG.md`。
进度不要写进 `PROJECT_STATUS.md`,各窗口写自己的 `docs/status/窗口名.md`(A.md / B.md / C.md / D.md)。

## 唯一的例外:GameState.ts
`logic/GameState.ts` 属于 A。B 需要它提供新能力时(例如"把暂存槽里的物品扒回场上"),写 `docs/requests/B-to-A-xxx.md`,由 A 实现并测试;B 在 A 完成前用接口假对象先开发。

## Git 规则(防冲突)
1. 都直接用 `main` 分支。
2. 每完成一个小功能就提交,提交说明写清楚做了什么。
3. 推送前必须先执行 `git pull --rebase origin main`;出现冲突,**停下来告诉用户**,不要强行覆盖。
4. 禁止 `git push --force`、`git reset --hard`、`git clean -fd`、删除他人文件。
5. 提交前必须通过这四条(缺一不可):
   ```sh
   ./tools/run.sh --test tests/*.test.ts
   ./tools/run.sh --test tests/cat/*.test.ts
   ./tools/run.sh tools/check-levels.ts
   ./tools/run.sh tools/audit-levels.ts
   ```
   注意:`tests/*.test.ts` 这个通配符**扫不到 `tests/cat/`**,猫咪测试必须单独跑一条,
   否则改坏了也显示全绿。`tools/audit-levels.ts` 是关卡体检,发布前必跑。
6. **收工必须提交**。所有窗口共用同一个工作目录,任何人留下的未提交改动都会让**别人**的 `git pull --rebase` 直接失败(`error: please commit or stash them`)。离开前把手上改动 commit 掉,哪怕说明写"WIP";不要带着未提交状态过夜。
7. **绝不动别人的未提交改动**。工作区里不是自己负责的文件(见上面的归属表)处于 `M` / `D` / `??` 状态时,禁止 `git stash`、`git pull --rebase --autostash`、`git checkout -- <文件>`、`git restore`、`git clean`,也不要顺手替别人提交。发现挡路,就在汇报里说明并告诉用户,由对方窗口处理。
8. **pull 失败先看是不是真的落后**。`git pull --rebase` 报错时按这个顺序查:
   - `git status`:有别人的未提交改动 → 见第 7 条,不要 stash,告诉用户
   - `git rev-list --count HEAD..origin/main`:结果为 `0` 说明**根本不落后**,别的窗口的 rebase 已经把你的提交搬到了最新之上,直接 `git push` 即可
   - 只有在确实落后、且工作区干净时才 rebase
9. **网络抖动不算冲突**。`github.com:443` 会间歇性 `Connection timed out` / `Error in the HTTP2 framing layer`,这与写法无关。隔 15~20 秒重试 `push` 通常 2~4 次就能成功;连续失败再报告用户。**不要**因为推不上去就 `--force`。

## 纯逻辑代码约束(A、B)
`logic/` 下禁止 `import 'cc'`、禁止 enum、禁止构造函数参数属性;类型导入用 `import type`。这样 Node 能直接跑测试。

## 汇报格式
每个窗口每次完成任务,按 AI_RULES.md 的七项汇报(做了什么/改了哪些文件/新功能/是否成功/测试结果/未解决问题/下一步)。无法验证的内容必须写"未运行验证"。
