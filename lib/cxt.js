'use strict';
/*
 * Phan tich file text export CX-Programmer (.cxt). Khong phu thuoc vscode, test duoc bang node.
 * Quy uoc dinh dang (do tren file that):
 *   - Khoi "Key:=" + "BEGIN" ... "END;"; thuoc tinh "Key:=value;".
 *   - "$?St$Bk?_#[N]" mo va dong mot chuoi nhieu dong (SL mnemonic, Com, Data hex).
 *   - List: "BEGIN_LIST_$#[N]" ... "END_LIST_$#[N];".
 * Moi so dong trong model deu tinh tu 0 (giong vscode).
 */
const ladder = require('./ladder');
const { SYSFLAGS, constDoc } = require('./instructions');

const MARK_RE = /\$\?St\$Bk\?_#\[(\d+)\]/g;
const KEY_RE = /([A-Za-z_]\w*(?:\[\d+\])?):=\s*$/;
const OPEN_RE = /^([A-Za-z_]\w*(?:\[\d+\])?):=$/;
const ATTR_RE = /^([A-Za-z_]\w*(?:\[\d+\])?|\[\d+\]):=(.*);$/;
const ELEM_SEP = '\x11'; // phan tu do hoa cua rung goi FB: [i]:="hang\x11cot\x11?\x11?\x11?\x11TU_KHOA\x11toan_hang\x11loai"
const LIST_BEGIN_RE = /^BEGIN_LIST_\$#\[(\d+)\]$/;
const LIST_END_RE = /^END_LIST_\$#\[(\d+)\];$/;
const INDEXED_RE = /^([A-Za-z_]\w*)\[(\d+)\]$/;

function pad2(n) { return n < 10 ? '0' + n : String(n); }

function unquote(s) {
  s = String(s == null ? '' : s).trim();
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') s = s.slice(1, -1);
  return s;
}

