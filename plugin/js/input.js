// Keyframes panel (by vizion1y) - Mouse and keyboard
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- mouse ----------------
// a key is hit on its drawn icon (its own shape plus 1 px) and, a little easier, up to NEAR px around it. A press on that
// rim can still begin a box select: the first pixels of the drag decide (see nearDrag). The hourglass counts as its full
// width top to bottom, so its thin waist is easy to hit.
const NEAR = 3;
function inKeyShape(kind, dx, dy, r, e) {
  dx = Math.abs(dx); dy = Math.abs(dy);
  if (kind === 'smooth') return Math.hypot(dx, dy) <= r * 0.78 + e;
  if (kind === 'ease') return dx <= r * 0.8 + e && dy <= r + e;
  if (kind === 'stepIn' || kind === 'stepOut') return dx <= r * 0.75 + e && dy <= r * 0.75 + e;
  if (kind === 'mixed') r *= 0.8;
  return dx + dy <= r + e * 1.5;   // diamond (linear, mixed)
}
function hitKey(x, y) {
  const i = rowAtY(y); if (i < 0 || x < TX()) return null;
  const row = rows[i];
  const summary = row.type !== 'ctrl', onBar = summary && !!row.tl && C.barStyle !== 'slim';
  const cy = yOfRow(i) + V.ROW / 2 - (summary && row.tl && C.barStyle === 'slim' ? 3 : 0);   // as drawn
  const r = KEY_R() * (onBar ? 0.85 : 1), dy = y - cy;
  if (Math.abs(dy) > r + NEAR) return null;
  const ss = summary ? splinesOfRow(row) : [row.r.s];
  let best = null, bd = Infinity, near = false;
  for (const t of keyTimesOfRow(row)) {
    const dx = xOf(t) - x; if (Math.abs(dx) > r + NEAR || Math.abs(dx) >= bd) continue;
    const kinds = new Set();
    for (const s2 of ss) { const ks = M.keys[s2] || [], k = ks.find((kk) => Math.abs(kk.t - t) < 1e-6); if (k) kinds.add(kindOf(k, ks)); }
    const kind = kinds.size === 1 ? [...kinds][0] : 'mixed';
    if (!inKeyShape(kind, dx, dy, r, NEAR)) continue;
    bd = Math.abs(dx); best = t; near = !inKeyShape(kind, dx, dy, r, 1);
  }
  return best == null ? null : { row, t: best, ids: idsAt(row, best), near };
}

function snapDt(grabT, dt) {
  if (!snapOn()) return dt;
  const target = grabT + dt, px = xOf(target);
  let best = null, bd = 8;
  const cands = [M.time];
  for (const s of visibleSplines()) for (const k of M.keys[s] || []) if (!sel.has(id(s, k.t))) cands.push(k.t);
  for (const c of cands) { const d = Math.abs(xOf(c) - px); if (d < bd) { bd = d; best = c; } }
  return best == null ? dt : best - grabT;
}

let scrubPending = null, scrubBusy = false;
async function scrubTo(t) {
  scrubPending = t; M.time = t; redrawView();
  if (scrubBusy) return;
  scrubBusy = true;
  while (scrubPending !== null) { const v = scrubPending; scrubPending = null; await ask('settime', { t: v }); }
  scrubBusy = false;
}

