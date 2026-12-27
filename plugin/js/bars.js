// Keyframes panel (by vizion1y) - Bottom bar fields, key edit box, mode switch, zoom slider, header and options menu
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- number boxes: drag left / right to change the value ----------------
// Like Resolve's own number fields: press and drag sideways to change the value live (one undo step on release),
// Escape while dragging puts it back. A click without a drag types into the box as before; once something is
// typed the box is a plain text field (text cursor, mouse selects text) until it is left.
// Speed: Shift = 10x faster, Ctrl = 10x finer. Distances are screen pixels, so the feel is the same at any scaling.
const numMul = (e) => (e.shiftKey ? 10 : e.ctrlKey ? 0.1 : 1);
const numMeasure = document.createElement('canvas').getContext('2d');
// caret position under the mouse, for a click into a box that already has the focus
function caretAt(inp, clientX) {
  const cs = getComputedStyle(inp), r = inp.getBoundingClientRect(), left = leftOf(inp), v = inp.value;
  numMeasure.font = cs.font;
  const w = (n) => numMeasure.measureText(v.slice(0, n)).width;
  const padL = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), padR = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
  const x0 = /right|end/.test(cs.textAlign) ? left + padL + Math.max(0, r.width - padL - padR - w(v.length)) : left + padL - inp.scrollLeft;
  let best = 0, bd = Infinity;
  for (let i = 0; i <= v.length; i++) { const d = Math.abs(x0 + w(i) - clientX); if (d < bd) { bd = d; best = i; } }
  return best;
}
// a "nice" step (1, 2 or 5 times a power of ten) near x
function numNice(x) {
  if (!(x > 0) || !isFinite(x)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
// spec: begin() -> state or null, rate(e, st) -> units per pixel, apply(st, total), end(st) (async), cancel(st),
// prepare() (optional, on mouse down)
let numPend = null;
function numDrag(inp, spec) {
  inp.classList.add('num');
  inp.addEventListener('input', () => inp.classList.add('typing'));
  inp.addEventListener('blur', () => inp.classList.remove('typing'));
  inp.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || inp.disabled || inp.classList.contains('typing') || act || easeAct) return;
    e.preventDefault();   // no focus and no text selection yet: a drag or a click decides
    numPend = { inp, spec, x0: e.clientX, last: e.clientX, focused: inp.ownerDocument.activeElement === inp, drag: false };
    if (spec.prepare) spec.prepare();
  });
}
window.addEventListener('mousemove', (e) => {
  const p = numPend; if (!p) return;
  if (!e.buttons) { numPend = null; return; }
  if (!p.drag) {
    if (Math.abs(e.clientX - p.x0) < 3) return;
    const st = p.spec.begin(); if (!st) { numPend = null; return; }
    p.drag = true;
    act = { type: 'num', inp: p.inp, spec: p.spec, st, acc: 0, moved: false };
    document.body.classList.add('numdrag');
  }
  if (!act || act.type !== 'num') { numPend = null; return; }   // cancelled meanwhile (Escape, focus lost)
  act.acc += (e.clientX - p.last) * act.spec.rate(e, act.st); p.last = e.clientX;
  act.moved = true;
  act.spec.apply(act.st, act.acc);
});
window.addEventListener('mouseup', (e) => {
  const p = numPend; numPend = null;
  if (!p || p.drag || e.button !== 0) return;
  // a click: into the box to type (all selected), or, if it is already being edited, place the caret
  if (!p.focused) { p.inp.focus(); p.inp.select(); } else { const c = caretAt(p.inp, e.clientX); p.inp.setSelectionRange(c, c); }
});
// while dragging, keys don't reach the box or the shortcuts; Escape puts the value back
window.addEventListener('keydown', (e) => {
  if (!act || act.type !== 'num') return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') cancelAct();
}, true);
function numEnd(a) { document.body.classList.remove('numdrag'); numPend = null; return a.moved ? a.spec.end(a.st) : null; }
function numCancel(a) { document.body.classList.remove('numdrag'); numPend = null; if (a.moved) a.spec.cancel(a.st); }
// the selected keys as they were when a drag began, and how to put them back
function keyDragStart() {
  const f = firstSelected(), bys = selectedBySpline(); if (!f || !bys.size) return null;
  const names = [...bys.keys()];
  if (!flagsReady(names)) { flashStatus('Reading key types…', 1500); return null; }
  return { f, bys, names, orig: snapshot(names) };
}
function keyDragRestore(st) {
  for (const s2 of st.names) { M.keys[s2] = st.orig[s2].map((k) => Object.assign({}, k, { f: (k.f || []).slice() })); flagsFromKeys(s2); queueWrite(s2); }
  sel = new Set(); for (const [s2, ts] of st.selBys || st.bys) for (const t of ts) sel.add(id(s2, t));
  redraw();
}
// frame: 4 px per frame; show(st) puts the new frame / offset into the box, done() refreshes it afterwards
function frameDragSpec(show, done) {
  return {
    rate: (e) => 0.25 * numMul(e),
    begin: () => { const st = keyDragStart(); if (st) { st.t0 = st.f.k.t; st.dt = 0; } return st; },
    apply: (st, total) => {
      const dt = Math.round(total); if (dt === st.dt) return;
      st.dt = dt;
      for (const s2 of moveFrom(st.orig, st.bys, dt)) queueWrite(s2);
      show(st); redraw();
    },
    end: async (st) => { for (const s2 of st.names) flagsFromKeys(s2); await commit('Move keyframes', st.orig, st.names, null, true); if (done) done(); },
    cancel: (st) => { st.dt = 0; keyDragRestore(st); show(st); if (done) done(); },
  };
}
// Each control drags at a speed that fits it: 500 px for the range of its own slider in Fusion's Inspector
// (Size 0-5: 0.01 per px, Angle 0-360: 0.5, Center / Blend 0-1: 0.002, Width 1-4096: 10), rounded to 1, 2 or 5.
// The ranges come from Fusion (worker "scales") as soon as keys are selected, once per curve and comp.
const SCALES = {};
function curveInput(s2) { for (const t of M.tools) for (const r of t.rows || []) if (r.s === s2) return r; return null; }
const scaleKey = (s2) => M.comp + '|' + s2;
function prefetchScales(names) {
  const items = [];
  for (const s2 of names) {
    if (scaleKey(s2) in SCALES) continue;
    const r = curveInput(s2); if (!r || !r.own || !r.oid) continue;   // not in the tool list yet: later
    SCALES[scaleKey(s2)] = null; items.push([s2, r]);
  }
  if (!items.length) return;
  ask('scales', { items: items.map(([, r]) => ({ own: r.own, oid: r.oid })) }).then((res) => {
    items.forEach(([s2], i) => {
      const a = res && res.ok && res.scales ? res.scales[i] : null;
      if (a && isFinite(a[0]) && isFinite(a[1]) && a[1] > a[0]) SCALES[scaleKey(s2)] = a;
      else if (!(res && res.ok)) delete SCALES[scaleKey(s2)];   // the call failed: try again next time (no range: keep null)
    });
  });
}
// step per pixel for one curve: from the control's slider range, else (not read yet, or no range) from the curve:
// angles 0.5 degrees, others about 200 px for the curve's value range (a flat curve uses its value, 0 uses 1)
function curveStep(s2, orig, ts) {
  const r = curveInput(s2), a = SCALES[scaleKey(s2)];
  if (a) return numNice((a[1] - a[0]) / 500);
  if (r && /angle|rotat/i.test([r.oid, r.label, r.sub].join(' '))) return 0.5;
  const vs = orig.map((k) => k.v), sp = Math.max(...vs) - Math.min(...vs);
  const mag = Math.max(...[...ts].map((t) => Math.abs((orig.find((k) => k.t === t) || { v: 0 }).v)));
  return numNice((sp > 1e-9 ? sp : mag > 1e-9 ? mag : 1) / 200);
}
// value: each selected curve moves by its own step per pixel (curveStep)
function valueDragSpec(show, done) {
  return {
    rate: (e) => numMul(e),   // in pixels: each curve turns them into its own value change
    prepare: () => prefetchScales(selectedBySpline().keys()),   // in case the selection changed unnoticed
    begin: () => {
      const st = keyDragStart(); if (!st) return null;
      // path position keys take their values from the path: only the other keys change
      st.names = st.names.filter((s2) => !isPathXY(s2)); if (!st.names.length) return null;
      st.selBys = new Map(st.bys);
      for (const s2 of [...st.bys.keys()]) if (isPathXY(s2)) { st.bys.delete(s2); delete st.orig[s2]; }
      if (isPathXY(st.f.s)) { const s2 = st.names[0], t = Math.min(...st.bys.get(s2)); st.f = { s: s2, k: st.orig[s2].find((k) => k.t === t) }; }
      // every curve moves at its own speed, so Size and Angle selected together both move sensibly
      st.steps = {};
      for (const s2 of st.names) st.steps[s2] = curveStep(s2, st.orig[s2], st.bys.get(s2));
      st.step = st.steps[st.f.s];   // the box shows the first selected key's curve
      st.v0 = st.f.k.v; st.same = sameValue() && new Set(Object.values(st.steps)).size === 1;
      st.px = null; st.dv = 0;
      return st;
    },
    apply: (st, total) => {
      const px = Math.round(total * 10) / 10;   // a tenth of a pixel: fine enough for Ctrl
      if (px === st.px) return;
      st.px = px;
      const dvOf = (s2) => +(px * st.steps[s2]).toPrecision(12);
      st.dv = dvOf(st.f.s);
      for (const s2 of st.names) {
        const ts = st.bys.get(s2), dv = dvOf(s2);
        M.keys[s2] = st.orig[s2].map((k) => Object.assign({}, k, { f: (k.f || []).slice(), v: ts.has(k.t) ? +(k.v + dv).toPrecision(12) : k.v }));
        queueWrite(s2);
      }
      show(st); redraw();
    },
    end: async (st) => { await commit('Set key value', st.orig, st.names, null, true); if (done) done(); },
    cancel: (st) => { st.dv = 0; keyDragRestore(st); show(st); if (done) done(); },
  };
}
// the value box text during a drag: the new value, or the change (+0.25) when the keys had different values
const valueText = (st, abs) => (abs && st.same ? fmt(st.v0 + st.dv) : abs ? (st.dv > 0 ? '+' : '') + fmt(st.dv) : fmt(st.dv));
const draggingIn = (el) => !!(act && act.type === 'num' && act.inp === el);

