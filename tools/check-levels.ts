// 关卡校验工具:检查 assets/resources/data/levels 下所有关卡 JSON。
//   1. 配置是否合法(物品不越界、分类数量与箱子容量吻合等)
//   2. 是否至少存在一种通关方法(求解器)
// 用法:./tools/run.sh tools/check-levels.ts
// 任何一关不合格,退出码为 1。以后每次改关卡都先跑它。
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LevelData } from '../assets/scripts/logic/Types';
import { validateLevel } from '../assets/scripts/logic/LevelValidator';
import { solveLevel } from '../assets/scripts/logic/Solver';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'data', 'levels');
const files = readdirSync(dir).filter((f) => /^level_\d+\.json$/.test(f)).sort();
let bad = 0;
for (const f of files) {
  const level = JSON.parse(readFileSync(join(dir, f), 'utf8')) as LevelData;
  const errors = validateLevel(level);
  let line = f + ':' + level.items.length + ' 件物品,' + level.bins.length + ' 只箱子 ';
  if (errors.length > 0) {
    bad++;
    console.log('✘ ' + line);
    for (const e of errors) console.log('    ' + e);
    continue;
  }
  const res = solveLevel(level);
  if (res.verdict === 'solvable') {
    console.log('✔ ' + line + '可通关(最短找到 ' + res.path.length + ' 步,搜索 ' + res.nodes + ' 个状态)');
  } else {
    bad++;
    console.log('✘ ' + line + (res.verdict === 'unsolvable' ? '无法通关!' : '搜索超限,无法确认'));
  }
}
console.log(bad === 0 ? '全部 ' + files.length + ' 个关卡合格' : bad + ' 个关卡不合格');
process.exit(bad === 0 ? 0 : 1);
