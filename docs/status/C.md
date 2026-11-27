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
- [ ] 5. 修复界面:预览是横屏 1280x720,画面被放大只露出中间一条 → 需改为竖屏 720x1280
- [ ] 6. 第 1、2 关可完整玩通
- [ ] 7. 提交 Cocos 生成的文件到 Git(需先经用户确认)

## 待办细节
- 提交前必须先列清单让用户确认(用户要求:Cocos 默认文件提交前先告知)。
- 建议在 `.gitignore` 追加 `profiles/`(本机个人偏好,不该进版本库)。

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