// ---------------- bottom bar: Time and Value fields (like the Spline view) ----------------
const fT = $('fieldT'), fV = $('fieldV'), mT = $('modeT'), mV = $('modeV');
mT.value = UI.modeT || 'time'; mV.value = UI.modeV || 'value';
mT.onchange = () => { UI.modeT = mT.value; save('ui', UI); updateBottom(true); };
mV.onchange = () => { UI.modeV = mV.value; save('ui', UI); updateBottom(true); };
let shownT = '', shownV = '';
function firstSelected() {
  let best = null;
  for (const x of sel) { const [s2, t] = splitId(x); const k = (M.keys[s2] || []).find((kk) => kk.t === t); if (k && (!best || t < best.k.t)) best = { s: s2, k }; }
  return best;
}
// the selected keys whose value can change (not path position keys)
function valueSel() { for (const x of sel) if (!isPathXY(splitId(x)[0])) return true; return false; }
// all selected keys have the same value (otherwise the Value fields stay blank, so Enter can't flatten them by accident)
function sameValue() {
  let v = null;
  for (const x of sel) { const [s2, t] = splitId(x); if (isPathXY(s2) && valueSel()) continue; const k = (M.keys[s2] || []).find((kk) => kk.t === t); if (!k) continue; if (v === null) v = k.v; else if (Math.abs(k.v - v) > 1e-9) return false; }
  return true;
}
function fmt(v) { return Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(+v.toFixed(4)); }
let scaleSel = null, scaleN = 0;
function updateBottom(force) {
  // drag ranges of the selected curves, read once per curve (checked when the selection changes, not on every redraw)
  if (sel.size && (sel !== scaleSel || sel.size !== scaleN)) { scaleSel = sel; scaleN = sel.size; prefetchScales(selectedBySpline().keys()); }
  if (typeof updateEase === 'function') updateEase();
  if (typeof syncBottomIcons === 'function') syncBottomIcons();
  const f = firstSelected();
  fT.disabled = !f; fV.disabled = !f || !valueSel();
  if ((document.activeElement !== fT || force) && !draggingIn(fT)) {
    const v = !f ? '' : (mT.value === 'time' ? fmt(f.k.t) : '0');
    if (v !== shownT || force) { fT.value = v; shownT = v; }
  }
  if ((document.activeElement !== fV || force) && !draggingIn(fV)) {
    const v = !f ? '' : (mV.value === 'value' ? (sameValue() ? fmt(f.k.v) : '') : '0');
    if (v !== shownV || force) { fV.value = v; shownV = v; }
  }
}
// apply a frame and/or a value to the selected keys in one undo step
function applyFrameValue(frame, frameMode, value, valueMode) {
  const f = firstSelected(); if (!f) return;
  const bys = selectedBySpline(), names = [...bys.keys()];
  const dt = frame == null ? 0 : (frameMode === 'time' ? frame - f.k.t : frame);
  edit(dt && value != null ? 'Set key frame and value' : dt ? 'Move keyframes' : 'Set key value', () => {
    let touched = names;
    if (dt) touched = moveFrom(snapshot(names), bys, dt);
    if (value != null) {
      const now = selectedBySpline();
      for (const [s2, ts] of now) if (!isPathXY(s2)) for (const k of M.keys[s2] || []) if (ts.has(k.t)) k.v = valueMode === 'value' ? value : k.v + value;
    }
    return touched;
  }, names);
}
for (const [fld, which] of [[fT, 't'], [fV, 'v']]) {
  fld.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { fld.blur(); updateBottom(true); return; }
    if (e.key !== 'Enter') return;
    const n = parseFloat(fld.value); fld.blur();
    if (!isFinite(n)) { updateBottom(true); return; }
    if (which === 't') applyFrameValue(n, mT.value, null, null); else applyFrameValue(null, null, n, mV.value);
    setTimeout(() => updateBottom(true), 50);
  });
}
numDrag(fT, frameDragSpec((st) => { fT.value = shownT = mT.value === 'time' ? fmt(st.t0 + st.dt) : String(st.dt); }, () => updateBottom(true)));
numDrag(fV, valueDragSpec((st) => { fV.value = shownV = valueText(st, mV.value === 'value'); }, () => updateBottom(true)));

