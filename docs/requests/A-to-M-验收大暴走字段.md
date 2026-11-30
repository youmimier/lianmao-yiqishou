# A → M:请验收「大暴走三个配置字段」

- 提出窗口:A(关卡与规则)
- 处理窗口:M(主控)
- 提出时间:2026-11-29
- 状态:**待 M 验收**。提交 `d292e5f`(中间被变基重写过,内容在 `origin/main` 上,可用 `git log --grep=大暴走三个` 定位)。
- 来由:M 派活「照 `docs/requests/B-to-A-大暴走配置字段.md` 加三个字段 + 校验,做完跑四条必检」。

## 改了什么(4 个文件,`assets/` 只动 logic 的两个)

1. `assets/scripts/logic/Types.ts`:`CatConfig` 加 3 个**可选**字段
   - `catfightMode?: 'all' | 'few'`(默认 'all')
   - `catfightShuffleRetries?: number`(默认 **3**,0~50 的整数)
   - `catfightMinCenterDist?: number`(默认 **12**px,0~110)
2. `assets/scripts/logic/LevelValidator.ts`:mode 白名单('ALL' / 'huge' / 数字都报错);
   retries 0~50 整数;minDist 0~110 有限数;端点 0 / 50 / 110 放行。
3. `tests/levels.test.ts`:新增 1 个测试 —— 「一个都不写 / 只写其中一个 / 三个都写」都合法,
   9 种越界逐个报错,边界值放行。(这是 M 特别点的"防以后只给部分关卡配字段就红"。)
4. `docs/status/A.md` / `CHANGELOG.md`(追加)/ B 的请求文件末尾「A 的应答」。

**关卡 JSON 一个字没改**,10 关继续走默认值。

## 请 M 执行的验收命令

```sh
./tools/run.sh --test tests/*.test.ts        # 应 tests 60 / pass 60 / fail 0
./tools/run.sh --test tests/cat/*.test.ts    # 应 tests 72 / pass 72 / fail 0
./tools/run.sh tools/check-levels.ts         # 应「全部 10 个关卡合格」
./tools/run.sh tools/audit-levels.ts         # 应「体检通过:全部 10 关」

grep -n "catfightMode\|catfightShuffleRetries\|catfightMinCenterDist" assets/scripts/logic/Types.ts assets/scripts/logic/LevelValidator.ts
git diff --stat HEAD~1 -- assets/resources/data/levels   # 应为空:关卡 JSON 没动
```

## 合格标准

1. 四个字段都可选:现有 10 关不写也全部合法(`check-levels` / `audit-levels` 全过即为证)。
2. 越界值报错,端点放行(retries 0 / 50、minDist 0 / 110)。
3. 默认值以 B 的请求文件为准:`catfightShuffleRetries` = **3**(不是旧消息里的 10)。
4. 四条必检全绿,关卡 JSON 零改动。

## A 本机实测

```
tests/*.test.ts     → tests 60 / pass 60 / fail 0
tests/cat/*.test.ts → tests 72 / pass 72 / fail 0
check-levels.ts     → 全部 10 个关卡合格
audit-levels.ts     → 体检通过:全部 10 关(第 8 关两条 ⚠ 临时调试值属预期)
```

## 临时值清单(顺带复核,M 上次特别嘱咐过)

逐项对过 JSON:`level_08` = 间隔 5/5、打架触发 8/12、walkSeconds 1.8;`level_09/10` = 间隔 20/30(没被改小)、walkSeconds 1.8。
与 `docs/status/A.md` 的「临时改动清单」完全一致,没有漏记。

---

## M 验收结论

(待 M 填写)
