# 03 包体限制与 Cocos Creator 3.8.8 构建

查阅日期:2026-11-27

## 1. 包体硬限制(官方原文)

链接:<https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html>(查阅 2026-11-27)
链接:<https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html>(查阅 2026-11-27)

| 项目 | 限制 |
|---|---|
| **主包** | **≤ 4MB**(Cocos 文档补充:含所有代码和资源) |
| 整个游戏(主包 + 所有分包) | **≤ 30MB** |
| 单个普通分包 | **不限大小**(但仍受 30MB 总量约束) |
| 单个**独立分包** | **≤ 4MB** |
| 开放数据域目录 | 不能设为分包,也不能放在分包里 |

> 原文:"代码包总大小不能超过 30M,单个分包不限制大小,主包不超过 4M。"

### 上传白名单(容易踩的坑)

不是所有文件都能上传。只允许这些后缀:
`png jpg jpeg gif svg js json cer obj dae fbx mtl stl 3ds mp3 pvr wav plist ttf fnt gz ccz m4a mp4 bmp atlas swf ani part proto bin sk mipmaps txt zip tt map ogg silk dbbin dbmv etc lmat lm ls lh lani lav lsani ltc aac astc br csv cur dat dds glb gltf ico ktx lmani lml pkm prefab scene skel wasm xml`

**注意没有 `.m4a` 之外的音频格式?** 有:`mp3 / wav / m4a / ogg / aac` 都在。**没有 `.webp`、没有 `.json.gz` 以外的压缩包(有 `.gz`)**。
→ 美术/音频资源导出时按这个表检查。(同一链接,查阅 2026-11-27)

## 2. Cocos Creator 3.8.8 构建微信小游戏:官方说明要点

链接:<https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/publish-wechatgame.html>(查阅 2026-11-27,Cocos 官方手册 v3.8)

### 2.1 版本确认

Cocos 官方下载页目前列出的 3.8 系列版本包含 **3.8.8**:
<https://www.cocos.com/creator-download>(查阅 2026-11-27)
→ 项目锁定的 3.8.8 是真实存在的稳定版本,不需要升级。微信官方文档也把 Cocos 列为已完成小游戏适配的引擎:
<https://developers.weixin.qq.com/minigame/dev/guide/game-engine/cocos-laya-egret.html>(查阅 2026-11-27)

### 2.2 首次构建前置(你要在 Mac 上做的)

1. 下载安装**微信开发者工具**(官网 <https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html>)
2. 在 Cocos Creator 里 `偏好设置 → 外部程序` 填入微信开发者工具路径
3. 登录微信公众平台,拿到 **AppID**
4. Cocos 里 `项目 → 构建发布`,平台选「微信小游戏」
5. 构建完成后,产物在 `build/wechatgame/`(含 `game.json`、`project.config.json`)
6. 点「运行」会自动唤起微信开发者工具

> **官方提醒**:"如果之前没有运行过微信开发者工具,可能会出现 `Please ensure that the IDE has been properly installed` 的报错,需要手动打开一次微信开发者工具,然后才能在 Cocos Creator 里直接点击 运行 调用。"

### 2.3 必须懂的构建选项

| 选项 | 作用 | 建议(对本项目) |
|---|---|---|
| **AppID** | 必填,写入 `project.config.json`。默认值 `wx6ac3f5090a6b99c5` 只是测试用 | 填你自己的 AppID |
| **设备方向** | Portrait / Landscape,写入 `game.json` | **Portrait**(竖屏) |
| **初始场景分包**(`startSceneAssetBundle`) | 把首场景及依赖资源打进 `assets/start-scene` bundle,**不放到远程服务器**,启动时从本地包加载 | **开**。这是提升启动速度最划算的一项 |
| **资源服务器地址**(`remoteServerAddress`) | 资源放远程 CDN,Build 后要把 `remote/` 目录手动上传 | 素材大了才用(见 2.4) |
| **分离引擎**(`separateEngine`) | 使用微信「游戏引擎插件」,玩家若已缓存同版本引擎可复用/增量下载,官方称提升启动 0.5~2s | **开**(见 2.5 的坑) |
| **高性能模式** | 微信高性能模式 | 首版先不开,稳定后再评估 |
| **WebGL 2.0** | 选择 WebGL 版本 | 默认即可 |
| 引擎原生代码分包 | 把 WASM/Asm 放子包 | 本项目是 2D 纯 TS,**用不到 WASM 物理**,不用管 |

### 2.4 资源管理:小游戏和浏览器最不一样的地方(官方原文)

> "小游戏的主包体积不能超过 4MB,包含所有代码和资源,额外的资源必须通过网络请求下载。"
> "对于小游戏包内资源,小游戏环境内并不是按需加载的,而是一次性加载所有包内资源,然后再启动页面。"
> "**不可以从远程服务器下载脚本文件。**"

→ 两条铁律:
1. **脚本必须在包里**(主包或分包),不能放 CDN。
2. **包内的资源是一次性全载的**,所以主包里的东西越少,启动越快。

### 2.5 分包(Asset Bundle)怎么做

