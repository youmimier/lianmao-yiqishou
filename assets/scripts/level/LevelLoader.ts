import { resources, JsonAsset } from 'cc';
import type { LevelData } from '../logic/Types';

/**
 * 关卡加载器:读取 assets/resources/data/levels 目录下的全部关卡 JSON,按关卡编号排序。
 * 新增关卡只需要往该目录放 level_XX.json,不用改代码。
 */
export function loadAllLevels(onDone: (levels: LevelData[]) => void, onError: (msg: string) => void): void {
  resources.loadDir('data/levels', JsonAsset, (err, assets) => {
    if (err) {
      onError('关卡加载失败:' + err.message);
      return;
    }
    const levels = assets.map((a) => a.json as LevelData).sort((a, b) => a.id - b.id);
    if (levels.length === 0) {
      onError('没有找到任何关卡文件(data/levels)');
      return;
    }
    onDone(levels);
  });
}