// ---------------- double-click a key: frame and value box ----------------
const kedit = $('kedit');
function openKeyEdit(cx, cy) {
  const f = firstSelected(); if (!f) return;
  const multi = sel.size > 1;
  kedit.innerHTML = `<div class="kerow"><span>Frame</span><input type="text" id="keF" value="${fmt(f.k.t)}"></div>` +
    `<div class="kerow"><span>Value</span><input type="text" id="keV" value="${sameValue() ? fmt(f.k.v) : ''}"></div>` +
    (multi ? `<div class="kenote">${sel.size} keys: frame moves all, value sets all</div>` : '');
  kedit.hidden = false;
  const r = kedit.getBoundingClientRect();
  kedit.style.left = Math.max(2, Math.min(cx - OX + 8, SW() - r.width - 4)) + 'px';
  kedit.style.top = Math.max(2, Math.min(cy - OY + 8, SH() - r.height - 4)) + 'px';
  const keF = $('keF'), keV = $('keV');
  if (!valueSel()) keV.disabled = true;   // path position keys: the value comes from the path
  // after a drag the boxes show the keys as they are now (Value blank again when the keys differ)
  const refresh = () => { const c = firstSelected(); if (!c) return; keF.value = fmt(c.k.t); keV.value = sameValue() ? fmt(c.k.v) : ''; };
  numDrag(keF, frameDragSpec((st) => { keF.value = fmt(st.t0 + st.dt); }, refresh));
  numDrag(keV, valueDragSpec((st) => { keV.value = valueText(st, true); }, refresh));
  keF.focus(); keF.select();
  const close = () => { kedit.hidden = true; };
  const apply = () => {
    const fr = parseFloat(keF.value), va = parseFloat(keV.value);
    close();
    const c = firstSelected(); if (!c) return;   // the keys as they are now (a drag in the box may have changed them)
    const frChanged = isFinite(fr) && Math.abs(fr - c.k.t) > 1e-9, vaChanged = isFinite(va) && Math.abs(va - c.k.v) > 1e-12;
    if (frChanged || vaChanged) applyFrameValue(frChanged ? fr : null, 'time', vaChanged ? va : null, 'value');
  };
  for (const el of [keF, keV]) el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') apply();
    else if (e.key === 'Escape') close();
    else if (e.key === 'Tab') { e.preventDefault(); (el === keF ? keV : keF).focus(); (el === keF ? keV : keF).select(); }
  });
  setTimeout(() => document.addEventListener('mousedown', function h(ev) { if (!kedit.contains(ev.target)) { close(); document.removeEventListener('mousedown', h); } }), 0);
}

