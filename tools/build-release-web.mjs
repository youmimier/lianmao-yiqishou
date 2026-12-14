#!/usr/bin/env node
/**
 * 构建「纯净全屏正式网页版」（docs/index.html）：
 * - 零验收工具栏、零侧边说明、零微信假胶囊、零测试作弊按钮；
 * - 手机端 100% 满屏自适应（支持 16:9 / 19.5:9 全面屏），电脑端居中柔和暖阳展示；
 * - 单文件 100% 自包含（内嵌真实 TS 核心逻辑 + 13 关 + 全部水彩原画 + 9 音效 + 八音盒 BGM），
 *   既可在本地直接双击打开，也可 1 键部署到 GitHub Pages（main / docs）或 Cloudflare Pages / Netlify 上线。
 * - 文件位于 docs/，完全不会被 Cocos Creator 打包进微信小游戏主包。
 */
import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const RESOURCES = join(ROOT, 'assets', 'resources');
const SCRIPTS = join(ROOT, 'assets', 'scripts');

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
  js = js.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  js = js.replace(/\bexport\s+(?=(const|let|var|function|class)\b)/g, '');
  return `\n// ===== ${relPath} =====\n${js}\n`;
}

const bundledLogic = MODULE_ORDER.map(stripModuleForBundle).join('\n');

const levelDir = join(RESOURCES, 'data', 'levels');
const levels = readdirSync(levelDir)
  .filter((f) => /^level_\d+\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(levelDir, f), 'utf8')))
  .sort((a, b) => a.id - b.id);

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

// 从 index.html 提取核心游戏脚本（从 LAYOUT 常量到 // ===== 验收工具栏 ===== 之前）
const srcHtml = readFileSync(join(ROOT, 'tools', 'preview', 'index.html'), 'utf8');
const bodyStartMarker = '// ===== 布局常量（与 GameView.ts 1:1 同步） =====';
const toolbarMarker = '// ===== 验收工具栏 =====';
const startIdx = srcHtml.indexOf(bodyStartMarker);
const endIdx = srcHtml.indexOf(toolbarMarker);
if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
  throw new Error('无法从 tools/preview/index.html 提取核心游戏代码段');
}

let gameBody = srcHtml.slice(startIdx, endIdx);

// 1. 正式网页版使用独立纯净存档键，不混用验收台作弊存档
gameBody = gameBody.replace(
  /const SAVE_KEY = '[^']+';/,
  "const SAVE_KEY = 'lianmao_release_save_v1';",
);
gameBody = gameBody.replace(
  /localStorage\.getItem\(SAVE_KEY\) \|\| localStorage\.getItem\('[^']+'\) \|\| 'null'/,
  "localStorage.getItem(SAVE_KEY) || 'null'",
);

// 2. 去掉验收台专属的下拉框赋值、假广告开关、与“点顶部工具栏跳关”提示
gameBody = gameBody.replace(/document\.getElementById\('selLevel'\)\.value = String\(idx\);/g, '');
gameBody = gameBody.replace(/let previewShowAd = true;/, 'let previewShowAd = false;');
gameBody = gameBody.replace(/（或点顶部工具栏直接跳关）/g, '');

// 3. 替换 loadAudio 与 loadAllAssets 为离线内嵌资源
gameBody = gameBody.replace(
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

gameBody = gameBody.replace(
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

// 4. 自动按视口高宽比适配全面屏顶部留白（无假微信胶囊）
gameBody = gameBody.replace(
  /const topSafeY = Math\.min\((596|600), visH \/ 2 - \(tallMode \? 120 : 62\)\);/g,
  'const topSafeY = Math.min($1, visH / 2 - (visH > 1380 ? 78 : 54));',
);

const releaseHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <meta name="theme-color" content="#fffbf4" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <title>连猫一起收</title>
  <style>
    * { box-sizing: border-box; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: radial-gradient(circle at 22% 10%, #fffaf2 0%, #f5ead8 55%, #eadbc3 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
    }
    #phoneScreen {
      position: relative;
      width: min(100vw, calc(100dvh * 9 / 16));
      height: min(100dvh, calc(100vw * 16 / 9));
      max-width: 480px;
      max-height: 920px;
      background: #fffbf4;
      overflow: hidden;
      border-radius: 26px;
      box-shadow: 0 24px 64px rgba(116, 78, 46, 0.2), 0 0 0 1px rgba(212, 178, 140, 0.42);
    }
    @media (max-aspect-ratio: 3/4) {
      #phoneScreen {
        width: 100vw;
        height: 100dvh;
        max-width: none;
        max-height: none;
        border-radius: 0;
        box-shadow: none;
      }
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
      cursor: pointer;
      touch-action: manipulation;
    }
  </style>
</head>
<body>
  <div id="phoneScreen">
    <canvas id="gameCanvas"></canvas>
  </div>
  <script>
  (function() {
    const EMBEDDED_LEVELS = ${JSON.stringify(levels)};
    const EMBEDDED_ASSETS = ${JSON.stringify(assetsBundle)};
    ${bundledLogic}

    ${gameBody}

    resizeCanvas();
    (async () => {
      await loadAllAssets();
      levels = EMBEDDED_LEVELS;
      assetsReady = true;
    })();
    requestAnimationFrame(tick);
  })();
  </script>
</body>
</html>
`;

const outPath = join(ROOT, 'docs', 'index.html');
writeFileSync(outPath, releaseHtml, 'utf8');
console.log(`已生成纯净全屏正式网页版: ${outPath} (${(statSync(outPath).size / 1024).toFixed(1)} KB)`);
