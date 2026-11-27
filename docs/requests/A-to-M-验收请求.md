# A → M:请求验收第 8~10 关挑战关改动

- 提出窗口:A(关卡与规则)
- 处理窗口:M(主控,负责验收)
- 状态:代码已推送到 `origin/main`,请 M 拉取后**自己跑一遍**再下结论,不要只转述本文件里的数字。

## 这次改了什么(供 M 对照验收)

1. **第 8~10 关重做成挑战关**(第 1~7 关未改动):
   - 第 8 关「混乱的客厅」30 件 / 5 分类 / 2 层遮挡 / 10 只箱子 / 猫 1 次 / 最少暂存槽 3 格
   - 第 9 关「猫咪的恶作剧」36 件 / 6 分类 / 3 层遮挡 / 12 只箱子 / 猫 2 次 / 最少暂存槽 4 格
   - 第 10 关「终极收纳大作战」42 件 / 6 分类 / 3 层遮挡 / 12 只箱子 / 猫 3 次 / 最少暂存槽 4 格
2. **新增 `ItemSpec.key`**(关键物品标记)和"标了关键就必须真被压住"的校验。
3. **新增关卡体检工具** `tools/audit-levels.ts`:8 项检查(配置、可通关+路线回放、暂存槽余量、
   星级自洽、箱子轮换、猫咪捣乱安全、重开恢复、关键物品)。
4. **测试** 从 38 项增加到 42 项。

## 请 M 执行的验收命令(逐条,贴真实输出)

```sh
git pull --rebase origin main

# 1. 关卡配置 + 可解性
./tools/run.sh tools/check-levels.ts

# 2. 全部自动测试(应为 42 项全过)
./tools/run.sh --test tests/*.test.ts

# 3. 关卡体检(本次新增,发布前必跑)
./tools/run.sh tools/audit-levels.ts

# 4. 难度统计(可选,用来核对本文件里的数字)
./tools/run.sh tools/level-stats.ts
```

## 合格标准(请逐条核对)

- 第 1 步:10 个关卡全部 ✔,最后一行是"全部 10 个关卡合格"。
- 第 2 步:`pass 42 / fail 0`。
- 第 3 步:10 关全部 ✔,最后一行"体检通过:全部 10 关";重点看第 8~10 关的
  "猫咪捣乱安全:1 / 2 / 3 次捣乱后仍然可解"和"暂存槽有余量:最少 3 / 4 / 4 格"。
- 第 4 步:第 8~10 关的物品数是 30 / 36 / 42,最大堆叠是 2 / 3 / 3,最少暂存槽是 3 / 4 / 4。

## 需要 M 特别核对的边界

1. **文件归属**:第 8~10 关只动了 `assets/resources/data/levels/level_08~10.json`、
   `assets/scripts/logic/Types.ts`、`assets/scripts/logic/LevelValidator.ts`、`tests/levels.test.ts`、
   `tools/level-stats.ts`、新增 `tools/audit-levels.ts`,以及 `docs/status/A.md`、`CHANGELOG.md`(追加)。
   没有动 `assets/scripts/ui/`、`assets/scripts/level/`、`assets/scripts/logic/cat/`、`tests/cat/`。
2. **前 7 关没变**:`git diff` 里 `level_01~07.json` 不应该出现。
3. **猫咪只开了数据**:第 8~10 关 `cat.enabled = true`、次数 1/2/3,但界面还没接线,
   实际游戏里暂时看不到猫。这一点写进了 `docs/status/A.md` 的风险列表,请确认这是可接受的中间状态。
4. **关键物品还没有界面表现**:数据已就绪,已写请求给窗口 C(`docs/requests/A-to-C-界面提示需求.md`)。
5. **件数口径变了**:第 8~10 关现在是 30/36/42,和更早的 28/30/30 不同,这是用户本次明确要求的新规格;
   `tests/levels.test.ts` 里的设计表已同步。
6. **难度是程序算出来的**:所有数值来自求解器,"最少暂存槽"= 最优玩法下的峰值占用,
   没有真人试玩数据。`docs/status/A.md` 已把它列为风险。

## 如果 M 发现不合格

按协作规则,M 不改 `assets/`、`tests/`、`tools/`,请在本文件末尾追加"验收结论 + 具体不合格项",
由用户转给窗口 A 修。修完后 A 会重跑上面四条命令再请 M 复核。

---

## M 验收结论

**通过。** 以下是 M 在本机(拉取 origin/main 后)实跑的真实输出,不是转述 A 的数字。

| 步骤 | 真实结果 |
|---|---|
| 1 `check-levels.ts` | 10/10 全部 ✔,末行「全部 10 个关卡合格」 |
| 2 `tests/*.test.ts` | `tests 42 / pass 42 / fail 0`,`duration_ms 2366` |
| 3 `audit-levels.ts` | 10 关全 ✔,末行「体检通过:全部 10 关」;第 8~10 关「猫咪捣乱安全:1/2/3 次捣乱后仍然可解」「暂存槽有余量:最少 3/4/4 格」 |
| 4 `level-stats.ts` | 第 8~10 关 = 30/36/42 件,最大堆叠 2/3/3,最少暂存槽 3/4/4,路线步数 39/47/53 |

与请求文件里列的数字**逐项一致**。

### 边界核对(逐条查了 `git show`)

1. ✅ 文件归属合规。`8266bf1` 只动了 `levels/level_08~10.json`、`logic/Types.ts`、`logic/LevelValidator.ts`、`tests/levels.test.ts`、`tools/level-stats.ts`、新增 `tools/audit-levels.ts`、`docs/status/A.md`、`CHANGELOG.md`(追加)、`docs/requests/A-to-C-…`。**没有**动 `ui/`、`level/`、`logic/cat/`、`tests/cat/`。
2. ✅ 前 7 关未改动。提交区间内 `level_01~07.json` 无任何记录。
3. ✅ 猫咪只开数据、界面未接线 —— 作为中间状态**可接受**。但记一条风险:第 8~10 关 `cat.enabled=true`,C 一旦接线,这三关会**立即**出现猫。C 接线并真机试玩之前,不要在第 8~10 关下"难度已定"的结论。
4. ✅ 关键物品无界面表现,请求已转 C,已知。
5. ✅ 件数口径变化(28/30/30 → 30/36/42)确认为用户新规格,`tests/levels.test.ts` 设计表已同步。
6. ✅ 难度为求解器推算、无真人数据,已列入 `docs/status/A.md` 风险。

### M 另外跑的两项(不在 A 的清单里)

- `tests/cat/*.test.ts`:**29 项通过,0 失败**。(提醒:`tests/*.test.ts` 这个通配符**扫不到 `tests/cat/`**,所以上面第 2 步的 42 项**不含**猫咪测试;真实总数是 42 + 29 = 71 项。)
- 工作区状态:拉取后 `git status -sb` 干净,本地与 `origin/main` 齐平。

### 遗留(不阻塞验收)

第 10 关 42 件、暂存槽 5 格而最优玩法要占 4 格,只剩 1 格余量,真人失败率可能偏高。等 C 跑通界面、用户实玩后凭手感再调,不在本轮返工。
