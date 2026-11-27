# D → C:存档方案与隐私边界(单机承诺)

- **写给**:窗口 C(Cocos 界面与 Mac 联调,负责 `assets/scripts/save/`)
- **提出**:窗口 D(微信平台调研),2026-11-27
- **优先级**:**P0** —— 这条会影响启用哪些微信接口,越早定越好(但目前 `save/` 还没建,来得及)
- **依据**:[../wechat/01-主体与资质.md](../wechat/01-主体与资质.md) 第 5.3 节、[../wechat/05-隐私与审核.md](../wechat/05-隐私与审核.md) 第 1.2 节
- **我不改代码**。

---

## 背景:用户已定"单机",这不是技术偏好,是**平台流程**决定

微信小游戏发布前要选网络类型,两条路:

| | 单机 | 联机 |
|---|---|---|
| 上线前要完成 | 小游戏备案(10~20 工作日) | 小游戏备案 **+** 小程序备案(再加 10~30 工作日) |
| 个人信息 | 可签"承诺当前及未来均不涉及任何用户个人信息处理" | 必须配置隐私指引 + 弹窗 + 上报 |

> 原文:"单机模式不涉及任何用户个人信息处理行为,请查看你签订的单机承诺函,'当前及未来均不涉及任何用户个人信息处理行为'"
> 链接:<https://developers.weixin.qq.com/minigame/introduction/guide/nrjs.html>(查阅 2026-11-27)

用户已选**单机**(2026-11-27)。所以:

---

## 要做的事

### 1. SaveManager 只走本地存储

- [ ] 存档统一封装在 `assets/scripts/save/SaveManager.ts`,**其他任何地方不允许直接调存储**
- [ ] 微信小游戏环境:`wx.setStorageSync` / `wx.getStorageSync`
- [ ] 浏览器/编辑器预览:`sys.localStorage`(Cocos 自带)
- [ ] 用 `typeof wx !== 'undefined' && wx.setStorageSync` 这类特征判断环境,**不能用 UA 猜**
- [ ] 读写都要 try/catch:存储满、被清理、格式损坏时**不能让游戏崩**,最多提示"存档损坏,已重置"
- [ ] 存档内容加**版本号字段**,以后加字段能迁移

### 2. 严禁调用任何"个人信息类"接口(这一条最硬)

为了保证后台能勾"**确认承诺未处理用户任何信息**",游戏里**不允许**出现:

| ❌ 不要用 | 类型 |
|---|---|
| `wx.getUserInfo` / `wx.getUserProfile` / `wx.createUserInfoButton` | 昵称、头像 |
| `wx.getLocation` / `wx.getFuzzyLocation` / `scope.userLocation` | 位置 |
| `wx.chooseImage` / `wx.chooseMedia` / `wx.chooseMessageFile` | 相册、文件 |
| `wx.getFriendCloudStorage` / `wx.setUserCloudStorage` / `wx.getGroupCloudStorage` / 任何开放数据域接口 | 微信朋友关系 |
| `wx.getWeRunData` / 麦克风 / 摄像头 / 蓝牙 / 传感器 | 其它 |
| `wx.getClipboardData` | 剪切板(注意:`wx.setClipboardData` 只写不读一般不算,但**能不碰就不碰**) |

> 官方清单(含上述全部接口):<https://developers.weixin.qq.com/minigame/introduction/guide/privacy.html>(查阅 2026-11-27)

- [ ] 明确**不做**:好友排行、云存档、分享得奖励、游戏圈、昵称头像展示
- [ ] 玩家昵称如果需要显示,用本地起的名字或"玩家"代替,**不要取微信昵称**

### 3. 如果以后想破这条规矩

- [ ] 先告诉用户,由用户转告窗口 D 更新文档
- [ ] 一旦加了任一个人信息接口 → 隐私指引必须变成完整版(配置 + 弹窗 + 上报),备案路径也可能变联机 → **工作量翻几倍**

---

## 验收标准

1. 在微信开发者工具里「调试器 - Storage」能看到存档写入
2. 关闭再打开,关卡进度、星级保留
3. 手动删掉存档后再进入游戏,不崩、能重新开始
4. **在微信开发者工具「性能/网络」或代码里全局搜索**:除 `wx.setStorageSync/getStorageSync` 外,`wx.` 只出现广告相关和 `wx.openPrivacyContract`(合规页用)

---

## 备注

- Cocos 里 `sys.localStorage` 在微信环境下是否已被适配到你不用管,Cocos 3.8 已做适配;但仍建议显式优先走 `wx.*`,避免真机与编辑器行为不一致。
- 存档无版本号是后期最常见的坑(加个字段老存档就崩),现在加成本几乎为零。
