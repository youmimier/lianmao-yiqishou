# B → C:把猫咪接进 GameView(接线清单)

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 C(界面 `assets/scripts/ui/`,只有你能改)
- 日期:2025-11-27
- **状态:已按用户要求由 B 直接实现**(2025-11-27)。`assets/scripts/ui/GameView.ts` 已接上猫,
  本文件保留作为"改了哪些、验收怎么做"的说明。C 看到后请复核;要和你的界面改动合并时按下面的清单对一遍即可。

## 一句话

猫咪的规则逻辑已经写完、测完了(`assets/scripts/logic/cat/`,29 项测试),但界面还没接,**真玩的时候看不到猫**。这份文件写清楚:在 `GameView.ts` 的哪些地方加几行、猫按什么位置画、哪些坑要注意。

## 现状

- 第 8 / 9 / 10 关的关卡 JSON 已经打开猫(`cat.enabled = true`,`maxMischief` 分别是 1 / 2 / 3),其余 7 关没有猫。
- 猫咪逻辑对外的全部接口:构造一次 `CatSystem`,之后只用三个方法 —— `update(dt)`、`tap()`、`drainEvents()`。
- 猫咪**不会**动 `GameState` 的规则:它只调用 `GameState.relocateItem`,所以物品去向、箱子、暂存槽都不受影响。

## 要改的 6 个地方

### 1. 开局时创建(改 `startLevel()`)

```ts
import { CatSystem } from '../logic/cat/CatSystem';
import { solveState } from '../logic/Solver';

private cat: CatSystem | null = null;

private startLevel(index: number) {
  this.levelIndex = index;
  this.state = new GameState(this.levels[index]);   // ← 现有代码
  // 新增:和 GameState 一起重建猫咪(换关/重开都要重建,旧的直接丢)
  const state = this.state;
  this.cat = new CatSystem({
    host: state,                                    // GameState 就是 CatHost,不用适配层
    config: state.level.cat,                        // 关卡里的 cat 字段(开关/间隔/次数)
    rng: () => Math.random(),                       // 生产用真随机;测试传固定种子
    canStillWin: (h) => solveState(h as GameState).verdict === 'solvable',
    // timing 不传就用默认:走动 0.9s、抬爪预警 1.6s、扒拉 0.5s、逃跑 0.9s
  });
  ...
}
```

`canStillWin` 只会在"找不到空位"的兜底路径被调用,正常情况下一次都不会跑求解器,不用担心卡帧。

### 2. 每帧推进(新增 `update`)

```ts
update(dt: number) {           // Cocos 传的就是秒
  this.cat?.update(dt);
  this.handleCatEvents();
  this.drawCat(dt);
}
```

**注意**:`GameView` 现在没有 `update`,要自己加。不要用 `scheduleOnce`/`setTimeout` 驱动猫 —— 猫的时间只认 `update(dt)` 传进去的数,这样暂停、切后台回来、重开都不会错乱。

暂停(比如以后加暂停页)时**不调用** `cat.update` 即可,不需要额外接口。

### 3. 处理事件(新增 `handleCatEvents()`)

```ts
private handleCatEvents() {
  const events = this.cat ? this.cat.drainEvents() : [];
  for (const e of events) {
    if (e.type === 'state') {
      // WALK / PREPARE_MISCHIEF / MISCHIEF / RUN_AWAY / IDLE:切猫的动画
    } else if (e.type === 'mischief') {
      // 物品已经被逻辑挪走了(事件里带 itemIndex、from、to)
      this.refresh();            // 重画一次,物品才会出现在新位置
    } else if (e.type === 'cancelled') {
      // 没捣乱成:可以给玩家一句提示,也可以什么都不做
      if (e.reason === 'shooed') this.flashHint('猫被你赶走了(还剩 ' + this.cat!.quotaLeft + ' 次机会)');
      // 'unsafe' / 'no-candidate' / 'game-over' 建议不提示(玩家无感,提示反而困惑)
    }
  }
}
```

### 4. 点击猫(新增猫的节点 + `onTapCat()`)

```ts
private onTapCat() {
  if (!this.cat) return;
  const r = this.cat.tap();
  if (r.cancelled) {
    this.flashHint('猫被赶走了(还剩 ' + this.cat.quotaLeft + ' 次机会)');
  }
  // r.reason: 'too-late' 表示扒拉已经开始,赶不及了
}
```

要点:

- 猫的节点必须挂在 `this.node`(Canvas)下、**在 `content` 之后**,这样画在物品上面、点击也先命中它。
- 猫的点击热区建议比猫本体大一圈(手机手指粗),例如 140×140。
- 在猫的 `TOUCH_END` 里**吞掉冒泡**,否则同一次点击可能又触发下面那件物品:
  `n.on(Node.EventType.TOUCH_END, (ev: EventTouch) => { ev.propagationStopped = true; this.onTapCat(); });`
