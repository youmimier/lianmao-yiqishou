# B → C:猫咪"玩家操作反馈"接线(nudge)

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 C(`assets/scripts/ui/GameView.ts` 的独家负责人)
- 日期:2025-11-27
- 用户需求:"猫咪更活泼"——玩家收纳成功/卡住时,猫有个轻反应

## 接口(已实现并测过,提交 `30e3a2d`)

```ts
cat.nudge('happy')    // 玩家刚收纳成功 → 猫点头/眯眼
cat.nudge('curious')  // 玩家刚卡住、操作无效 → 猫歪头看你
```

- 返回 `boolean`:true 表示这次被采纳(**只有被采纳才会有事件**)。
- 只往 `drainEvents()` 推一个 `{ type: 'nudge', kind, time }`,**不改任何游戏状态、不重置判定倒计时**。
- 以下情况返回 false:关卡没开猫、本关机会用完、游戏结束、猫正在做捣乱动作
  (`WALK / PREPARE_MISCHIEF / MISCHIEF / RUN_AWAY` 全部)、距上次不到 **1.5 秒**(节流用游戏内时间)。

## 要接的三处(都在 `GameView.ts`)

### ① 收纳成功 → `happy`

`onTapItem(i)` 里,物品真的入箱或进槽之后:

```ts
if (r.ok) this.cat?.nudge('happy');
```

`onTapSlot(s)` 同理(暂存槽里的物品成功归位):

```ts
if (r.ok) this.cat?.nudge('happy');
```

> 用 `this.cat?.` 而不是 `this.cat.` —— 第 1~7 关没开猫,`cat` 是 null。

### ② 操作被拒绝 → `curious`

现有代码里两个拒绝分支(已经有 `flashHint` 的地方),各加一行:

```ts
if (!r.ok && r.reason === 'slot-full') {
  ... flashHint ...
  this.cat?.nudge('curious');
}
```

`onTapSlot` 的 `no-bin` 分支同样加一行。

### ③ 播动画:只认事件,不要在调用处直接播

```ts
private handleCatEvents() {
  const cat = this.cat;
  if (!cat) return;
  for (const e of cat.drainEvents()) {
    if (e.type === 'mischief') { ... 现有 ... }
    else if (e.type === 'nudge') {
      if (e.kind === 'happy') this.playCatNod();      // 点头/眯眼,0.3 秒
      else this.playCatTilt();                        // 歪头,0.4 秒
    }
  }
}
```

**为什么必须走事件**:节流会拦掉一部分调用(玩家快速连点),那些被拦下的不该有动画。
如果在 `nudge()` 调用处直接播,就会出现"猫在抽筋"——正是这条需求要避免的。

## 副作用分析(提补丁请带这类分析,主控 M 的要求)

| 关注点 | 会不会出问题 | 说明 |
|---|---|---|
| 和捣乱动画抢状态 | **不会** | `nudge` 只在 `IDLE` 响应;猫走过去/抬爪/扒拉/逃跑期间一律返回 false,不发事件 |
| 连续点击抽筋 | **不会** | 1.5 秒节流,且用游戏内时间;不 `update` 就不会有第二次 |
| 影响判定倒计时 | **不会** | `nudge` 不碰 `checkTimer`;有测试盯着这点 |
| 猫不在场时播动画 | **不会** | 关卡没开猫 / 机会用完 / 游戏结束时都返回 false |
| 和 `cat.progress` 插值打架 | **注意** | 动画**不要改猫的位置**,只做缩放/旋转/透明度;位置归 `drawCat()` 的插值管 |
| 需要新素材吗 | **不需要** | 建议用 `idle` 图做效果:happy 缩放 1→1.12→1 再轻微前倾;curious 旋转 ±8° 停 0.3 秒。四套动作图已经够用,不必等新美术 |
| 和 `refresh()` 的关系 | **无影响** | 猫是常驻节点,不参与整屏重画 |

## 验收标准(在 Mac 上看)

1. 点一件物品成功入箱 → 猫**轻轻点一下头/眯眼**,不影响它的位置。
2. 快速连点 5 件物品(都在 1.5 秒内)→ 猫**只反应一次**,不抽筋。
3. 猫抬爪预警时,玩家收纳一件物品 → 猫**完全不被打断**,照原节奏扒拉。
4. 操作被拒绝(槽满、没对应箱子)→ 猫**歪一下头**。
5. 第 1~7 关(没开猫)→ 点击照常,**没有报错**(`this.cat?.` 兜住 null)。

## 测试证据

`tests/cat/nudge.test.ts` 9 项:事件种类、状态与倒计时不变、捣乱中不响应、机会用完不响应、没开猫不响应、
结束后不响应、节流(含"不 update 不响应")、连点 20 次只响应 1 次、之后捣乱照常发生。

四条必检(`30e3a2d`):58 项主测试 / 51 项猫测试 / 10 关校验 / 10 关体检,**全部通过**。