cv.addEventListener('mousedown', (e) => {
  closeMenu();
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (e.button === 1) { act = { type: 'pan', x0: x, y0: y, f0: V.f0, yv0: V.y0 }; e.preventDefault(); return; }
  if (e.button !== 0) return;
  if (Math.abs(x - V.LW) <= 4) { act = { type: 'divider' }; return; }
  const sh = scrollHit(x, y);
  if (sh) {
    if (sh.type === 'h') {
      const h = sh.h;
      if (!sh.onThumb) { hPage(h, x < h.tx ? -1 : 1); return; }
      // out: how far the view lies outside of what the thumb shows
      act = { type: 'hscroll', x0: x, h, ext: [h.a, h.b], tx: h.tx, way: 0, out: h.go > 0 ? V.f0 - h.a - (h.tx - h.x0) / Math.max(1, h.free) * h.go : 0 };
    } else {
      if (!sh.onThumb) { V.y0 += (y < sh.v.ty ? -1 : 1) * sh.v.view * 0.9; keepY(); redrawView(); return; }
      act = { type: 'vscroll', y0m: y, yv0: V.y0, v: sh.v };
    }
    return;
  }
  if (y < V.RH && x >= TX()) { act = { type: 'scrub' }; scrubTo(Math.round(tOf(x))); return; }
  if (x < V.LW) {
    const i = rowAtY(y);
    // empty space below the rows: clear the row selection (Ctrl / Shift keep it)
    if (i < 0) { if (y > V.RH && !e.ctrlKey && !e.shiftKey && rowSel.size) noRows(); return; }
    const row = rows[i];
    if (row.type === 'ctrl') focusS = targetOf(row);
    if (x > V.LW - NAV_W - 2 && navClick(row, x)) { redraw(); return; }
    if (row.type === 'tool' && x < 24 + indentOf(row) && row.canOpen) {
      // click: this tool, or all selected tools when it is part of a multi-selection; Ctrl/Alt+click: all tools
      const selTools = new Set(rows.filter((r2) => rowSel.has(rowKey(r2))).map((r2) => r2.tool.name));
      const scope = (e.ctrlKey || e.altKey) ? withKids(rows.filter((r2) => r2.type === 'tool').map((r2) => r2.tool.name))
        : selTools.size > 1 && selTools.has(row.tool.name) ? [...selTools] : [row.tool.name];
      const open = !expanded[row.tool.name];
      for (const n of scope) expanded[n] = open;
      save('expanded', expanded); buildRows(); redraw(); return;
    }
    const k = rowKey(row);
    rowCur = i; focusS = TO_ROWS;
    if (e.ctrlKey && e.shiftKey && rowAnchor != null) {
      // Ctrl+Shift+click: add the range from the anchor to this row, keep the rest of the selection
      pickRange(rowAnchor, i);
    } else if (e.ctrlKey) { if (rowSel.has(k)) rowSel.delete(k); else rowSel.add(k); rowAnchor = i; }
    else if (e.shiftKey && rowAnchor != null) { rowSel = new Set(); pickRange(rowAnchor, i); }
    else { rowSel = new Set([k]); rowAnchor = i; }
    // drag over more rows to extend the selection
    act = { type: 'rowdrag', a: i, last: i, base: e.ctrlKey ? new Set(rowSel) : new Set(), clicked: row, moved: false, clickSel: new Set(rowSel) };
    redraw();
    if (e.detail === 2 && row.type === 'tool') { act = null; expanded[row.tool.name] = !expanded[row.tool.name]; save('expanded', expanded); buildRows(); redraw(); return; }
    return;
  }
  { const ri = rowAtY(y); const row = ri >= 0 ? rows[ri] : null; if (row && row.type === 'ctrl' && row.r.kind === 'expr' && x > TX() && e.detail === 2) {   // double-click, like keys
    e.preventDefault(); setTimeout(() => editExpr(row), 0); return; } }
  if (UI.stretch) { const sh = stretchHit(x, y); if (sh) { startStretch(sh, x); return; } }
  let hit = hitKey(x, y);
  // Timeline mode: a bar's start / end handle wins over a key on its first or last frame, or the bar can't be trimmed
  if (hit && isTL()) { const ri = rowAtY(y), part = barHit(ri >= 0 ? rows[ri] : null, x); if (part === 'start' || part === 'end') hit = null; }
  if (hit && e.detail === 2) {
    if (!hit.ids.every((x2) => sel.has(x2))) { sel.clear(); hit.ids.forEach((x2) => sel.add(x2)); }
    const cx = e.clientX, cy = e.clientY; act = null; redraw();
    setTimeout(() => openKeyEdit(cx, cy), 0);
    return;
  }
  // double-click on a control's track where there is no key: a key on that frame, for that control only
  if (!hit && e.detail === 2 && y >= V.RH) {
    const ri = rowAtY(y), row = ri >= 0 ? rows[ri] : null;
    if (row && row.type === 'ctrl' && (row.r.s || row.r.kind === 'static')) { act = null; addKeysAt(Math.round(tOf(x)), [row]); return; }
  }
  if (!hit && y >= V.RH && Math.abs(x - xOf(M.time)) <= 4) { act = { type: 'scrub' }; return; }
  if (isTL() && !hit) {
    const ri = rowAtY(y), row = ri >= 0 ? rows[ri] : null, part = barHit(row, x);
    if (part === 'ghost') { const k = rowKey(row); rowSel = new Set([k]); rowAnchor = ri; focusS = TO_ROWS; redraw(); return; }
    if (part) {
      const k = rowKey(row); focusS = TO_ROWS;
      if (e.ctrlKey) { if (rowSel.has(k)) rowSel.delete(k); else rowSel.add(k); }
      else if (!rowSel.has(k)) rowSel = new Set([k]);
      rowAnchor = ri;
      if (rowSel.has(k)) startTrim(row, part, x);
      redraw(); return;
    }
  }
  if (hit) {
    focusS = targetOf(hit.row);
    const add = e.shiftKey || e.ctrlKey;
    const allSel = hit.ids.every((x2) => sel.has(x2));
    // pressed on the rim: the box select it may turn into starts like one from an empty spot. Not on a bar, where none can start
    const near = hit.near && !(isTL() && barHit(hit.row, x)) ? { type: 'box', x0: x, y0: y, x1: x, y1: y, moved: false, base: new Set(add ? sel : []), baseRows: new Set(add || !isTL() ? rowSel : []) } : null;
    if (e.ctrlKey && allSel) { if (near) act = { type: 'near', x0: x, y0: y, near }; hit.ids.forEach((x2) => sel.delete(x2)); redraw(); return; }
    if (!allSel) { if (!add) sel.clear(); hit.ids.forEach((x2) => sel.add(x2)); }
    const bys0 = selectedBySpline();
    redraw();
    whenFlags([...bys0.keys()], () => {
      const bys = selectedBySpline();
      act = { type: 'drag', near, x0: x, grabT: hit.t, dt: 0, moved: false, splines: [...bys.keys()], selOrig: bys, orig: snapshot([...bys.keys()]) };
      redraw();
    });
    return;
  }
  if (!e.shiftKey && !e.ctrlKey) sel.clear();
  if (!e.shiftKey && !e.ctrlKey && isTL()) rowSel.clear();
  act = { type: 'box', x0: x, y0: y, x1: x, y1: y, moved: false, base: new Set(sel), baseRows: new Set(rowSel), plain: !e.shiftKey && !e.ctrlKey && !UI.stretch };
  redraw();
});
function noRows() { rowSel.clear(); rowAnchor = null; rowCur = null; redraw(); }

