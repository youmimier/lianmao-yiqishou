# B → C:加一个"预览直接从第 8 关开始"的临时开关

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 C(`assets/scripts/ui/GameView.ts` 的独家负责人)
- 日期:2025-11-27
- 用户要求:想在 Mac 上看猫,但界面没有关卡选择,得先打完 1~7 关才能到有猫的第 8 关

## 要改什么(只有一处,约 4 行)

`GameView.ts` 顶部常量区加一个开关,`start()` 里 `loadAllLevels` 成功回调原来写死的 `this.startLevel(0)` 改成用它:

```ts
/**
 * 临时调试开关:预览时直接从这个关卡下标开始(0 = 第 1 关,7 = 第 8 关)。
 * 猫咪只在第 8/9/10 关出场,打 7 关才能看到,太费时间。
 * 【上线前必须改回 0】
 */
const DEBUG_START_LEVEL = 0;
```

```ts
loadAllLevels(
  (levels) => {
    this.levels = levels;
    this.startLevel(DEBUG_START_LEVEL);   // ← 原来是 this.startLevel(0)
  },
  (msg) => this.showMessage(msg),
);
```

## 注意

1. **提交时保持 `DEBUG_START_LEVEL = 0`**,不要把这个调试值提交上去(或者你另开一个 `assets/scripts/ui/DebugConfig.ts` 之类、默认关闭,随你方便)。
2. 要看猫的时候,把它临时改成 `7`(第 8 关,`maxMischief = 1`)、`8`(第 9 关,2 次)、`9`(第 10 关,3 次),保存后 Cocos 自动重编译,再点预览即可。
3. 猫的界面代码已经在 `GameView.ts` 里(我的 `ae7caf0`,你 pull 就能看到),这个开关只是省掉打 7 关的时间。

## 用户会怎么验证

1. Mac 上 `cd ~/Projects/lianmao-yiqishou && git pull`;
2. Cocos 打开工程 → ▶ 预览;
3. 直接进第 8 关,等 20~30 秒,猫应该从房间右下角走出来 → 走到某件物品旁边 → 套一圈抖动橙色圈;
4. 这时点猫:猫跑掉、物品不动、底部提示"猫被你赶走了,还剩 0 次机会";不点它:物品被挪到别处。

## 顺带

如果预览时控制台报编译错误,大概率在我写的 `GameView.ts` 猫咪部分(这台 Linux 机器没有 Cocos,我没法编译验证)。请把报错贴给主控 M 或对话里,我来修 —— `GameView.ts` 归你,我不会直接动它。