// ---------------- keyframes / timeline mode ----------------
function setMode() { tlNow = true; buildRows(); syncModeIcon(); redraw(); }
function toggleMode() { UI.tlMode = !UI.tlMode; save('ui', UI); setMode(); }
function syncModeIcon() { $('modeBtn').classList.toggle('on', isTL()); }
$('modeBtn').onclick = () => toggleMode();
// the switch to Fusion's Spline view and back (viewswitch.js). No icon while undocked, while both views are open, and where
// this version of Resolve can't do it
let canSwitch = false;
function switchView() {
  if (!$('viewSwitch').offsetParent) return;
  // the splines to look at: those of the selected keys and of the selected rows
  const names = new Set([...selectedBySpline().keys()]);
  for (const r of rows) if (rowSel.has(rowKey(r))) for (const s of splinesOfRow(r)) names.add(s);
  window.kf.switchView([...new Set([...names].map((s) => (isPathXY(s) ? pathTwin(s) : s)))].filter(Boolean));
}
function syncSwitch(s) {
  canSwitch = !!(s && s.on);
  document.body.classList.toggle('canSwitch', canSwitch && !s.both);
}
$('viewSwitch').onclick = switchView;
window.kf.switchState().then(syncSwitch); window.kf.onSwitchState(syncSwitch);
syncModeIcon();