// Drawn by Fusion, a move of the mouse counts as soon as it is there. Chromium keeps 'mousemove' back until its own next
// picture (3 to 4 ms, more when the page is busy), but not 'pointerrawupdate'. The newest one is used when the next list can
// go, so a fast mouse makes no more work than there are pictures. 'mousemove' comes as ever, before every press and release,
// and does what hasn't been done by then: all else in the page only knows that one
let rawMove = null, moveDone = null, held = 0;      // held: the buttons as of the last press or release
const moveWaits = () => !!rawMove, hovering = () => !act || act.nudge;
function takeMove() { const e = rawMove; if (!e) return; rawMove = null; mouseMoved(e); moveDone = { x: e.clientX, y: e.clientY, buttons: e.buttons, act }; }
if (NATIVE) {
  window.addEventListener('mouseup', () => takeMove(), true);      // in case none came
  for (const t of ['mousedown', 'mouseup', 'mousemove', 'wheel']) window.addEventListener(t, (e) => { held = e.buttons; rawMove = null; if (t !== 'mousemove') moveDone = null; }, true);
  window.addEventListener('pointerrawupdate', (e) => {
    rawMove = null; if (e.buttons !== held || (hovering() && (held || e.target !== cv))) return;
    rawMove = e;
    if (nativeFree(performance.now())) { takeMove(); if (drawQueued) draw(); } else nativeSoon();
  });
}
// mouse gone from the panel
document.documentElement.addEventListener('mouseleave', () => { rawMove = null; if (hoverRow !== -1) { hoverRow = -1; redrawView(); } });
window.addEventListener('mousemove', (e) => {
  if (moveDone && moveDone.x === e.clientX && moveDone.y === e.clientY && moveDone.buttons === e.buttons && moveDone.act === act) return;
  moveDone = null; mouseMoved(e);
});
const cvAt = () => (NATIVE ? { left: 0, top: N_.top } : cv.getBoundingClientRect());      // the latter works out the page's layout
function mouseMoved(e) {
  const r = cvAt(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (hovering()) {
    let cur = Math.abs(x - V.LW) <= 4 ? 'col-resize' : (x > TX() && Math.abs(x - xOf(M.time)) <= 4 ? 'ew-resize' : '');
    if (UI.stretch && x > TX() && stretchHit(x, y)) cur = 'ew-resize';
    if (!cur && isTL() && x > TX()) { const ri = rowAtY(y); const p = barHit(ri >= 0 ? rows[ri] : null, x); if (p === 'start' || p === 'end') cur = 'ew-resize'; }
    cv.style.cursor = cur;
    const hr = x < V.LW ? rowAtY(y) : -1;
    if (hr !== hoverRow) { hoverRow = hr; redrawView(); }
    return;
  }
  if (act.type === 'rowdrag') {
    let i = rowAtY(Math.max(V.RH + 1, Math.min(H - 1, y)));
    if (i < 0) i = y < V.RH ? 0 : rows.length - 1;
    if (i !== act.last) {
      act.last = i; act.moved = true;
      rowSel = new Set(act.base);
      pickRange(act.a, i);
      // auto-scroll at the edges
      if (y < V.RH + 6) { V.y0 -= V.ROW; keepY(); } else if (y > H - 6) { V.y0 += V.ROW; keepY(); }
      redraw();
    }
    return;
  }
  if (act.type === 'divider') { V.LW = Math.max(120, Math.min(W - 120, Math.round(x))); try { localStorage.setItem('kf.lw', String(V.LW)); } catch (e) {} redrawView(); return; }
  if (act.type === 'hscroll') { hDrag(act, x); return; }
  if (act.type === 'vscroll') { V.y0 = act.yv0 + ((y - act.y0m) / act.v.th) * act.v.total; keepY(); redrawView(); return; }
  if (act.type === 'pan') { V.f0 = act.f0 - (x - act.x0) / V.ppf; V.y0 = act.yv0 - (y - act.y0); keepY(); redrawView(); return; }
  if (act.type === 'scrub') { scrubTo(Math.round(tOf(Math.max(TX(), x)))); return; }
  if (act.near && nearDrag(x, y)) return;
  if (act.type === 'box') {
    act.x1 = x; act.y1 = y; act.moved = act.moved || Math.abs(x - act.x0) + Math.abs(y - act.y0) > 3;
    if (act.moved) {
      sel = new Set(act.base);
      const xa = Math.min(act.x0, x), xb = Math.max(act.x0, x), ya = Math.min(act.y0, y), yb = Math.max(act.y0, y);
      if (isTL()) { rowSel = new Set(act.baseRows); }
      rows.forEach((row, i) => {
        const cy = yOfRow(i) + V.ROW / 2; if (cy < ya || cy > yb) return;
        if (isTL() && row.tl) { const [b0, b1] = barOf(row.tl); if (xOf(b0) <= xb && xOf(b1 + 1) >= xa) rowSel.add(rowKey(row)); }
        for (const t of keyTimesOfRow(row)) { const kx = xOf(t); if (kx >= xa && kx <= xb) idsAt(row, t).forEach((x2) => sel.add(x2)); }
      });
    }
    redraw(); return;
  }
  if (SNAP_DRAGS[act.type]) { act.x = x; SNAP_DRAGS[act.type](x); }
}
// a drag that began on the rim of a key: keys only move sideways, so clearly sideways moves the key, else it is a box select.
// true: not decided yet
function nearDrag(x, y) {
  const dx = Math.abs(x - act.near.x0), dy = Math.abs(y - act.near.y0);
  if (dx + dy < 4) return true;
  if (act.type === 'near' || dx < 2 * dy) act = act.near; else act.near = null;
  return false;
}
function moveDrag(x) {
  let dt = Math.round((x - act.x0) / V.ppf);
  if (!act.moved && Math.abs(x - act.x0) < 3) return;
  dt = snapDt(act.grabT, dt);
  if (dt === act.dt && act.moved) return;
  if (!act.moved) { act.moved = true; }
  act.dt = dt;
  for (const s of moveFrom(act.orig, act.selOrig, dt)) queueWrite(s);
  redraw();
}
const SNAP_DRAGS = { drag: moveDrag, trim: (x) => moveTrim(x), stretch: (x) => moveStretch(x) };   // the drags that snap
// the Snapping key mid-drag: flip it and show the result at once, without waiting for the mouse to move
function flipSnap() {
  act.snapFlip = !act.snapFlip;
  if (act.x == null) return;
  if (act.type === 'stretch') act.last = null;   // same edge frame, but the keys in between round differently
  SNAP_DRAGS[act.type](act.x);
}

// Escape cancels a drag: keys, bars and selections go back to where they were (the preview writes had no undo step)
function cancelAct() {
  const a = act; act = null;
  if (!a) return;
  if (a.type === 'num') { numCancel(a); return; }   // a dragged number box
  if ((a.type === 'drag' || a.type === 'stretch') && a.moved) {
    for (const s2 of a.splines) { M.keys[s2] = (a.orig[s2] || []).map((k) => Object.assign({}, k, { f: (k.f || []).slice() })); flagsFromKeys(s2); queueWrite(s2); }
    sel = new Set(); for (const [s2, ts] of a.selOrig) for (const t of ts) sel.add(id(s2, t));
  } else if (a.type === 'trim' && a.moved) {
    if (a.selBefore) sel = new Set(a.selBefore);
    for (const m of a.members.concat(a.linked)) {
      if (m.cur) { setLocalTrim(m.row.tl, m.orig); queueTrim(m.name, m.orig); if (m.free) freeRegion(m, m.orig); } if (m.raw) linkedRegion(m, a.part, 0);
      for (const s2 of m.splines) { M.keys[s2] = a.ksnap[s2].map((k) => Object.assign({}, k, { f: (k.f || []).slice() })); flagsFromKeys(s2); queueWrite(s2); }
    }
  } else if (a.type === 'box') { sel = new Set(a.base); rowSel = new Set(a.baseRows); }
  else if (a.type === 'rowdrag') { rowSel = new Set(a.clickSel); }   // the click stays, the drag extension goes
  redraw();
}
// focus taken away mid-drag (e.g. hover focus handing it back to Resolve): the drag is not finished, so cancel it
window.addEventListener('blur', () => { if (act && act.nudge) finishAct(); else if (act) cancelAct(); });
// a drag whose mouseup got lost (released outside the panel) ends as if released
window.addEventListener('mousemove', (e) => { if (act && e.buttons === 0 && act.type !== 'kedit' && !act.nudge) letGo(); }, true);
// a click ends a run of nudges
window.addEventListener('mousedown', () => { if (act && act.nudge) finishAct(); }, true);
window.addEventListener('mouseup', () => letGo());
// the edit first, then what is selected now goes to Fusion. After the 'click' that follows, a menu entry may change it too
async function letGo() {
  const a = act;
  await finishAct();
  const again = !!a && (['rowdrag', 'drag', 'trim'].includes(a.type) || a.type === 'box' && a.moved);
  const row = a && a.type === 'rowdrag' && a.clickSel.has(rowKey(a.clicked)) ? a.clicked : null;      // not one that Ctrl+click just took off
  setTimeout(() => pickTools(row, again), 0);
}
async function finishAct() {
  const a = act; act = null;
  if (!a) return;
  if (a.type === 'rowdrag') { redraw(); return; }
  // a plain click on an empty spot between the keys lets go of the rows as well. A box select doesn't, nor a click beside the
  // lines of Time stretch
  if (a.type === 'box' && !a.moved && a.plain) { noRows(); return; }
  if (a.type === 'box' && a.moved && isTL() && rowSel.size) focusS = TO_ROWS;   // the box selected bars
  if (a.nudge && !a.dt) { act = a; cancelAct(); return; }   // back where it started
  if (a.type === 'num') { await numEnd(a); redraw(); return; }   // a dragged number box: one undo step
  // the live preview had no undo entry: now record the net change as one Fusion step
  if (a.type === 'trim' && a.moved && a.d) {
    const trims = a.members.concat(a.linked.filter((l) => l.cur && !sameTrim(l.cur, l.orig))).filter((m) => m.cur).map((m) => trimW(m.name, m.cur, m.orig));
    for (const l of a.linked) keepOwn(l, a.part === 'move' ? a.d : 0);
    const ks = a.part === 'move' ? Object.keys(a.ksnap) : [];
    await commit((a.part === 'move' ? 'Move tool' : 'Trim tool') + (a.members.length > 1 ? 's' : ''), a.ksnap, ks, trims, true);
  }
  if ((a.type === 'drag' || a.type === 'stretch') && a.moved) {
    for (const s of a.splines) flagsFromKeys(s);
    await commit(a.nudge ? 'Nudge keys' : a.type === 'drag' ? 'Move keyframes' : 'Time stretch', a.orig, a.splines, null, true);
  }
  redraw();
}

cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left;
  if (e.ctrlKey) {
    const t = tOf(Math.max(TX(), x));
    V.ppf = Math.min(PPF_MAX, Math.max(PPF_MIN, V.ppf * Math.pow(1.0015, -e.deltaY)));
    V.f0 = t - (Math.max(TX(), x) - TX()) / V.ppf;
  } else if (e.altKey || e.shiftKey) {
    // Alt+wheel = left / right like Fusion's own views (Shift+wheel kept as well)
    V.f0 += (e.deltaY || e.deltaX) / V.ppf;
  } else {
    V.y0 += e.deltaY; keepY();
  }
  redrawView();
}, { passive: false });