/** Khoa chuan hoa cua dia chi/symbol: "W9.01", "D600", "0.00", "T90", "sym:P_On"; null neu la hang so. */
function opKey(text, base, j) {
  if (!text) return null;
  let t = String(text);
  if (/^[#&]/.test(t) || /^[+-]\d/.test(t)) return null;
  t = t.replace(/^[@*]/, '');
  if (j === 0 && /^\d+$/.test(t)) {
    if (ladder.TIMERS.has(base)) return 'T' + parseInt(t, 10);
    if (ladder.COUNTERS.has(base)) return 'C' + parseInt(t, 10);
  }
  const m = /^(TR|W|H|A|D|T|C|E\d*_)?(\d+)(?:\.(\d+))?$/i.exec(t);
  if (m) {
    const area = (m[1] || '').toUpperCase();
    return area + parseInt(m[2], 10) + (m[3] !== undefined ? '.' + pad2(parseInt(m[3], 10)) : '');
  }
  if (/^[A-Za-z_\u0080-￿][^\s,;]*$/.test(t)) return 'sym:' + t;
  return null;
}

function splitCsv(s) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { q = !q; cur += ch; } else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

function mkBlock(name, headLine, beginLine, parent) {
  return { name, headLine, beginLine, endLine: -1, parent, children: [], attrs: new Map() };
}

class CxtModel {
  constructor(text) {
    this.lines = String(text).split(/\r?\n/);
    this.literals = [];
    this.lists = [];
    this.errors = [];
    this.sections = [];
    this.rungs = [];
    this.symbols = new Map();   // key -> [sym]
    this.symbolList = [];
    this.usages = new Map();    // key -> [use]
    this.lineInfo = new Map();  // line -> {rung, ins}
    this.litAt = new Int32Array(this.lines.length).fill(-1);
    this._parseLiterals();
    this._parseBlocks();
    this._walk(this.root, { owner: '', fb: false, section: null });
    this.rungs.sort((a, b) => a.headLine - b.headLine);
    this.rungs.forEach((r, i) => { r.id = i; });
    this._parseSymbols();
    this._index();
    this.header = this._header();
  }

  // ---------- literal $?St$Bk?_#[N] ----------
  _parseLiterals() {
    const L = this.lines;
    const marks = [];
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      if (s.indexOf('$?St$Bk?_#[') < 0) continue;
      MARK_RE.lastIndex = 0;
      let m;
      while ((m = MARK_RE.exec(s))) marks.push({ line: i, col: m.index, end: m.index + m[0].length, id: +m[1] });
    }
    for (let k = 0; k < marks.length; k += 2) {
      const a = marks[k], b = marks[k + 1];
      if (!b) { this.errors.push({ line: a.line, msg: 'marker #[' + a.id + '] khong co marker dong' }); break; }
      if (a.id !== b.id) { this.errors.push({ line: a.line, msg: 'marker #[' + a.id + '] khong khop #[' + b.id + ']' }); break; }
      let before = L[a.line].slice(0, a.col).trim();
      let keyLine = a.line;
      if (!before && a.line > 0) { before = L[a.line - 1].trim(); keyLine = a.line - 1; }
      const km = KEY_RE.exec(before);
      const lit = { id: a.id, key: km ? km[1] : 'inline', keyLine: km ? keyLine : -1, open: a, close: b };
      const idx = this.literals.push(lit) - 1;
      for (let i = a.line; i <= b.line; i++) this.litAt[i] = idx;
    }
  }

  literalText(lit) {
    const L = this.lines;
    if (lit.open.line === lit.close.line) return L[lit.open.line].slice(lit.open.end, lit.close.col);
    const parts = [L[lit.open.line].slice(lit.open.end)];
    for (let i = lit.open.line + 1; i < lit.close.line; i++) parts.push(L[i]);
    parts.push(L[lit.close.line].slice(0, lit.close.col));
    return parts.join('\n');
  }

  // ---------- cay khoi BEGIN/END ----------
  _parseBlocks() {
    const L = this.lines;
    const root = mkBlock('<root>', -1, -1, null);
    root.endLine = L.length - 1;
    const stack = [root];
    let pending = null, pendingLine = -1, list = null;
    for (let i = 0; i < L.length; i++) {
      const top = stack[stack.length - 1];
      if (this.litAt[i] >= 0) {
        const lit = this.literals[this.litAt[i]];
        if (i === lit.open.line && pending && lit.keyLine === pendingLine) {
          if (!top.attrs.has(pending)) top.attrs.set(pending, { lit, line: pendingLine });
          pending = null;
        }
        if (list) list.entries.push(i);
        continue;
      }
      const s = L[i].trim();
      if (!s) continue;
      let m;
      if (list) {
        if (LIST_END_RE.test(s)) { list.endLine = i; list = null; } else list.entries.push(i);
        continue;
      }
      if ((m = LIST_BEGIN_RE.exec(s))) {
        list = { id: +m[1], key: pending, keyLine: pending ? pendingLine : i, beginLine: i, endLine: -1, entries: [], block: top };
        this.lists.push(list);
        pending = null;
        continue;
      }
      if (s === 'BEGIN') {
        const b = mkBlock(pending || '?', pending ? pendingLine : i, i, top);
        top.children.push(b);
        stack.push(b);
        pending = null;
        continue;
      }
      if (s === 'END;') {
        if (stack.length > 1) stack.pop().endLine = i;
        pending = null;
        continue;
      }
      if ((m = OPEN_RE.exec(s))) { pending = m[1]; pendingLine = i; continue; }
      if ((m = ATTR_RE.exec(s))) {
        if (!top.attrs.has(m[1])) top.attrs.set(m[1], { value: m[2], line: i });
        pending = null;
      }
    }
    while (stack.length > 1) stack.pop().endLine = L.length - 1;
    if (list && list.endLine < 0) list.endLine = L.length - 1;
    this.root = root;
  }

  attr(b, name) {
    const a = b.attrs.get(name);
    if (!a) return undefined;
    return a.lit ? this.literalText(a.lit) : a.value;
  }

  // ---------- section / rung ----------
  _walk(b, ctx) {
    let c = ctx;
    if (/^Program\[\d+\]$/.test(b.name)) c = { owner: unquote(this.attr(b, 'Name')) || b.name, fb: false, section: null, block: b };
    else if (b.name === 'FunctionBlock') c = { owner: unquote(this.attr(b, 'Name')) || 'FB', fb: true, section: null, block: b };
    if (/^Sec\[\d+\]$/.test(b.name) && b.attrs.has('SecName')) {
      const sn = b.attrs.get('SecName');
      const sec = {
        id: this.sections.length, name: unquote(sn.value), owner: c.owner, fb: c.fb,
        headLine: b.headLine, endLine: b.endLine, nameLine: sn.line, rungs: [], block: b, program: c.block,
      };
      this.sections.push(sec);
      c = Object.assign({}, c, { section: sec });
    }
    const m = INDEXED_RE.exec(b.name);
    if (m && m[1] === 'R' && c.section && b.parent && b.parent.name === 'ProgramData') this._rung(b, +m[2], c.section);
    for (const ch of b.children) this._walk(ch, c);
  }

  _rung(b, index, sec) {
    const r = {
      id: -1, index, section: sec, headLine: b.headLine, endLine: b.endLine,
      com: '', comLines: null, sl: null, instrs: [], block: b,
    };
    const ca = b.attrs.get('Com');
    if (ca) {
      if (ca.lit) {
        const txt = this.literalText(ca.lit);
        r.com = txt.split('\n').map((s) => s.replace(/^\s*\*+\s*$/, '').trim()).filter(Boolean).join(' / ');
        r.comLines = [ca.line, ca.lit.close.line];
      } else {
        r.com = unquote(ca.value);
        r.comLines = [ca.line, ca.line];
      }
    }
    const sa = b.attrs.get('SL');
    if (sa && sa.lit) {
      const lit = sa.lit;
      r.sl = { keyLine: sa.line, open: lit.open.line, close: lit.close.line };
      const last = lit.close.col > 0 ? lit.close.line : lit.close.line - 1;
      for (let i = lit.open.line + 1; i <= last; i++) {
        const text = i === lit.close.line ? this.lines[i].slice(0, lit.close.col) : this.lines[i];
        const ins = this._instr(text, i, r);
        if (ins) r.instrs.push(ins);
      }
    }
    if (!sa) this._fbRung(b, r);
    // CX-Programmer luon de 1 rung trong (SL:="";) o cuoi moi section.
    r.empty = r.instrs.length === 0;
    r.blankSl = !!(sa && !sa.lit && unquote(sa.value) === '');
    sec.rungs.push(r);
    this.rungs.push(r);
  }

  /** Rung goi Function Block luu dang phan tu do hoa (khong co SL). */
  _fbRung(b, r) {
    const elems = [];
    for (const [name, a] of b.attrs) {
      const m = /^\[(\d+)\]$/.exec(name);
      if (!m || a.lit || a.value.indexOf(ELEM_SEP) < 0) continue;
      const p = unquote(a.value).split(ELEM_SEP);
      if (p.length < 8) continue;
      elems.push({ idx: +m[1], line: a.line, kw: p[5].toUpperCase(), opnd: p[6] });
    }
    if (!elems.length) return;
    elems.sort((x, y) => x.idx - y.idx);
    r.fb = { name: '', call: null, cond: [], inputs: [], outputs: [] };
    for (const e of elems) {
      const text = this.lines[e.line];
      const pos = text.indexOf(ELEM_SEP + e.opnd + ELEM_SEP);
      const start = pos >= 0 ? pos + 1 : text.indexOf(e.opnd);
      const pm = ladder.parseMnem(e.kw);
      const ins = {
        line: e.line, col: Math.max(0, text.indexOf(e.kw)), mnem: e.kw, prefix: pm.prefix, base: pm.base, fn: pm.fn,
        kind: ladder.classify(pm.base), ops: [], rung: r, writeIdx: -1, fbElem: true,
      };
      if (e.opnd) ins.ops.push({ text: e.opnd, start, end: start + e.opnd.length, key: e.kw === 'FBCALL' ? null : opKey(e.opnd, pm.base, 0), j: 0 });
      ins.writeIdx = ladder.writeOperand(pm.base, ins.ops.length);
      r.instrs.push(ins);
      if (e.kw === 'FBCALL') { r.fb.name = e.opnd; r.fb.call = ins; } else if (e.kw === 'FB_INPUT') r.fb.inputs.push(ins);
      else if (e.kw === 'FB_OUTPUT') r.fb.outputs.push(ins);
      else r.fb.cond.push(ins);
    }
  }

  /**
   * Danh sach lenh cho bo ve ladder: [{m, l, o: [{t, c, d, p}]}]. c = chu thich, d = chu thich suy ra,
   * p = 'in'/'out' cho chan FB. Rung goi FB duoc gop thanh 1 hop FBCALL.
   */
  ladderInstrs(r, opts) {
    const self = this;
    function conv(ins) {
      return {
        m: ins.mnem, l: ins.line,
        o: ins.ops.map((op) => {
          const n = self.opNote(ins, op, opts);
          return { t: op.text, c: n ? n.text : '', d: !!(n && n.derived) };
        }),
      };
    }
    if (!r.fb) return r.instrs.map(conv);
    const out = r.fb.cond.map(conv);
    const pins = [];
    for (const ins of r.fb.inputs) for (const o of conv(ins).o) pins.push(Object.assign(o, { p: 'in' }));
    for (const ins of r.fb.outputs) for (const o of conv(ins).o) pins.push(Object.assign(o, { p: 'out' }));
    out.push({ m: 'FBCALL ' + r.fb.name, l: r.fb.call ? r.fb.call.line : r.headLine, o: pins });
    return out;
  }

  _instr(text, line, rung) {
    const re = /\S+/g;
    const toks = [];
    let m;
    while ((m = re.exec(text))) toks.push({ t: m[0], s: m.index });
    if (!toks.length || toks[0].t[0] === "'") return null;
    const pm = ladder.parseMnem(toks[0].t);
    const ins = {
      line, col: toks[0].s, mnem: toks[0].t, prefix: pm.prefix, base: pm.base, fn: pm.fn,
      kind: ladder.classify(pm.base), ops: [], rung, writeIdx: -1,
    };
    for (let j = 1; j < toks.length; j++) {
      const t = toks[j];
      ins.ops.push({ text: t.t, start: t.s, end: t.s + t.t.length, key: opKey(t.t, pm.base, j - 1), j: j - 1 });
    }
    ins.writeIdx = ladder.writeOperand(pm.base, ins.ops.length);
    return ins;
  }

  // ---------- bang symbol ----------
  _parseSymbols() {
    for (const list of this.lists) {
      if (list.key !== 'VariableList') continue;
      let scope = 'local', owner = '';
      for (let b = list.block; b; b = b.parent) {
        if (b.name === 'GlobalVariables') { scope = 'global'; break; }
        if (/^Program\[\d+\]$/.test(b.name) || b.name === 'FunctionBlock') { owner = unquote(this.attr(b, 'Name')); break; }
      }
      for (const i of list.entries) {
        let s = this.lines[i].trim();
        if (!s.endsWith(';') || this.litAt[i] >= 0) continue;
        s = s.slice(0, -1);
        const f = splitCsv(s);
        if (f.length < 4) continue;
        const sym = {
          name: f[0].trim(), addr: f[1].trim(), type: f[2].trim(),
          comment: unquote(f[f.length - 1]), line: i, scope, owner,
        };
        sym.key = sym.addr ? opKey(sym.addr, '', 1) : (sym.name ? 'sym:' + sym.name : null);
        this.symbolList.push(sym);
        if (sym.key) push(this.symbols, sym.key, sym);
        if (sym.name && sym.addr) push(this.symbols, 'sym:' + sym.name, sym);
      }
    }
  }

  _index() {
    for (const r of this.rungs) {
      for (const ins of r.instrs) {
        this.lineInfo.set(ins.line, { rung: r, ins });
        ins.ops.forEach((op, j) => {
          if (!op.key || op.key.startsWith('TR')) return;
          push(this.usages, op.key, { rung: r, ins, op, write: j === ins.writeIdx });
        });
      }
    }
  }

  _header() {
    const name = unquote(this.attr(this.root, 'Name') || '');
    let dev = '', ip = '';
    for (let i = 0; i < Math.min(this.lines.length, 400); i++) {
      const s = this.lines[i];
      if (s.indexOf('Config:=') >= 0) {
        const d = /DEV:([^;"]+)/.exec(s); if (d) dev = d[1];
        const p = /IPADDR:([\d.]+)/.exec(s); if (p) ip = p[1];
        break;
      }
    }
    return { name, dev, ip };
  }

  // ---------- truy van ----------
  rungAt(line) {
    const R = this.rungs;
    let lo = 0, hi = R.length - 1, best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (R[mid].headLine <= line) { best = R[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    return best && line <= best.endLine ? best : null;
  }

  sectionAt(line) {
    for (const s of this.sections) if (s.headLine <= line && line <= s.endLine) return s;
    return null;
  }

  isHexLine(line) {
    const k = this.litAt[line];
    return k >= 0 && this.literals[k].key === 'Data';
  }

  /** Thong tin 1 dia chi: symbol, chu thich, chu thich suy ra tu rung ghi, danh sach doc/ghi. */
  describe(key) {
    const syms = this.symbols.get(key) || [];
    const sym = syms.find((s) => s.scope === 'global') || syms[0] || null;
    const uses = this.usages.get(key) || [];
    const writes = uses.filter((u) => u.write);
    let comment = '';
    if (sym && meaningful(sym.comment, key, sym.addr)) comment = sym.comment;
    if (!comment && key.startsWith('sym:') && SYSFLAGS[key.slice(4)]) comment = SYSFLAGS[key.slice(4)];
    let derived = '', derivedRung = null;
    if (!comment) {
      const w = writes.find((u) => u.rung.com);
      if (w) { derived = w.rung.com; derivedRung = w.rung; }
    }
    return { key, sym, syms, comment, derived, derivedRung, uses, writes, text: comment || derived, isDerived: !comment && !!derived };
  }

  /** Ghi chu ngan cho 1 toan hang trong 1 lenh (dung cho inlay hint va ladder). */
  opNote(ins, op, opts) {
    opts = opts || {};
    if (op.key && !op.key.startsWith('TR')) {
      const d = this.describe(op.key);
      if (d.comment) return { text: d.comment, derived: false };
      if (d.derived && opts.derived !== false && d.derivedRung !== ins.rung) return { text: d.derived, derived: true };
      return null;
    }
    const c = constDoc(op.text, ins.base, op.j);
    return c && c.short ? { text: c.short, derived: false } : null;
  }
}

function meaningful(c, key, addr) {
  c = String(c || '').trim();
  if (!c || c === '" "' || c === '""') return false;
  if (c === addr) return false;
  const k = opKey(c, '', 1);
  return !(k && k === key);
}

function push(map, k, v) {
  const a = map.get(k);
  if (a) a.push(v); else map.set(k, [v]);
}

module.exports = { CxtModel, opKey, unquote };
