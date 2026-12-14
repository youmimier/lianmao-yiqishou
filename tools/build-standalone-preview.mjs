#!/usr/bin/env node
/**
 * 把实时网页预览打包成「单个离线可双击打开的 HTML 文件」（tools/preview/standalone.html）。
 * 无需启动任何服务器、无需端口转发、不依赖网络，直接双击即可在 Chrome/Safari 中试玩全部 13 关 + 音效 + 猫咪！
 * （文件在 tools/ 下，不会被 Cocos 打包进微信小游戏主包。）
 */
import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const RESOURCES = join(ROOT, 'assets', 'resources');
const SCRIPTS = join(ROOT, 'assets', 'scripts');

// 1. 按依赖顺序打包真实纯 TS 模块为单个内联脚本（零重复逻辑）
const MODULE_ORDER = [
  'logic/Types.ts',
  'logic/Occlusion.ts',
  'logic/BinQueue.ts',
  'logic/SlotBuffer.ts',
  'logic/GameState.ts',
  'logic/LevelValidator.ts',
  'logic/Solver.ts',
  'logic/CatCatalog.ts',
  'logic/ContentSystem.ts',
  'logic/DailyChallenge.ts',
  'logic/cat/CatTypes.ts',
  'logic/cat/CatSafety.ts',
  'logic/cat/CatSystem.ts',
  'ui/Palette.ts',
  'config/GameConfig.ts',
];

function stripModuleForBundle(relPath) {
  const raw = readFileSync(join(SCRIPTS, relPath), 'utf8');
  let js = stripTypeScriptTypes(raw, { mode: 'strip' });
  // 去掉相对 import（模块按依赖顺序拼接到同一作用域）
  js = js.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // 去掉 export 关键字
  js = js.replace(/\bexport\s+(?=(const|let|var|function|class)\b)/g, '');
  return `\n// ===== ${relPath} =====\n${js}\n`;
}

const bundledLogic = MODULE_ORDER.map(stripModuleForBundle).join('\n');

// 2. 读取全部 13 关真实 JSON
const levelDir = join(RESOURCES, 'data', 'levels');
const levels = readdirSync(levelDir)
  .filter((f) => /^level_\d+\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(levelDir, f), 'utf8')))
  .sort((a, b) => a.id - b.id);

// 3. 读取全部美术图片与音效，转为 base64 Data URL
function dirToDataUrls(subDir, mimeOf) {
  const full = join(RESOURCES, subDir);
  const out = {};
  for (const f of readdirSync(full).sort()) {
    if (f.endsWith('.meta')) continue;
    const p = join(full, f);
    if (!statSync(p).isFile()) continue;
    const key = f.replace(/\.[^.]+$/, '');
    const mime = mimeOf(f);
    out[key] = `data:${mime};base64,${readFileSync(p).toString('base64')}`;
  }
  return out;
}

const assetsBundle = {
  items: dirToDataUrls('images/items', () => 'image/png'),
  bins: dirToDataUrls('images/bins', () => 'image/png'),
  cat: dirToDataUrls('images/cat', () => 'image/png'),
  bg: dirToDataUrls('images/bg', (f) => (f.endsWith('.jpg') ? 'image/jpeg' : 'image/png')).room || '',
  audio: dirToDataUrls('audio', () => 'audio/wav'),
};

// 4. 基于 tools/preview/index.html 注入离线数据与打包逻辑
let html = readFileSync(join(ROOT, 'tools', 'preview', 'index.html'), 'utf8');

// 替换 <script type="module"> 及 import 语句为离线内联脚本
const moduleHeaderRe = /<script type="module">[\s\S]*?import \{ GAME_CONFIG \} from '\/scripts\/config\/GameConfig\.ts';/;
if (!moduleHeaderRe.test(html)) {
  throw new Error('无法定位 index.html 中的模块导入头');
}

const inlineHeader = `<script>
(function() {
  const EMBEDDED_LEVELS = ${JSON.stringify(levels)};
  const EMBEDDED_ASSETS = ${JSON.stringify(assetsBundle)};
  ${bundledLogic}
`;

html = html.replace(moduleHeaderRe, inlineHeader);

// 分别替换 loadAudio() 与 loadAllAssets()，保留中间的 playSfx() 完整不动
html = html.replace(
  /async function loadAudio\(\) \{[\s\S]*?\n    \}/,
  `function dataUrlToArrayBuffer(dataUrl) {
      const b64 = dataUrl.split(',')[1] || '';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    }
    async function loadAudio() {
      for (const [nm, url] of Object.entries(EMBEDDED_ASSETS.audio)) {
        try { sfxBuffers[nm] = dataUrlToArrayBuffer(url); } catch {}
      }
    }`,
);

html = html.replace(
  /async function loadAllAssets\(\) \{[\s\S]*?await Promise\.all\(jobs\);\s*\}/,
  `async function loadAllAssets() {
      const jobs = [];
      for (const [k, url] of Object.entries(EMBEDDED_ASSETS.items)) {
        jobs.push(loadImg(url).then((im) => { if (im) imgs.items[k] = im; }));
      }
      for (const [k, url] of Object.entries(EMBEDDED_ASSETS.bins)) {
        jobs.push(loadImg(url).then((im) => { if (im) imgs.bins[k] = im; }));
      }
      for (const [k, url] of Object.entries(EMBEDDED_ASSETS.cat)) {
        jobs.push(loadImg(url).then((im) => { if (im) imgs.cat[k] = im; }));
      }
      jobs.push(loadImg(EMBEDDED_ASSETS.bg).then((im) => { imgs.bg = im; }));
      jobs.push(loadAudio());
      await Promise.all(jobs);
    }`,
);

// 替换 fetch('/api/levels') 为直接读 EMBEDDED_LEVELS
html = html.replace(
  /const \[lvRes\] = await Promise\.all\(\[fetch\('\/api\/levels'\)\.then\(\(r\) => r\.json\(\)\), loadAllAssets\(\)\]\);\s*levels = lvRes;/,
  `await loadAllAssets();\n      levels = EMBEDDED_LEVELS;`,
);

// 闭合 IIFE
html = html.replace(/<\/script>\s*<\/body>/, '})();\n  </script>\n</body>');

const outPath = join(ROOT, 'tools', 'preview', 'standalone.html');
writeFileSync(outPath, html, 'utf8');
console.log(`已生成单文件离线预览: ${outPath} (${(statSync(outPath).size / 1024).toFixed(1)} KB)`);
