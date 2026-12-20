// Keyframes panel (by vizion1y) - Bottom bar fields, key edit box, mode switch, zoom slider, header and options menu
// loaded in order by index.html; all files share one scope
'use strict';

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
// all selected keys have the same value (otherwise the Value fields stay blank, so Enter can't flatten them by accident)
function sameValue() {
  let v = null;
  for (const x of sel) { const [s2, t] = splitId(x); const k = (M.keys[s2] || []).find((kk) => kk.t === t); if (!k) continue; if (v === null) v = k.v; else if (Math.abs(k.v - v) > 1e-9) return false; }
  return true;
}
function fmt(v) { return Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(+v.toFixed(4)); }
function updateBottom(force) {
  if (typeof updateEase === 'function') updateEase();
  if (typeof syncBottomIcons === 'function') syncBottomIcons();
  const f = firstSelected();
  fT.disabled = fV.disabled = !f;
  if (document.activeElement !== fT || force) {
    const v = !f ? '' : (mT.value === 'time' ? fmt(f.k.t) : '0');
    if (v !== shownT || force) { fT.value = v; shownT = v; }
  }
  if (document.activeElement !== fV || force) {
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
      for (const [s2, ts] of now) for (const k of M.keys[s2] || []) if (ts.has(k.t)) k.v = valueMode === 'value' ? value : k.v + value;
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
  keF.focus(); keF.select();
  const close = () => { kedit.hidden = true; };
  const apply = () => {
    const fr = parseFloat(keF.value), va = parseFloat(keV.value);
    close();
    const frChanged = isFinite(fr) && Math.abs(fr - f.k.t) > 1e-9, vaChanged = isFinite(va) && Math.abs(va - f.k.v) > 1e-12;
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
window.addEventListener('focus', () => document.body.classList.add('focused'));
window.addEventListener('blur', () => document.body.classList.remove('focused'));
if (document.hasFocus()) document.body.classList.add('focused');
function applyDock(openView) { window.kf.setDock(UI.dock, openView !== false); document.body.classList.toggle('undocked', !UI.dock); syncDockBtn(); }
$('dockBtn').onclick = () => { UI.dock = !UI.dock; save('ui', UI); syncMenu(); applyDock(); };
// X on the floating window: close it; it comes back docked the next time Fusion's Keyframes view is opened
$('floatX').onclick = () => { UI.dock = true; save('ui', UI); syncMenu(); applyDock(false); };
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
// room for popups and menus, in panel coordinates: docked they may reach past the panel over Resolve (the window
// covers the display), floating they stay in the window
const SW = () => window.innerWidth - OX, SH = () => window.innerHeight - OY;
// tell the main process where clicks belong to us besides the panel: open menus / popups, and a drag that
// started in the panel
let lastCap = '';
setInterval(() => {
  if (!document.documentElement.classList.contains('placed')) return;
  const rs = [];
  for (const id of ['cmenu', 'menu', 'settings', 'kedit', 'prompt']) {
    const el = document.getElementById(id); if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) rs.push([Math.floor(r.left), Math.floor(r.top), Math.ceil(r.width), Math.ceil(r.height)]);
  }
  const k = JSON.stringify([rs, !!mouseDown]);
  if (k !== lastCap) { lastCap = k; window.kf.capture(rs, !!mouseDown); }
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
  if (same) return;
  resize();   // same task: the new place and the redrawn panel show in one frame
});
let panelShown = true;
window.kf.onDockState((s) => {
  baseStatus('dock', s.err ? 'dock: ' + s.err : '');
  const was = panelShown; panelShown = s.shown !== false;
  if (panelShown && !was) { tlNow = true; redraw(); }   // back on screen: catch up right away
  if (s.opened) { fitted = false; redraw(); }   // the Keyframes view was opened again: show the render range (Joshua)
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

