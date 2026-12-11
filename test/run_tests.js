'use strict';
/*
 * Kiem tra parser + bo dung ladder tren cac file .cxt that.
 *   node test/run_tests.js [THU_MUC_HOAC_FILE...]   (mac dinh: thu muc workspace cha)
 *
 * 1. Parser: so rung = tong RC, moi rung co SL, so section = tong SC.
 * 2. Ladder: voi moi rung ve duoc, gia tri logic cua MOI ngo ra trong cay ladder phai bang
 *    gia tri tinh truc tiep tu mnemonic bang may stack mo phong CPU Omron (doc lap voi bo dung),
 *    tren moi to hop dau vao (vet can neu <= 10 bien, nguoc lai 600 to hop ngau nhien).
 * 3. Render SVG khong loi.
 */
const fs = require('fs');
const path = require('path');
const { CxtModel } = require('../lib/cxt');
const ladder = require('../lib/ladder');

function walk(p, out) {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    for (const f of fs.readdirSync(p)) if (f !== 'node_modules' && f !== '.git') walk(path.join(p, f), out);
  } else if (/\.cxt$/i.test(p)) out.push(p);
  return out;
}

function decode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { /* GBK */ }
  return new TextDecoder('gbk').decode(buf);
}

// ---- may stack Omron, viet doc lap voi ladder.buildRung ----
const CMP = /^(LD|AND|OR)(=|<>|<=|>=|<|>)(L|S|SL|D|DL)?$/;
function simulate(instrs, val) {
  const st = [];
  const tr = {};
  const res = {};
  instrs.forEach((ins, idx) => {
    const pm = ladder.parseMnem(ins.m);
    const b = pm.base;
    const op = ins.o[0] ? String(ins.o[0].t).toUpperCase() : '';
    const edge = pm.prefix.includes('@') ? '@' : pm.prefix.includes('%') ? '%' : '';
    let v, kind = null;
    if (/^(LD|AND|OR)(NOT)?$/.test(b)) {
      if (b === 'LD' && /^TR\d+$/.test(op)) { st.push(tr[op]); return; }
      v = !!val(edge + ins.o[0].t);
      if (b.endsWith('NOT')) v = !v;
      kind = b.replace(/NOT$/, '');
    } else if (CMP.test(b)) {
      const m = CMP.exec(b);
      v = !!val('cmp:' + edge + m[2] + (m[3] || '') + ':' + ins.o.map((o) => o.t).join(','));
      kind = m[1];
    }
    if (kind === 'LD') { st.push(v); return; }
    if (kind === 'AND') { st[st.length - 1] = st[st.length - 1] && v; return; }
    if (kind === 'OR') { st[st.length - 1] = st[st.length - 1] || v; return; }
    if (b === 'ANDLD' || b === 'ORLD') {
      const y = st.pop(), x = st.pop();
      st.push(b === 'ANDLD' ? x && y : x || y);
      return;
    }
    if (b === 'OUT' && /^TR\d+$/.test(op)) { tr[op] = st[st.length - 1]; return; }
    if (ladder.MULTI[b]) { res[idx] = st.splice(st.length - ladder.MULTI[b].length); return; }
    if (ladder.classify(b) === 'nocond') { res[idx] = true; return; }
    res[idx] = st.length ? st[st.length - 1] : true;
  });
  return res;
}

function varsOf(instrs) {
  const seen = new Set();
  simulate(instrs, (k) => { seen.add(k); return false; });
  return [...seen];
}

function same(a, b) {
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  if (ka.join() !== kb.join()) return 'tap ngo ra khac: ' + ka + ' / ' + kb;
  for (const k of ka) {
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return 'lenh #' + k + ': ladder=' + JSON.stringify(a[k]) + ' mnemonic=' + JSON.stringify(b[k]);
  }
  return null;
}

let seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

