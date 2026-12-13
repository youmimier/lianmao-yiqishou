#!/usr/bin/env node
/**
 * 零依赖本地网页可玩预览服务器（直接运行仓库里的真实纯 TS 核心逻辑 + 真实美术/音效/关卡资源）。
 * 用法：node tools/preview-server.mjs [port]
 */
import http from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PREVIEW_DIR = join(ROOT, 'tools', 'preview');
const RESOURCES_DIR = join(ROOT, 'assets', 'resources');
const SCRIPTS_DIR = join(ROOT, 'assets', 'scripts');
const PORT = Number(process.argv[2] || process.env.PORT || 8765);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.ts': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
};

function safeJoin(base, rel) {
  const clean = normalize(decodeURIComponent(rel)).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = resolve(base, clean);
  if (!full.startsWith(base)) return null;
  return full;
}

/** 把裸相对 import（无扩展名）补上 .ts，并用 Node 内置 stripTypeScriptTypes 转成浏览器可直接执行的 ES Module */
function transpileTsForBrowser(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  let js = stripTypeScriptTypes(raw, { mode: 'strip' });
  // 补齐相对导入的 .ts 后缀，浏览器才能直接按路径请求
  js = js.replace(
    /(from\s+['"])(\.\.?\/[^'"]+?)(['"])/g,
    (match, pre, spec, post) => (/\.[a-z]+$/i.test(spec) ? match : `${pre}${spec}.ts${post}`),
  );
  return js;
}

function send(res, status, contentType, body) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = url.pathname;

    // 1. 关卡列表 API（直接读真实 JSON 关卡）
    if (pathname === '/api/levels') {
      const dir = join(RESOURCES_DIR, 'data', 'levels');
      const files = readdirSync(dir).filter((f) => /^level_\d+\.json$/.test(f)).sort();
      const levels = files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))).sort((a, b) => a.id - b.id);
      send(res, 200, MIME['.json'], JSON.stringify(levels));
      return;
    }

    // 2. 真实 TS 逻辑模块（实时剥离类型转 ES Module）
    if (pathname.startsWith('/scripts/')) {
      let rel = pathname.slice('/scripts/'.length);
      let file = safeJoin(SCRIPTS_DIR, rel);
      if (file && !existsSync(file) && existsSync(file + '.ts')) file = file + '.ts';
      if (!file || !existsSync(file) || !statSync(file).isFile()) {
        send(res, 404, 'text/plain; charset=utf-8', 'Not Found: ' + pathname);
        return;
      }
      const js = transpileTsForBrowser(file);
      send(res, 200, MIME['.js'], js);
      return;
    }

    // 3. 真实美术图片与音效资源
    if (pathname.startsWith('/assets/')) {
      const rel = pathname.slice('/assets/'.length);
      const file = safeJoin(RESOURCES_DIR, rel);
      if (!file || !existsSync(file) || !statSync(file).isFile()) {
        send(res, 404, 'text/plain; charset=utf-8', 'Not Found: ' + pathname);
        return;
      }
      const ext = extname(file).toLowerCase();
      send(res, 200, MIME[ext] || 'application/octet-stream', readFileSync(file));
      return;
    }

    // 4. 预览页面
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const file = safeJoin(PREVIEW_DIR, rel);
    if (!file || !existsSync(file) || !statSync(file).isFile()) {
      send(res, 404, 'text/plain; charset=utf-8', 'Not Found');
      return;
    }
    const ext = extname(file).toLowerCase();
    send(res, 200, MIME[ext] || 'text/plain; charset=utf-8', readFileSync(file));
  } catch (err) {
    send(res, 500, 'text/plain; charset=utf-8', String(err && err.stack ? err.stack : err));
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Preview] 《连猫一起收》实时可玩预览已启动: http://localhost:${PORT}/`);
});
