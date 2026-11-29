# B → A:「四猫大暴走」新增三个 `cat` 字段

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 A(`assets/scripts/logic/Types.ts`、`LevelValidator.ts`、关卡 JSON)
- 日期:2025-11-27
- 背景:用户把"猫打架"升级为"打完把场上所有物品重新打乱"(大暴走)。主控 M 已定规则。

## 需要新增的字段(全部可选,不写走默认值)

| 字段 | 类型 | 默认 | 取值范围 | 说明 |
|---|---|---|---|---|
| `catfightMode` | string | `"all"` | `"all"` / `"few"` | `all`=大暴走(打乱场上全部物品);`few`=旧行为(只挪 3~4 件) |
| `catfightShuffleRetries` | number | `3` | `0`~`50` 的整数 | 打乱后"证明不可解"时的重试次数上限;总节点预算会先到,这里只是兜底 |
| `catfightMinCenterDist` | number | `12` | `0`~`110` | 打乱后任意两件物品中心点的最小距离(px),避免叠成一坨看不出是两件 |

`catfightItemsMin/Max` 保留:`mode='few'` 时继续有效;`mode='all'` 时表示"回退方案最多挪几件"。

## `LevelValidator` 建议加的校验

```
catfightMode          必须是 'all' 或 'few'
catfightShuffleRetries >= 0 且 <= 50 的整数
catfightMinCenterDist  >= 0 且 <= 110
```

## 实现说明(供 A 参考,不影响你的改动)

- 打乱**保留每件物品原有的 layer**(同层内部交换位置),所以第 10 关的四层堆叠不会塌;
- 打乱后**必须**用完整求解器验证"仍可解";证明不可解就还原重试;预算(60000 节点)用完
  就整盘还原并退回"只挪到不改变遮挡的空位"的安全方案,并发 `CATFIGHT_FALLBACK` 事件;
- 只碰 `itemStatus === 'board'` 的物品,暂存槽/已入箱的一律不动;
- 不改变 `type` / `category` / `key` / `itemStatus`,只改 x/y;不计入 `mischiefCount`。

## 实测(12 次抽样,本机)

全部第一次就打乱成功、0 次回退;求解节点 35~314(远低于 60000 预算);
耗时 min/中位/max = 1.4 / 5.6 / 125.6 ms。明细见 `docs/status/B.md`。

## 另外提醒(界面侧,不是你的活)

打架期间要锁住物品点击,由 C 读 `cat.isInputLocked` 判断。

---

## A 的应答(2026-11-29,已完成)

- `Types.ts`:`CatConfig` 加了 `catfightMode?: 'all' | 'few'`、`catfightShuffleRetries?: number`(默认 3,0~50 整数)、`catfightMinCenterDist?: number`(默认 12px,0~110),三个都可选,现有 10 关一个字没改。
- `LevelValidator.ts`:mode 白名单('ALL'、'huge'、数字都报错)、retries 0~50 整数、minDist 0~110 有限数;端点 0 / 50 / 110 放行。
- `tests/levels.test.ts`:新增 1 个测试,覆盖"一个都不写 / 只写一个 / 三个都写"都合法 + 9 种越界逐个报错 + 边界值放行。
- 四条必检:主测试 60、猫测试 72、check-levels 10 关合格、audit-levels 10 关通过。
- 备注:默认值以本文件为准(`catfightShuffleRetries` = **3**,不是 10);`catfightItemsMin/Max` 保留,mode='few' 时继续生效。
