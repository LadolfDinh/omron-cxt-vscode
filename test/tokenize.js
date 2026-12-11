'use strict';
/*
 * Tô màu thử file .cxt bằng engine TextMate thật của VS Code.
 *   node test/tokenize.js TM_DIR FILE.cxt [dong_bat_dau dong_ket_thuc]
 * TM_DIR chứa vscode-textmate/ và vscode-oniguruma/ (giải nén từ node_modules.asar của VS Code).
 * Kiểm tra: mọi dòng "END;" / "BEGIN" ngoài literal phải mang scope keyword.other.block (không bị
 * vùng literal nuốt), mọi dòng mnemonic trong SL phải nằm trong meta.embedded.block.mnemonic.
 */
const fs = require('fs');
const path = require('path');
const [tmDir, file, a, b] = process.argv.slice(2);
const tm = require(path.join(tmDir, 'vscode-textmate', 'release', 'main.js'));
const onig = require(path.join(tmDir, 'vscode-oniguruma', 'release', 'main.js'));
const { CxtModel } = require('../lib/cxt');

(async () => {
  const wasm = fs.readFileSync(path.join(tmDir, 'vscode-oniguruma', 'release', 'onig.wasm')).buffer;
  await onig.loadWASM(wasm);
  const reg = new tm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: (s) => new onig.OnigScanner(s), createOnigString: (s) => new onig.OnigString(s) }),
    loadGrammar: async () => tm.parseRawGrammar(fs.readFileSync(path.join(__dirname, '..', 'syntaxes', 'cxt.tmLanguage.json'), 'utf8'), 'x.json'),
  });
  const g = await reg.loadGrammar('source.cxt');
  const text = fs.readFileSync(file, 'latin1');
  const lines = text.split(/\r?\n/);
  const m = new CxtModel(text);
  let st = tm.INITIAL;
  const toks = [];
  const t0 = Date.now();
  for (const line of lines) {
    const r = g.tokenizeLine(line, st);
    toks.push(r.tokens);
    st = r.ruleStack;
  }
  const ms = Date.now() - t0;
  const scopesAt = (ln, col) => {
    const t = toks[ln].find((x) => x.startIndex <= col && col < x.endIndex) || toks[ln][toks[ln].length - 1];
    return t ? t.scopes.join(' ') : '';
  };
  let bad = 0;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (m.litAt[i] >= 0) continue;
    if ((s === 'END;' || s === 'BEGIN') && scopesAt(i, lines[i].indexOf(s)).indexOf('keyword.other.block') < 0) {
      if (bad++ < 5) console.log('[SAI] dong ' + (i + 1) + ' "' + s + '": ' + scopesAt(i, lines[i].indexOf(s)));
    }
  }
  let badSl = 0;
  for (const r of m.rungs) {
    for (const ins of r.instrs) {
      if (ins.fbElem) continue;
      const sc = scopesAt(ins.line, ins.col);
      if (sc.indexOf('meta.embedded.block.mnemonic') < 0) { if (badSl++ < 5) console.log('[SAI SL] dong ' + (ins.line + 1) + ': ' + sc); }
    }
  }
  console.log(path.basename(file) + ': ' + lines.length + ' dong, ' + ms + ' ms; BEGIN/END sai scope: ' + bad + '; dong SL sai scope: ' + badSl);
  if (a) {
    for (let i = +a - 1; i < +b; i++) {
      console.log(String(i + 1).padStart(5) + ' | ' + toks[i].map((t) => JSON.stringify(lines[i].slice(t.startIndex, t.endIndex)) + '<' + t.scopes.slice(1).map((s) => s.replace(/\.cxt$/, '')).join(' ') + '>').join(' '));
    }
  }
  process.exit(bad || badSl ? 1 : 0);
})();
