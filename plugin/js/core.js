// Keyframes panel (by vizion1y) - Looks, state, settings storage, geometry helpers
// loaded in order by index.html; all files share one scope
'use strict';

const $ = (id) => document.getElementById(id) || (POP.win && POP.win.document.getElementById(id));
const cv = $('cv'), ctx = NATIVE ? new DrawList() : cv.getContext('2d');      // NATIVE: Fusion draws it, see native.js

// ---------------- look ----------------
const C = {
  bg: '#282828', ruler: '#1d1d1d', divider: '#090909', grid: '#2f2f2f', gridMajor: '#343434',
  outside: 'rgba(0,0,0,0.16)', rowSel: '#313131', rowHover: '#2d2d2d',
  name: '#c6c6c6', nameDim: '#949494', nameSel: '#ececec', via: '#7d7d7d', rulerText: '#8a8a8a',
  key: '#c8c8c8', keySum: '#8e8e8e', keySel: '#e5483b', keySelPart: '#8f3a33', keyStroke: '#161616',
  play: '#a43a30', playHead: '#e64b3d', box: 'rgba(255,255,255,0.06)', boxLine: '#8a8a8a',
  // everything else the canvas draws, so a skin can change it
  rulerTop: '#181818', rulerBot: '#282828', tick: '#3a3a3a', nameRowSel: '#3a3a3a', shy: '#7c7c7c', static: '#767676',
  playShadow: '#0f0f0f', playHeadStroke: '#070707', faintKey: '#5e5e5e', expr: '#c9c9c9', mod: '#8c8c8c',
  nav: '#9a9a9a', navKey: '#8a8a8a', keyOnBar: '#d6d6d6', stepFill: '#2b2b2b', ghost: '#6a6a6a', ghostSel: '#9a9a9a',
  ghostText: '#8a8a8a', barText: '#e2e2e2', scroll: '#4a4a4a', scrollActive: '#6a6a6a', barDefault: '#6b6b6b', rowAlt: 'rgba(255,255,255,0.028)',
  stretchFill: 'rgba(255,255,255,0.06)', stretchLine: '#c8c8c8', stretchGrip: '#d8d8d8',      // Time stretch: the area, its lines and their handles
  // skin options for layout and drawing (all off = the Resolve look)
  toolBold: false,       // tool names semibold
  toolTile: false,       // small node-colour tile before each tool name
  indentGuides: false,   // thin line under the triangle, along a tool's control rows
  navSel: false,         // arrows only on selected / hovered rows, elsewhere just a small key mark
  selBar: false,         // accent bar at the left edge of selected rows
  selTint: false,        // selected rows tinted across the track
  spotlight: false,      // the tools selected in Fusion sit on a lifted band, the others fade back
  playStyle: 'cap',      // playhead: 'cap' (native), 'flag' (frame number chip), 'thin' (small triangle)
  minorTicks: false,     // half-step ticks on the ruler
  keyGlow: false,        // faint accent glow on selected keys
  hollowKeys: false,     // unselected control keys drawn as outlines
  curveFill: false,      // mini curves drawn as a filled area (selected rows in the accent)
  barStyle: 'block',     // timeline bars: 'block' (native), 'edge' (dark body, coloured edges), 'slim' (thin bar at the row bottom)
  fusionSel: null,       // shade on the names of the tools selected in Fusion (null = grey of rowSel)
  playGlow: false,       // playhead glows in its colour
  curveGlow: false,      // mini curves of selected rows glow in the accent
  keyBevel: false,       // keys with a lit top edge (Deck)
  rulerFont: null,       // ruler numerals font (null = FONT_S)
  rowMin: 24,            // smallest row height
  accent: '#e5483b',     // the colour the accent derived from (set by applySkin)
};
const MARKER_COLORS = { Blue: '#3c7ee0', Cyan: '#3cc8d8', Green: '#4ea64b', Yellow: '#e0c63c', Red: '#e04b3c', Pink: '#e06fae',
  Purple: '#9a5ee0', Fuchsia: '#d04fd0', Rose: '#e07f8f', Lavender: '#a89ae0', Sky: '#7fc4e8', Mint: '#7fe0b4', Lemon: '#e8e07f',
  Sand: '#c8ac7f', Cocoa: '#8a6a4f', Cream: '#e8dcc0' };
const FONT = '12px "Open Sans", "Segoe UI", sans-serif';
const FONT_S = '10px "Open Sans", "Segoe UI", sans-serif';
const FONT_B = '600 12px "Open Sans", "Segoe UI", sans-serif';