// ---------------- header zoom slider ----------------
const zs = $('zoom');
const PPF_MIN = 0.02, PPF_MAX = 120;
const ppfToSlider = (p) => (Math.log(p / PPF_MIN) / Math.log(PPF_MAX / PPF_MIN)) * 1000;
const sliderToPpf = (v) => PPF_MIN * Math.pow(PPF_MAX / PPF_MIN, v / 1000);
zs.addEventListener('input', () => {
  const c = tOf(TX() + TW() / 2);
  V.ppf = sliderToPpf(Number(zs.value));
  V.f0 = c - TW() / 2 / V.ppf;
  redraw();
});
function syncZoom() { if (document.activeElement !== zs) zs.value = ppfToSlider(V.ppf); }

// ---------------- header / menu ----------------
const menu = $('menu');
function closeMenu() { menu.classList.remove('open'); }
function syncMenu() {
  for (const el of menu.querySelectorAll('.mi[data-opt]')) el.classList.toggle('on', !!UI[el.dataset.opt]);
  const rv = menu.querySelector('.mi[data-act="reveal"]'); if (rv) rv.classList.toggle('on', !!reveal);
  // the count is the only sign that something is hidden (tools and controls of this comp that still exist)
  const names = new Set(M.tools.map((t) => t.name));
  const n = [...shy].filter((x) => names.has(x)).length + [...hidCtl].filter((k) => names.has(k.split('|')[0])).length;
  const sh = menu.querySelector('.mi[data-opt="showShy"]'); if (sh) sh.textContent = n ? `Show hidden (${n})` : 'Show hidden';
  for (const el of menu.querySelectorAll('.mi[data-key]')) { const k = keyLabel(el.dataset.key); el.innerHTML = el.dataset.label + (k ? `<span class="sc">${k}</span>` : ''); }
}
$('more').onclick = (e) => { e.stopPropagation(); syncMenu(); menu.classList.toggle('open'); };
$('fit').onclick = () => fit();
menu.addEventListener('click', (e) => {
  const el = e.target.closest('.mi'); if (!el || el.classList.contains('dis')) return;
  if (el.dataset.act === 'close') { window.kf.close(); return; }
  if (el.dataset.act === 'reveal') { ACTIONS.reveal(); syncMenu(); return; }
  const o = el.dataset.opt;
  UI[o] = !UI[o]; save('ui', UI); syncMenu();
  if (o === 'dock') applyDock();
  buildRows(); redraw();
});
document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target) && e.target.id !== 'more') closeMenu(); });

