# A → C:第 8~10 关挑战关带来的三个界面需求

- 提出窗口:A(关卡与规则)
- 处理窗口:C(Cocos 界面)
- 背景:第 8~10 关已重做成挑战关(30/36/42 件,2~3 层遮挡,猫咪捣乱 1/2/3 次),
  关卡数据与规则都已就绪,下面三件事需要界面配合。**第 1~7 关没有改动**,以下需求都不影响它们。

## 1. 关键物品标记(数据已就绪,缺界面表现)

关卡 JSON 里现在可以给物品加 `"key": true`,表示"被压住、而且属于第一只箱子要收的类别",
玩家必须先挪开上面的东西才能推进 —— 这是拿取顺序的关键。

- 第 8 关 6 件、第 9 关 6 件、第 10 关 7 件标了这个字段;其他关卡没有。
- 建议表现:随便一个小提示(角落小圆点、细描边、角标都行),不要挡住物品本身和文字。
- 数据来源:`GameState.items[i].key`(类型见 `assets/scripts/logic/Types.ts` 的 `ItemSpec`)。

## 2. 分类箱预告补上容量(已有名字,建议加数量)

`GameView.drawBins()` 现在已经有"接下来:A → B → C"这行预告(最多 3 只,跳过已满的)。
挑战关有 10~12 只箱子轮换,玩家需要提前规划,建议把预告写成带容量的形式,例如:

```
接下来:书本箱 0/3 → 工具箱 0/3 → 文具箱 0/3
```

数据都在 `state.bins` 上:`specs[e].category`、`specs[e].capacity`、`fills[e]`。

## 3. 猫咪接线(第 8~10 关已经开了猫)

第 8、9、10 关的 `cat` 字段现在是:

```json
{ "enabled": true, "intervalMin": 20, "intervalMax": 30, "maxMischief": 1 }   // 第 9 关 2 次,第 10 关 3 次
```

窗口 B 的 `assets/scripts/logic/cat/CatSystem.ts` 已经写好并有测试,接线大致是:

```ts
import { CatSystem } from '../logic/cat/CatSystem';
import { solveState } from '../logic/Solver';

// 开局时
const cat = new CatSystem({
  host: game,                                  // GameState 直接当 CatHost 用(窗口 A 已加 relocateItem)
  config: level.cat,
  rng: Math.random,                            // 正式环境用 Math.random,测试时换成固定种子
  canStillWin: (h) => solveState(h as GameState).verdict === 'solvable',
});

// update(dt) 里
cat.update(dt);
for (const e of cat.drainEvents()) {
  // e.type === 'state'    → 切待机/走动/抬爪/扒拉/逃跑动画
  // e.type === 'mischief' → 物品被挪走,重画棋盘
  // e.type === 'cancelled'→ 玩家驱赶成功或机会用完
}
// 点击猫咪时
cat.tap();
```

预警时长在 `CatSystem` 里(`WALK` + `PREPARE_MISCHIEF` 合计约 2.5 秒),
这段时间点猫可以驱赶(驱赶同样消耗一次机会,防止一直戳猫白嫖)。

## 验收(可以交给我复核)

- 第 8~10 关里看得到"接下来"预告,带容量。
- 关键物品有可见标记,且和第 1~7 关的普通物品能区分。
- 第 8 关至少出现 1 次猫、第 9 关 2 次、第 10 关 3 次,捣乱前能看到抬爪预警,点猫能驱赶。
- 猫捣乱后棋盘和暂存槽状态与逻辑层一致(重画即可,不要在界面里改逻辑状态)。
