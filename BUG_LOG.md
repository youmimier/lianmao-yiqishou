# Bug 记录

格式:
```
## BUG-编号 简短标题
- 发现日期:
- 现象:
- 复现步骤:
- 原因:
- 修复:
- 状态:未修复 / 已修复 / 已验证
- 相关文件:
```

## 预防清单(开发时重点防范,见 DEVELOPMENT_PLAN 第 9 节)
- 槽满即判负的错误逻辑
- 关卡不可解
- 猫咪扒拉导致物品丢失/重复/死局
- 动画期间重复点击
- 屏幕比例导致布局错乱

## 潜在隐患-1 GameState.clone() 共享 blockers 数组

- 发现日期:2025-11-27(窗口 B 写猫咪测试替身时发现)
- 现象:还没有触发,但一旦有人"原地修改 blockers",已经复制出去的状态(求解器手里的那份)会被一起改掉。
- 原因:`GameState.clone()` 里 `new GameState(this.level, { blockers: this.blockers })` 传的是同一个数组。
- 建议:克隆时深拷贝,或者约定"改遮挡就整个替换数组"。
- 状态:已修复(窗口 A):`relocateItem` 重算后整个替换 `blockers` 数组,不原地修改;克隆仍共享旧数组,互不影响。测试:`tests/gamestate.test.ts` 的 `relocateItem:不改关卡原始数据,也不影响克隆和重开`。
- 相关文件:assets/scripts/logic/GameState.ts

## 潜在隐患-2 GameState.items 与关卡数据是同一批对象

- 发现日期:2025-11-27(同上)
- 现象:如果将来有代码修改 `items[i].x/y`,会连带改掉 `level.items`;用同一个 level 对象再 `new GameState(level)` 会从"被改过的位置"开始。
- 原因:构造函数里 `this.items = level.items`,没有复制。
- 建议:构造时复制一份物品对象。
- 状态:已修复(窗口 A):构造函数改为 `level.items.map(it => ({...it}))` 复制一份;`clone()` 也复制"当前"物品(因为猫咪可能挪过位置,不能从关卡数据重拷)。测试同上。
- 相关文件:assets/scripts/logic/GameState.ts

## BUG-3 失败后看广告复活,猫咪被永久关掉

- 发现日期:2025-11-29(窗口 B 自查:玩家失败 → 复活 的流程接上之后)
- 现象:猫正在走过去/抬爪/逃跑时关卡判负,玩家看广告复活(`GameState.grantTemporarySlots(1)` 把状态改回 `playing`)后,
  猫**再也不会判定**,本关剩下的机会全部作废;如果在猫咪打架的预警阶段判负,这一架也会被永久取消,复活后不再来。
- 复现步骤:造一个"点一下最上面的物品就判负"的关卡(暂存槽 1 格 + 三件叠一起),`cat.update(20.05)` 进入 WALK 后点物品判负,
  `grantTemporarySlots(1)` 复活,再推进 60 秒 → `mischiefCount` 一直是 0。
- 原因:`CatSystem` 在关卡结束时把 `checkTimer` 设成 `Infinity`,打架收尾把 `catfightCancelled` 设成 true ——
  这两处都是"本关不再行动"的语义,但失败是**可能被复活推翻的临时状态**。
- 修复:关卡结束只"收起手上的动作"(取消进行中的捣乱/预警,发 `CATFIGHT_END(cancelled)`),
  判定倒计时按 interval 重新排上;预警就被打断的架在复活后按同样的触发窗重新排期;真正开打过的架不重排(物品已经乱过了)。
  收尾函数做成幂等 —— 关卡结束期间每帧都会调用它。
- 验证:`tests/cat/statemachine.test.ts` 新增 2 项(复活后照常捣乱 / 复活后这一架还会来),猫测试 77 项全绿。
- 状态:已修复、已验证(Node 测试;真机复活流程未重跑)
- 相关文件:assets/scripts/logic/cat/CatSystem.ts、tests/cat/statemachine.test.ts
