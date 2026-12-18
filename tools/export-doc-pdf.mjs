#!/usr/bin/env node
/**
 * 将 docs/GAME_DESIGN_AND_DEV_DOC.md 渲染为精美 A4 排版 PDF：
 * - 日系治愈绘本暖色调（奶白纸面 + 蜂蜜暖橘 + 可可墨色），封面内嵌四只主角猫原画；
 * - 严格保留目录锚点、多列表格自动分页表头、代码块防截断、页眉页脚与页码；
 * - 使用本机无头 Chromium CDP Page.printToPDF 导出矢量文字可选 PDF（零外部依赖）。
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SRC_MD = path.join(ROOT, 'docs', 'GAME_DESIGN_AND_DEV_DOC.md');
const OUT_DIR = path.join(ROOT, 'docs', 'exports');
const OUT_PDF = path.join(OUT_DIR, '快把猫收进箱子-游戏设计方案与开发文档.pdf');
const CHROME = '/home/h-youmimier/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

fs.mkdirSync(OUT_DIR, { recursive: true });

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderInline(text) {
  // Strip local file:// links to readable code/text so PDF doesn't show broken local URIs
  let s = text.replace(/\[([^\]]+)\]\(file:\/\/[^)]+\)/g, '<code>$1</code>');
  // Keep web links clean
  s = s.replace(/\[([^\]]+)\]\((#[^)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2">$1</a>');
  // Preserve <br> explicitly used in markdown tables
  const BR_TOKEN = '@@BR_TOKEN@@';
  s = s.replace(/<br\s*\/?>/gi, BR_TOKEN);
  // Protect inline code before bold/italic
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => {
    const id = `@@CODE_${codes.length}@@`;
    codes.push(`<code>${escHtml(c)}</code>`);
    return id;
  });
  // Protect anchor/code tags already inserted
  const tags = [];
  s = s.replace(/<(a|code)\b[^>]*>[\s\S]*?<\/\1>/g, (m) => {
    const id = `@@TAG_${tags.length}@@`;
    tags.push(m);
    return id;
  });
  s = escHtml(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/@@TAG_(\d+)@@/g, (_, i) => tags[Number(i)]);
  s = s.replace(/@@CODE_(\d+)@@/g, (_, i) => codes[Number(i)]);
  s = s.replaceAll(BR_TOKEN, '<br>');
  return s;
}

function slugify(title) {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function parseMarkdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  let skippedTopTitle = false;
  let skippedTopMeta = false;
  let sectionCount = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip H1 + immediate metadata blockquote (rendered on custom cover page)
    if (!skippedTopTitle && line.startsWith('# ')) {
      skippedTopTitle = true;
      i += 1;
      continue;
    }
    if (skippedTopTitle && !skippedTopMeta && line.trim() === '') {
      i += 1;
      continue;
    }
    if (skippedTopTitle && !skippedTopMeta && line.startsWith('> ')) {
      while (i < lines.length && lines[i].startsWith('>')) i += 1;
      skippedTopMeta = true;
      continue;
    }
    if (line.trim() === '---') {
      i += 1;
      continue;
    }
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Fenced code block (supports both top-level and indented fences inside lists)
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i].replace(/^ {1,3}/, ''));
        i += 1;
      }
      i += 1;
      out.push(`<pre class="code-block" data-lang="${escHtml(lang)}"><code>${escHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // Headings
    const hm = line.match(/^(#{2,4})\s+(.*)$/);
    if (hm) {
      const level = hm[1].length;
      const rawTitle = hm[2].trim();
      const id = slugify(rawTitle);
      if (level === 2) {
        sectionCount += 1;
        // Start major chapters cleanly; keep 目录 on its own clean opening page
        const cls = sectionCount === 1 ? 'h2-toc' : 'h2-chapter';
        out.push(`<h2 id="${id}" class="${cls}">${renderInline(rawTitle)}</h2>`);
      } else if (level === 3) {
        out.push(`<h3 id="${id}">${renderInline(rawTitle)}</h3>`);
      } else {
        out.push(`<h4 id="${id}">${renderInline(rawTitle)}</h4>`);
      }
      i += 1;
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      const q = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        q.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote class="callout">${q.map(renderInline).join('<br>')}</blockquote>`);
      continue;
    }

    // Table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
      const splitRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((a) => {
        if (a.startsWith(':') && a.endsWith(':')) return 'center';
        if (a.endsWith(':')) return 'right';
        return 'left';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const isWideTable = headers.length >= 7;
      let html = `<table class="data-table${isWideTable ? ' compact-table' : ''}"><thead><tr>`;
      headers.forEach((h, idx) => {
        html += `<th style="text-align:${aligns[idx] || 'left'}">${renderInline(h)}</th>`;
      });
      html += '</tr></thead><tbody>';
      for (const r of rows) {
        html += '<tr>';
        headers.forEach((_, idx) => {
          html += `<td style="text-align:${aligns[idx] || 'left'}">${renderInline(r[idx] || '')}</td>`;
        });
        html += '</tr>';
      }
      html += '</tbody></table>';
      out.push(html);
      continue;
    }

    // Lists (ul / ol, with one level of indented sub-items)
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const isOl = /^\s*\d+\.\s+/.test(line);
      const tag = isOl ? 'ol' : 'ul';
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        const cur = lines[i];
        const indent = cur.match(/^(\s*)/)[1].length;
        const content = cur.replace(/^\s*([-*]|\d+\.)\s+/, '');
        if (indent >= 2 && items.length > 0) {
          items[items.length - 1].sub.push(content);
        } else {
          items.push({ text: content, sub: [] });
        }
        i += 1;
      }
      const cls = sectionCount === 1 && isOl ? 'toc-list' : 'styled-list';
      let html = `<${tag} class="${cls}">`;
      for (const it of items) {
        html += `<li>${renderInline(it.text)}`;
        if (it.sub.length > 0) {
          html += '<ul>' + it.sub.map((s) => `<li>${renderInline(s)}</li>`).join('') + '</ul>';
        }
        html += '</li>';
      }
      html += `</${tag}>`;
      out.push(html);
      continue;
    }

    // Paragraph
    const p = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].startsWith('> ') &&
      !lines[i].trim().startsWith('|') &&
      lines[i].trim() !== '---' &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      p.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${p.map(renderInline).join(' ')}</p>`);
  }

  return out.join('\n');
}

function imgDataUrl(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return '';
  const ext = path.extname(full).toLowerCase() === '.jpg' ? 'image/jpeg' : 'image/png';
  return `data:${ext};base64,${fs.readFileSync(full).toString('base64')}`;
}

const mdContent = fs.readFileSync(SRC_MD, 'utf8');
const bodyHtml = parseMarkdownToHtml(mdContent);

const catImgs = [
  { name: '奥利奥', role: '奶牛猫 · 客厅老大', src: imgDataUrl('assets/resources/images/cat/cow_idle.png') },
  { name: '煤球', role: '燕尾服 · 纸箱刺客', src: imgDataUrl('assets/resources/images/cat/tux_idle.png') },
  { name: '团子', role: '灰白短毛 · 毛线专家', src: imgDataUrl('assets/resources/images/cat/grey_idle.png') },
  { name: '汤圆', role: '银渐层 · 傲娇团宠', src: imgDataUrl('assets/resources/images/cat/silver_idle.png') },
];

const fullHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>《快把猫收进箱子》完整游戏设计方案与开发文档</title>
<style>
  @page {
    size: A4 portrait;
    margin: 20mm 16mm 18mm 16mm;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font-family: "Noto Sans SC", "WenQuanYi Zen Hei", "PingFang SC", "Microsoft YaHei", sans-serif;
    color: #4a3326;
    font-size: 9.8pt;
    line-height: 1.68;
    background: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  /* ===== 封面页（严丝合缝居中适配 A4 打印安全区） ===== */
  .cover-page {
    width: 100%;
    height: 256mm;
    padding: 18mm 15mm 16mm 15mm;
    background: linear-gradient(165deg, #fffbf4 0%, #fef2df 56%, #fae5c6 100%);
    border: 1.2px solid rgba(212, 166, 118, 0.55);
    border-radius: 18px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    page-break-after: always;
    overflow: hidden;
  }
  .cover-top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1.5px solid rgba(212, 166, 118, 0.5);
    padding-bottom: 10px;
    font-size: 9.5pt;
    color: #9a6c4c;
    font-weight: 600;
  }
  .cover-badge {
    display: inline-block;
    background: #ee9a48;
    color: #ffffff;
    padding: 4px 14px;
    border-radius: 99px;
    font-size: 9pt;
    font-weight: 700;
    letter-spacing: 0.6px;
  }
  .cover-hero {
    text-align: center;
    margin-top: 8mm;
  }
  .cover-kicker {
    display: inline-block;
    background: rgba(255, 253, 248, 0.85);
    border: 1px solid rgba(212, 178, 140, 0.7);
    color: #b46a24;
    padding: 5px 16px;
    border-radius: 99px;
    font-size: 9.5pt;
    font-weight: 700;
    margin-bottom: 14px;
  }
  .cover-title {
    font-family: "Noto Serif SC", "Noto Sans SC", serif;
    font-size: 32pt;
    font-weight: 800;
    color: #4f2f1e;
    margin: 0 0 10px 0;
    letter-spacing: 1.5px;
    line-height: 1.25;
  }
  .cover-subtitle {
    font-size: 14pt;
    color: #8c5c3e;
    font-weight: 600;
    margin: 0 0 18px 0;
  }
  .cover-cats {
    display: flex;
    justify-content: center;
    gap: 14px;
    margin: 22px 0 18px 0;
  }
  .cover-cat-card {
    width: 36mm;
    background: rgba(255, 253, 248, 0.92);
    border: 1.2px solid rgba(212, 178, 140, 0.6);
    border-radius: 16px;
    padding: 10px 6px 8px 6px;
    text-align: center;
    box-shadow: 0 6px 16px rgba(138, 86, 46, 0.1);
  }
  .cover-cat-card img {
    width: 24mm;
    height: 24mm;
    object-fit: contain;
    display: block;
    margin: 0 auto 4px auto;
  }
  .cover-cat-name {
    font-size: 10pt;
    font-weight: 700;
    color: #5b3a29;
  }
  .cover-cat-role {
    font-size: 7.5pt;
    color: #9c7254;
    margin-top: 2px;
  }
  .cover-meta-card {
    background: rgba(255, 253, 248, 0.94);
    border: 1.2px solid rgba(212, 178, 140, 0.65);
    border-radius: 16px;
    padding: 16px 20px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px 18px;
    font-size: 9.2pt;
  }
  .meta-item {
    display: flex;
    gap: 8px;
    border-bottom: 1px dashed rgba(212, 178, 140, 0.45);
    padding-bottom: 6px;
  }
  .meta-label {
    color: #9a6c4c;
    font-weight: 700;
    min-width: 68px;
  }
  .meta-val {
    color: #4a3326;
    font-weight: 600;
  }
  .cover-footer {
    text-align: center;
    font-size: 8.5pt;
    color: #9a7458;
    border-top: 1px solid rgba(212, 166, 118, 0.45);
    padding-top: 10px;
  }

  /* ===== 正文排版 ===== */
  .doc-body {
    padding: 0;
  }
  h2 {
    font-family: "Noto Serif SC", "Noto Sans SC", serif;
    font-size: 15.5pt;
    font-weight: 800;
    color: #4f2f1e;
    margin: 22px 0 10px 0;
    padding: 6px 0 6px 12px;
    border-left: 5px solid #ee9a48;
    border-bottom: 1.5px solid #f0dec4;
    background: linear-gradient(90deg, #fff6e8 0%, #ffffff 75%);
    break-after: avoid;
    page-break-after: avoid;
  }
  h2.h2-toc {
    margin-top: 0;
  }
  h2.h2-chapter {
    margin-top: 24px;
  }
  h3 {
    font-size: 11.8pt;
    font-weight: 700;
    color: #b4601c;
    margin: 15px 0 7px 0;
    padding-bottom: 2px;
    border-bottom: 1px dashed #edd8ba;
    break-after: avoid;
    page-break-after: avoid;
  }
  h4 {
    font-size: 10.3pt;
    font-weight: 700;
    color: #5b3a29;
    margin: 10px 0 5px 0;
    break-after: avoid;
  }
  p {
    margin: 6px 0 8px 0;
    text-align: justify;
  }
  a {
    color: #c46b24;
    text-decoration: none;
  }
  strong {
    color: #3f2416;
    font-weight: 700;
  }
  code {
    font-family: "WenQuanYi Zen Hei Mono", "SFMono-Regular", Consolas, monospace;
    font-size: 8.6pt;
    background: #fbf2e4;
    color: #9e4f16;
    padding: 1px 5px;
    border-radius: 4px;
    border: 0.6px solid #ebd7ba;
  }
  pre.code-block {
    background: #fcf7ef;
    border: 1px solid #e7d4b8;
    border-left: 4px solid #d49654;
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 8pt;
    line-height: 1.5;
    overflow-x: hidden;
    white-space: pre-wrap;
    word-break: break-all;
    margin: 8px 0 12px 0;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  pre.code-block code {
    background: none;
    border: none;
    padding: 0;
    color: #4f3524;
    font-size: 8pt;
  }
  blockquote.callout {
    margin: 10px 0 12px 0;
    padding: 9px 14px;
    background: #fff8ed;
    border-left: 4px solid #ee9a48;
    border-radius: 0 8px 8px 0;
    color: #6b4832;
    font-size: 9.2pt;
    break-inside: avoid;
  }

  /* 目录样式 */
  ol.toc-list {
    background: #fffaf2;
    border: 1px solid #ecd9bc;
    border-radius: 12px;
    padding: 14px 24px 14px 36px;
    margin: 10px 0 20px 0;
    columns: 1;
    page-break-after: always;
  }
  ol.toc-list li {
    margin: 7px 0;
    font-size: 10.5pt;
    font-weight: 600;
    color: #5b3a29;
  }

  /* 列表 */
  ul.styled-list, ol.styled-list {
    margin: 5px 0 10px 0;
    padding-left: 20px;
  }
  ul.styled-list li, ol.styled-list li {
    margin: 3.5px 0;
  }
  ul.styled-list ul, ol.styled-list ul {
    margin: 3px 0 4px 0;
    padding-left: 18px;
  }

  /* 表格 */
  table.data-table {
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0 14px 0;
    font-size: 8.6pt;
    line-height: 1.48;
    border: 1px solid #e2c8a4;
    border-radius: 8px;
    overflow: hidden;
  }
  table.data-table thead {
    display: table-header-group;
  }
  table.data-table tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  table.data-table th {
    background: #fae8cd;
    color: #4f2f1e;
    font-weight: 700;
    padding: 6.5px 7px;
    border: 0.8px solid #e2c8a4;
    white-space: nowrap;
  }
  table.data-table td {
    padding: 5.5px 7px;
    border: 0.8px solid #ecdac0;
    vertical-align: top;
    color: #4a3326;
  }
  table.data-table:not(.compact-table) td:first-child {
    min-width: 68px;
  }
  table.data-table tbody tr:nth-child(even) {
    background: #fffaf3;
  }
  table.compact-table {
    font-size: 7.4pt;
    line-height: 1.38;
  }
  table.compact-table th, table.compact-table td {
    padding: 4px 4.5px;
  }
  table.compact-table th {
    white-space: normal;
  }
</style>
</head>
<body>
  <section class="cover-page">
    <div class="cover-top-bar">
      <span>深圳泰裤辣网络科技有限公司 · 产品与研发文档</span>
      <span class="cover-badge">v1.0.1 正式版</span>
    </div>

    <div class="cover-hero">
      <div class="cover-kicker">微信小游戏 · 日系水彩治愈收纳解谜</div>
      <h1 class="cover-title">《快把猫收进箱子》</h1>
      <div class="cover-subtitle">完整游戏设计方案与全模块开发文档</div>

      <div class="cover-cats">
        ${catImgs.map((c) => `
          <div class="cover-cat-card">
            ${c.src ? `<img src="${c.src}" alt="${c.name}" />` : ''}
            <div class="cover-cat-name">${c.name}</div>
            <div class="cover-cat-role">${c.role}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <div>
      <div class="cover-meta-card">
        <div class="meta-item"><span class="meta-label">游戏引擎</span><span class="meta-val">Cocos Creator 3.8.8 + TypeScript</span></div>
        <div class="meta-item"><span class="meta-label">商业模式</span><span class="meta-val">纯单机 IAA（仅激励视频、零内购）</span></div>
        <div class="meta-item"><span class="meta-label">核心体量</span><span class="meta-val">13 主线关 × 5 玩法模式 × 6 大机关</span></div>
        <div class="meta-item"><span class="meta-label">养成体系</span><span class="meta-val">4 猫双面技能 · 12 成就 · 4 客厅小物</span></div>
        <div class="meta-item"><span class="meta-label">质量防线</span><span class="meta-val">157 项自动测试 · 求解器永不死局</span></div>
        <div class="meta-item"><span class="meta-label">适龄合规</span><span class="meta-val">8+ · 零个人信息收集 · 隐私双兜底</span></div>
      </div>
      <div class="cover-footer">
        在线试玩：https://youmimier.github.io/lianmao-yiqishou/ &nbsp;|&nbsp; 文档源码：docs/GAME_DESIGN_AND_DEV_DOC.md
      </div>
    </div>
  </section>

  <main class="doc-body">
    ${bodyHtml}
  </main>
</body>
</html>`;

// Serve HTML over loopback and print to PDF via Headless Chrome CDP
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fullHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const cdpPort = 9366;
const chrome = spawn(CHROME, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  `--remote-debugging-port=${cdpPort}`,
  'about:blank',
], { stdio: 'ignore' });

async function waitCdp() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('CDP failed to start');
}

const ws = new WebSocket(await waitCdp());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = nextId++;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});

await send('Page.enable');
await send('Page.navigate', { url });
await new Promise((r) => setTimeout(r, 1200));

const pdfRes = await send('Page.printToPDF', {
  printBackground: true,
  preferCSSPageSize: true,
  displayHeaderFooter: true,
  headerTemplate: `<div style="width:100%;font-size:8px;font-family:'Noto Sans SC',sans-serif;color:#a07c60;padding:0 16mm;display:flex;justify-content:space-between;border-bottom:0.5px solid #ead8be;padding-bottom:3px;"><span>《快把猫收进箱子》完整游戏设计方案与开发文档</span><span>v1.0.1</span></div>`,
  footerTemplate: `<div style="width:100%;font-size:8px;font-family:'Noto Sans SC',sans-serif;color:#a07c60;padding:0 16mm;display:flex;justify-content:space-between;"><span>深圳泰裤辣网络科技有限公司 · 微信小游戏项目文档</span><span>第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</span></div>`,
});

const pdfBuf = Buffer.from(pdfRes.data, 'base64');
fs.writeFileSync(OUT_PDF, pdfBuf);
console.log(`已导出 PDF: ${OUT_PDF} (${(pdfBuf.length / 1024).toFixed(1)} KB)`);

ws.close();
chrome.kill();
server.close();