// ---------------- state ----------------
const M = { comp: undefined, time: 0, sel: [], tools: [], keys: {}, flags: {}, range: [0, 100, 0, 100], markers: [], err: null, tl: [] };
let tlNow = true, lastTrimLocal = -Infinity;
let uidCounter = 0;    // identity of keys within an edit (orig -> final mapping for the commit)
// a Path modifier's Displacement curve shows as two rows: "<curve>#xy" holds the keys locked to the path's points
// (where the position was keyed; Fusion takes their values from the path), "<curve>" the free Displacement keys.
// Fusion can't undo deleting their keys, nor making a locked key Linear or Step (the worker refuses those too).
const isPathXY = (s) => typeof s === 'string' && s.endsWith('#xy');
// a Path's Displacement curve shows as two rows ("<curve>#xy" Position, "<curve>" Displacement): the other one
let pathSetOf = null, pathSet = new Set();   // path curves of M.tools (rebuilt when the structure changes)
const pathTwin = (s) => {
  if (isPathXY(s)) return s.slice(0, -3);
  if (pathSetOf !== M.tools) { pathSetOf = M.tools; pathSet = new Set(); for (const t of M.tools) for (const r of t.rows || []) if (r.path && r.s && !isPathXY(r.s)) pathSet.add(r.s); }
  return pathSet.has(s) ? s + '#xy' : null;
};
let playing = false, fps = 24, tRecv = 0, playDir = 1;
// while playing, glide between the frames Fusion reports (corrected by every real frame)
function dispTime() {
  if (!playing) return M.time;
  return M.time + playDir * Math.min(1, ((performance.now() - tRecv) * fps) / 1000);
}
function playLoop() {
  if (!playing) { redraw(); return; }
  follow(); redraw();
  requestAnimationFrame(playLoop);
}
const INP = {};        // tool name -> { at, inputs: [{id, name, type, cr, cn, expr}] }  (state of every control)
const TYPEINP = {};    // RegID -> [{id, name, type}]  (control names per tool type, for search)
let searchQ = '';
let reveal = null;     // U: flat list of animated control rows only (null = off, [] = the shown tools, live, else these tools)
// the tools U lists, live: with "show only selected" the Fusion selection (nothing selected = nothing), otherwise every animated tool
const inReveal = (n) => reveal && (!UI.onlySel || M.sel.includes(n));
let shy = new Set();   // tools hidden from the panel (per comp, the comp itself is untouched)
const loadShy = () => { try { shy = new Set(JSON.parse(localStorage.getItem('kf.shy.' + M.comp)) || []); } catch (e) { shy = new Set(); } };
const saveShy = () => { try { localStorage.setItem('kf.shy.' + M.comp, JSON.stringify([...shy])); } catch (e) {} };
// hidden control rows (per comp), keyed by tool + control so they survive curve rebuilds
let hidCtl = new Set();
const ctlKey = (tool, r) => tool.name + '|' + (r.via ? r.label + '>' + r.sub : (r.oid || r.label));
// what follows the control's name when a modifier's control is shown: a path's Displacement goes without saying
const viaSub = (r) => { const s = r.via ? (r.path ? r.mid : r.sub) : ''; return s ? ' › ' + s : ''; };
const loadHid = () => { try { hidCtl = new Set(JSON.parse(localStorage.getItem('kf.hid.' + M.comp)) || []); } catch (e) { hidCtl = new Set(); } };
const saveHid = () => { try { localStorage.setItem('kf.hid.' + M.comp, JSON.stringify([...hidCtl])); } catch (e) {} };
const ctlHidden = (tool, r) => hidCtl.has(ctlKey(tool, r));
const isTL = () => !!UI.tlMode;
const V = { ppf: 4, f0: -10, y0: 0, LW: 240, RH: 28, ROW: 24 };
try { const lw = Number(localStorage.getItem('kf.lw')); if (lw >= 120) V.LW = lw; } catch (e) {}
const SB = 8;   // scrollbar thickness
function applyKeySize() { V.ROW = Math.max(C.rowMin || 24, Math.round(KEY_R() * 2 + 8)); }
const UI = load('ui', { onlySel: false, snap: true, dock: true, mode: 'time', keySize: 'M', follow: true, hoverFocus: false, miniCurves: true, markers: true });
delete UI.smoothPlay; delete UI.hiSel;   // removed setting: the playhead always moves smoothly
UI.stretch = false;   // Time stretch is a mode for the moment, off at every start
const DEFAULT_KEYS = {
  smooth: ['Shift+S'], flat: ['Shift+F'], linear: ['Shift+L'], hold: ['Shift+H'],
  del: ['Delete', 'Backspace'], all: ['Ctrl+A'], fit: ['F'], undo: ['Ctrl+Z'], redo: ['Ctrl+Y', 'Ctrl+Shift+Z'], deselect: ['Escape'],
  addKey: ['Shift+K'], copy: ['Ctrl+C'], paste: ['Ctrl+V'], ease: ['Ctrl+T'], reverse: ['V'], stretch: ['T'], mode: ['Shift+T'], snap: ['N'],
  play: ['Space'], playRev: [], prevFrame: ['ArrowLeft'], nextFrame: ['ArrowRight'], search: ['Ctrl+F'],
  shuttleRev: ['J'], stop: ['K'], shuttleFwd: ['L'], goStart: ['Home'], goEnd: ['End'],   // Resolve's transport keys
  prevKey: ['['], nextKey: [']'], nudgeL: ['Alt+ArrowLeft'], nudgeR: ['Alt+ArrowRight'], nudgeL10: ['Alt+Shift+ArrowLeft'], nudgeR10: ['Alt+Shift+ArrowRight'],
  viewSwitch: [], zoomSel: ['Z'], rename: ['F2'], reveal: ['U'], expand: ['E'], rowKeys: [], toFusion: [],
  trimStart: ['Shift+['], trimEnd: ['Shift+]'], keysAfter: ['Alt+Y'],   // Resolve's Trim Start / Trim End and Select Clips Forward On All Tracks
  rowUp: ['ArrowUp'], rowDown: ['ArrowDown'], rowUpExt: ['Shift+ArrowUp'], rowDownExt: ['Shift+ArrowDown'],
  rowTop: ['Ctrl+ArrowUp'], rowBottom: ['Ctrl+ArrowDown'], rowTopExt: ['Ctrl+Shift+ArrowUp'], rowBottomExt: ['Ctrl+Shift+ArrowDown'],
};
const ACTION_NAMES = {
  smooth: 'Smooth keys', flat: 'Flatten keys', linear: 'Linear keys', hold: 'Step in / out (cycle)',
  del: 'Delete keys', all: 'Select all keys', fit: 'Fit comp range', undo: 'Undo', redo: 'Redo', deselect: 'Deselect',
  addKey: 'Add key at playhead', copy: 'Copy keys', paste: 'Paste keys at playhead', ease: 'Ease sliders', reverse: 'Reverse selected keys', stretch: 'Time stretch', mode: 'Toggle Timeline Mode', viewSwitch: 'Switch to Spline and back', snap: 'Snapping',
  play: 'Play / stop', playRev: 'Play backwards / stop', prevFrame: 'Previous frame', nextFrame: 'Next frame', search: 'Search controls',
  shuttleRev: 'Play reverse', stop: 'Stop', shuttleFwd: 'Play forward', goStart: 'Go to start', goEnd: 'Go to end',
  prevKey: 'Jump to previous key', nextKey: 'Jump to next key', nudgeL: 'Nudge keys -1 frame', nudgeR: 'Nudge keys +1 frame',
  nudgeL10: 'Nudge keys -10 frames', nudgeR10: 'Nudge keys +10 frames', zoomSel: 'Zoom to selection', rename: 'Rename tool',
  reveal: 'Animated controls only', expand: 'Expand / collapse', rowKeys: 'Select keys of selected rows', toFusion: 'Select tool in Fusion',
  trimStart: 'Trim start to playhead', trimEnd: 'Trim end to playhead', keysAfter: 'Select keys after playhead',
  rowUp: 'Select row above', rowDown: 'Select row below', rowUpExt: 'Extend selection up', rowDownExt: 'Extend selection down',
  rowTop: 'Select first row', rowBottom: 'Select last row', rowTopExt: 'Extend selection to the top', rowBottomExt: 'Extend selection to the bottom',
};
delete UI.overAll;   // old setting, removed
// Key bindings live in their own file, shortcuts.json in the settings folder (%APPDATA%\vizion1y-keyframes), so
// they can be edited, backed up or swapped for someone else's (main.js reads, writes and watches it). Format:
// { "shortcuts": { "<action>": { "keys": ["Shift+K"], "name": "..." } } }; "name" is only for people, a plain list
// of keys works too, unknown actions are ignored and missing ones get their default keys.
// Before the file, bindings were kept in localStorage ('kf.keys'): read once from there when there is no file yet.
const BIND = {};
function keysFromFile(text) {
  try {
    const j = JSON.parse(text), sc = j && j.shortcuts; if (!sc || typeof sc !== 'object') return null;
    const o = {};
    for (const k in sc) { const v = sc[k], list = Array.isArray(v) ? v : v && Array.isArray(v.keys) ? v.keys : null; if (list) o[k] = list; }
    return o;
  } catch (e) { return null; }
}
function keysToFile() {
  const ids = Object.keys(ACTION_NAMES).filter((k) => BIND[k]);
  return '{\n  "app": "Keyframes+ shortcuts",\n  "shortcuts": {\n' +
    ids.map((k) => `    ${JSON.stringify(k)}: { "keys": ${JSON.stringify(BIND[k])}, "name": ${JSON.stringify(ACTION_NAMES[k])} }`).join(',\n') + '\n  }\n}\n';
}
// only known actions with a list of combinations count (an old or broken value must not stop the panel)
function setBindings(raw) {
  for (const k in BIND) delete BIND[k];
  if (raw && typeof raw === 'object') for (const k in raw) if (DEFAULT_KEYS[k] && Array.isArray(raw[k])) BIND[k] = raw[k].filter((c) => typeof c === 'string').map((c) => c.replace(/\+\{$/, '+[').replace(/\+\}$/, '+]'));   // before 1.1 a bracket with Shift was stored as { or }
}
// actions missing from the bindings get their default keys only where those are not used already
function completeBindings() {
  const used = new Set(); for (const k in BIND) for (const c of BIND[k] || []) used.add(c);
  for (const k in DEFAULT_KEYS) if (!BIND[k]) { BIND[k] = DEFAULT_KEYS[k].filter((c) => !used.has(c)); BIND[k].forEach((c) => used.add(c)); }
  // a combination belongs to one action only (first one wins)
  const seen = new Set();
  for (const k in BIND) BIND[k] = (BIND[k] || []).filter((c) => { if (seen.has(c)) return false; seen.add(c); return true; });
}
let keysFileBad = false;   // shortcuts.json could not be read: it is not overwritten until a binding is changed here
function saveKeys(force) {
  save('keys', BIND);
  if (!(window.kf && window.kf.keysWrite) || (keysFileBad && !force)) return;
  keysFileBad = false;
  window.kf.keysWrite(keysToFile());
  try { localStorage.setItem('kf.keysFile', '1'); } catch (e) {}
}
{
  let text = null; try { text = window.kf && window.kf.keysRead ? window.kf.keysRead() : null; } catch (e) {}
  let raw = null;
  if (text != null) { raw = keysFromFile(text); if (!raw) { keysFileBad = true; setTimeout(() => showWarn('shortcuts.json has an error: using the default shortcuts, the file is left as it is'), 0); } }
  else if (localStorage.getItem('kf.keysFile') !== '1') { try { raw = JSON.parse(localStorage.getItem('kf.keys')); } catch (e) {} }   // no file yet
  // (the file was there before and is gone now: the default shortcuts)
  setBindings(raw);
}
// version 2: J / K were previous / next key; they are Resolve's transport keys now, and the key jumps use Resolve's [ and ]
if (!(+localStorage.getItem('kf.keysv') >= 2)) {
  const was = (a, v) => Array.isArray(a) && a.length === 1 && a[0] === v;
  if (was(BIND.prevKey, 'J')) delete BIND.prevKey;
  if (was(BIND.nextKey, 'K')) delete BIND.nextKey;
  localStorage.setItem('kf.keysv', '2');
}
// version 3: Reverse, Time stretch, Mode and Snapping got default keys; stored empty lists take them where the key is free
if (!(+localStorage.getItem('kf.keysv') >= 3)) {
  for (const a of ['reverse', 'stretch', 'mode', 'snap']) if (Array.isArray(BIND[a]) && !BIND[a].length) delete BIND[a];
  localStorage.setItem('kf.keysv', '3');
}
// version 4: Ctrl/Shift+Space and Ctrl+Shift+Space open Fusion's Select Tool / Select Action, so no action keeps them
if (!(+localStorage.getItem('kf.keysv') >= 4)) {
  for (const k in BIND) BIND[k] = BIND[k].filter((c) => !/^(Ctrl\+|Shift\+|Ctrl\+Shift\+)Space$/.test(c));
  localStorage.setItem('kf.keysv', '4');
}
// version 5: Add key at playhead moved from I to Shift+K (like K for the transport); a binding still on I follows it
if (!(+localStorage.getItem('kf.keysv') >= 5)) {
  if (Array.isArray(BIND.addKey) && BIND.addKey.length === 1 && BIND.addKey[0] === 'I') delete BIND.addKey;
  localStorage.setItem('kf.keysv', '5');
}
completeBindings();
saveKeys();
// shortcuts.json changed outside the panel (edited, or swapped for another one): take it over live
if (window.kf && window.kf.onKeysChanged) window.kf.onKeysChanged((text) => {
  const raw = keysFromFile(text);
  if (!raw) { showWarn('shortcuts.json has an error: the shortcuts stay as they were'); return; }
  keysFileBad = false;
  setBindings(raw); completeBindings(); save('keys', BIND);
  if (typeof renderSettings === 'function' && setp.classList.contains('open')) renderSettings();
  if (typeof syncTips === 'function') syncTips();
  if (typeof syncMenu === 'function') syncMenu();
});
const KEY_R = () => ({ S: 5, M: 6.5, L: 8, XL: 10 }[UI.keySize] || 6.5);   // unknown size = M, the default
applyKeySize();
const expanded = load('expanded', {});
let sel = new Set();              // "spline|t"
let rows = [];
let W = 0, H = 0, dpr = 1;
let hoverRow = -1;
// where a paste goes: what was clicked last, since the copy. A control's spline, TO_ROWS = the selected rows,
// toolTarget() = one tool, null = back onto the copied curves
let focusS = null;
const TO_ROWS = '#rows', toolTarget = (name) => '#tool:' + name;
const targetOf = (row) => row.type === 'ctrl' && row.r.s ? row.r.s : toolTarget(row.tool.name);
let rowSel = new Set(), rowAnchor = null, rowCur = null;   // selected rows in the name column: 'tool:<name>' / 'ctrl:<spline>'
const rowKey = (row) => row.type === 'ctrl' ? 'ctrl:' + (row.r.s || ('in:' + row.r.own + ':' + row.r.oid)) : 'tool:' + row.tool.name;
// rows are rebuilt every few seconds: find a row captured earlier (e.g. by an open menu) in the current list
function rowIndexOf(row) { const i = rows.indexOf(row); if (i >= 0) return i; const k = rowKey(row); return rows.findIndex((r) => rowKey(r) === k); }
// The tools of the selected rows and keys are selected in Fusion as well, next to what is selected there, and leave its selection
// with their rows and keys (see pick_tick in kfworker.py). With "Show only selected" the list is Fusion's selection: left alone
let pickSent = null, pickComp = null, curveTools = null;      // curveTools: curve -> its tool, for M.tools as it is
function pickedTools() {
  if (!curveTools || curveTools.of !== M.tools) { curveTools = { of: M.tools, by: new Map() }; for (const t of M.tools) for (const r of t.rows || []) if (r.s) curveTools.by.set(r.s, t); }
  const out = new Set(), add = (s) => { const t = curveTools.by.get(s); if (t) out.add(t.name); };
  for (const k of rowSel) {
    if (k.startsWith('tool:')) out.add(k.slice(5)); else if (k.startsWith('ctrl:in:')) out.add(k.slice(8).split(':')[0]); else add(k.slice(5));
  }
  let last = null;
  for (const x of sel) { const s = x.slice(0, x.lastIndexOf('|')); if (s !== last) add(last = s); }
  return [...out];
}
// clicked: the row just clicked; if its tool was selected in Fusion before, it becomes the active one (the Inspector shows it).
// again: also when the panel's selection is the same as before, Fusion's may be another one by now
function pickTools(clicked, again) {
  if (!M.comp || (act && !act.nudge)) return;
  if (M.comp !== pickComp) { pickComp = M.comp; pickSent = null; }
  const tools = pickedTools(), now = tools.slice().sort().join();
  if (now === pickSent && !again) return;
  pickSent = now;
  ask('pick', { tools, tool: clicked ? clicked.tool.name : undefined, keep: UI.onlySel, comp: M.comp });
  wake();
}
// right-click > Select tool in Fusion
function syncFusionSelection() {
  const tools = []; for (const row of rows) if (rowSel.has(rowKey(row)) && !tools.includes(row.tool.name)) tools.push(row.tool.name);
  if (UI.onlySel) return;   // the list is built from Fusion's selection: don't change it
  if (tools.length) ask('selectmany', { tools });
}
let act = null;                   // current mouse action
// the Snapping key pressed during a drag flips snapping for that drag only (kept on act, so it ends with it)
const snapOn = () => UI.snap !== !!(act && act.snapFlip);
const lastLocal = {};             // spline -> time of last local write
const resyncNames = new Set();
let fitted = false, fitPpf = 0;   // fitPpf: the zoom the panel chose itself

