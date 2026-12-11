/* Webview hien thi ladder cho file .cxt. Du lieu do extension gui (message 'model'). */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const L = window.CxtLadder;
  const st = Object.assign({ sec: 'all', q: '', zoom: 1, cmt: true }, vscode.getState() || {});
  let model = null;
  let rungById = new Map();
  let activeId = -1;

  const $ = (s) => document.querySelector(s);
  const content = $('#content');
  const selSec = $('#sec');
  const inpQ = $('#q');
  const chkC = $('#cmt');
  const info = $('#info');

  function save() { vscode.setState(st); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) draw(en.target);
  }, { rootMargin: '900px 0px' });

  function matches(r, q) {
    if (!q) return true;
    if ((r.c || '').toLowerCase().indexOf(q) >= 0) return true;
    for (const ins of r.ins) {
      if (ins.m.toLowerCase().indexOf(q) >= 0) return true;
      for (const o of ins.o) {
        if (String(o.t).toLowerCase() === q || String(o.t).toLowerCase().indexOf(q) >= 0) return true;
        if (o.c && o.c.toLowerCase().indexOf(q) >= 0) return true;
      }
    }
    return false;
  }

  function fallback(r, why) {
    const rows = r.ins.map((ins) => {
      const ops = ins.o.map((o) => esc(o.t)).join(' ');
      const cm = ins.o.filter((o) => o.c).map((o) => esc(o.t + ': ' + o.c)).join(' · ');
      return '<span class="row" data-l="' + ins.l + '">' + esc(ins.m) + ' ' + ops + (cm ? '   <span class="c">// ' + cm + '</span>' : '') + '</span>';
    }).join('\n');
    return '<div class="fallback"><div class="why">Chưa vẽ được ladder (' + esc(why) + '). Hiện mnemonic:</div><pre>' + rows + '</pre></div>';
  }

  function draw(card) {
    if (card.dataset.drawn === '1') return;
    const r = rungById.get(+card.dataset.id);
    const wrap = card.querySelector('.lad-wrap');
    if (!r || !wrap) return;
    let html;
    try {
      const b = L.buildRung(r.ins);
      if (b.ok) {
        const out = L.renderRung(b, { comments: st.cmt });
        html = out.error ? fallback(r, out.error) : out.svg;
      } else html = fallback(r, b.error);
    } catch (e) {
      html = fallback(r, 'lỗi: ' + e.message);
    }
    wrap.innerHTML = html;
    wrap.classList.remove('pending');
    card.dataset.drawn = '1';
    markMatches(card);
  }

  function markMatches(card) {
    const q = st.q.trim().toLowerCase();
    if (!q) return;
    card.querySelectorAll('svg .el').forEach((g) => {
      const t = g.querySelector('title');
      if (t && t.textContent.toLowerCase().indexOf(q) >= 0) g.classList.add('match');
    });
  }

  function topVisibleCard() {
    const cards = content.querySelectorAll('.rung');
    for (const c of cards) {
      const rc = c.getBoundingClientRect();
      if (rc.bottom > 60) return { id: c.dataset.id, off: rc.top };
    }
    return null;
  }

  function render(keepScroll) {
    const anchor = keepScroll ? topVisibleCard() : null;
    io.disconnect();
    content.innerHTML = '';
    rungById = new Map();
    if (!model) return;
    // danh sach section
    const cur = st.sec;
    selSec.innerHTML = '<option value="all">Tất cả section (' + model.sections.length + ')</option>' +
      model.sections.map((s) => '<option value="' + s.id + '">' + esc((s.fb ? 'FB ' + s.o + ' / ' : '') + s.n) + ' (' + s.r.length + ')</option>').join('');
    selSec.value = model.sections.some((s) => String(s.id) === String(cur)) ? String(cur) : 'all';
    st.sec = selSec.value;

    const q = st.q.trim().toLowerCase();
    let nShow = 0, nAll = 0;
    const frag = document.createDocumentFragment();
    for (const s of model.sections) {
      if (st.sec !== 'all' && String(s.id) !== st.sec) continue;
      const rs = s.r.filter((r) => { nAll++; return matches(r, q); });
      if (!rs.length) continue;
      const sec = document.createElement('div');
      sec.className = 'sec';
      sec.innerHTML = '<h2 data-l="' + s.l + '">' + esc(s.n) + '<span class="own">' + esc(s.fb ? 'FB ' + s.o : s.o) + '</span><span class="cnt">' + rs.length + ' rung</span></h2>';
      for (const r of rs) {
        rungById.set(r.id, r);
        nShow++;
        const card = document.createElement('div');
        card.className = 'rung' + (r.id === activeId ? ' active' : '');
        card.id = 'r' + r.id;
        card.dataset.id = r.id;
        card.innerHTML = '<div class="rung-h" data-l="' + r.l + '"><span class="no">R' + r.i + '</span>' +
          '<span class="com' + (r.c ? '' : ' none') + '">' + esc(r.c || '(không có chú thích rung)') + '</span>' +
          '<span class="ln">dòng ' + (r.l + 1) + '</span></div><div class="lad-wrap pending" style="min-height:' + Math.max(60, Math.min(400, r.ins.length * 9)) + 'px"></div>';
        sec.appendChild(card);
        io.observe(card);
      }
      frag.appendChild(sec);
    }
    content.appendChild(frag);
    if (!nShow) content.innerHTML = '<div class="empty-msg">Không có rung nào khớp bộ lọc.</div>';
    info.textContent = (model.header.name || model.file) + (model.header.dev ? ' · ' + model.header.dev : '') +
      (model.header.ip ? ' · ' + model.header.ip : '') + ' · ' + nShow + '/' + nAll + ' rung';
    if (anchor) {
      const c = document.getElementById('r' + anchor.id);
      if (c) { draw(c); window.scrollBy(0, c.getBoundingClientRect().top - anchor.off); }
    }
  }

  function reveal(id, scroll) {
    activeId = id;
    content.querySelectorAll('.rung.active').forEach((c) => c.classList.remove('active'));
    const c = document.getElementById('r' + id);
    if (!c) return;
    c.classList.add('active');
    draw(c);
    if (!scroll) return;
    const rc = c.getBoundingClientRect();
    if (rc.top < 70 || rc.top > window.innerHeight - 80) c.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -50);
  }

  function applyZoom() {
    content.style.zoom = String(st.zoom);
    $('#zv').textContent = Math.round(st.zoom * 100) + '%';
  }

  // ---- su kien ----
  window.addEventListener('message', (ev) => {
    const m = ev.data || {};
    if (m.type === 'model') {
      const keep = !!model && model.file === m.model.file;
      model = m.model;
      if (typeof m.comments === 'boolean' && !keep) st.cmt = m.comments;
      chkC.checked = st.cmt;
      render(keep);
      if (m.reveal != null && m.reveal >= 0) reveal(m.reveal, !keep);
    } else if (m.type === 'reveal') {
      reveal(m.id, true);
    }
  });

  content.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-l]');
    if (!t) return;
    vscode.postMessage({ type: 'goto', line: +t.getAttribute('data-l') });
  });

  selSec.addEventListener('change', () => { st.sec = selSec.value; save(); render(false); window.scrollTo(0, 0); });
  let qTimer = 0;
  inpQ.addEventListener('input', () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { st.q = inpQ.value; save(); render(false); window.scrollTo(0, 0); }, 250);
  });
  chkC.addEventListener('change', () => { st.cmt = chkC.checked; save(); render(true); });
  $('#zi').addEventListener('click', () => { st.zoom = Math.min(2, +(st.zoom + 0.1).toFixed(2)); save(); applyZoom(); });
  $('#zo').addEventListener('click', () => { st.zoom = Math.max(0.4, +(st.zoom - 0.1).toFixed(2)); save(); applyZoom(); });

  inpQ.value = st.q;
  chkC.checked = st.cmt;
  applyZoom();
  vscode.postMessage({ type: 'ready' });
}());
