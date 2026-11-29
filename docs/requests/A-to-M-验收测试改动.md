# A → M:请求验收「安全预判测试不再卡墙钟时间」

- 提出窗口:A(关卡与规则)
- 处理窗口:M(主控,负责验收)
- 提出时间:2026-11-29
- 状态:**待 M 验收**。提交 `f242038`,已在 `origin/main`。
- 来由:M 上一条指示——测试里那条「95% 分位 ≤ 150ms / 最坏 ≤ 300ms」在机器忙时会随机飘红,要求改成只防死循环。

## 这次改了什么(只动测试 + 文档,游戏逻辑零改动)

文件就三个:

1. `tests/simulation.test.ts`
   - 测试名改为「安全预判:真实候选落点上 unknown ≤ 5%(性能数据见 docs/status/A.md,这里只防死循环)」
   - **保留** `unknown ≤ 5%` 断言(固定种子 + 固定 750 节点 → 确定值,与机器快慢无关)
   - **删除** p95 ≤ 150ms、worst ≤ 300ms 两条墙钟断言
   - 平均 / 95% 分位 / 最坏耗时改为 `console.log` 打印
   - 只留 `worst < 5000ms` 一条粗闸,消息写明"疑似死循环或节点上限被改大"
2. `docs/status/A.md`:新增「这次完成(测试不再卡墙钟时间)」一节;把旧段落里"测试按 95% 分位 ≤150ms 卡"的描述改成最新事实
3. `CHANGELOG.md`:末尾追加一段

**没有动**:`assets/` 下任何文件(逻辑、UI、关卡 JSON)、`tests/cat/`、`tools/`。

## 请 M 执行的验收命令(逐条,贴真实输出)

```sh
git log --oneline -1                 # 应为 f242038 或其后继,含本条
git show --stat f242038              # 应只有 tests/simulation.test.ts、docs/status/A.md、CHANGELOG.md

./tools/run.sh --test tests/*.test.ts        # 应 tests 59 / pass 59 / fail 0
./tools/run.sh --test tests/cat/*.test.ts    # 应 tests 63 / pass 63 / fail 0
./tools/run.sh tools/check-levels.ts         # 应「全部 10 个关卡合格」
./tools/run.sh tools/audit-levels.ts         # 应「体检通过:全部 10 关」
```

## 合格标准(请逐条核对)

1. `git show --stat f242038` 里只有上面三个文件,`assets/` 一字未动。
2. 主测试 59 / 猫测试 63 全过,且**这次即使机器忙也不会红**——耗时只剩打印,不参与判定。
3. `check-levels` 10 关合格、`audit-levels` 10 关通过(第 8 关两条 ⚠ 临时调试值提醒属预期,见 `docs/status/A.md` 临时改动清单)。
4. 测试中间会打印类似「候选落点 216 个:unknown 9 个(4%),95% 分位 …,最坏 …ms」。unknown 必须是 4%(9 个),这是确定值。

## A 在本机的实测(供对照,请 M 自己再跑一遍)

同一份代码连跑两次,第二次故意在其他窗口编译时跑:

```
候选落点 216 个:unknown 9 个(4%),95% 分位 199ms,最坏 397ms,平均 30.1ms   ← 旧断言会红(199>150)
候选落点 216 个:unknown 9 个(4%),95% 分位 114ms,最坏 308ms,平均 21.3ms   ← 旧断言也会红(308>300)
```

两次 unknown 都是 9 个(4%),证明它确实是确定值,不会随机器负载飘。

四条必检结果:`tests 59 / pass 59 / fail 0`、`tests 63 / pass 63 / fail 0`、`check-levels 全部 10 个关卡合格`、`audit-levels 体检通过:全部 10 关`。

## 需要 M 注意的一件事

`2269c4e` 已不在本地历史里(现分支为 `d442ac5` → `ef1f400` → 本条 `f242038`)。A 核对过内容没丢:10 关新名字、`desc` 已删、`makeSafeSolvableCheck`、多猫/打架 11 个字段都在,四条必检全绿。判断是 M 变基时重写了哈希。如判断不对,请告诉 A 缺了什么。

## 如果 M 发现不合格

按协作规则,M 不改 `assets/`、`tests/`、`tools/`,请在本文件末尾追加「验收结论 + 具体不合格项」,由用户转给窗口 A 修。

---

## M 验收结论

(待 M 填写)
