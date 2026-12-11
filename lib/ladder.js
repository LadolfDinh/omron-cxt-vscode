/*
 * Dung ladder tu mnemonic Omron (CX-Programmer, CP2E) va ve ra SVG.
 * Dung chung cho extension host (Node, require) va webview (window.CxtLadder).
 * Khong phu thuoc thu vien ngoai.
 *
 * Mo hinh:
 *   bieu thuc logic: {t:'c'} tiep diem, {t:'k'} so sanh, {t:'s', items} noi tiep, {t:'p', items} song song
 *   doan nhanh (seg): {t:'g', pre: bieu thuc|null, kids: [seg|out|multi]}
 *   lenh nhieu ngo vao (KEEP, CNT...): {t:'m', inputs: [bieu thuc|null], labels, out}. Nam o roots neu
 *   moi ngo vao di tu thanh nguon, hoac trong kids cua doan neu moi ngo vao cung di tu diem re TRn
 *   cua doan do (null = day noi thang tu diem re).
 * Stack mo phong dung ngu nghia CPU Omron: LD day khoi moi, AND/OR sua dinh stack,
 * ANDLD/ORLD gop 2 khoi, OUT TRn luu diem re nhanh, lenh ngo ra giu nguyen dieu kien.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CxtLadder = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CONTACTS = new Set(['LD', 'LDNOT', 'AND', 'ANDNOT', 'OR', 'ORNOT']);
  const BLOCKS = new Set(['ANDLD', 'ORLD']);
  const CMP_RE = /^(LD|AND|OR)(=|<>|<=|>=|<|>)(L|S|SL|D|DL)?$/;
  const MULTI = {
    KEEP: ['S', 'R'], CNT: ['CP', 'R'], CNTX: ['CP', 'R'],
    CNTR: ['ACP', 'SCP', 'R'], CNTRX: ['ACP', 'SCP', 'R'],
    SFT: ['IN', 'SP', 'R'], TTIM: ['TI', 'R'], TTIMX: ['TI', 'R'],
  };
  const NOCOND = new Set(['END', 'ILC', 'MILC', 'JME', 'NEXT', 'RET', 'SBN', 'BEND']);
  // Lenh lam bien doi dieu kien thuc thi (khong phai ngo ra): chua ve, hien mnemonic.
  const UNSUPPORTED = new Set(['NOT', 'UP', 'DOWN', 'TST', 'TSTN', 'LDTST', 'ANDTST', 'ORTST', 'OUTB']);
  const TIMERS = new Set(['TIM', 'TIMX', 'TIMH', 'TIMHX', 'TMHH', 'TMHHX', 'TTIM', 'TTIMX',
    'TIMU', 'TIMUX', 'TMUH', 'TMUHX', 'TIML', 'TIMLX']);
  const COUNTERS = new Set(['CNT', 'CNTX', 'CNTR', 'CNTRX']);
  const COILS = new Set(['OUT', 'OUTNOT', 'SET', 'RSET']);
  const FIRST_DEST = new Set(['OUT', 'OUTNOT', 'SET', 'RSET', 'KEEP', 'DIFU', 'DIFD',
    '++', '--', '++L', '--L', '++B', '--B', '++BL', '--BL', 'INC', 'DEC',
    'ASL', 'ASR', 'ROL', 'ROR', 'RLNC', 'RRNC', 'ASLL', 'ASRL', 'ROLL', 'RORL',
    'SETA', 'RSTA', 'SETB', 'RSTB', 'FB_OUTPUT']);
  const NO_DEST = new Set(['END', 'IL', 'ILC', 'MILH', 'MILR', 'MILC', 'JMP', 'JME', 'CJP', 'CJPN',
    'CMP', 'CMPL', 'CPS', 'CPSL', 'TST', 'TSTN', 'NOP', 'FAL', 'FALS', 'SBS', 'SBN', 'RET',
    'FOR', 'NEXT', 'BREAK', 'ZCP', 'ZCPL', 'TCMP', 'BCMP', 'MCMP', 'FB_INPUT', 'FBCALL']);

  function parseMnem(m) {
    const r = /^([@%!]*)(.*?)(?:\((\d+)\))?$/.exec(String(m || ''));
    return { prefix: r[1], base: r[2].toUpperCase(), fn: r[3] || '' };
  }

  function classify(base) {
    if (CONTACTS.has(base)) return 'contact';
    if (BLOCKS.has(base)) return 'block';
    if (CMP_RE.test(base)) return 'compare';
    if (MULTI[base]) return 'multi';
    if (NOCOND.has(base)) return 'nocond';
    if (UNSUPPORTED.has(base)) return 'unsupported';
    return 'output';
  }

  /** Chi so toan hang dich (bi ghi) cua lenh, -1 neu khong co. Gan dung cho tham chieu doc/ghi. */
  function writeOperand(base, n) {
    const k = classify(base);
    if (k === 'contact' || k === 'compare' || k === 'block') return -1;
    if (TIMERS.has(base) || COUNTERS.has(base) || FIRST_DEST.has(base)) return n > 0 ? 0 : -1;
    if (NO_DEST.has(base)) return -1;
    return n >= 2 ? n - 1 : -1;
  }

  function ser(a, b) {
    if (!a) return b;
    return { t: 's', items: [].concat(a.t === 's' ? a.items : [a], b.t === 's' ? b.items : [b]) };
  }

  function par(a, b) {
    return { t: 'p', items: [].concat(a.t === 'p' ? a.items : [a], b.t === 'p' ? b.items : [b]) };
  }

  function edgeOf(prefix) {
    return prefix.indexOf('@') >= 0 ? '@' : prefix.indexOf('%') >= 0 ? '%' : '';
  }

  // Diem re (tap) {t:'t', seg}: cac nhanh cua seg di ra tu giua bieu thuc (mau "LD A | LD B | OUT TR0 |
  // AND C | ORLD | ... | LD TR0 | <ngo ra>").
  // Nhanh nhap lai {t:'j', a, tap, b}: b bat dau tai diem re `tap` nam trong a va nhap vao cuoi a
  // (mau "... OUT TR0 | AND C | LD TR0 | AND D | ORLD"). Dien sau j = dien sau a OR dien sau b.
  // Ngu nghia duoc dam bao o day; kiem tra hinh hoc (duong xuong khong cat phan tu khac) o renderRung.
  function hasTap(e) {
    if (!e) return false;
    if (e.t === 't') return true;
    if (e.t === 'j') return true;
    return !!e.items && e.items.some(hasTap);
  }

  // Co diem re mang nhanh con (se ve dai nhanh ben duoi)?
  function bandTap(e) {
    if (!e) return false;
    if (e.t === 't') return e.seg.kids.length > 0;
    if (e.t === 'j') return bandTap(e.a) || bandTap(e.b);
    return !!e.items && e.items.some(bandTap);
  }

  function containsTap(e, seg) {
    if (!e) return false;
    if (e.t === 't') return e.seg === seg;
    if (e.t === 'j') return containsTap(e.a, seg) || containsTap(e.b, seg);
    return !!e.items && e.items.some((x) => containsTap(x, seg));
  }

  /**
   * instrs: [{m: mnemonic, o: [{t: text, c: chu thich, d: chu thich suy ra}], l: dong}]
   * Tra ve {ok: true, roots} hoac {ok: false, error, at}.
   */
  function buildRung(instrs) {
    const roots = [];
    const stack = [];
    const tr = Object.create(null);

    function fail(msg, k) { return { ok: false, error: msg, at: k }; }

    function materialize(top) {
      if (!top.expr) return top.anchor;
      const seg = { t: 'g', pre: top.expr, kids: [], parent: top.anchor || null };
      (top.anchor ? top.anchor.kids : roots).push(seg);
      top.expr = null;
      top.anchor = seg;
      return seg;
    }

    // Keo chuoi doan chain (cha -> con, chain[0] nam trong box) thanh bieu thuc noi tiep co diem re:
    // pre cua tung doan + {t:'t'}; kids con lai cua moi doan ve thanh dai nhanh duoi diem re.
    function inline(chain, box) {
      const i = box.indexOf(chain[0]);
      if (i < 0) return { err: 'diem re da duoc dung' };
      for (let j = 1; j < chain.length; j++) {
        if (chain[j - 1].kids.indexOf(chain[j]) < 0) return { err: 'diem re da duoc dung' };
      }
      if (chain.some((g) => !g.pre || hasTap(g.pre))) return { err: 'diem re long nhau' };
      box.splice(i, 1);
      let x = null;
      for (let j = 0; j < chain.length; j++) {
        const g = chain[j];
        if (j + 1 < chain.length) g.kids.splice(g.kids.indexOf(chain[j + 1]), 1);
        x = ser(ser(x, g.pre), { t: 't', seg: g });
        g.pre = null;
      }
      return { x: x };
    }

    function apply(op, node) {
      if (op === 'LD') { stack.push({ expr: node, anchor: null }); return null; }
      const top = stack[stack.length - 1];
      if (!top) return op + ' khong co khoi truoc';
      if (op === 'AND') { top.expr = ser(top.expr, node); return null; }
      if (top.anchor || !top.expr) return 'OR noi vao sau diem re nhanh / ngo ra';
      top.expr = par(top.expr, node);
      return null;
    }

    for (let k = 0; k < instrs.length; k++) {
      const ins = instrs[k];
      const pm = parseMnem(ins.m);
      const kind = classify(pm.base);
      const ops = ins.o || [];
      const op0 = ops[0] ? String(ops[0].t).toUpperCase() : '';
      const isTR = /^TR\d+$/.test(op0);
      let err = null;
      switch (kind) {
        case 'contact': {
          if (isTR) {
            if (pm.base !== 'LD' || !tr[op0]) return fail('dung ' + op0 + ' sai cach', k);
            stack.push({ expr: null, anchor: tr[op0] });
            break;
          }
          const node = {
            t: 'c', op: ops[0] || { t: '?' }, neg: /NOT$/.test(pm.base), edge: edgeOf(pm.prefix),
            imm: pm.prefix.indexOf('!') >= 0, mnem: ins.m, line: ins.l,
          };
          err = apply(pm.base.replace(/NOT$/, ''), node);
          break;
        }
        case 'compare': {
          const cm = CMP_RE.exec(pm.base);
          const node = { t: 'k', sym: cm[2] + (cm[3] || ''), ops: ops, edge: edgeOf(pm.prefix), mnem: ins.m, line: ins.l };
          err = apply(cm[1], node);
          break;
        }
        case 'block': {
          if (stack.length < 2) return fail(pm.base + ' thieu khoi', k);
          const b = stack.pop();
          const a = stack.pop();
          if (pm.base === 'ANDLD') {
            if (b.anchor || !b.expr) return fail('ANDLD: khoi sau bat dau tu diem re nhanh', k);
            if (hasTap(b.expr)) return fail('ANDLD: khoi sau co diem re', k);
            stack.push({ expr: ser(a.expr, b.expr), anchor: a.anchor });
            break;
          }
          // Khoi tren a = dieu kien(P) & Xa, khoi duoi b = dieu kien(Q) & Xb.
          //  - Q = P: song song binh thuong, bat dau tai P.
          //  - Q la doan con chau cua P: cac doan tu P toi Q keo vao nhanh duoi thanh diem re.
          //  - Q (hoac to tien cua Q) la diem re nam trong Xa: nhanh nhap lai {t:'j'}.
          //  - Xa rong (khoi tren la dieu kien tai mot doan da co ngo ra, mau "... OUT X | LD Y | ORLD"):
          //    cac doan tu Q toi doan do keo vao khoi tren thanh diem re, ngo ra cu nam o dai nhanh.
          if (!a.expr) {
            const chainA = [];
            let s = a.anchor;
            while (s && s !== b.anchor) { chainA.unshift(s); s = s.parent; }
            if (!chainA.length || s !== b.anchor) return fail('ORLD: khoi tren rong', k);
            const r = inline(chainA, b.anchor ? b.anchor.kids : roots);
            if (r.err) return fail('ORLD: ' + r.err, k);
            a.expr = r.x;
            a.anchor = b.anchor;
          }
          let jTap = null;
          const chain = [];
          if (b.anchor !== a.anchor) {
            let s = b.anchor;
            while (s && s !== a.anchor) {
              if (containsTap(a.expr, s)) { jTap = s; break; }
              chain.unshift(s);
              s = s.parent;
            }
            if (!jTap && s !== a.anchor) return fail('ORLD voi khoi bat dau tu diem re nhanh', k);
          }
          let x = null;
          if (chain.length) {
            const r = inline(chain, jTap ? jTap.kids : a.anchor ? a.anchor.kids : roots);
            if (r.err) return fail('ORLD: ' + r.err, k);
            x = r.x;
          }
          const bx = b.expr ? ser(x, b.expr) : x;
          if (!bx) return fail('ORLD: khoi duoi rong', k);
          let pe;
          if (jTap) pe = { t: 'j', a: a.expr, tap: jTap, b: bx };
          // Duong xuong dai nhanh cua diem re phai di tu nhanh duoi cung: khoi tren co diem re mang
          // nhanh con ma khoi duoi khong co diem re thi dao thu tu 2 nhanh song song (OR giao hoan).
          else if (bandTap(a.expr) && !hasTap(bx)) pe = par(bx, a.expr);
          else pe = par(a.expr, bx);
          stack.push({ expr: pe, anchor: a.anchor });
          break;
        }
        case 'multi': {
          const labels = MULTI[pm.base];
          if (stack.length < labels.length) return fail(pm.base + ' thieu ngo vao', k);
          const inputs = stack.splice(stack.length - labels.length, labels.length);
          // Moi ngo vao cung di tu thanh nguon, hoac cung di tu mot diem re TRn (mau "LD P_On | OUT TR0 |
          // <ngo vao S> | LD TR0 | <ngo vao R> | KEEP"): hop lenh la mot nhanh cua doan tai diem re do.
          const anc = inputs[0].anchor;
          if (inputs.some((e) => e.anchor !== anc)) return fail('ngo vao ' + pm.base + ' lay tu cac diem re khac nhau', k);
          if (inputs.some((e) => hasTap(e.expr))) return fail('ngo vao ' + pm.base + ' co diem re', k);
          const mk = { t: 'm', inputs: inputs.map((e) => e.expr), labels: labels, out: mkOut(ins, pm, k) };
          (anc ? anc.kids : roots).push(mk);
          break;
        }
        case 'nocond':
          roots.push({ t: 'g', pre: null, kids: [mkOut(ins, pm, k)], parent: null });
          break;
        case 'unsupported':
          return fail('lenh ' + pm.base + ' chua ho tro ve', k);
        default: {
          if (pm.base === 'OUT' && isTR) {
            const top = stack[stack.length - 1];
            if (!top) return fail('OUT ' + op0 + ' khong co dieu kien', k);
            tr[op0] = materialize(top);
            break;
          }
          if (!stack.length) { roots.push({ t: 'g', pre: null, kids: [mkOut(ins, pm, k)], parent: null }); break; }
          materialize(stack[stack.length - 1]).kids.push(mkOut(ins, pm, k));
        }
      }
      if (err) return fail(err, k);
    }
    for (const e of stack) if (e.expr) return fail('khoi logic khong dan toi ngo ra nao', instrs.length - 1);
    if (!roots.length) return fail('rung rong', 0);
    return { ok: true, roots: roots };
  }

  function mkOut(ins, pm, k) {
    return { t: 'o', mnem: ins.m, pm: pm, ops: ins.o || [], line: ins.l, idx: k };
  }

  // ---------- danh gia logic (dung de kiem tra tuong duong trong test) ----------
  function contactKey(e) { return e.edge + String(e.op.t); }
  function compareKey(e) { return 'cmp:' + e.edge + e.sym + ':' + e.ops.map((o) => o.t).join(','); }

  /**
   * Mo phong dong dien qua BAN VE: {chi so lenh: dieu kien} cho moi ngo ra (lenh nhieu ngo vao tra mang).
   * Dien vao 1 phan tu = dien tai diem dau cua no; diem re lay dien tai vi tri cua no tren ban ve.
   */
  function evalRung(b, val) {
    const res = {};
    const tapCond = new Map();
    function flow(e, c) {
      switch (e.t) {
        case 'c': { let v = !!val(contactKey(e)); if (e.neg) v = !v; return c && v; }
        case 'k': return c && !!val(compareKey(e));
        case 's': { let x = c; for (const it of e.items) x = flow(it, x); return x; }
        case 'p': { let any = false; for (const it of e.items) any = flow(it, c) || any; return any; }
        case 't': tapCond.set(e.seg, c); seg(e.seg, c); return c;
        case 'j': {
          const ca = flow(e.a, c);
          if (!tapCond.has(e.tap)) throw new Error('nhanh nhap lai: khong thay diem re trong khoi tren');
          const cb = flow(e.b, tapCond.get(e.tap));
          return ca || cb;
        }
      }
      throw new Error('node la: ' + e.t);
    }
    function multi(m, c) { res[m.out.idx] = m.inputs.map((e) => (e ? flow(e, c) : c)); }
    function seg(g, c) {
      const x = g.pre ? flow(g.pre, c) : c;
      for (const k of g.kids) {
        if (k.t === 'g') seg(k, x);
        else if (k.t === 'm') multi(k, x);
        else res[k.idx] = x;
      }
    }
    for (const r of b.roots) {
      if (r.t === 'm') multi(r, true);
      else seg(r, true);
    }
    return res;
  }

  // ---------- ve SVG ----------
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fit(s, n) {
    s = String(s == null ? '' : s);
    return s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…';
  }

  function wrap2(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (!s) return [];
    if (s.length <= n) return [s];
    let cut = s.lastIndexOf(' ', n);
    if (cut < n * 0.5) cut = n;
    return [s.slice(0, cut).trim(), fit(s.slice(cut).trim(), n)];
  }

  function renderRung(b, opts) {
    opts = opts || {};
    const showC = opts.comments !== false;
    const CW = 112;           // rong 1 o tiep diem
    const RH = showC ? 80 : 50; // cao 1 hang
    const LY = 30;            // do cao duong nguon trong hang
    const OW = 230;           // rong cot ngo ra
    const PL = 10, PR = 10, GAP = 26, PT = 4;
    const LCH = 16;           // so ky tu nhan trong o tiep diem
    const CCH = 18;           // so ky tu chu thich moi dong trong o tiep diem
    const OCH = 34;           // so ky tu trong hop lenh
    const TPW = 18;           // rong diem re
    const o = [];
    const W = new Map(), H = new Map();

    function sz(e) {
      if (W.has(e)) return;
      let w = 0, h = 0;
      if (e.t === 'c' || e.t === 'k') { w = CW; h = RH; }
      else if (e.t === 't') { w = TPW; h = RH; }
      else if (e.t === 's') { for (const it of e.items) { sz(it); w += W.get(it); h = Math.max(h, H.get(it)); } }
      else if (e.t === 'p') { for (const it of e.items) { sz(it); w = Math.max(w, W.get(it)); h += H.get(it); } }
      else if (e.t === 'j') {
        const q = jq(e);
        w = Math.max(ew(e.a), (q ? q.x : 0) + ew(e.b));
        h = eh(e.a) + eh(e.b);
      }
      W.set(e, w); H.set(e, h);
    }

    // Vi tri diem re cua seg trong e (toa do tuong doi): {x tam, y hang, bottom}. bottom = duong
    // thang dung di xuong tu diem re khong cat phan tu nao cua e (nam o nhanh duoi cung moi khoi
    // song song; trong nhanh nhap lai thi chi diem re cua chinh no moi di xuong qua nhanh duoi).
    function locate(e, seg) {
      if (!e) return null;
      if (e.t === 't') return e.seg === seg ? { x: TPW / 2, y: 0, bottom: true } : null;
      if (e.t === 's') {
        let cx = 0;
        for (const it of e.items) {
          const r = locate(it, seg);
          if (r) return { x: cx + r.x, y: r.y, bottom: r.bottom };
          cx += ew(it);
        }
        return null;
      }
      if (e.t === 'p') {
        let cy = 0;
        const n = e.items.length;
        for (let i = 0; i < n; i++) {
          const r = locate(e.items[i], seg);
          if (r) return { x: r.x, y: cy + r.y, bottom: r.bottom && i === n - 1 };
          cy += eh(e.items[i]);
        }
        return null;
      }
      if (e.t === 'j') {
        let r = locate(e.a, seg);
        if (r) return { x: r.x, y: r.y, bottom: r.bottom && seg === e.tap };
        const q = jq(e);
        r = locate(e.b, seg);
        if (r && q) return { x: q.x + r.x, y: eh(e.a) + r.y, bottom: r.bottom };
      }
      return null;
    }
    const JQ = new Map();
    function jq(e) {
      if (!JQ.has(e)) JQ.set(e, locate(e.a, e.tap));
      return JQ.get(e);
    }
    function ew(e) { if (!e) return 0; sz(e); return W.get(e); }
    function eh(e) { if (!e) return 0; sz(e); return H.get(e); }

    function isCoil(out) { return COILS.has(out.pm.base); }
    function boxRows(out) { return out.ops.length; }
    function outH(out) { return isCoil(out) ? RH : Math.max(RH, LY + 14 + 14 * boxRows(out) + 10); }
    // Doan g: phan chinh (bieu thuc pre + cac nhanh con ben phai) roi toi cac dai nhanh cua diem re ben duoi.
    function condW(g) {
      let m = 0;
      for (const k of g.kids) {
        if (k.t === 'g') m = Math.max(m, condW(k));
        else if (k.t === 'm') m = Math.max(m, multiW(k));
      }
      let w = ew(g.pre) + m;
      for (const tp of taps(g)) w = Math.max(w, tp.x + condW(tp.seg));
      return w;
    }
    function mainH(g) {
      let s = 0;
      for (const k of g.kids) s += k.t === 'g' ? segH(k) : k.t === 'm' ? multiBox(k).h : outH(k);
      return Math.max(eh(g.pre), s, g.kids.length ? 0 : RH);
    }
    function segH(g) {
      let h = mainH(g);
      for (const tp of taps(g)) h += segH(tp.seg);
      return h;
    }
    // Ngo vao null (noi thang tu diem re) chiem mot hang trong.
    function ih(e) { return e ? eh(e) : RH; }
    function multiW(m) { return Math.max.apply(null, m.inputs.map(ew)); }
    function multiBox(m) {
      let hs = 0;
      for (const e of m.inputs) hs += ih(e);
      const lastY = hs - ih(m.inputs[m.inputs.length - 1]);
      const top = LY - 14;
      const bottom = Math.max(lastY + LY + 14, top + 18 + 14 * m.out.ops.length + 6);
      return { h: Math.max(hs, bottom + 10), top: top, bottom: bottom };
    }
    // Diem re trong bieu thuc pre cua doan: vi tri tuong doi (x tam, y hang), xep x giam dan de
    // dai nhanh cua diem re ben phai nam tren, duong xuong cua diem re ben trai khong cat qua.
    const tapCache = new Map();
    function taps(g) {
      if (tapCache.has(g)) return tapCache.get(g);
      const out = [];
      (function rec(e, x, y, bottom, list) {
        if (!e) return;
        if (e.t === 't') { if (e.seg.kids.length) list.push({ seg: e.seg, x: x + TPW / 2, y: y, bottom: bottom }); return; }
        if (e.t === 's') { let cx = x; for (const it of e.items) { rec(it, cx, y, bottom, list); cx += ew(it); } return; }
        if (e.t === 'p') {
          let cy = y;
          e.items.forEach(function (it, i) { rec(it, x, cy, bottom && i === e.items.length - 1, list); cy += eh(it); });
          return;
        }
        if (e.t === 'j') {
          const tmp = [];
          rec(e.a, x, y, true, tmp);
          for (const t of tmp) { t.bottom = t.bottom && t.seg === e.tap && bottom; list.push(t); }
          const q = jq(e);
          if (q) rec(e.b, x + q.x, y + eh(e.a), bottom, list);
        }
      }(g.pre, 0, 0, true, out));
      out.sort(function (a, b2) { return b2.x - a.x; });
      tapCache.set(g, out);
      return out;
    }
    function jOk(e) {
      if (!e) return true;
      if (e.t === 'j') { const q = jq(e); return !!q && q.bottom && jOk(e.a) && jOk(e.b); }
      return !e.items || e.items.every(jOk);
    }
    function geomErr(g) {
      if (!jOk(g.pre)) return 'nhanh nhap lai bi phan tu khac che';
      for (const tp of taps(g)) {
        if (!tp.bottom) return 'duong xuong tu diem re bi phan tu khac che';
        const e2 = geomErr(tp.seg);
        if (e2) return e2;
      }
      for (const k of g.kids) {
        if (k.t !== 'g') continue;
        const e2 = geomErr(k);
        if (e2) return e2;
      }
      return null;
    }
    function rootW(r) { return r.t === 'm' ? multiW(r) : condW(r); }
    function rootH(r) { return r.t === 'm' ? multiBox(r).h : segH(r); }

    for (const r of b.roots) {
      if (r.t !== 'g') continue;
      const ge = geomErr(r);
      if (ge) return { error: ge };
    }

    let maxCW = 0, totalH = PT * 2;
    for (const r of b.roots) { maxCW = Math.max(maxCW, rootW(r)); totalH += rootH(r); }
    const OX = PL + maxCW + GAP;
    const RIGHT = OX + OW;
    const TW = RIGHT + PR;

    function hw(x1, x2, y) { if (x2 > x1) o.push('<path class="w" d="M' + x1 + ' ' + y + 'H' + x2 + '"/>'); }
    function vw(x, y1, y2) { if (y2 > y1) o.push('<path class="w" d="M' + x + ' ' + y1 + 'V' + y2 + '"/>'); }
    function title(s) { return '<title>' + esc(s) + '</title>'; }
    function opLabel(op) { return op ? String(op.t) : '?'; }
    function cmtCls(op) { return 'cmt' + (op && op.d ? ' d' : ''); }

    function drawContact(e, x, y) {
      const cx = x + CW / 2, ly = y + LY;
      const lbl = (e.imm ? '!' : '') + opLabel(e.op);
      const cm = e.op && e.op.c ? e.op.c : '';
      o.push('<g class="el c' + (e.neg ? ' nc' : '') + '" data-l="' + e.line + '">' +
        title(e.mnem + ' ' + lbl + (cm ? '\n' + cm : '')));
      o.push('<rect class="hit" x="' + x + '" y="' + y + '" width="' + CW + '" height="' + RH + '"/>');
      hw(x, cx - 8, ly); hw(cx + 8, x + CW, ly);
      o.push('<path class="sym" d="M' + (cx - 8) + ' ' + (ly - 11) + 'V' + (ly + 11) + 'M' + (cx + 8) + ' ' + (ly - 11) + 'V' + (ly + 11) + '"/>');
      if (e.neg) o.push('<path class="sym" d="M' + (cx - 11) + ' ' + (ly + 12) + 'L' + (cx + 11) + ' ' + (ly - 12) + '"/>');
      if (e.edge === '@') o.push('<path class="sym edge" d="M' + cx + ' ' + (ly + 7) + 'V' + (ly - 7) + 'M' + (cx - 3.5) + ' ' + (ly - 3) + 'L' + cx + ' ' + (ly - 7) + 'L' + (cx + 3.5) + ' ' + (ly - 3) + '"/>');
      if (e.edge === '%') o.push('<path class="sym edge" d="M' + cx + ' ' + (ly - 7) + 'V' + (ly + 7) + 'M' + (cx - 3.5) + ' ' + (ly + 3) + 'L' + cx + ' ' + (ly + 7) + 'L' + (cx + 3.5) + ' ' + (ly + 3) + '"/>');
      o.push('<text class="lbl" x="' + cx + '" y="' + (y + 13) + '" text-anchor="middle">' + esc(fit(lbl, LCH)) + '</text>');
      if (showC) {
        wrap2(cm, CCH).forEach(function (t, i) {
          o.push('<text class="' + cmtCls(e.op) + '" x="' + cx + '" y="' + (ly + 25 + i * 12) + '" text-anchor="middle">' + esc(t) + '</text>');
        });
      }
      o.push('</g>');
    }

    function drawCompare(e, x, y) {
      const cx = x + CW / 2, ly = y + LY;
      const a = e.ops[0], c = e.ops[1];
      const cm = (a && a.c) || (c && c.c) || '';
      const cmOp = (a && a.c) ? a : c;
      o.push('<g class="el k" data-l="' + e.line + '">' +
        title(e.mnem + ' ' + e.ops.map(opLabel).join(' ') + (cm ? '\n' + cm : '')));
      o.push('<rect class="hit" x="' + x + '" y="' + y + '" width="' + CW + '" height="' + RH + '"/>');
      hw(x, x + 14, ly); hw(x + CW - 14, x + CW, ly);
      o.push('<rect class="sym cmp" x="' + (x + 14) + '" y="' + (ly - 10) + '" width="' + (CW - 28) + '" height="20" rx="2"/>');
      o.push('<text class="op" x="' + cx + '" y="' + (ly + 4) + '" text-anchor="middle">' + esc((e.edge || '') + e.sym) + '</text>');
      o.push('<text class="lbl" x="' + cx + '" y="' + (y + 13) + '" text-anchor="middle">' + esc(fit(opLabel(a), LCH)) + '</text>');
      o.push('<text class="lbl" x="' + cx + '" y="' + (ly + 23) + '" text-anchor="middle">' + esc(fit(opLabel(c), LCH)) + '</text>');
      if (showC && cm) o.push('<text class="' + cmtCls(cmOp) + '" x="' + cx + '" y="' + (ly + 36) + '" text-anchor="middle">' + esc(fit(cm, CCH)) + '</text>');
      o.push('</g>');
    }

    function drawExpr(e, x, y) {
      if (e.t === 'c') return drawContact(e, x, y);
      if (e.t === 'k') return drawCompare(e, x, y);
      if (e.t === 't') {
        hw(x, x + TPW, y + LY);
        if (e.seg.kids.length) o.push('<circle class="dot" cx="' + (x + TPW / 2) + '" cy="' + (y + LY) + '" r="2.6"/>');
        return;
      }
      if (e.t === 'j') {
        const q = jq(e), w = ew(e), ha = eh(e.a);
        drawExpr(e.a, x, y);
        hw(x + ew(e.a), x + w, y + LY);
        vw(x + q.x, y + q.y + LY, y + ha + LY);
        o.push('<circle class="dot" cx="' + (x + q.x) + '" cy="' + (y + q.y + LY) + '" r="2.6"/>');
        drawExpr(e.b, x + q.x, y + ha);
        hw(x + q.x + ew(e.b), x + w, y + ha + LY);
        vw(x + w, y + LY, y + ha + LY);
        return;
      }
      if (e.t === 's') {
        let cx = x;
        for (const it of e.items) { drawExpr(it, cx, y); cx += ew(it); }
        return;
      }
      const w = ew(e);
      let cy = y, lastY = y;
      for (const it of e.items) {
        drawExpr(it, x, cy);
        hw(x + ew(it), x + w, cy + LY);
        lastY = cy;
        cy += eh(it);
      }
      vw(x, y + LY, lastY + LY);
      vw(x + w, y + LY, lastY + LY);
    }

    function opLine(op, maxCh) {
      const t = (op.p === 'in' ? 'IN  ' : op.p === 'out' ? 'OUT ' : '') + String(op.t);
      const room = maxCh - t.length - 2;
      let s = '<tspan class="lbl">' + esc(t) + '</tspan>';
      if (showC && op.c && room > 3) s += '<tspan class="' + cmtCls(op) + '" dx="8">' + esc(fit(op.c, room)) + '</tspan>';
      return s;
    }

    function outTitle(out) {
      return out.mnem + ' ' + out.ops.map(opLabel).join(' ') +
        out.ops.filter(function (p) { return p.c; }).map(function (p) { return '\n' + p.t + ': ' + p.c; }).join('');
    }

    function drawCoil(out, y) {
      const ly = y + LY, cx = RIGHT - 30;
      const op = out.ops[0];
      o.push('<g class="el coil" data-l="' + out.line + '">' + title(outTitle(out)));
      o.push('<rect class="hit" x="' + OX + '" y="' + y + '" width="' + OW + '" height="' + RH + '"/>');
      hw(OX, cx - 11, ly); hw(cx + 11, RIGHT, ly);
      o.push('<path class="sym" d="M' + (cx - 5) + ' ' + (ly - 11) + 'A15 15 0 0 0 ' + (cx - 5) + ' ' + (ly + 11) +
        'M' + (cx + 5) + ' ' + (ly - 11) + 'A15 15 0 0 1 ' + (cx + 5) + ' ' + (ly + 11) + '"/>');
      const base = out.pm.base;
      if (base === 'OUTNOT') o.push('<path class="sym" d="M' + (cx - 5) + ' ' + (ly + 8) + 'L' + (cx + 5) + ' ' + (ly - 8) + '"/>');
      if (base === 'SET' || base === 'RSET') o.push('<text class="op" x="' + cx + '" y="' + (ly + 4) + '" text-anchor="middle">' + (base === 'SET' ? 'S' : 'R') + '</text>');
      const lbl = (out.pm.prefix || '') + opLabel(op);
      o.push('<text class="lbl out" x="' + (OX + 8) + '" y="' + (ly - 6) + '">' + esc(fit(lbl, 24)) + '</text>');
      if (showC && op && op.c) {
        wrap2(op.c, 26).forEach(function (t, i) {
          o.push('<text class="' + cmtCls(op) + '" x="' + (OX + 8) + '" y="' + (ly + 15 + i * 12) + '">' + esc(t) + '</text>');
        });
      }
      o.push('</g>');
    }

    function drawBox(out, y) {
      const ly = y + LY, top = ly - 14, x1 = OX + 8, x2 = RIGHT - 8;
      const n = out.ops.length;
      o.push('<g class="el fn" data-l="' + out.line + '">' + title(outTitle(out)));
      hw(OX, x1, ly); hw(x2, RIGHT, ly);
      o.push('<rect class="sym box" x="' + x1 + '" y="' + top + '" width="' + (x2 - x1) + '" height="' + (18 + 14 * n) + '" rx="2"/>');
      o.push('<text class="hd" x="' + (x1 + 8) + '" y="' + (top + 13) + '">' + esc(out.mnem) + '</text>');
      out.ops.forEach(function (op, i) {
        o.push('<text x="' + (x1 + 8) + '" y="' + (top + 13 + 14 * (i + 1)) + '">' + opLine(op, OCH) + '</text>');
      });
      o.push('</g>');
    }

    function drawOut(out, y) { return isCoil(out) ? drawCoil(out, y) : drawBox(out, y); }

    function drawSeg(g, x, y) {
      if (g.pre) drawExpr(g.pre, x, y);
      const xk = x + ew(g.pre);
      // Thanh noi doc tai xk: tu hang dau toi hang cuoi co day noi vao (hop nhieu ngo vao: ngo vao cuoi).
      let yk = y, busEnd = y + LY;
      for (const k of g.kids) {
        busEnd = yk + LY;
        if (k.t === 'g') { drawSeg(k, xk, yk); yk += segH(k); }
        else if (k.t === 'm') { const ys = drawMulti(k, xk, yk); busEnd = ys[ys.length - 1] + LY; yk += multiBox(k).h; }
        else { hw(xk, OX, yk + LY); drawOut(k, yk); yk += outH(k); }
      }
      vw(xk, y + LY, busEnd);
      if (!g.kids.length) hw(xk, xk + 12, y + LY);
      let yb = y + mainH(g);
      for (const tp of taps(g)) {
        vw(x + tp.x, y + tp.y + LY, yb + LY);
        drawSeg(tp.seg, x + tp.x, yb);
        yb += segH(tp.seg);
      }
    }

    // Ve hop nhieu ngo vao, cac ngo vao bat dau tai x. Tra ve y cac hang ngo vao.
    function drawMulti(m, x, y) {
      const mb = multiBox(m);
      const x1 = OX + 8, x2 = RIGHT - 8, top = y + mb.top;
      let yi = y;
      const ys = [];
      for (const e of m.inputs) {
        if (e) drawExpr(e, x, yi);
        hw(x + ew(e), x1, yi + LY);
        ys.push(yi);
        yi += ih(e);
      }
      o.push('<g class="el fn" data-l="' + m.out.line + '">' + title(outTitle(m.out)));
      o.push('<rect class="sym box" x="' + x1 + '" y="' + top + '" width="' + (x2 - x1) + '" height="' + (mb.bottom - mb.top) + '" rx="2"/>');
      ys.forEach(function (yy, i) {
        o.push('<text class="pin" x="' + (x1 + 5) + '" y="' + (yy + LY + 4) + '">' + esc(m.labels[i]) + '</text>');
      });
      hw(x2, RIGHT, y + LY);
      const tx = x1 + 34;
      o.push('<text class="hd" x="' + tx + '" y="' + (top + 13) + '">' + esc(m.out.mnem) + '</text>');
      m.out.ops.forEach(function (op, i) {
        o.push('<text x="' + tx + '" y="' + (top + 13 + 14 * (i + 1)) + '">' + opLine(op, OCH - 4) + '</text>');
      });
      o.push('</g>');
      return ys;
    }

    let y = PT;
    for (const r of b.roots) {
      if (r.t === 'm') drawMulti(r, PL, y);
      else drawSeg(r, PL, y);
      y += rootH(r);
    }
    const rails = '<path class="rail" d="M' + PL + ' ' + PT + 'V' + (totalH - PT) + 'M' + RIGHT + ' ' + PT + 'V' + (totalH - PT) + '"/>';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" class="lad" width="' + TW + '" height="' + totalH +
      '" viewBox="0 0 ' + TW + ' ' + totalH + '">' + rails + o.join('') + '</svg>';
    return { svg: svg, width: TW, height: totalH };
  }

  return {
    parseMnem: parseMnem, classify: classify, writeOperand: writeOperand,
    buildRung: buildRung, renderRung: renderRung, evalRung: evalRung,
    contactKey: contactKey, compareKey: compareKey,
    TIMERS: TIMERS, COUNTERS: COUNTERS, COILS: COILS, MULTI: MULTI,
  };
}));