const UNDOCK_SVG = $('dockBtn').innerHTML;
const DOCK_SVG = '<svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="#7a7a7a" stroke-width="1"><path d="M4 0.5V4H0.5M4 4L0.5 0.5M9 0.5V4h3.5M9 4l3.5-3.5M9 12.5V9h3.5M9 9l3.5 3.5M4 12.5V9H0.5M4 9l-3.5 3.5"/></svg>';
function syncDockBtn() { const b = $('dockBtn'); b.innerHTML = UI.dock ? UNDOCK_SVG : DOCK_SVG; b.title = UI.dock ? 'Undock' : 'Dock'; }
const showFocus = (on) => {
  document.body.classList.toggle('focused', on);
  if (on && window.kf.focusBar) window.kf.focusBar().then((bar) => document.body.classList.toggle('focusbar', !!bar), () => {});   // Resolve's own focus sign, if it is on
};
window.addEventListener('focus', () => showFocus(true));
window.addEventListener('blur', () => showFocus(false));
if (document.hasFocus()) showFocus(true);
let hinting = false;   // docked but not connected: floating with the reason in the middle (see main.js)
function applyDock(openView) { window.kf.setDock(UI.dock, openView !== false); document.body.classList.toggle('undocked', !UI.dock || hinting); syncDockBtn(); }
$('dockBtn').onclick = () => { UI.dock = !UI.dock; save('ui', UI); syncMenu(); applyDock(); };
// X on the floating window: close it; it comes back docked the next time Fusion's Keyframes view is opened
$('floatX').onclick = () => { if (hinting) { window.kf.hintClose(); return; } UI.dock = true; save('ui', UI); syncMenu(); applyDock(false); };
window.kf.onHint((on) => { hinting = on; document.body.classList.toggle('hint', on); document.body.classList.toggle('undocked', !UI.dock || on); });
// the main process docks us again when Fusion's Keyframes view is opened while floating
window.kf.onDocked(() => { fitted = false; UI.dock = true; save('ui', UI); syncMenu(); document.body.classList.remove('undocked'); syncDockBtn(); });
// resizing the floating window (a transparent frameless window has no native resize border); the main process
// follows the cursor in screen units, so Windows' display scaling does not matter
for (const g of document.querySelectorAll('#grips i')) {
  g.addEventListener('mousedown', (e) => {
    e.preventDefault();
    window.kf.resize(g.dataset.g);
    const up = () => { window.removeEventListener('mouseup', up, true); window.kf.resize(null); };
    window.addEventListener('mouseup', up, true);
  });
}
// docked the window covers the display and the main process places the panel (body) where Fusion's view is.
// Popups are positioned in the panel's coordinates: event / getBoundingClientRect positions minus OX, OY.
let OX = 0, OY = 0;
const PW = () => document.body.clientWidth, PH = () => document.body.clientHeight;
// room for popups and menus, in panel coordinates (left, top, right, bottom): docked they may reach past the panel over
// Resolve (the window, or the one for popups, covers the display), floating they stay in the window
const SW = () => (POP.win ? POP.win.innerWidth - POP.x : window.innerWidth - OX), SH = () => (POP.win ? POP.win.innerHeight - POP.y : window.innerHeight - OY);
const SL = () => -(POP.win ? POP.x : OX), ST = () => -(POP.win ? POP.y : OY);
// tell the main process where clicks belong to us besides the panel: open menus / popups, and a drag that
// started in the panel (with a window for popups: in one of them)
let lastCap = '[[],false]', capAt = 0, touched = 0;   // popups open and close through a click or a key
for (const ev of ['mousedown', 'mouseup', 'keydown', 'contextmenu']) window.addEventListener(ev, () => { touched = performance.now(); }, true);
setInterval(() => {
  if (!POP.win && !document.documentElement.classList.contains('placed')) return;
  const now = performance.now(), held = POP.win ? POP.down : !!mouseDown;
  if (lastCap === '[[],false]' && !mouseDown && now - touched > 1000 && now - capAt < 500) return;
  capAt = now;
  const rs = [];
  for (const id of ['cmenu', 'menu', 'settings', 'kedit', 'prompt']) {
    const el = $(id); if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) rs.push([Math.floor(r.left), Math.floor(r.top), Math.ceil(r.width), Math.ceil(r.height)]);
  }
  const k = JSON.stringify([rs, held]);
  if (k !== lastCap) { lastCap = k; window.kf.capture(rs, held); }
}, 20);
let placedWH = '';
window.kf.onPlace((r) => {
  const b = document.body.style;
  // a pure move (dragging Resolve's window or a left / top splitter edge with the same size) only moves the body
  const wh = r ? r.w + 'x' + r.h : '';
  const same = r && wh === placedWH && (window.devicePixelRatio || 1) === dpr;
  placedWH = wh;
  if (!r) { document.documentElement.classList.remove('placed'); b.left = b.top = b.width = b.height = ''; OX = OY = 0; }
  else {
    document.documentElement.classList.add('placed');
    b.left = r.x + 'px'; b.top = r.y + 'px'; b.width = r.w + 'px'; b.height = r.h + 'px';
    OX = r.x; OY = r.y;
  }
  if (!same) resize();   // same task: the new place and the redrawn panel show in one frame
  if (window.kf.inside) window.kf.placed();   // drawn: Resolve waits for this word before it shows its own picture, and both reach the screen together (kfworker.py, flushed)
});
let panelShown = true;
window.kf.onDockState((s) => {
  baseStatus('dock', s.err ? 'dock: ' + s.err : '');
  const was = panelShown; panelShown = s.shown !== false;
  if (panelShown !== was) shareSelSoon();
  if (panelShown && !was) { tlNow = true; redraw(); wake(); }   // back on screen: catch up right away
  if (s.opened) { fitted = false; redraw(); }   // the Keyframes view was opened again: show the render range
});

let statusText = '';
// the status line: lasting states (tick / dock errors) each own a slot; a short message shows for a moment and
// then the lasting state comes back, so nothing clears a message it did not set
const statusBase = { tick: '', dock: '' };
let flashText = '', flashT = null;
const shownStatus = () => flashText || statusBase.tick || statusBase.dock;
function baseStatus(kind, text) { if (statusBase[kind] === text) return; statusBase[kind] = text; setStatus(shownStatus()); }
function flashStatus(text, ms) { flashText = text; setStatus(shownStatus()); clearTimeout(flashT); flashT = setTimeout(() => { flashText = ''; setStatus(shownStatus()); }, ms); }
let scriptHint = false, scriptOffSince = 0;
const SCRIPT_HINT = 'Resolve doesn\u2019t allow scripts yet.\nPreferences \u203a System \u203a General \u203a External scripting using: Local';
$('msg').style.whiteSpace = 'pre-line';
function setStatus(s) {
  const t = M.comp ? (s || '') : '';   // with no comp the message sits in the middle only, not twice
  if (t !== statusText) { statusText = t; $('status').textContent = t; }
  $('msg').textContent = M.comp ? '' : scriptHint ? SCRIPT_HINT : (s || 'Connecting to Fusion…');
}