function load(k, d) { try { const v = JSON.parse(localStorage.getItem('kf.' + k)); return Object.assign(d, v || {}); } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem('kf.' + k, JSON.stringify(v)); } catch (e) {} }
const id = (s, t) => s + '|' + t;
const splitId = (x) => { const i = x.lastIndexOf('|'); return [x.slice(0, i), Number(x.slice(i + 1))]; };
const ask = (cmd, extra) => window.kf.ask(cmd, extra);

// ---------------- geometry ----------------
const TX = () => V.LW;                               // track x start
const TW = () => Math.max(10, W - V.LW);
const xOf = (t) => TX() + (t - V.f0) * V.ppf;
const tOf = (x) => V.f0 + (x - TX()) / V.ppf;
const rowAtY = (y) => { if (y < V.RH) return -1; const i = Math.floor((y - V.RH + V.y0) / V.ROW); return i >= 0 && i < rows.length ? i : -1; };
const yOfRow = (i) => V.RH + i * V.ROW - V.y0;

function extraRow(tool, i, kind) {
  return { type: 'ctrl', tool, r: { s: null, label: i.name, oid: i.id, own: tool.name, kind, expr: i.expr || '', mod: i.cn || '', modType: i.cr || '' } };
}
// an expression on a control overrides its animation: Fusion keeps the curve but ignores it
function exprOverrides(tool, r) {
  if (!r || r.via) return false;
  const e = INP[tool.name]; if (!e) return false;
  const i = e.inputs.find((x) => x.id === r.oid);
  return !!(i && i.expr);
}
// control rows of a tool: animated ones plus (if known) expressions, modifiers and, on request, non-animated controls
function ctrlRowsFor(tool, q) {
  const anim = (tool.rows || []).filter((r) => !isPathXY(r.s));   // a path's Position keys show on its Displacement row
  const inp = INP[tool.name] && INP[tool.name].inputs;
  const match = (label) => !q || (label || '').toLowerCase().includes(q);
  const out = [], used = new Set();
  // the modifiers inside this control's modifier; one with animated controls already shows by those
  const inside = (i) => { for (const n of i.mods || []) {
    const name = i.name + ' › ' + n.name;
    if (match(name) && !anim.some((r) => r.via && r.label === i.name && r.sub.startsWith(n.name + ' › '))) out.push(extraRow(tool, { id: i.id + '>' + n.id, name, cr: n.cr, cn: n.cn }, 'mod'));
  } };
  const list = inp || (q && TYPEINP[tool.regid] ? TYPEINP[tool.regid].map((i) => ({ id: i.id, name: i.name, cr: '', cn: '', expr: '' })) : null);
  if (list) for (const i of list) {
    const a = anim.filter((r) => !used.has(r) && ((!r.via && r.oid === i.id) || (r.via && r.label === i.name)));
    if (a.length && i.expr) { a.forEach((r) => used.add(r)); if (match(i.name)) out.push(extraRow(tool, i, 'expr')); continue; }
    if (a.length) { for (const r of a) { used.add(r); if (match(r.label + viaSub(r))) out.push({ type: 'ctrl', tool, r }); } inside(i); continue; }
    const hit = match(i.name);
    if (i.expr) { if (hit) out.push(extraRow(tool, i, 'expr')); }
    else if (i.cr && i.cr !== 'BezierSpline') { if (hit) out.push(extraRow(tool, i, 'mod')); inside(i); }
    else if (hit && !i.cr && (UI.nonAnim || q)) out.push(extraRow(tool, i, 'static'));
  }
  for (const r of anim) if (!used.has(r) && match(r.label + viaSub(r))) out.push({ type: 'ctrl', tool, r });
  return UI.showShy ? out : out.filter((c2) => !ctlHidden(tool, c2.r));
}
// the expand arrow only where expanding shows something: shown animated controls, every tool while
// non-animated controls are listed, otherwise whatever the tool's read inputs give (expressions, modifiers)
function canOpen(tool, ctrls) {
  if (ctrls && ctrls.length) return true;
  if ((tool.rows || []).some((r) => UI.showShy || !ctlHidden(tool, r))) return true;
  if (UI.nonAnim) return true;
  return !!(INP[tool.name] && ctrlRowsFor(tool, '').length);
}
// selects the rows from one to another, in that direction (Stagger goes by the order). A tool comes before its own
// controls either way, so that it counts as a whole
function pickRange(from, to) {
  const d = to < from ? -1 : 1, a = Math.min(from, to);
  for (let j = from; j !== to + d; j += d) {
    if (!rows[j]) continue;
    if (d < 0 && rows[j].type === 'ctrl') {
      let t = j; while (t > a && rows[t].type === 'ctrl') t--;
      if (rows[t].type === 'tool' && rows[t].tool.name === rows[j].tool.name) rowSel.add(rowKey(rows[t]));
    }
    rowSel.add(rowKey(rows[j]));
  }
}
// keys of tools that are no longer listed (other selection, filter) stop being selected
// the selected rows that are listed right now (a search or filter only hides rows; their selection stays)
function shownSel() { const ks = new Set(rows.map(rowKey)); return [...rowSel].filter((k) => ks.has(k)); }
function pruneSel() {
  // drop only rows that no longer exist in the comp (deleted / renamed tools, curves that are gone)
  if (rowSel.size) {
    const tools = new Set(M.tools.map((t) => t.name).concat(M.tl.map((e) => e.name)));
    const curves = new Set(); for (const t of M.tools) for (const r of t.rows || []) if (r.s) curves.add(r.s);
    for (const k of [...rowSel]) {
      if (k.startsWith('tool:') ? !tools.has(k.slice(5)) : k.startsWith('ctrl:in:') ? !tools.has(k.slice(8).split(':')[0]) : !curves.has(k.slice(5))) rowSel.delete(k);
    }
    if (rowAnchor != null && rowAnchor >= rows.length) rowAnchor = null;
  }
  if (!sel.size) return;
  const shown = new Set();
  for (const r of rows) { if (r.type === 'ctrl' && r.r.s) shown.add(r.r.s); else if (r.type === 'tool') for (const c of r.tool.rows || []) if (c.s) shown.add(c.s); }
  let n = sel.size;
  for (const x of [...sel]) if (!shown.has(splitId(x)[0])) sel.delete(x);
  if (sel.size !== n && typeof updateBottom === 'function') updateBottom();
}
function buildRows() {
  // row indices change with every rebuild: keep the Shift+click anchor and the cursor row on the same rows
  const ak = rowAnchor != null && rows[rowAnchor] ? rowKey(rows[rowAnchor]) : null, ck = rowCur != null && rows[rowCur] ? rowKey(rows[rowCur]) : null;
  try { buildRowsInner(); } finally {
    if (ak) { const i = rows.findIndex((r) => rowKey(r) === ak); rowAnchor = i >= 0 ? i : null; }
    if (ck) { const i = rows.findIndex((r) => rowKey(r) === ck); rowCur = i >= 0 ? i : null; }
  }
}
// the tools directly inside each group or macro of the list: name -> tools
function kidsIn(list) {
  const out = new Map(), names = new Set(list.map((t) => t.name));
  for (const t of list) if (t.par && t.par !== t.name && names.has(t.par)) { if (!out.has(t.par)) out.set(t.par, []); out.get(t.par).push(t); }
  return out;
}
const hasSel = (tool, kids) => M.sel.includes(tool.name) || (kids.get(tool.name) || []).some((t) => hasSel(t, kids));
// these tools plus everything inside the groups among them
function withKids(names) {
  const kids = kidsIn(M.tools), out = new Set();
  const add = (n) => { if (out.has(n)) return; out.add(n); for (const t of kids.get(n) || []) add(t.name); };
  names.forEach(add);
  return [...out];
}
const indentOf = (row) => (row.depth || 0) * 14;
function buildRowsInner() {
  rows = [];
  const q = searchQ.trim().toLowerCase();
  const byName = {}; for (const t of M.tools) byName[t.name] = t;
  const tlBy = {}; for (const e of M.tl) tlBy[e.name] = e;
  // timeline mode and search list every tool of the comp, keyframes mode the animated (and selected) ones
  let list = (q || isTL()) && M.tl.length ? M.tl.map((e) => byName[e.name] || { name: e.name, regid: e.regid, rows: [] }) : M.tools;
  if (reveal && !q) {
    for (const tool of M.tools) {
      if (!inReveal(tool.name)) continue;
      if (shy.has(tool.name) && !UI.showShy) continue;
      for (const r of tool.rows || []) if (r.s && !isPathXY(r.s) && !exprOverrides(tool, r) && (UI.showShy || !ctlHidden(tool, r))) rows.push({ type: 'ctrl', tool, r, flat: true });
      // controls driven by an expression count as animated too
      for (const i of (INP[tool.name] && INP[tool.name].inputs) || []) if (i.expr) {
        const er = extraRow(tool, i, 'expr'); er.flat = true;
        if (UI.showShy || !ctlHidden(tool, er.r)) rows.push(er);
      }
    }
    const maxY0 = Math.max(0, rows.length * V.ROW - (H - V.RH - SB - 6));
    V.y0 = Math.min(Math.max(0, V.y0), maxY0);
    pruneSel();
    updateFilterNote();
    return;
  }
  const kids = kidsIn(list);
  // a group or macro opens to the tools inside it, like in Fusion's own view (a search lists its hits without them)
  const add = (tool, depth, inSel) => {
    if (shy.has(tool.name) && !UI.showShy) return;
    const own = kids.get(tool.name) || [];
    inSel = inSel || !UI.onlySel || M.sel.includes(tool.name);
    const tl = isTL() ? tlBy[tool.name] : undefined;
    // "only selected tools": a group around a selected tool shows above it, without its other tools
    if (!inSel) {
      if (!own.some((t) => hasSel(t, kids))) return;
      rows.push({ type: 'tool', tool, tl, depth, open: false, canOpen: false });
      for (const t of own) add(t, depth + 1, false);
      return;
    }
    const ctrls = expanded[tool.name] ? ctrlRowsFor(tool, '') : [];
    const some = own.some((t) => UI.showShy || !shy.has(t.name));
    rows.push({ type: 'tool', tool, tl, depth, open: ctrls.length > 0, canOpen: some || canOpen(tool, ctrls) });   // open: its control rows follow (no arrows on the tool row then)
    for (const c2 of ctrls) { c2.depth = depth; rows.push(c2); }
    if (expanded[tool.name]) for (const t of own) add(t, depth + 1, true);
  };
  if (!q) { const inside = new Set([...kids.values()].flat()); for (const tool of list) if (!inside.has(tool)) add(tool, 0, false); }
  else for (const tool of list) {
    if (UI.onlySel && !M.sel.includes(tool.name)) continue;
    if (shy.has(tool.name) && !UI.showShy) continue;
    const tl = isTL() ? tlBy[tool.name] : undefined;
    const nameHit = tool.name.toLowerCase().includes(q);
    const ctrls = ctrlRowsFor(tool, nameHit ? '' : q);
    if (!nameHit && !ctrls.length) continue;
    rows.push({ type: 'tool', tool, tl, open: ctrls.length > 0, canOpen: canOpen(tool, ctrls) });
    for (const c2 of ctrls) rows.push(c2);
  }
  pruneSel();
  const maxY = Math.max(0, rows.length * V.ROW - (H - V.RH - SB - 6));
  V.y0 = Math.min(Math.max(0, V.y0), maxY);
  updateFilterNote();
}

