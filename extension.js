'use strict';
/*
 * Extension VS Code cho file text export CX-Programmer (.cxt), Omron CP2E.
 * Chi doc va hien thi. Thay doi file duy nhat la khoi phuc line ending sau khi Luu (cxt.fixEolOnSave),
 * dung lai cxt_tool.py cua workspace.
 */
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { CxtModel, opKey } = require('./lib/cxt');
const { webModel } = require('./lib/webmodel');
const { instrDoc, constDoc } = require('./lib/instructions');

const LANG = 'cxt';
const SEL = { language: LANG };
const cache = new Map();

function cfg() { return vscode.workspace.getConfiguration('cxt'); }
function isCxt(doc) { return !!doc && doc.languageId === LANG; }

function getModel(doc) {
  const k = doc.uri.toString();
  const c = cache.get(k);
  if (c && c.version === doc.version) return c.model;
  const model = new CxtModel(doc.getText());
  cache.set(k, { version: doc.version, model });
  return model;
}

function trunc(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function escMd(s) { return String(s || '').replace(/([\\`*_{}[\]()#+!|<>])/g, '\\$1'); }
function insText(ins) { return (ins.mnem + ' ' + ins.ops.map((o) => o.text).join(' ')).trim(); }
function keyLabel(key) { return key.startsWith('sym:') ? key.slice(4) : key; }

function gotoLink(uri, line, text) {
  const args = encodeURIComponent(JSON.stringify([uri.toString(), line]));
  return '[' + escMd(text) + '](command:cxt.gotoLine?' + args + ' "Đi tới dòng ' + (line + 1) + '")';
}

// ---------- vi tri con tro -> toan hang ----------
const TEXT_ADDR_RE = /(?:TR|[WHADTC])\d+(?:\.\d+)?|\d+\.\d{2}|P_[A-Za-z0-9_]+/i;

function hitAt(doc, pos, m) {
  const info = m.lineInfo.get(pos.line);
  if (info) {
    const ins = info.ins, c = pos.character;
    for (const op of ins.ops) {
      if (c >= op.start && c <= op.end) {
        return { kind: 'op', ins, op, key: op.key && !op.key.startsWith('TR') ? op.key : null, range: new vscode.Range(pos.line, op.start, pos.line, op.end) };
      }
    }
    if (!ins.fbElem && c >= ins.col && c <= ins.col + ins.mnem.length) {
      return { kind: 'mnem', ins, range: new vscode.Range(pos.line, ins.col, pos.line, ins.col + ins.mnem.length) };
    }
    if (!ins.fbElem) return null;
  }
  if (m.isHexLine(pos.line)) return null;
  const r = doc.getWordRangeAtPosition(pos, TEXT_ADDR_RE);
  if (!r) return null;
  const key = opKey(doc.getText(r), '', 1);
  if (!key || key.startsWith('TR')) return null;
  return { kind: 'text', key, range: r };
}

function useRange(u) { return new vscode.Range(u.ins.line, u.op.start, u.ins.line, u.op.end); }

// ---------- hover ----------
function addrMarkdown(doc, m, key) {
  const d = m.describe(key);
  if (!d.sym && !d.uses.length && !d.comment) return null;
  const md = new vscode.MarkdownString('', true);
  md.isTrusted = { enabledCommands: ['cxt.gotoLine'] };
  let head = '**' + escMd(keyLabel(key)) + '**';
  if (d.sym) {
    if (d.sym.type) head += ' · ' + escMd(d.sym.type);
    if (key.startsWith('sym:') && d.sym.addr) head += ' · địa chỉ `' + d.sym.addr + '`';
    if (!key.startsWith('sym:') && d.sym.name && d.sym.name !== d.sym.type) head += ' · symbol `' + d.sym.name + '`';
  }
  md.appendMarkdown(head + '\n\n');
  if (d.comment) {
    md.appendMarkdown(escMd(d.comment));
    if (d.sym) {
      md.appendMarkdown('  \n*' + (d.sym.scope === 'global' ? 'bảng symbol toàn cục' : 'symbol cục bộ ' + escMd(d.sym.owner)) +
        ', ' + gotoLink(doc.uri, d.sym.line, 'dòng ' + (d.sym.line + 1)) + '*');
    }
    md.appendMarkdown('\n\n');
  } else if (d.derived) {
    md.appendMarkdown('*Không có chú thích symbol. Theo chú thích của rung ghi nó:* ' + escMd(d.derived) + '\n\n');
  }
  if (d.writes.length) {
    md.appendMarkdown('**Ghi** (' + d.writes.length + ' lệnh):\n\n');
    for (const u of d.writes.slice(0, 8)) {
      md.appendMarkdown('- ' + gotoLink(doc.uri, u.ins.line, u.rung.section.name + ' · R' + u.rung.index) +
        ' `' + insText(u.ins) + '`' + (u.rung.com ? ' — ' + escMd(trunc(u.rung.com, 70)) : '') + '\n');
    }
    if (d.writes.length > 8) md.appendMarkdown('- … và ' + (d.writes.length - 8) + ' lệnh nữa\n');
  } else if (d.uses.length) {
    md.appendMarkdown('*Không có lệnh nào trong chương trình ghi địa chỉ này (ngõ vào thật, HMI, SCADA hoặc giữ từ trước).*\n');
  }
  const reads = d.uses.filter((u) => !u.write);
  if (reads.length) {
    md.appendMarkdown('\n**Đọc**: ' + reads.length + ' lần trong ' + new Set(reads.map((u) => u.rung)).size + ' rung · `Shift+F12` xem tất cả');
  }
  return md;
}

const hoverProvider = {
  provideHover(doc, pos) {
    const m = getModel(doc);
    const h = hitAt(doc, pos, m);
    if (!h) return undefined;
    if (h.kind === 'mnem') return new vscode.Hover(new vscode.MarkdownString(instrDoc(h.ins.mnem)), h.range);
    if (h.kind === 'op' && !h.key) {
      const c = constDoc(h.op.text, h.ins.base, h.op.j);
      return c ? new vscode.Hover(new vscode.MarkdownString(c.long), h.range) : undefined;
    }
    const md = h.key ? addrMarkdown(doc, m, h.key) : null;
    return md ? new vscode.Hover(md, h.range) : undefined;
  },
};

// ---------- dinh nghia / tham chieu / to sang ----------
const definitionProvider = {
  provideDefinition(doc, pos) {
    const m = getModel(doc);
    const h = hitAt(doc, pos, m);
    if (!h || !h.key) return undefined;
    const d = m.describe(h.key);
    if (d.writes.length) return d.writes.map((u) => new vscode.Location(doc.uri, useRange(u)));
    if (d.sym) return new vscode.Location(doc.uri, new vscode.Position(d.sym.line, 0));
    return undefined;
  },
};

const declarationProvider = {
  provideDeclaration(doc, pos) {
    const m = getModel(doc);
    const h = hitAt(doc, pos, m);
    if (!h || !h.key) return undefined;
    const d = m.describe(h.key);
    return d.syms.map((s) => new vscode.Location(doc.uri, new vscode.Position(s.line, 0)));
  },
};

const referenceProvider = {
  provideReferences(doc, pos, ctx) {
    const m = getModel(doc);
    const h = hitAt(doc, pos, m);
    if (!h || !h.key) return undefined;
    const d = m.describe(h.key);
    const out = d.uses.map((u) => new vscode.Location(doc.uri, useRange(u)));
    if (ctx.includeDeclaration) for (const s of d.syms) out.push(new vscode.Location(doc.uri, new vscode.Position(s.line, 0)));
    return out;
  },
};

const highlightProvider = {
  provideDocumentHighlights(doc, pos) {
    const m = getModel(doc);
    const h = hitAt(doc, pos, m);
    if (!h || !h.key) return undefined;
    const K = vscode.DocumentHighlightKind;
    return m.describe(h.key).uses.map((u) => new vscode.DocumentHighlight(useRange(u), u.write ? K.Write : K.Read));
  },
};

// ---------- chu thich cuoi dong (inlay hint) ----------
const inlayEmitter = new vscode.EventEmitter();
const inlayProvider = {
  onDidChangeInlayHints: inlayEmitter.event,
  provideInlayHints(doc, range) {
    const c = cfg();
    if (!c.get('inlayHints.enabled', true)) return [];
    const max = c.get('inlayHints.maxLength', 70);
    const derived = c.get('inlayHints.derived', true);
    const m = getModel(doc);
    const out = [];
    for (let line = range.start.line; line <= range.end.line; line++) {
      const info = m.lineInfo.get(line);
      if (!info) continue;
      const ins = info.ins;
      const notes = [];
      for (const op of ins.ops) {
        const n = m.opNote(ins, op, { derived });
        if (n) notes.push({ op, n });
      }
      if (!notes.length) continue;
      const one = notes.length === 1 && ins.ops.length === 1;
      const parts = notes.map((x) => (one ? '' : x.op.text + ': ') + (x.n.derived ? '↳ ' : '') + x.n.text);
      const full = parts.join(' · ');
      const hint = new vscode.InlayHint(new vscode.Position(line, doc.lineAt(line).text.length), '// ' + trunc(full, max));
      hint.paddingLeft = true;
      const tip = notes.map((x) => '**' + x.op.text + '**: ' + escMd(x.n.text) +
        (x.n.derived ? ' *(không có chú thích symbol; lấy từ chú thích rung ghi nó)*' : '')).join('\n\n');
      hint.tooltip = new vscode.MarkdownString(tip);
      out.push(hint);
    }
    return out;
  },
};

// ---------- outline ----------
function findBlock(b, name, depth) {
  if (b.name === name) return b;
  if (depth <= 0) return null;
  for (const c of b.children) {
    const r = findBlock(c, name, depth - 1);
    if (r) return r;
  }
  return null;
}

const symbolProvider = {
  provideDocumentSymbols(doc) {
    const m = getModel(doc);
    const S = vscode.SymbolKind;
    const last = doc.lineCount - 1;
    const R = (a, b) => {
      a = Math.max(0, Math.min(a, last)); b = Math.max(a, Math.min(b, last));
      return new vscode.Range(a, 0, b, doc.lineAt(b).text.length);
    };
    const out = [];
    const gv = findBlock(m.root, 'GlobalVariables', 3);
    if (gv) {
      const n = m.symbolList.filter((s) => s.scope === 'global').length;
      out.push(new vscode.DocumentSymbol('Bảng symbol toàn cục', n + ' symbol', S.Namespace, R(gv.headLine, gv.endLine), R(gv.headLine, gv.headLine)));
    }
    const groups = new Map();
    for (const s of m.sections) {
      const key = s.program || s.block;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    for (const [pb, secs] of groups) {
      const fb = secs[0].fb;
      const ps = new vscode.DocumentSymbol(secs[0].owner || (fb ? 'Function Block' : 'Chương trình'), fb ? 'Function Block' : 'chương trình',
        fb ? S.Class : S.Module, R(pb.headLine, pb.endLine), R(pb.headLine, pb.headLine));
      for (const s of secs) {
        const rs = s.rungs.filter((r) => !r.empty);
        const ss = new vscode.DocumentSymbol(s.name || '(section)', rs.length + ' rung', S.Package, R(s.headLine, s.endLine), R(s.nameLine, s.nameLine));
        for (const r of rs) {
          const writes = [];
          for (const ins of r.instrs) {
            const op = ins.writeIdx >= 0 ? ins.ops[ins.writeIdx] : null;
            if (op && op.key && !op.key.startsWith('TR') && writes.indexOf(op.text) < 0) writes.push(op.text);
          }
          const name = 'R' + r.index + (r.com ? '  ' + trunc(r.com, 90) : '');
          const detail = writes.length ? '→ ' + writes.slice(0, 4).join(', ') + (writes.length > 4 ? ' …' : '') : '';
          ss.children.push(new vscode.DocumentSymbol(name, detail, r.fb ? S.Class : S.Method, R(r.headLine, r.endLine), R(r.headLine, r.headLine)));
        }
        ps.children.push(ss);
      }
      out.push(ps);
    }
    return out;
  },
};

// ---------- gap code ----------
const foldingProvider = {
  provideFoldingRanges(doc) {
    const m = getModel(doc);
    const K = vscode.FoldingRangeKind;
    const out = [];
    (function walk(b) {
      if (b.headLine >= 0 && b.endLine > b.headLine) {
        out.push(new vscode.FoldingRange(b.headLine, b.endLine, b.name === 'FunctionBlocks' ? K.Imports : undefined));
      }
      for (const c of b.children) walk(c);
    }(m.root));
    for (const L of m.literals) {
      const start = L.keyLine >= 0 ? L.keyLine : L.open.line;
      if (L.close.line > start + 1) out.push(new vscode.FoldingRange(start, L.close.line, L.key === 'Data' ? K.Imports : undefined));
    }
    for (const l of m.lists) {
      const start = l.keyLine >= 0 ? l.keyLine : l.beginLine;
      if (l.endLine > start + 1) out.push(new vscode.FoldingRange(start, l.endLine, l.key === 'PouVarList' ? K.Imports : undefined));
    }
    return out;
  },
};

// ---------- CodeLens ----------
const lensEmitter = new vscode.EventEmitter();
const codeLensProvider = {
  onDidChangeCodeLenses: lensEmitter.event,
  provideCodeLenses(doc) {
    if (!cfg().get('codeLens.enabled', true)) return [];
    const m = getModel(doc);
    const out = [];
    for (const s of m.sections) {
      const n = s.rungs.filter((r) => !r.empty).length;
      out.push(new vscode.CodeLens(new vscode.Range(s.headLine, 0, s.headLine, 0),
        { title: '$(circuit-board) Ladder section ' + s.name + ' · ' + n + ' rung', command: 'cxt.openLadder', arguments: [doc.uri, s.headLine] }));
    }
    for (const r of m.rungs) {
      if (r.empty) continue;
      const range = new vscode.Range(r.headLine, 0, r.headLine, 0);
      out.push(new vscode.CodeLens(range, { title: '$(circuit-board) Ladder', command: 'cxt.openLadder', arguments: [doc.uri, r.headLine] }));
      const writes = [];
      for (const ins of r.instrs) {
        const op = ins.writeIdx >= 0 ? ins.ops[ins.writeIdx] : null;
        if (op && op.key && !op.key.startsWith('TR') && writes.indexOf(op.text) < 0) writes.push(op.text);
      }
      if (writes.length) out.push(new vscode.CodeLens(range, { title: 'ghi: ' + writes.slice(0, 6).join(', ') + (writes.length > 6 ? ' …' : ''), command: '' }));
    }
    return out;
  },
};

// ---------- trang tri: ke vach rung/section, lam mo dong thu tuc ----------
let decoRung, decoSec, decoDim;
function makeDecorations() {
  for (const d of [decoRung, decoSec, decoDim]) if (d) d.dispose();
  decoRung = vscode.window.createTextEditorDecorationType({
    isWholeLine: true, borderWidth: '1px 0 0 0', borderStyle: 'solid',
    borderColor: new vscode.ThemeColor('editorRuler.foreground'),
  });
  decoSec = vscode.window.createTextEditorDecorationType({
    isWholeLine: true, borderWidth: '2px 0 0 0', borderStyle: 'solid', fontWeight: 'bold',
    borderColor: new vscode.ThemeColor('focusBorder'),
    backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
  });
  decoDim = vscode.window.createTextEditorDecorationType({ opacity: String(cfg().get('decorations.dimOpacity', 0.45)) });
}

function decorate(ed) {
  if (!ed || !isCxt(ed.document)) return;
  const on = cfg().get('decorations.enabled', true);
  if (!on) { ed.setDecorations(decoRung, []); ed.setDecorations(decoSec, []); ed.setDecorations(decoDim, []); return; }
  const doc = ed.document;
  const m = getModel(doc);
  const rungR = [], secR = [], dimR = [];
  const keep = new Uint8Array(doc.lineCount);
  for (const s of m.sections) {
    secR.push(new vscode.Range(s.headLine, 0, s.headLine, 0));
    keep[s.headLine] = 1;
    keep[s.nameLine] = 1;
    for (const r of s.rungs) {
      if (r.empty) continue;
      rungR.push(new vscode.Range(r.headLine, 0, r.headLine, 0));
      keep[r.headLine] = 1;
      if (r.comLines) for (let i = r.comLines[0]; i <= r.comLines[1]; i++) keep[i] = 1;
      if (r.sl) for (let i = r.sl.open + 1; i < r.sl.close; i++) keep[i] = 1;
      for (const ins of r.instrs) keep[ins.line] = 1;
    }
  }
  for (const s of m.sections) {
    let a = -1;
    for (let i = s.headLine; i <= s.endLine + 1; i++) {
      const dim = i <= s.endLine && i < keep.length && !keep[i];
      if (dim && a < 0) a = i;
      if (!dim && a >= 0) { dimR.push(new vscode.Range(a, 0, i - 1, 0)); a = -1; }
    }
  }
  ed.setDecorations(decoRung, rungR);
  ed.setDecorations(decoSec, secR);
  ed.setDecorations(decoDim, dimR);
}

// ---------- cxt_tool.py: kiem tra + khoi phuc line ending ----------
const diag = vscode.languages.createDiagnosticCollection('cxt');
let warnedPython = false;

function findTool(file) {
  const set = cfg().get('toolPath', '');
  if (set) {
    const ws = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    const p = set.replace('${workspaceFolder}', ws ? ws.uri.fsPath : '');
    return fs.existsSync(p) ? p : null;
  }
  let dir = path.dirname(file);
  for (let i = 0; i < 12; i++) {
    const p = path.join(dir, '.claude', 'tools', 'cxt_tool.py');
    if (fs.existsSync(p)) return p;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function runTool(tool, args) {
  const py = cfg().get('pythonPath', 'python');
  const cwd = path.dirname(path.dirname(path.dirname(tool)));
  return new Promise((resolve) => {
    cp.execFile(py, [tool].concat(args), { cwd, timeout: 60000, windowsHide: true, maxBuffer: 16 << 20 },
      (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

async function checkDoc(doc) {
  if (!isCxt(doc) || doc.uri.scheme !== 'file' || !cfg().get('check.enabled', true)) return;
  const tool = findTool(doc.fileName);
  if (!tool) { diag.delete(doc.uri); return; }
  const r = await runTool(tool, ['check', doc.fileName]);
  if (r.err && r.err.code === 'ENOENT') {
    if (!warnedPython) {
      warnedPython = true;
      vscode.window.showWarningMessage('CXT: không chạy được Python ("' + cfg().get('pythonPath') + '"). Đặt cxt.pythonPath để bật kiểm tra cấu trúc.');
    }
    return;
  }
  const list = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const mm = /^\s+(LOI|CANH BAO) dong (\d+): (.*)$/.exec(line);
    if (!mm) continue;
    const ln = Math.min(Math.max(0, +mm[2] - 1), doc.lineCount - 1);
    const d = new vscode.Diagnostic(doc.lineAt(ln).range, mm[3],
      mm[1] === 'LOI' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
    d.source = 'cxt_tool';
    list.push(d);
  }
  diag.set(doc.uri, list);
}

async function fixEol(doc, quiet) {
  const tool = findTool(doc.fileName);
  if (!tool) { if (!quiet) vscode.window.showWarningMessage('CXT: không tìm thấy .claude/tools/cxt_tool.py.'); return; }
  const r = await runTool(tool, ['fix-eol', doc.fileName]);
  if (!quiet) vscode.window.showInformationMessage('CXT fix-eol: ' + (r.stdout.trim() || r.stderr.trim()));
}

// ---------- ban goc chi doc ----------
const readonlyDone = new Set();
async function protectOriginal(ed) {
  if (!ed || !isCxt(ed.document) || !cfg().get('readonlyOriginals', true)) return;
  const k = ed.document.uri.toString();
  if (readonlyDone.has(k)) return;
  const segs = ed.document.uri.fsPath.split(/[\\/]/).map((s) => s.toLowerCase());
  const dirs = cfg().get('originalFolders', []).map((s) => String(s).toLowerCase());
  if (!segs.some((s) => dirs.indexOf(s) >= 0)) return;
  readonlyDone.add(k);
  try {
    await vscode.commands.executeCommand('workbench.action.files.setActiveEditorReadonlyInSession');
    vscode.window.setStatusBarMessage('$(lock) CXT: bản gốc, mở ở chế độ chỉ đọc', 5000);
  } catch (e) { /* VS Code cu khong co lenh nay */ }
}

// ---------- webview ladder ----------
class LadderPanel {
  constructor(ctx) {
    this.ctx = ctx;
    this.panel = null;
    this.doc = null;
    this.ready = false;
    this.timer = null;
    this.pendingLine = null;
    this.lastId = -2;
  }

  show(doc, line) {
    const media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    const lib = vscode.Uri.joinPath(this.ctx.extensionUri, 'lib');
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('cxtLadder', 'Ladder',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media, lib] });
      this.panel.iconPath = new vscode.ThemeIcon('circuit-board');
      this.ready = false;
      this.panel.webview.html = this.html(this.panel.webview, media, lib);
      this.panel.onDidDispose(() => { this.panel = null; this.ready = false; this.doc = null; });
      this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m));
    } else {
      this.panel.reveal(undefined, true);
    }
    this.setDoc(doc, line);
  }

  setDoc(doc, line) {
    if (!this.panel) return;
    this.doc = doc;
    this.panel.title = 'Ladder: ' + path.basename(doc.fileName);
    this.pendingLine = line == null ? null : line;
    this.post();
  }

  post() {
    if (!this.panel || !this.ready || !this.doc) return;
    const m = getModel(this.doc);
    let reveal = -1;
    if (this.pendingLine != null) {
      const r = m.rungAt(this.pendingLine) || firstRungOfSection(m, this.pendingLine);
      if (r) reveal = r.id;
      this.pendingLine = null;
    }
    this.lastId = reveal;
    this.panel.webview.postMessage({
      type: 'model', reveal, comments: cfg().get('ladder.comments', true),
      model: webModel(m, path.basename(this.doc.fileName), { derived: cfg().get('inlayHints.derived', true) }),
    });
  }

  onDocChanged(doc) {
    if (!this.panel || doc !== this.doc) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.post(), 500);
  }

  onSelection(ed) {
    if (!this.panel || !this.ready || !ed || ed.document !== this.doc || !cfg().get('ladder.syncCursor', true)) return;
    const m = getModel(ed.document);
    const r = m.rungAt(ed.selection.active.line);
    if (!r || r.id === this.lastId) return;
    this.lastId = r.id;
    this.panel.webview.postMessage({ type: 'reveal', id: r.id });
  }

  onMessage(msg) {
    if (msg.type === 'ready') { this.ready = true; this.post(); return; }
    if (msg.type === 'goto' && this.doc) gotoLine(this.doc.uri, msg.line);
  }

  html(webview, media, lib) {
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'ladder.css'));
    const js1 = webview.asWebviewUri(vscode.Uri.joinPath(lib, 'ladder.js'));
    const js2 = webview.asWebviewUri(vscode.Uri.joinPath(media, 'ladder-view.js'));
    return '<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src ' + webview.cspSource + ' \'unsafe-inline\'; script-src \'nonce-' + nonce + '\';">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="stylesheet" href="' + css + '"></head><body>' +
      '<header id="bar"><select id="sec" title="Section"></select>' +
      '<input id="q" type="search" placeholder="Lọc: địa chỉ (W15.01, D3…) hoặc chú thích" title="Lọc rung theo địa chỉ hoặc chú thích">' +
      '<label title="Hiện chú thích symbol dưới tiếp điểm"><input id="cmt" type="checkbox"> Chú thích</label>' +
      '<button id="zo" title="Thu nhỏ">−</button><span id="zv">100%</span><button id="zi" title="Phóng to">+</button>' +
      '<span id="info"></span></header>' +
      '<div id="note">Bản ladder dựng lại từ mnemonic để đọc nhanh: bấm vào phần tử để nhảy tới dòng mnemonic. ' +
      'Chữ nghiêng = chú thích lấy từ rung ghi địa chỉ đó. CX-Programmer vẫn là chuẩn khi compile và nạp PLC.</div>' +
      '<main id="content"></main>' +
      '<script nonce="' + nonce + '" src="' + js1 + '"></script>' +
      '<script nonce="' + nonce + '" src="' + js2 + '"></script></body></html>';
  }
}

function firstRungOfSection(m, line) {
  const s = m.sectionAt(line);
  return s ? s.rungs.find((r) => !r.empty) || null : null;
}

async function gotoLine(uri, line) {
  const target = typeof uri === 'string' ? vscode.Uri.parse(uri) : uri;
  const sel = new vscode.Range(line, 0, line, 0);
  const vis = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === target.toString());
  const ed = await vscode.window.showTextDocument(target, {
    viewColumn: vis ? vis.viewColumn : vscode.ViewColumn.One, selection: sel, preserveFocus: false,
  });
  ed.revealRange(sel, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

// ---------- kich hoat ----------
function activate(ctx) {
  makeDecorations();
  const ladder = new LadderPanel(ctx);
  const L = vscode.languages;
  ctx.subscriptions.push(
    diag,
    L.registerHoverProvider(SEL, hoverProvider),
    L.registerDefinitionProvider(SEL, definitionProvider),
    L.registerDeclarationProvider(SEL, declarationProvider),
    L.registerReferenceProvider(SEL, referenceProvider),
    L.registerDocumentHighlightProvider(SEL, highlightProvider),
    L.registerInlayHintsProvider(SEL, inlayProvider),
    L.registerDocumentSymbolProvider(SEL, symbolProvider, { label: 'CXT' }),
    L.registerFoldingRangeProvider(SEL, foldingProvider),
    L.registerCodeLensProvider(SEL, codeLensProvider),

    vscode.commands.registerCommand('cxt.openLadder', async (uri, line) => {
      let doc = null;
      if (uri instanceof vscode.Uri) doc = await vscode.workspace.openTextDocument(uri);
      const ed = vscode.window.activeTextEditor;
      if (!doc && ed && isCxt(ed.document)) { doc = ed.document; line = ed.selection.active.line; }
      if (!doc || !isCxt(doc)) { vscode.window.showInformationMessage('CXT: mở một file .cxt trước.'); return; }
      ladder.show(doc, typeof line === 'number' ? line : null);
    }),
    vscode.commands.registerCommand('cxt.gotoLine', (uri, line) => gotoLine(uri, +line)),
    vscode.commands.registerCommand('cxt.check', async () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed || !isCxt(ed.document)) return;
      if (ed.document.isDirty) await ed.document.save();
      await checkDoc(ed.document);
      const n = (diag.get(ed.document.uri) || []).length;
      vscode.window.showInformationMessage('CXT check: ' + (n ? n + ' lỗi/cảnh báo, xem tab Problems.' : 'không có lỗi cấu trúc.'));
    }),
    vscode.commands.registerCommand('cxt.fixEol', async () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed || !isCxt(ed.document)) return;
      if (ed.document.isDirty) await ed.document.save();
      await fixEol(ed.document, false);
      await checkDoc(ed.document);
    }),

    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (!isCxt(doc)) return;
      if (doc.getText().indexOf('�') >= 0) {
        vscode.window.showWarningMessage('CXT: ' + path.basename(doc.fileName) + ' có ký tự đọc sai mã hóa (có thể là file GBK tiếng Trung). ' +
          'Dùng "Reopen with Encoding" → Simplified Chinese (GBK) và đừng Lưu bản đang hiển thị sai.');
      }
      checkDoc(doc);
    }),
    vscode.workspace.onDidSaveTextDocument(async (doc) => {
      if (!isCxt(doc)) return;
      if (cfg().get('fixEolOnSave', true)) await fixEol(doc, true);
      checkDoc(doc);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => { cache.delete(doc.uri.toString()); diag.delete(doc.uri); }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!isCxt(e.document)) return;
      ladder.onDocChanged(e.document);
      clearTimeout(activate.decoTimer);
      activate.decoTimer = setTimeout(() => {
        for (const ed of vscode.window.visibleTextEditors) if (ed.document === e.document) decorate(ed);
      }, 300);
    }),
    vscode.window.onDidChangeActiveTextEditor((ed) => {
      if (!ed || !isCxt(ed.document)) return;
      decorate(ed);
      protectOriginal(ed);
      if (ladder.panel && ladder.doc !== ed.document) ladder.setDoc(ed.document, ed.selection.active.line);
    }),
    vscode.window.onDidChangeVisibleTextEditors((eds) => eds.forEach(decorate)),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (!isCxt(e.textEditor.document)) return;
      clearTimeout(activate.selTimer);
      activate.selTimer = setTimeout(() => ladder.onSelection(e.textEditor), 150);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('cxt')) return;
      if (e.affectsConfiguration('cxt.decorations')) makeDecorations();
      vscode.window.visibleTextEditors.forEach(decorate);
      inlayEmitter.fire();
      lensEmitter.fire();
      ladder.post();
    }),
    { dispose() { for (const d of [decoRung, decoSec, decoDim]) if (d) d.dispose(); } },
  );
  vscode.window.visibleTextEditors.forEach(decorate);
  if (vscode.window.activeTextEditor) protectOriginal(vscode.window.activeTextEditor);
  vscode.workspace.textDocuments.forEach((d) => { if (isCxt(d)) checkDoc(d); });
}

function deactivate() {}

module.exports = { activate, deactivate };