// ---------------- keyboard ----------------
function comboOf(e) {
  const k = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
  let name = k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k;
  if (e.shiftKey && (k === '{' || k === '}')) name = k === '{' ? '[' : ']';   // Shift+[ like Resolve writes it
  // non-Latin keyboard layouts: use the physical letter / digit so the default shortcuts still work
  if (k.length === 1 && /[^\x00-\x7f]/.test(k) && /^(Key[A-Z]|Digit[0-9])$/.test(e.code || '')) name = e.code.slice(e.code.startsWith('Key') ? 3 : 5);
  // AltGr (Ctrl+Alt on Windows) only types the character, e.g. [ and ] on German keyboards
  const altGr = k.length === 1 && e.getModifierState && e.getModifierState('AltGraph');
  return (e.ctrlKey && !altGr ? 'Ctrl+' : '') + (e.altKey && !altGr ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + name;
}
// Keys that go to Resolve even while the panel has focus, and can't be panel shortcuts (the recorder refuses them):
// Ctrl+S (save project), Ctrl+Space / Shift+Space (Fusion's Select Tool) and Ctrl+Shift+Space (Select Action).
// By physical key, so any layout works.
function resolveKey(e) {
  if (e.altKey || e.metaKey) return null;
  if (e.ctrlKey && !e.shiftKey && e.code === 'KeyS') return { vk: 0x53, ctrl: true, label: 'Ctrl+S saves the project in Resolve' };
  if (e.code === 'Space' && (e.ctrlKey || e.shiftKey)) {
    return e.ctrlKey && e.shiftKey ? { vk: 0x20, ctrl: true, shift: true, label: 'Ctrl+Shift+Space opens Select Action in Fusion' }
      : { vk: 0x20, ctrl: e.ctrlKey, shift: e.shiftKey, label: (e.ctrlKey ? 'Ctrl' : 'Shift') + '+Space opens Select Tool in Fusion' };
  }
  return null;
}
// ---- every key the panel has no use for goes to Resolve while it is drawn there (nativepage.js, keyTable) ----
// Fusion's own Keyframes view behind the panel gets it first, so what does something there stays here: it could change keys
// nobody sees. That is what is bound to that view (read by hotkeys.js) and what its program code has built in (read from
// Fusion 21.1.1, in no list of Resolve's): flat, smooth, linear, step, reverse, moving keys, rename and the like. The built-in
// ones look at the letter only, so they stay here with Ctrl and Alt too, even where Fusion has another use for that.
const VIEW_FIXED = new Set([...'ABCEFGHIKLMOPSTVY', ',', '.', '<', '>', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Enter', 'F2']);
const NEVER = /^([04]\|Tab|4\|(F4|Space)|\d\|(Delete|Backspace|Insert)|[23]\|[ACVXYZ])$/;      // moving through the panel; Windows' own; deleting, the clipboard, undo
const SAFE = /^(0\|([1-9]|F[5-9]|F11)|1\|[0-9])$/;      // loading into a viewer, Fusion's views, Resolve's pages: all that goes when the lists can't be read
let HK = { ok: false, view: new Set() };
const readHotkeys = () => { if (window.kf && window.kf.hotkeys) window.kf.hotkeys().then((h) => { HK = { ok: !!h.ok, view: new Set(h.view) }; }).catch(() => {}); };
readHotkeys(); window.addEventListener('focus', readHotkeys);
const US_KEYS = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Space: 'Space' };
function passable(e) {
  const vk = e.keyCode, k = e.key;
  if (e.metaKey || e.repeat || (e.getModifierState && e.getModifierState('AltGraph'))) return false;
  if (!(vk === 0x09 || vk === 0x1B || vk === 0x20 || vk === 0x23 || vk === 0x24 || (vk >= 0x25 && vk <= 0x28) || (vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5A) || (vk >= 0x60 && vk <= 0x7B) || (vk >= 0xBA && vk <= 0xC0) || (vk >= 0xDB && vk <= 0xDE) || vk === 0xE2)) return false;
  const mods = (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0);
  // a key goes by what it types and by what it types without Shift, on this keyboard and on an American one
  const names = new Set([k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k]);
  if (vk >= 0x30 && vk <= 0x5A) names.add(String.fromCharCode(vk));
  if (US_KEYS[e.code]) names.add(US_KEYS[e.code]);
  const all = [...names], sym = (n) => n.length === 1 && !/[A-Z0-9]/.test(n);
  if (all.some((n) => NEVER.test(mods + '|' + n))) return false;
  if (!HK.ok) return all.some((n) => SAFE.test(mods + '|' + n));
  return !all.some((n) => VIEW_FIXED.has(n) || HK.view.has(mods + '|' + n) || (sym(n) && HK.view.has((mods ^ 1) + '|' + n)));
}
// Escape: one thing per press, the topmost first
function deselect() {
  if (menu.classList.contains('open') || cmenu.classList.contains('open')) { closeMenu(); closeCtx(); return; }
  if (setp.classList.contains('open')) { closeSettings(); return; }
  if (UI.stretch) { toggleStretch(); return; }
  if (sel.size) sel.clear();
  else { rowSel.clear(); focusS = null; }
  redraw();
}
const NUDGES = ['nudgeL', 'nudgeR', 'nudgeL10', 'nudgeR10'];
const ACTIONS = {
  smooth: () => setInterp('smooth'), flat: () => setInterp('flat'), linear: () => setInterp('linear'), hold: () => cycleHold(),
  del: () => deleteSelected(), fit: () => fit(), undo: () => undo(), redo: () => redo(),
  all: () => { sel.clear(); for (const row of rows) if (row.type === 'ctrl' || !row.open) for (const s2 of splinesOfRow(row)) if (s2) for (const kk of M.keys[s2] || []) sel.add(id(s2, kk.t)); redraw(); },
  keysAfter: () => {
    sel.clear();
    for (const row of rows) if (row.type === 'ctrl' || !row.open) for (const s2 of splinesOfRow(row)) if (s2) for (const kk of M.keys[s2] || []) if (kk.t > M.time + 1e-6) sel.add(id(s2, kk.t));
    if (!sel.size) flashStatus('No keys after the playhead', 1500);
    redraw();
  },
  trimStart: () => trimToPlayhead('start'), trimEnd: () => trimToPlayhead('end'),
  deselect: () => deselect(),
  copy: () => copyKeys(), paste: () => pasteKeys(), ease: () => toggleEase(), reverse: () => reverseKeys(),
  stretch: () => toggleStretch(), mode: () => toggleMode(), viewSwitch: () => switchView(),
  snap: () => { UI.snap = !UI.snap; save('ui', UI); syncMenu(); flashStatus(UI.snap ? 'Snapping on' : 'Snapping off', 900); },
  play: () => ask('play', {}), playRev: () => ask('play', { reverse: true }),
  prevFrame: () => scrubTo(Math.round(M.time) - 1), nextFrame: () => scrubTo(Math.round(M.time) + 1),
  search: () => openSearch(),
  prevKey: () => jumpKey(-1), nextKey: () => jumpKey(1),
  // J / K / L like Resolve (Fusion's playback has one speed, so pressing J or L again doesn't speed up)
  shuttleRev: () => ask('transport', { dir: -1 }), stop: () => ask('transport', { dir: 0 }), shuttleFwd: () => ask('transport', { dir: 1 }),
  goStart: () => scrubTo(M.range[2] != null ? M.range[2] : M.range[0] != null ? M.range[0] : 0),
  goEnd: () => scrubTo(M.range[3] != null ? M.range[3] : M.range[1] != null ? M.range[1] : 0),
  nudgeL: () => nudge(-1), nudgeR: () => nudge(1), nudgeL10: () => nudge(-10), nudgeR10: () => nudge(10),
  reveal: () => {
    if (reveal) reveal = null;
    else reveal = [];   // follows the Fusion selection live (see inReveal)
    rowSel.clear(); buildRows(); redraw();
  },
  expand: () => toggleExpand(), toFusion: () => syncFusionSelection(),
  rowKeys: () => { sel.clear(); for (const row of rows) if (rowSel.has(rowKey(row))) for (const s2 of splinesOfRow(row)) for (const kk of M.keys[s2] || []) sel.add(id(s2, kk.t)); redraw(); },
  rowUp: () => moveRowSel(-1, false), rowDown: () => moveRowSel(1, false),
  rowUpExt: () => moveRowSel(-1, true), rowDownExt: () => moveRowSel(1, true),
  rowTop: () => moveRowSel(-Infinity, false), rowBottom: () => moveRowSel(Infinity, false),
  rowTopExt: () => moveRowSel(-Infinity, true), rowBottomExt: () => moveRowSel(Infinity, true),
  addKey: () => keySelectedAtPlayhead(),
  zoomSel: () => zoomToSelection(), rename: () => { const r = rows.find((x) => x.type === 'tool' && rowSel.has(rowKey(x))); if (r) startRename(r); },
};
// sliders, checkboxes and dropdowns give the keyboard back once used, so shortcuts keep working
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t && ((t.tagName === 'INPUT' && /^(range|checkbox|radio|color)$/.test(t.type)) || t.tagName === 'SELECT')) t.blur();
});
const typingIn = (t) => !!t && (t.tagName === 'TEXTAREA' || t.isContentEditable || t.tagName === 'SELECT' ||
  (t.tagName === 'INPUT' && !/^(range|checkbox|radio|button|color)$/.test(t.type)));