// a quiet note in the header once two or more filters hide rows; click it to show everything again
let relShy = [], relHid = [];   // the shy tools / hidden controls that the note currently counts
function activeFilters() {
  const f = []; relShy = []; relHid = [];
  if (searchQ.trim()) f.push('search');
  if (reveal) f.push('animated only');
  // shy tools / hidden controls only count where they would otherwise be shown right now
  // (current list, e.g. only the selected tools; hidden controls only under an open tool or in the U list)
  if (!UI.showShy && (shy.size || hidCtl.size)) {
    const q = searchQ.trim();
    let cand;
    if (reveal && !q) cand = M.tools.map((t) => t.name).filter(inReveal);
    else {
      cand = ((q || isTL()) && M.tl.length ? M.tl.map((e) => e.name) : M.tools.map((t) => t.name));
      if (UI.onlySel) cand = cand.filter((n) => M.sel.includes(n));
    }
    const cs = new Set(cand);
    relShy = [...shy].filter((n) => cs.has(n));
    relHid = [...hidCtl].filter((k) => { const n = k.split('|')[0]; return cs.has(n) && !shy.has(n) && (reveal || q || expanded[n]); });
    if (relShy.length + relHid.length) f.push((relShy.length + relHid.length) + ' hidden');
  }
  return f;
}
function updateFilterNote() {
  const el = document.getElementById('filters'); if (!el) return;
  const f = activeFilters();
  el.hidden = f.length < 2;
  if (f.length >= 2) { el.textContent = f.join(' · '); el.title = ''; }
}
// double-click: turn the filters off (U off, search cleared, shy tools and hidden controls back to normal)
document.getElementById('filters').addEventListener('dblclick', () => {
  activeFilters();
  reveal = null;
  if (relShy.length) { relShy.forEach((n) => shy.delete(n)); saveShy(); }
  if (relHid.length) { relHid.forEach((k) => hidCtl.delete(k)); saveHid(); }
  if (searchQ) { searchEl.value = ''; searchQ = ''; foldSearch(); }
  buildRows(); redraw();
});