function checkRung(instrs) {
  const b = ladder.buildRung(instrs);
  if (!b.ok) return { fail: b.error };
  const vars = varsOf(instrs);
  const n = vars.length;
  const trials = n <= 10 ? 1 << n : 600;
  for (let t = 0; t < trials; t++) {
    const env = {};
    vars.forEach((v, i) => { env[v] = n <= 10 ? !!((t >> i) & 1) : rnd() < 0.5; });
    const val = (k) => !!env[k];
    const d = same(ladder.evalRung(b, val), simulate(instrs, val));
    if (d) return { mismatch: d, env };
  }
  const r1 = ladder.renderRung(b, { comments: true });
  if (r1.error) return { fail: 've: ' + r1.error };
  const r2 = ladder.renderRung(b, { comments: false });
  if (!/^<svg[\s\S]*<\/svg>$/.test(r1.svg) || !r2.svg || /NaN|undefined/.test(r1.svg)) return { mismatch: 'SVG hong' };
  return { ok: true, vars: n };
}

const args = process.argv.slice(2);
const roots = args.length ? args : [path.resolve(__dirname, '..', '..')];
const files = [];
for (const r of roots) walk(r, files);

let nRung = 0, nOk = 0, nFail = 0, nBad = 0, nStructErr = 0, nEmpty = 0;
const reasons = {};
const t0 = Date.now();
for (const f of files) {
  const text = decode(fs.readFileSync(f));
  const m = new CxtModel(text);
  const rc = [...text.matchAll(/^\s*RC:=(\d+);/gm)].reduce((s, x) => s + +x[1], 0);
  const sc = [...text.matchAll(/^\s*SC:=(\d+);/gm)].reduce((s, x) => s + +x[1], 0);
  const rel = path.relative(roots[0], f);
  const probs = [];
  if (m.rungs.length !== rc) probs.push('so rung ' + m.rungs.length + ' != tong RC ' + rc);
  if (m.sections.length !== sc) probs.push('so section ' + m.sections.length + ' != tong SC ' + sc);
  const noSl = m.rungs.filter((r) => !r.sl && !r.blankSl && !r.fb).length;
  if (noSl) probs.push(noSl + ' rung khong co SL');
  if (m.errors.length) probs.push('loi marker: ' + m.errors[0].msg);
  if (probs.length) { nStructErr++; console.log('[PARSER] ' + rel + ': ' + probs.join('; ')); }
  for (const r of m.rungs) {
    if (r.empty) { nEmpty++; continue; }
    nRung++;
    const instrs = m.ladderInstrs(r);
    const res = checkRung(instrs);
    if (res.ok) nOk++;
    else if (res.fail) {
      nFail++;
      const key = res.fail.replace(/TR\d+/, 'TRn').replace(/lenh \S+/, 'lenh X');
      (reasons[key] = reasons[key] || []).push(rel + ' ' + r.section.name + ' R' + r.index);
    } else {
      nBad++;
      console.log('[SAI LOGIC] ' + rel + ' ' + r.section.name + ' R' + r.index + ': ' + res.mismatch);
      console.log('   ' + instrs.map((i) => i.m + ' ' + i.o.map((o) => o.t).join(' ')).join(' | '));
    }
  }
}
console.log('');
console.log('File: ' + files.length + '   rung co lenh: ' + nRung + '   rung trong (SL rong): ' + nEmpty +
  '   thoi gian: ' + (Date.now() - t0) + ' ms');
console.log('Ladder ve duoc va tuong duong mnemonic: ' + nOk);
console.log('Khong ve (hien mnemonic thay the): ' + nFail);
for (const [k, v] of Object.entries(reasons)) console.log('   ' + v.length + ' x ' + k + '   vd: ' + v[0]);
console.log('SAI LOGIC (ladder khac mnemonic): ' + nBad);
console.log('File loi cau truc parser: ' + nStructErr);
process.exit(nBad || nStructErr ? 1 : 0);