- 猫不可见时(`cat.isGone` 为真,或正在 `RUN_AWAY` 跑出场)把节点 `active = false`,免得挡住物品点击。
- 胜负弹窗出现时把猫节点 `active = false`,否则它会盖在遮罩上面。

### 5. 猫怎么画(新增 `drawCat(dt)`)

逻辑层**不提供猫的坐标**(那是表现层的事),但提供了判断所需的全部信息:

| 字段 | 用途 |
|---|---|
| `cat.state` | 当前状态 |
| `cat.stateTimer` | 当前状态还剩几秒(可算动画进度) |
| `cat.targetItem` | 这次要扒拉的物品下标,-1 表示没有 |
| `cat.secondsUntilCheck` | 距下次判定还有几秒 |
| `cat.quotaLeft` / `cat.isGone` | 还剩几次机会 / 猫是否已经离场 |

建议表现(占位阶段够用):

- `IDLE`:待在房间右下角的固定点,轻微上下浮动。`secondsUntilCheck < 3` 时可以抖一抖,给玩家"要来了"的预告(可选)。
- `WALK`:从上一个位置线性移动到目标物品旁边(比如物品左下方 60px),进度用 `1 - cat.stateTimer / 0.9`(0.9 是默认走动时长)。
- `PREPARE_MISCHIEF`:站在原地抬爪,**这段时间必须显眼**(放大一点 / 描边 / 抖动),因为玩家只有这 1.6 秒能点它取消。
- `MISCHIEF`:扒拉动作 0.5 秒。物品在逻辑上已经挪到新位置,最省事的做法是收到事件时直接 `this.refresh()`。
- `RUN_AWAY`:朝最近的屏幕边缘跑出去,0.9 秒后 `active = false`。
- `cat.isGone` 为真:不画。

坐标换算和 `drawBoard` 里完全一致(房间坐标 → 屏幕坐标):

```ts
const sx = roomX - ROOM_WIDTH / 2;
const sy = BOARD_CENTER_Y + ROOM_HEIGHT / 2 - roomY;
```

取目标物品的位置:`this.state.items[this.cat.targetItem]` 的 `x` / `y`。

**别每帧 `refresh()`**:现在的 `refresh()` 是整屏清空重建,每帧跑会重建全部物品节点、还会打断点击。猫单独画在常驻节点里、只 `setPosition`,整屏重画只在 `mischief` 事件和玩家点物品时做。

### 6. 关闭猫咪的地方(可选但建议做)

- 关卡没开猫(`level.cat.enabled === false`):`cat.isGone` 一开始就是 true,不画猫、不挂点击,逻辑上也不会有事件。可以先按这个判断直接跳过绘制。
- `startLevel()` 换关/重开:重建 `CatSystem` 后,旧的事件队列一起丢掉(新实例自带空队列),猫节点位置重置。

## 逻辑层已经帮你兜住的边界(不用在界面重复判断)

- 猫只会扒拉**场上、没被压住**的物品;暂存槽里和已入箱的绝不碰。
- 每次捣乱只挪一件物品,**物品总数和去向不变**(不会出现物品凭空消失/多一件)。
- 猫不会造成死局:落点不改变遮挡关系时可直接证明;万一会改变遮挡,也会先用求解器预判,不安全就取消。
- 时间只由 `update(dt)` 推进,`dt <= 0` / NaN 会被忽略。
- 每关机会 3 次以内,**玩家赶走猫也算用掉一次机会**(2025-11-27 用户拍板);机会用完后猫自己离场,不会再来。

## 验收标准(第 8~10 关有猫,`maxMischief` 分别是 1 / 2 / 3)

1. 进第 10 关,等 20~30 秒 → 看到猫从角落走向某件物品,停在旁边抬爪(约 1.6 秒)。
2. 这段时间点猫 → 猫逃跑;那件物品**位置一点没动**;下面提示"还剩 N 次机会";过一会儿猫还会再来。
3. 不点 → 物品被挪到房间另一处,画面立刻更新;再等 20~30 秒猫还会来(第 10 关共 3 次)。
4. 第 8 关只有 1 次机会:赶走一次之后猫再也不来。
5. 通关结算的星级照常显示(星级里"捣乱次数"统计的是**真被扒拉**的次数,赶走不算)。

## 需要你回我的(不着急)

1. 猫的占位图形你想用什么(色块 + "猫"字 ?还是先给一张 png,我去对接你的尺寸约定)。
2. 抬爪预警要不要额外加音效/屏幕提示(现在只有画面,U 型提示会更醒目)。
3. 接的过程中如果发现 `CatSystem` 缺什么接口(比如想显示"猫要来了"的进度环),直接回我一条,我加接口 + 测试,你不要自己改 `logic/cat/`。
