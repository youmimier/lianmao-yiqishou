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

## A 的界面请求(全部完成)
- [x] ① 关键物品 `item.key` 标记:右上角带浅色描边的圆点,画在压暗遮罩之后,被压住也看得见
- [x] ② 分类箱预告带容量;因用户反馈顶部拥挤,进一步改成「接下来 + 3 个独立圆角药丸」,尺寸实测(整行 636px / 屏幕 720px)
- [x] ③ 猫咪接线:B 越界实现后经主控 M 重新划定归属,`GameView.ts` 现由 C 独家负责
  - C 的后续改动:`startLevel` 改为只在 `cat.enabled` 时创建 `CatSystem`;修扒拉动作中猫立刻掉头往家走的问题;`canStillWin` 改用 A 的 `makeSafeSolvableCheck()`
- [x] 新增 `@property` 「起始关卡」:调试时在编辑器里改成 8/9/10 即可直达该关,不用一关关赢过去

## Mac 真机验证进度
- [x] 第 1、2 关完整玩通(点击入箱、胜利弹窗、星星、下一关)
- [x] 第 8 关看到猫出现
- [ ] 点猫驱赶(预计:猫逃跑 + 提示「还剩 0 次机会」+ 物品不动)
- [ ] 不驱赶时物品被扒走、画面立即更新
- [ ] 第 9 关 2 次、第 10 关 3 次

## 美术资源接入与房间对齐(2026-11-30)
- 全部美术接入:`assets/resources/images/{items,bins,cat,bg}`,源图保留在 `docs/art/sprites/`,
  同步方式写在 `docs/art/sprites/README.md`(这里用 cp 而非 M 要求的 git mv,因为要求里同时说"源图不要删")
- 房间区按 `docs/requests/M-to-C-房间区域对齐.md` 重排:`ROOM_SCALE=0.828 / ROOM_LEFT=-250 / ROOM_TOP=240`,
  折合屏幕 x 110~640、y 400~930;换算收敛到 `roomToDesign()` / `designToRoom()` 一对函数,
  `BOARD_CENTER_Y` 已删除。逐关实测物品数为 8/12/16/20/20/24/24/30/36/42,
  脚本合计 **232 件**,全部落在地毯内,出界 0 件。(此前文档里误写为 260,已更正)

### 抬爪预警圈的数字为什么这么定
B 给的补丁是在房间缩放之前写的,原样套用会算错。按缩放后的 `CAT_DRAW_SIZE = 97` 重算:
- 内圈半径 48+26 = **74**(线宽 12),外圈半径 48+52 = **100**(线宽 6),脉动 **±10**
- 最大触达 114px,直径 227,约占房间宽度 43%
- 内半径 74 远大于奶牛半身 48 → **不会盖住猫本身**(硬要求)
- 圈是空心描边,压过隔壁物品也不会遮住它;我也试算过缩小到 +24/+44(直径 207),
  与 +26/+52 只差 10%,在"是否遮住隔壁"上没有实质改善,所以**采用 B 的原数字**,不做无意义缩放

## 待办细节
- `.creator/` 尚未定性(可能是编辑器本地数据),暂不提交,待查内容后决定是否入 .gitignore
- `assets/game.scene` 目前在 `assets/` 根目录,`assets/scenes/` 是空文件夹;按归属应挪进 `assets/scenes/`,留待下次不忙时处理
- Mac 上 git 身份是自动推断的 `小米 <mi.@xiaomideMac-mini.local>`,不是真实邮箱,不影响功能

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