// a path's Displacement row also carries the Position keys: each one is the same key as on the Position row
// (Fusion keeps one curve key per path point), so they select, move and delete together. Free Displacement keys stay its own.
const isPathDisp = (row) => row.type === 'ctrl' && !!row.r.path && !!row.r.s && !isPathXY(row.r.s);
function splinesOfRow(row) {
  if (row.type === 'ctrl') return row.r.s ? (isPathDisp(row) ? [row.r.s, row.r.s + '#xy'] : [row.r.s]) : [];
  return row.tool.rows.filter((r) => !exprOverrides(row.tool, r)).map((r) => r.s);
}
// all keys of a path curve (both rows) in time order: the neighbours a key's type and easing are judged against
function curveKeysOf(s) {
  const tw = pathTwin(s);
  return tw ? (M.keys[s] || []).concat(M.keys[tw] || []).sort((a, b) => a.t - b.t) : (M.keys[s] || []);
}
// the key of a control row at the playhead: { s, k } (on a Displacement row also a linked Position key)
function rowKeyAt(row) {
  for (const s of splinesOfRow(row)) { const k = (M.keys[s] || []).find((kk) => Math.abs(kk.t - M.time) < 1e-6); if (k) return { s, k }; }
  return null;
}

function keyTimesOfRow(row) {
  if (row.type === 'ctrl' && !isPathDisp(row)) return (M.keys[row.r.s] || []).map((k) => k.t);
  const set = new Set();
  for (const s of splinesOfRow(row)) for (const k of M.keys[s] || []) set.add(k.t);
  return [...set].sort((a, b) => a - b);
}

function idsAt(row, t) {
  const out = [];
  for (const s of splinesOfRow(row)) for (const k of M.keys[s] || []) if (Math.abs(k.t - t) < 1e-6) out.push(id(s, k.t));
  return out;
}

function visibleTools() {
  const out = new Set();
  const i0 = Math.max(0, Math.floor(V.y0 / V.ROW)), i1 = Math.min(rows.length, i0 + Math.ceil(H / V.ROW) + 1);
  for (let i = i0; i < i1; i++) out.add(rows[i].tool.name);
  return [...out];
}

function visibleSplines() {
  const out = new Set();
  const i0 = Math.max(0, Math.floor(V.y0 / V.ROW)), i1 = Math.min(rows.length, i0 + Math.ceil(H / V.ROW) + 1);
  for (let i = i0; i < i1; i++) for (const s of splinesOfRow(rows[i])) out.add(s);
  return [...out];
}
