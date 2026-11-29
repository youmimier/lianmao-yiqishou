# B → A:多猫 + 猫打架,`cat` 字段要动的内容(最终版)

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 A(`assets/scripts/logic/Types.ts`、`LevelValidator.ts`、关卡 JSON)
- 日期:2025-11-27
- 背景:用户拍板"四只猫一起上 + 新增一次猫打架事件,物品变乱"。主控 M 已逐条定规则,这是最终的配置字段表。

## 一、`CatConfig` 需要新增的字段(全部可选,缺省即安全)

| 字段 | 类型 | 默认 | 取值范围 | 说明 |
|---|---|---|---|---|
| `catCount` | number | `4` | 1~4 的整数 | 同时在场的猫数量;1 就是原来的单猫 |
| `catIds` | string[] | `["cow","tux","grey","silver"]` | 只能是这 4 个 | 用哪几只猫(**必须和 `docs/art/sprites/cat4/` 的素材前缀一致**,英式 `grey`) |
| `catfightEnabled` | boolean | `true` | — | 本关要不要打这一架(仅当 `enabled` 为真时有效) |
| `catfightMaxPerLevel` | number | `1` | `>= 0` 的整数 | 每关最多几次打架 |
| `catfightTriggerMin` | number | `45` | `>= 0` 秒 | 开场后最早什么时候可能开打 |
| `catfightTriggerMax` | number | `75` | `>= catfightTriggerMin` | 最晚什么时候开打 |
| `catfightWarnSeconds` | number | `3` | `>= 0` 秒 | 聚集预警时长,这期间点任意一只猫可取消 |
| `catfightSeconds` | number | `0.8` | `>= 0` 秒 | 开打动作时长(之后猫散开) |
| `catfightItemsMin` | number | `3` | `>= 1` 的整数 | 打乱物品件数下限 |
| `catfightItemsMax` | number | `4` | `>= catfightItemsMin` 的整数 | 上限;场上没那么多可挪物品时按实际数量,不报错 |
| `catfightAttemptsPerItem` | number | `6` | `>= 1` 的整数 | 每件物品最多试几个落点,每个都要过安全检查 |

## 二、`LevelValidator` 建议加的校验

```
catCount              必须是 1~4 的整数
catIds                必须是非空字符串数组,每个值 ∈ ['cow','tux','grey','silver']
catfightMaxPerLevel   >= 0 的整数
catfightTriggerMin    >= 0,catfightTriggerMax >= catfightTriggerMin
catfightWarnSeconds   >= 0
catfightSeconds       >= 0
catfightItemsMin      >= 1 的整数,catfightItemsMax >= catfightItemsMin
catfightAttemptsPerItem >= 1 的整数
```

另外建议一条**软提醒**(不是错误):`catfightAttemptsPerItem × catfightItemsMax > 12` 时警告一句
"打架那一帧要多次跑求解器,可能掉帧"——实测每节点约 52µs、单次上限 750 节点。

## 三、`isGone` 语义变更(B 改,**不需要 A 动任何代码**)

主控定的新定义:

> **猫离场 = 普通捣乱次数用完 **且** 打架事件已结束(打过 / 本关不打架 / 已按 `catfightMaxPerLevel` 打完)。**

影响:第 8~10 关在"普通捣乱次数用完但架还没打"的时候,猫**仍然在场上**(不再凭空消失)。
这在 `logic/cat/CatSystem.ts` 里,由 B 改;B 会保证 `mischiefCount`、星级、统计口径都不变
(`mischiefCount` 只统计普通捣乱,打架单独计数)。

## 四、第 8 关测试期请 A 临时配的值

为了方便用户在 Mac 上快速看到打架(主控协调,上线前改回 45/75):

```json
"cat": {
  "enabled": true,
  "intervalMin": 5,
  "intervalMax": 5,
  "maxMischief": 1,
  "catfightTriggerMin": 8,
  "catfightTriggerMax": 12
}
```

只加这两个字段即可,其它打架参数走默认值。

## 五、B 这边的实现约定(供 A 参考,不影响你的改动)

- 新增事件:`CATFIGHT_WARN`(预警开始,带参与的四只猫 id)/ `CATFIGHT_START`(开打,带挪了哪几件)/ `CATFIGHT_END`(结束);
- 打架挪动的每一件都走现有 `isSafeFreeMove` / `isSafeRelocation`(克隆状态 + `makeSafeSolvableCheck`),
  不合格就跳过这件、继续下一件;
- 打架**不改 `itemStatus`**(只改坐标),和现有 `relocateItem` 语义一致;
- 打架**不计入 `mischiefCount`**,单独计数;
- 打架期间普通捣乱的判定计时**暂停**,散开后继续走(**不重置**)。
