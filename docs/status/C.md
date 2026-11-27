# 窗口 C 进度:Cocos 界面与 Mac 联调

## 当前目标
在 Mac 上把工程跑起来,让第 1、2 关能完整玩通。

## 进度
- [x] 1. Mac 环境自检(2026-11-27)Git 2.54.0 已装;未设全局 `user.name`;无凭证助手;无 `~/Projects`;无 gh;私有仓库读不到(未登录)。
- [x] 1b. 配置 GitHub 登录凭证(2026-11-27 完成)
  - 方式:HTTPS + 个人访问令牌(classic PAT,勾 `repo` 权限,有效期 90 天)
  - 令牌在克隆时作为"密码"输入一次,随后由 `credential.helper=osxkeychain` 自动存入 Mac 钥匙串
  - **效果:此后该 Mac 上任何 git 拉取/推送都不再询问账号密码**
  - 令牌本体只在生成时显示一次,未写入仓库、未上传、未告知 AI
- [x] 2. 克隆仓库到 `~/Projects/lianmao-yiqishou`(65 个对象、74KB,与服务器端一致)
- [x] 3. 补齐 Cocos 3.8.8 工程骨架:在 Dashboard 新建 `LianMaoGame` 空白工程当模板,复制其 `package.json` / `settings/` / `tsconfig.json` 进本仓库(未覆盖任何既有文件)
- [x] 4. 导入 Dashboard 并打开 `~/Projects/lianmao-yiqishou`;新建并保存场景 `assets/scenes/game.scene`;`Canvas` 挂上 `GameView`;**预览成功运行**(60 FPS,Draw call 35,控制台 0 报错)
- [x] 5. 修复界面:横屏 1280x720 → 已改为竖屏 720x1280(用户改「项目设置」,Cocos 侧操作)
- [x] 5b. 布局错位修复:分类箱压住「剩余 N 件」→ 重排(BIN_H 150→130、标题 600、剩余 550、BIN_Y 455、房间居中 0);自检 7 个元素两两间距 ≥13px
- [x] 5c. 「点了没反应」UX 缺陷:操作被拒绝时底部弹提示条(y=-580,1.8 秒消失)
- [x] 6. 第 1、2 关在 Mac 上完整玩通(点击→入箱→胜利弹窗→星星正常显示→下一关)
- [x] 7. Cocos 生成的文件已提交并推送(`e9597f6`),43 个文件;核对无 library/temp/local/build/profiles 混入
- [x] 7b. `.gitignore` 加 `profiles/`(`aa63440`)

## 待办细节
- [进行中] A 的 `docs/requests/A-to-C-界面提示需求.md` 三项:① 关键物品 item.key 标记 ② 分类箱预告带容量 ③ 猫咪接线
  - ③ 猫咪接线已被**另一个会话**写入 `assets/scripts/ui/GameView.ts`(未提交,+236 行),按 COLLAB 第 7 条我不动它,已请主控 M 协调
  - ①② 同在 GameView.ts,被 ③ 挡住
- `.creator/` 尚未定性(可能是编辑器本地数据),暂不提交,待查内容后决定是否入 .gitignore
- `assets/game.scene` 目前在 `assets/` 根目录,`assets/scenes/` 是空文件夹;按归属应挪进 `assets/scenes/`,留待下次不忙时处理

## 已知待验证风险
- "★/☆" 在微信小游戏字体里可能缺字。
- 物品目前是色块+文字占位。

## 已做的代码核对(静态,未运行)
- `GameView.ts` 用到的 `GameState` / `BinQueue` / `SlotBuffer` / `Types` 接口全部存在且签名一致。
- 物品绘制顺序按 `layer` 升序,高层级后创建、盖在上层,触摸命中也优先命中上层,符合预期。

## 环境备忘(Mac)
- 用户名 `mi.`(**末尾带点**),家目录 `/Users/mi.`
- Cocos Dashboard:`/Applications/CocosDashboard.app`(不在 `/Applications/Cocos` 里)
- Cocos Creator:`/Applications/Cocos/Creator/3.8.8/CocosCreator.app`
- 工程名显示取自 `package.json` 的 `"name"` 字段,不是文件夹名(已从 `LianMaoGame` 改回 `lianmao-yiqishou`)
