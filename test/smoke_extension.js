'use strict';
/*
 * Test khoi cho extension.js voi API vscode gia lap (khong mo VS Code).
 *   node test/smoke_extension.js FILE.cxt
 * Goi tung provider da dang ky tren file that va in ket qua tom tat.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

class Position { constructor(l, c) { this.line = l; this.character = c; } }
class Range {
  constructor(a, b, c, d) {
    if (a instanceof Position) { this.start = a; this.end = b; } else { this.start = new Position(a, b); this.end = new Position(c, d); }
  }
}
class Location { constructor(uri, r) { this.uri = uri; this.range = r instanceof Position ? new Range(r, r) : r; } }
class MarkdownString { constructor(v) { this.value = v || ''; } appendMarkdown(s) { this.value += s; return this; } }
class Hover { constructor(c, r) { this.contents = c; this.range = r; } }
class DocumentSymbol { constructor(name, detail, kind, range, sel) { Object.assign(this, { name, detail, kind, range, selectionRange: sel, children: [] }); } }
class FoldingRange { constructor(s, e, k) { this.start = s; this.end = e; this.kind = k; } }
class CodeLens { constructor(r, c) { this.range = r; this.command = c; } }
class InlayHint { constructor(p, l) { this.position = p; this.label = l; } }
class DocumentHighlight { constructor(r, k) { this.range = r; this.kind = k; } }
class EventEmitter { constructor() { this.event = () => ({ dispose() {} }); } fire() {} }
class Diagnostic { constructor(r, m, s) { this.range = r; this.message = m; this.severity = s; } }
const Uri = {
  file: (p) => ({ fsPath: p, scheme: 'file', toString: () => 'file:///' + p.replace(/\\/g, '/'), with() { return this; } }),
  parse: (s) => Uri.file(s.replace('file:///', '')),
  joinPath: (u, ...p) => Uri.file(path.join(u.fsPath, ...p)),
};
const registered = {};
const reg = (name) => (sel, p) => { registered[name] = p; return { dispose() {} }; };
const commands = {};
const config = {
  'inlayHints.enabled': true, 'inlayHints.maxLength': 70, 'inlayHints.derived': true, 'codeLens.enabled': true,
  'decorations.enabled': true, 'decorations.dimOpacity': 0.45, 'check.enabled': false, fixEolOnSave: false,
  pythonPath: 'python', toolPath: '', 'ladder.syncCursor': true, 'ladder.comments': true, readonlyOriginals: true,
  originalFolders: ['00_original'],
};
const decorations = [];
const vscodeMock = {
  Position, Range, Location, MarkdownString, Hover, DocumentSymbol, FoldingRange, CodeLens, InlayHint,
  DocumentHighlight, EventEmitter, Diagnostic, Uri,
  SymbolKind: { Namespace: 2, Module: 1, Class: 4, Package: 3, Method: 5 },
  FoldingRangeKind: { Imports: 2, Region: 3, Comment: 1 },
  DocumentHighlightKind: { Read: 1, Write: 2 },
  DiagnosticSeverity: { Error: 0, Warning: 1 },
  ViewColumn: { One: 1, Beside: -2 },
  TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
  ThemeColor: class { constructor(id) { this.id = id; } },
  ThemeIcon: class { constructor(id) { this.id = id; } },
  languages: {
    createDiagnosticCollection: () => ({ set() {}, delete() {}, get() { return []; }, dispose() {} }),
    registerHoverProvider: reg('hover'), registerDefinitionProvider: reg('def'), registerDeclarationProvider: reg('decl'),
    registerReferenceProvider: reg('ref'), registerDocumentHighlightProvider: reg('hl'), registerInlayHintsProvider: reg('inlay'),
    registerDocumentSymbolProvider: reg('sym'), registerFoldingRangeProvider: reg('fold'), registerCodeLensProvider: reg('lens'),
  },
  commands: { registerCommand: (n, f) => { commands[n] = f; return { dispose() {} }; }, executeCommand: async () => {} },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => (k in config ? config[k] : d) }),
    onDidOpenTextDocument: () => ({ dispose() {} }), onDidSaveTextDocument: () => ({ dispose() {} }),
    onDidCloseTextDocument: () => ({ dispose() {} }), onDidChangeTextDocument: () => ({ dispose() {} }),
    onDidChangeConfiguration: () => ({ dispose() {} }), textDocuments: [], workspaceFolders: [],
    openTextDocument: async () => null,
  },
  window: {
    createTextEditorDecorationType: (o) => ({ o, dispose() {} }),
    onDidChangeActiveTextEditor: () => ({ dispose() {} }), onDidChangeVisibleTextEditors: () => ({ dispose() {} }),
    onDidChangeTextEditorSelection: () => ({ dispose() {} }), visibleTextEditors: [], activeTextEditor: null,
    showInformationMessage() {}, showWarningMessage() {}, setStatusBarMessage() {},
  },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return req === 'vscode' ? 'vscode' : origResolve.call(this, req, ...rest); };
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: vscodeMock };

const file = process.argv[2];
const text = fs.readFileSync(file, 'latin1');
const lines = text.split(/\r?\n/);
const doc = {
  uri: Uri.file(path.resolve(file)), fileName: path.resolve(file), languageId: 'cxt', version: 1, lineCount: lines.length,
  getText: (r) => (r ? lines[r.start.line].slice(r.start.character, r.end.character) : text),
  lineAt: (i) => ({ text: lines[i], range: new Range(i, 0, i, lines[i].length) }),
  getWordRangeAtPosition(pos, re) {
    const s = lines[pos.line];
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = g.exec(s))) { if (m.index <= pos.character && pos.character <= m.index + m[0].length) return new Range(pos.line, m.index, pos.line, m.index + m[0].length); if (!m[0].length) g.lastIndex++; }
    return undefined;
  },
};
const ext = require('../extension.js');
ext.activate({ subscriptions: [], extensionUri: Uri.file(path.join(__dirname, '..')) });

function posOf(re, nth) {
  let k = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i]);
    if (m && k++ === (nth || 0)) return new Position(i, m.index + 1);
  }
  throw new Error('khong thay ' + re);
}
const md = (h) => (h ? h.contents.value.replace(/\n+/g, ' | ').slice(0, 400) : '(khong co)');
let fails = 0;
function check(name, ok, info) { console.log((ok ? 'OK  ' : 'SAI ') + name + (info ? ': ' + info : '')); if (!ok) fails++; }

const syms = registered.sym.provideDocumentSymbols(doc);
const prog = syms.find((s) => s.kind === 1);
check('outline', syms.length >= 2 && prog && prog.children.length > 0,
  syms.map((s) => s.name).join(', ') + ' / ' + prog.children.length + ' section, section dau ' + prog.children[0].name + ' co ' + prog.children[0].children.length + ' rung: "' + prog.children[0].children[0].name + '"');

const pOut = posOf(/^OUT W0\.00$/);
const hOp = registered.hover.provideHover(doc, new Position(pOut.line, 5));
check('hover dia chi trong SL', !!hOp, md(hOp));
const pLd = posOf(/^LD 0\.00$/);
const hIn = registered.hover.provideHover(doc, new Position(pLd.line, 4));
check('hover ngo vao 0.00', !!hIn && /dung khan cap/i.test(hIn.contents.value), md(hIn));
const hMn = registered.hover.provideHover(doc, new Position(pLd.line, 1));
check('hover lenh LD', !!hMn, md(hMn));
const pTim = posOf(/^TIM \d+ #\d+/);
const timLine = lines[pTim.line];
const hSv = registered.hover.provideHover(doc, new Position(pTim.line, timLine.lastIndexOf('#') + 1));
check('hover SV timer', !!hSv && /s\*\*/.test(hSv.contents.value), timLine + ' -> ' + md(hSv));
const pCom = posOf(/Com:=".*W15\.01/);
const hTxt = registered.hover.provideHover(doc, new Position(pCom.line, lines[pCom.line].indexOf('W15.01') + 2));
check('hover dia chi trong chu thich', !!hTxt, md(hTxt));

const pUse = posOf(/^AND(NOT)? W15\.00$/);
const col = lines[pUse.line].indexOf('W15.00') + 1;
const defs = registered.def.provideDefinition(doc, new Position(pUse.line, col));
check('F12 W15.00 -> noi ghi', Array.isArray(defs) ? defs.length > 0 : !!defs, (Array.isArray(defs) ? defs.length : 1) + ' vi tri, dong ' + (Array.isArray(defs) ? defs.map((d) => d.range.start.line + 1).join(',') : defs.range.start.line + 1));
const refs = registered.ref.provideReferences(doc, new Position(pUse.line, col), { includeDeclaration: true });
check('Shift+F12 W15.00', refs.length > 5, refs.length + ' tham chieu');
const hls = registered.hl.provideDocumentHighlights(doc, new Position(pUse.line, col));
check('to sang W15.00', hls.length > 5, hls.filter((h) => h.kind === 2).length + ' ghi, ' + hls.filter((h) => h.kind === 1).length + ' doc');

const hints = registered.inlay.provideInlayHints(doc, new Range(0, 0, lines.length - 1, 0));
check('inlay hint', hints.length > 100, hints.length + ' goi y; vd: ' + hints.slice(0, 3).map((h) => 'dong ' + (h.position.line + 1) + ' ' + h.label).join(' | '));
const folds = registered.fold.provideFoldingRanges(doc);
check('folding', folds.length > 100, folds.length + ' vung, ' + folds.filter((f) => f.kind === 2).length + ' vung tu gap');
const lenses = registered.lens.provideCodeLenses(doc);
check('codelens', lenses.length > 100, lenses.length + ' lens; vd: ' + lenses.slice(0, 3).map((l) => l.command.title).join(' | '));
check('lenh dang ky', ['cxt.openLadder', 'cxt.gotoLine', 'cxt.check', 'cxt.fixEol'].every((c) => commands[c]), Object.keys(commands).join(', '));
console.log(fails ? fails + ' muc SAI' : 'Tat ca OK');
process.exit(fails ? 1 : 0);
