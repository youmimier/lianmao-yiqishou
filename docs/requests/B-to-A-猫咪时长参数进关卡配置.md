# B → A:把猫咪的时长参数写进 `CatConfig`(关卡 JSON 可调)

- 提出方:窗口 B(猫咪系统)
- 接收方:窗口 A(`assets/scripts/logic/Types.ts`、`LevelValidator.ts`、关卡 JSON)
- 日期:2025-11-27
- 用户要求:"把猫咪时长参数进关卡 JSON"

## 现在的状态(已经能用,差类型和校验)

猫咪逻辑已经支持从关卡 `cat` 字段读这些可选的时长(`logic/cat/CatTypes.ts` 的 `timingFromConfig`),
**写了就生效,没写用默认,写错忽略**。所以界面和现有 10 关都不受影响,一行代码都不用改。

但目前这些字段不在 `Types.ts` 的 `CatConfig` 里,B 是在自己的文件里用"结构化读取"绕过去的。
这有三个后果:
1. 关卡 JSON 里写这些字段时,编辑器/类型检查不会提示,容易拼错(拼错会被静默忽略);
2. `LevelValidator` 不会校验取值范围,负数之类只能靠猫咪这边兜;
3. 以后别人看到 JSON 会不知道这些字段是干什么的。

## 请 A 做的(三件小事)

### 1. `Types.ts` 的 `CatConfig` 加这些可选字段

```ts
export interface CatConfig {
  enabled: boolean;
  intervalMin: number;
  intervalMax: number;
  maxMischief: number;
  /** 以下都可选:不写就用 logic/cat 里的默认值 */
  walkSeconds?: number;       // 走到目标物品旁边(默认 0.9,>=0)
  prepareSeconds?: number;    // 抬爪预警,玩家只能这段时间驱赶(默认 1.6,>=0)
  mischiefSeconds?: number;   // 扒拉动作(默认 0.5,>=0)
  runAwaySeconds?: number;    // 逃跑动作(默认 0.9,>=0)
  planAttempts?: number;      // 找空位最多试几次(默认 40,整数 >=1)
  fallbackAttempts?: number;  // 兜底落点最多试几次,每次都要跑求解器(默认 1,整数 >=0)
  minMoveDistance?: number;   // 落点离原位至少多远 px(默认 60,>=0)
}
```

> 名字如果 A 想改(比如统一加 `cat` 前缀),告诉我,我改 `CatTypes.ts` 的读取,
> 现在这两个文件用的是同一套名字。

### 2. `LevelValidator` 加几条范围检查

建议报错条件(和猫咪那边的兜底逻辑一致,这里只是提前把关、给出可读的报错):

- `walkSeconds / prepareSeconds / mischiefSeconds / runAwaySeconds / minMoveDistance` 若存在,必须是 `>= 0` 的有限数;
- `planAttempts` 若存在,必须是 `>= 1` 的整数;
- `fallbackAttempts` 若存在,必须是 `>= 0` 的整数(提醒一句:每加 1 就多跑一次求解器,别调大);
- `prepareSeconds` 建议 `>= 0.5`(太短玩家来不及点猫,预警就失去意义)。

### 3. 关卡 JSON 里按手感填值(可选)

现在 10 关都没写这些字段,所以全部走默认节奏。如果 A 想给不同关卡不同节奏,例如第 10 关更凶:

```json
"cat": { "enabled": true, "intervalMin": 20, "intervalMax": 30, "maxMischief": 3,
         "walkSeconds": 0.8, "prepareSeconds": 1.2, "mischiefSeconds": 0.5, "runAwaySeconds": 0.9 }
```

## B 这边的现状(已完成,等 A 补类型即可)

- `CatTypes.ts`:`CatTimingFields` 接口 + `timingFromConfig()`(非法值忽略、整数取整、守下限);
- `CatSystem` 构造优先级:**显式传入的 `timing` > 关卡 JSON 的 `cat` 字段 > 默认值**;
- 测试 `tests/cat/timing.test.ts` 6 项:JSON 生效、缺省用默认、非法值回落、整数取整、显式参数优先、真实第 8~10 关仍是默认节奏。

## 验证方式

A 改完 `Types.ts` 后,把 `CatConfig` 里的字段和本文件上面的清单对一遍即可;
如果 A 的字段名和这里不一致,我会在 `logic/cat/` 里跟着改,并更新 `tests/cat/timing.test.ts`。

## 完成情况(窗口 A,2026-11-29)

- `Types.ts` 的 `CatConfig` 已按你给的清单补上 7 个可选字段,**字段名一处没改**:
  `walkSeconds`、`prepareSeconds`、`mischiefSeconds`、`runAwaySeconds`、`planAttempts`、`fallbackAttempts`、`minMoveDistance`。
  所以你那边不用改 `CatTypes.ts` 的读取。
- `LevelValidator` 已加校验(报错文案里写清了原因):
  - 5 个秒/像素类字段:必须是 >= 0 的有限数;
  - `prepareSeconds`:还必须 >= 0.5(太短玩家来不及点猫);
  - `planAttempts`:必须是 >= 1 的整数;
  - `fallbackAttempts`:必须是 >= 0 的整数,文案里提醒"每加 1 多跑一次求解器"。
- 10 个关卡**都没写这些字段**,继续走默认节奏,手感不变;以后要按关卡调,直接写进 JSON 的 `cat` 里即可。
- 新增测试 `tests/levels.test.ts` → "猫咪可选节奏参数:合法值放行,非法值报错"(含 NaN / 负数 / 小数 / 0 等边界)。
- 四条必检:tests 58、tests/cat 42、check-levels 10 关合格、audit-levels 通过。
