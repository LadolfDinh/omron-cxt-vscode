'use strict';
/*
 * Tao trang HTML xem thu webview ladder ngoai VS Code (de kiem tra giao dien bang trinh duyet).
 *   node test/preview.js FILE.cxt OUT.html [loc]
 */
const fs = require('fs');
const path = require('path');
const { CxtModel } = require('../lib/cxt');
const { webModel } = require('../lib/webmodel');

const [file, out, q] = process.argv.slice(2);
const buf = fs.readFileSync(file);
let text;
try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('gbk').decode(buf); }
const m = new CxtModel(text);
const wm = webModel(m, path.basename(file));
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><style>${read('media/ladder.css')}</style></head>
<body>
<header id="bar"><select id="sec"></select><input id="q" type="search" placeholder="Lọc">
<label><input id="cmt" type="checkbox" checked> Chú thích</label>
<button id="zo">−</button><span id="zv">100%</span><button id="zi">+</button><span id="info"></span></header>
<div id="note">Xem thử ngoài VS Code.</div><main id="content"></main>
<script>
window.acquireVsCodeApi = function () { return { getState() { return ${JSON.stringify({ q: q || '' })}; }, setState() {}, postMessage(m) {
  if (m.type === 'ready') setTimeout(function () { window.postMessage({ type: 'model', model: window.__MODEL, comments: true }, '*'); }, 0);
} }; };
window.__MODEL = ${JSON.stringify(wm)};
</script>
<script>${read('lib/ladder.js')}</script>
<script>${read('media/ladder-view.js')}</script>
</body></html>`;
fs.writeFileSync(out, html);
console.log('Da ghi ' + out + ' (' + wm.sections.reduce((s, x) => s + x.r.length, 0) + ' rung)');
