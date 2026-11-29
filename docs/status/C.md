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

## 选关页收尾(`ac526cf`)
- 删掉画面上那两行红色贴图调试字(图已确认正常,不该让玩家看到);
  加载详情改为只打控制台一行 `[GameView] 贴图 items=N/24 bins=N/6 cat=N/5 bg=N/1 | 明细…`,以后图出问题仍可查。
- 选关页底部新增「**继续第 N 关**」大按钮(340×76,y −530)。N 取存档 `unlockedLevel`
  (通到第 3 关它就是 4);一关都没通关时 `unlockedLevel === 1`,按钮不显示。
  位置实测:按钮占 y −568~−492,卡片网格最底边 −444 → **间隔 48px**;离屏幕底 72px。
- 关卡仍全部可点选,不做强制解锁(原型阶段方便测试)。
- 四条必检:主测试 58、猫咪测试 42、check-levels 10/10、audit-levels 10/10,全过。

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

### 尺寸调整(用户反馈「猫太大、物品太小」)
- 物品:`ITEM_DRAW_SCALE = 1.15`,显示边长 95.2px(原 82.8px)。
  **为什么不是 1.2**:脚本算过,1.20 倍时最外圈物品刚好贴住地毯边界(余量 0px),
  一个像素的舍入就可能掉出去;留 2px 安全余量后最大只能到 1.15。两者视觉差 4%,肉眼几乎看不出。
  复算结果:10 关全部在界内,最紧的第 10 关 x 离边 2.1px、y 离边 2.1px。
- 奶牛:`CAT_DRAW_SIZE` 98 → **72**,`CAT_RADIUS` 32 → **24**,点击热区 150 → **110**
  (72px 的猫配 110 的热区好点中,又不会大到抢走隔壁物品的点击)。
- 物品尺寸在三个地方都要乘 `ITEM_DRAW_SCALE`:绘制(drawBoard)、收纳动画起点(onTapItem)、
  猫咪站位偏移(catTarget)。节点尺寸本身就是触摸命中框,所以绘制改对了命中就跟着对。

### 抬爪预警圈的数字为什么这么定
猫缩到 72 之后,圈也必须跟着收(早先 97/118 时代的数字已作废):
- 内圈半径 36+15 = **51**(线宽 10),外圈半径 36+26 = **62**(线宽 5),脉动 **±5**
- 最大触达 70px;**内半径 51 > 奶牛半身 36**,不会盖住猫本身
- 相邻物品中心间距约 108px > 外圈最大触达 70px → **不会把隔壁那件圈进去**,玩家能看清被盯上的是哪件
- 圈仍是空心描边,即便有交叠也不会遮住物品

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