window.addEventListener('keydown', (e) => {
  if (recording) return;
  if (typingIn(e.target)) return;
  if (act && act.nudge && e.key !== 'Escape') {   // more of the same goes on, any other key ends it first
    const c = comboOf(e); if (!c) return;
    if (!NUDGES.some((a) => BIND[a].includes(c))) finishAct();
  } else if (act) {   // no shortcuts mid-drag, except the Snapping key
    if (e.key === 'Escape') { e.preventDefault(); cancelAct(); }
    else if (SNAP_DRAGS[act.type] && BIND.snap.includes(comboOf(e))) { e.preventDefault(); if (!e.repeat) flipSnap(); }
    return;
  }
  if (easeAct) { e.preventDefault(); if (e.key === 'Escape') cancelEase(); return; }   // nor while an ease slider is held
  const rk = resolveKey(e);
  if (rk) {
    e.preventDefault();
    if (!e.repeat) ask('passkey', { vk: rk.vk, ctrl: !!rk.ctrl, shift: !!rk.shift });
    return;
  }
  const c = comboOf(e); if (!c) return;
  // like Resolve: with the stop key held, the play reverse / forward keys step one frame
  if (stopHeld && !e.repeat) {
    if (BIND.shuttleRev.includes(c)) { e.preventDefault(); ACTIONS.prevFrame(); return; }
    if (BIND.shuttleFwd.includes(c)) { e.preventDefault(); ACTIONS.nextFrame(); return; }
  }
  for (const a in BIND) if (ACTIONS[a] && BIND[a].includes(c)) {
    e.preventDefault();
    if (a === 'stop') { if (e.repeat) return; stopHeld = e.code; }
    if (a === 'viewSwitch' && e.repeat) return;      // held in the Spline view, its repeats come here
    ACTIONS[a](); return;
  }
  if (passable(e)) e.preventDefault();      // of no use here
});
// shortcuts change what is selected as well. A held key once, when it is let go
window.addEventListener('keydown', (e) => { if (!e.repeat) setTimeout(() => pickTools(), 0); });
window.addEventListener('keyup', () => setTimeout(() => pickTools(), 0));
let stopHeld = null;   // e.code of the held stop key
window.addEventListener('keyup', (e) => { if (stopHeld && e.code === stopHeld) stopHeld = null; });
window.addEventListener('blur', () => { stopHeld = null; });
// Alt alone: left to Windows it opens Resolve's window menu, and the panel stands still until a click
for (const n of ['keydown', 'keyup']) window.addEventListener(n, (e) => { if (e.key === 'Alt') e.preventDefault(); });