链接:<https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/subpackage.html>(查阅 2026-11-27)

- Cocos 用 **Asset Bundle** 做分包:资源管理器里选中一个**文件夹** → 勾「配置为 Bundle」→ 目标平台选微信小游戏、压缩类型选「小游戏分包」
- 小游戏分包**只能放本地**,不能是远程包
- 构建时「主包压缩类型」也要设成「小游戏分包」
- 产物落在 `subpackages/<bundle名>/`
- 微信侧要求:客户端微信 6.6.7+、基础库 2.1.0+;开发者工具 1.02.1806120+,并把「详情 → 本地设置 → 调试基础库」调到 2.1.0 以上

### 2.6 引擎插件的坑(官方 Q&A 摘录)

链接:<https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/wechatgame-plugin.html>、微信侧说明:<https://developers.weixin.qq.com/minigame/dev/guide/base-ability/game-engine-plugin.html>(查阅 2026-11-27)

- 只在「内置引擎 + 非调试模式」下生效;自定义引擎不行
- **"启用引擎插件后,是否仍然会把引擎代码算入首包包体中? —— 根据微信的规则,目前仍然会计算在内"**
  → 别指望它把主包从 4MB 里省出空间,它省的是**用户的下载量/启动时间**
- 用默认测试 AppID 测试引擎分离会报"代码包解包失败/登录用户不是该小程序的开发者",要填自己的 AppID
- 提示"插件未授权使用 添加插件"→ 点提示里的添加,选 CocosCreator 插件

### 2.7 远程资源(CDN)的域名要求

如果你把音频/图集放 CDN(资源服务器地址 + `remote/`),那么:

> 每个微信小程序需要事先设置通讯域名,小程序**只可以跟指定的域名进行网络通信**…域名只支持 `https`/`wss`;**域名必须经过 ICP 备案**;域名不能使用 IP 或 localhost;不支持配置父域名,使用子域名

链接:<https://developers.weixin.qq.com/minigame/dev/guide/base-ability/network.html>(查阅 2026-11-27)
配置位置:「小程序后台 - 开发 - 开发设置 - 服务器域名」

**对本项目的判断**:2D 手绘风 + 10 关 + 低成本音频,首版**有很大机会全部塞进 4MB 主包**,先不要引入 CDN(少一个备案域名、少一个要维护的服务)。真超了再按顺序做:
① 图集合并 + 压缩纹理 → ② 音频降码率 → ③ 关卡资源做成 Asset Bundle 分包 → ④ 最后才考虑 CDN。

## 2.8 素材体积实测(2026-11-27,git 对象大小,非构建产物)

| 素材 | 数量 | 实测体积 | 状态 |
|---|---|---|---|
| 物品 items(128×128) | 24 | **439 KB** | 已接入 `assets/resources/images/items/`(`c1e4d4f`) |
| 奶牛 cat(256×256) | 5(4 动作 + 头像) | **333 KB** | 待接入 |
| 分类箱 bins(128×128) | 6 | **134 KB** | 待接入 |
| 背景 bg(含 room 720×1280) | 2 | **151 KB** | 待接入 |
| **合计** | 37 | **约 1.06 MB** | — |

**推算主包**:素材 1.06MB + Cocos 引擎(裁剪后 1.5~2.5MB,需实测)+ 代码与关卡。
预计落在 **2.7~3.6 MB / 4 MB**,余量只剩 0.4~1.4MB,而后还有音效、更多关卡与 UI 图。

**因此给 C 一条硬要求**:剩余素材接完后**立刻构建一次**,看 `build/wechatgame` 的实际体积。
**超过 3.2MB(4MB 的 80%)就开始处理**,不要等全部功能做完——那时超标要返工的是整个资源组织方式。

处理顺序(便宜 → 贵):① PNG 转图集 → ② 压缩纹理/降分辨率(128×128 在多数手机上已够)→ ③ 大图移进 Asset Bundle 分包 → ④ 最后才考虑远程 CDN(要多一个 ICP 备案域名)。

## 3. 本项目包体预算建议(经验值,非官方)

| 内容 | 预算 | 说明 |
|---|---|---|
| Cocos 引擎(裁剪后) | 1.5~2.5MB | **未核实**:3.8.8 裁剪 2D 后的实际大小需在 Mac 上构建后看 `build/wechatgame` 目录体积 |
| 代码 + 关卡 JSON | < 300KB | 纯 TS 逻辑很小 |
| 图集 | < 1MB | 手绘风注意尺寸 |
| 音频 | < 500KB | 低码率 mp3 |
| 首场景 + UI | < 300KB | 用「初始场景分包」 |

**验证方法(要你在 Mac 上做)**:构建后看微信开发者工具「详情 - 基本信息」里的包体分析,主包别超过 4MB 的 90%。

## 4. 本窗口无法验证的部分

- 没有 Cocos、没有 Mac、没有微信开发者工具,**所有构建相关内容均"未运行验证"**。
- 3.8.8 构建产物实际体积、启动耗时、真机表现,都需要你在 Mac 上跑一次后反馈截图。
