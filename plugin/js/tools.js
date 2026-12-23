// Keyframes panel (by vizion1y) - Time stretch, reverse, copy / paste, ease sliders, bottom toolbar icons
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- time stretch (handles at both ends of the selection) ----------------
function selRange() {
  let a = Infinity, b = -Infinity;
  for (const x of sel) { const t = splitId(x)[1]; if (t < a) a = t; if (t > b) b = t; }
  return b > a ? [a, b] : null;
}
function drawStretch() {
  const r = selRange(); if (!r) return;
  const xa = xOf(r[0]), xb = xOf(r[1]);
  ctx.save(); ctx.beginPath(); ctx.rect(TX(), V.RH, TW(), H - V.RH); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(xa, V.RH, xb - xa, H - V.RH);
  for (const x of [xa, xb]) {
    const xr = Math.round(x);
    ctx.fillStyle = '#c8c8c8'; ctx.fillRect(xr - 0.5, V.RH, 1, H - V.RH);
    // grab handle at the top: lighter than the line, dark outline so it reads over keys and bars
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(xr - 4.5, V.RH + 1, 9, 18);
    ctx.fillStyle = '#d8d8d8'; ctx.fillRect(xr - 3.5, V.RH + 2, 7, 16);
  }
  ctx.restore();
}
function stretchHit(x, y) {
  if (y < V.RH) return null;
  const r = selRange(); if (!r) return null;
  if (Math.abs(x - xOf(r[0])) <= 5) return { edge: 'l', r };
  if (Math.abs(x - xOf(r[1])) <= 5) return { edge: 'r', r };
  return null;
}
function startStretch(h, x) {
  const bys = selectedBySpline();
  if (!flagsReady([...bys.keys()])) { whenFlags([...bys.keys()], () => startStretch(h, x)); return; }
  act = { type: 'stretch', edge: h.edge, t0: h.r[0], t1: h.r[1], moved: false, splines: [...bys.keys()], selOrig: bys, orig: snapshot([...bys.keys()]), x0: x, last: null };
}
function moveStretch(x) {
  const a = act;
  const anchor = a.edge === 'r' ? a.t0 : a.t1, edgeT = a.edge === 'r' ? a.t1 : a.t0;
  let e = Math.round(tOf(x));
  if (a.edge === 'r') e = Math.max(anchor + 1, e); else e = Math.min(anchor - 1, e);
  if (e === a.last) return;
  if (!a.moved) { if (Math.abs(x - a.x0) < 3) return; a.moved = true; }
  // with snap, compressing can round two keys onto one frame: stop at the last scale where every key keeps its own frame
  if (snapOn()) {
    const step = a.edge === 'r' ? 1 : -1;
    while (stretchCollides(a, anchor, (e - anchor) / (edgeT - anchor))) {
      if (e === edgeT) return;
      e += (e - edgeT) * step < 0 ? step : -step;
      if (e === a.last) return;
    }
  }
  a.last = e;
  const sc = (e - anchor) / (edgeT - anchor);
  for (const s of transformFrom(a.orig, a.selOrig, (k) => {
    k.t = anchor + (k.t - anchor) * sc;
    if (snapOn()) k.t = Math.round(k.t);
    if (k.lt != null) { k.lt *= sc; } if (k.rt != null) { k.rt *= sc; }
    return k;
  })) queueWrite(s);
  redraw();
}
function stretchCollides(a, anchor, sc) {
  for (const s in a.orig) {
    const st = a.selOrig.get(s) || new Set(), seen = new Set();
    for (const k of a.orig[s]) if (!st.has(k.t)) seen.add(k.t);
    for (const k of a.orig[s]) if (st.has(k.t)) {
      const t = Math.round(anchor + (k.t - anchor) * sc);
      if (seen.has(t)) return true; seen.add(t);
    }
  }
  return false;
}
function toggleStretch() { UI.stretch = !UI.stretch; save('ui', UI); syncBottomIcons(); redraw(); }

// ---------------- reverse ----------------
function reverseKeys() {
  const r = selRange(); if (!r) return;
  const bys = selectedBySpline();
  edit('Reverse keys', () => transformFrom(snapshot([...bys.keys()]), bys, (k) => {
    const lt = k.lt, lv = k.lv;
    k.t = r[0] + r[1] - k.t;
    k.lt = k.rt != null ? -k.rt : null; k.lv = k.rt != null ? k.rv : null;
    k.rt = lt != null ? -lt : null; k.rv = lt != null ? lv : null;
    const f = k.f || [], si = f.includes('StepIn'), so = f.includes('StepOut');
    if (si !== so) k.f = f.filter((x) => x !== 'StepIn' && x !== 'StepOut').concat(si ? ['StepOut'] : ['StepIn']);
    return k;
  }), [...bys.keys()]);
}

// ---------------- copy / paste ----------------
let clip = null;
function rowOfSpline(s) { for (const t of M.tools) for (const r of t.rows) if (r.s === s) return { tool: t, r }; return null; }
function copyKeys() {
  const bys = selectedBySpline(); if (!bys.size) return;
  let t0 = Infinity; for (const [, ts] of bys) for (const t of ts) t0 = Math.min(t0, t);
  clip = { items: [], comp: M.comp };
  for (const [s, ts] of bys) {
    const info = rowOfSpline(s);
    clip.items.push({ s, oid: info && info.r.oid, sub: info && info.r.sub, keys: (M.keys[s] || []).filter((k) => ts.has(k.t)).map((k) => Object.assign({}, k, { t: k.t - t0, f: (k.f || []).slice() })) });
  }
}
// target: undefined = last clicked control (Ctrl+V), { s } = that control, { tool } = that tool's matching controls, null = original curves
async function pasteKeys(atT, target) {
  if (!clip || !clip.items.length) return;
  if (target && target.staticRow) {
    if (target.staticRow.r.kind !== 'static') return;
    const s2 = await animateRow(target.staticRow); if (!s2) return;
    M.keys[s2] = [];     // the paste replaces the key animate() set
    target = { s: s2 };
  }
  const T = atT != null ? atT : M.time;
  const plan = [];
  let fS = null, tool = null;
  if (target === undefined) { fS = focusS; }
  else if (target && target.s) { fS = target.s; }
  else if (target && target.tool) { tool = M.tools.find((t) => t.name === target.tool) || null; }
  const focus = fS ? rowOfSpline(fS) : null;
  if (focus) tool = focus.tool;
  const selCtrl = shownSel().filter((k) => k.startsWith('ctrl:') && !k.startsWith('ctrl:in:')).map((k) => k.slice(5));
  const selTools = shownSel().filter((k) => k.startsWith('tool:')).map((k) => M.tools.find((t) => t.name === k.slice(5))).filter(Boolean);
  if (target === undefined && clip.items.length === 1 && selCtrl.length > 1) {
    for (const s of selCtrl) plan.push({ s, item: clip.items[0] });          // one curve onto every selected control
  } else if (target === undefined && selTools.length > 1) {
    for (const t of selTools) for (const it of clip.items) {                // each selected tool's matching controls
      const m = t.rows.find((r) => r.oid === it.oid && r.sub === it.sub); if (m) plan.push({ s: m.s, item: it });
    }
  } else if (clip.items.length === 1 && fS) plan.push({ s: fS, item: clip.items[0] });
  else for (const it of clip.items) {
    let s = it.s;
    let hit = false;
    if (tool) { const m = tool.rows.find((r) => r.oid === it.oid && r.sub === it.sub); if (m) { s = m.s; hit = true; } }
    if (!hit && clip.comp !== M.comp) continue;   // copied in another comp: its curve names mean other tools here
    plan.push({ s, item: it });
  }
  // a path's Position row takes no pasted keys (each key is a point of the path)
  for (let i = plan.length - 1; i >= 0; i--) if (isPathXY(plan[i].s)) plan.splice(i, 1);
  if (!plan.length) { flashStatus('Nothing matching to paste onto', 1500); return; }
  const names = [...new Set(plan.map((p) => p.s))];
  edit('Paste keys', () => {
    sel.clear();
    for (const p of plan) {
      const add = p.item.keys.map((k) => Object.assign({}, k, { uid: null, t: k.t + T, f: (k.f || []).slice() }));
      const at = new Set(add.map((k) => k.t));
      M.keys[p.s] = (M.keys[p.s] || []).filter((k) => !at.has(k.t)).concat(add).sort((a, b) => a.t - b.t);
      for (const k of add) sel.add(id(p.s, k.t));
    }
    return names;
  }, names);
}

// ---------------- ease in / out sliders (Ctrl+T) ----------------
const easeBox = $('easeBox'), tvBox = $('tvBox');
function toggleEase() { UI.ease = !UI.ease; save('ui', UI); easeBox.hidden = !UI.ease; tvBox.hidden = !!UI.ease; syncBottomIcons(); updateEase(); }
function neighbours(s, t) { const ks = M.keys[s] || []; const i = ks.findIndex((k) => k.t === t); return { k: ks[i], p: ks[i - 1], n: ks[i + 1] }; }
function easeOf(s, t) {
  const { k, p, n } = neighbours(s, t); if (!k) return null;
  return { i: p ? (k.lt != null ? (-k.lt / (k.t - p.t)) * 100 : 33.3) : null, o: n ? (k.rt != null ? (k.rt / (n.t - k.t)) * 100 : 33.3) : null };
}
function updateEase() {
  if (!UI.ease) return;
  const list = [...sel].map(splitId).sort((a, b) => a[1] - b[1]);
  let ei = null, eo = null;
  for (const [s, t] of list) { const e = easeOf(s, t); if (!e) continue; if (ei == null && e.i != null) ei = e.i; if (eo == null && e.o != null) eo = e.o; }
  for (const [sl, fd, v] of [[$('easeIn'), $('easeInF'), ei], [$('easeOut'), $('easeOutF'), eo]]) {
    sl.disabled = fd.disabled = v == null;
    if (draggingIn(fd)) continue;   // the box being dragged shows its own value
    if (document.activeElement !== fd && !(easeAct)) { fd.value = v == null ? '' : (+v.toFixed(1)) + ''; }
    if (!easeAct && v != null) sl.value = Math.min(100, Math.max(0, v));
  }
}
function applyEase(orig, bys, which, pct) {
  const touched = [];
  for (const [s, ts] of bys) {
    const ks = orig[s].map((k) => Object.assign({}, k, { f: (k.f || []).slice() }));
    let changed = false;
    ks.forEach((k, i) => {
      if (!ts.has(k.t)) return;
      const p = ks[i - 1], n = ks[i + 1];
      // like Fusion's own ease: the value sets only the handle's length in time (percent of the way to the
      // neighbour key); the handle keeps its angle. A vertical handle has no time length to change, so it stays.
      const vertical = (ht) => ht != null && Math.abs(ht) < 1e-6;
      const can = which === 'i' ? p && !vertical(k.lt) : n && !vertical(k.rt);
      if (can) { changed = true; k.f = k.f.filter((x) => x !== 'Linear'); }   // Linear ignores handles
      if (which === 'i' && p && !vertical(k.lt)) {
        const len = Math.max(0.001, (pct / 100) * (k.t - p.t)), slope = k.lt ? k.lv / k.lt : 0;
        k.lt = -len; k.lv = -len * slope;
      }
      if (which === 'o' && n && !vertical(k.rt)) {
        const len = Math.max(0.001, (pct / 100) * (n.t - k.t)), slope = k.rt ? k.rv / k.rt : 0;
        k.rt = len; k.rv = len * slope;
      }
    });
    if (!changed) continue;   // a lone key, or no neighbour on that side: nothing to ease, leave the curve alone
    M.keys[s] = ks; touched.push(s);
  }
  return touched;
}
let easeAct = null;
// Escape while an ease slider is held: the keys go back (the preview writes had no undo step)
function cancelEase() {
  const a = easeAct; easeAct = null; if (!a) return;
  for (const s of a.touched) { M.keys[s] = a.orig[s].map((k) => Object.assign({}, k, { f: (k.f || []).slice() })); flagsFromKeys(s); queueWrite(s); }
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  updateEase(); redraw();
}
for (const [w, sl, fd] of [['i', 'easeIn', 'easeInF'], ['o', 'easeOut', 'easeOutF']]) {
  const slider = $(sl), field2 = $(fd);
  slider.addEventListener('pointerdown', () => {
    const bys0 = selectedBySpline(); if (!bys0.size) return;
    whenFlags([...bys0.keys()], () => { const bys = selectedBySpline(); easeAct = { bys, orig: snapshot([...bys.keys()]), begun: false, touched: new Set() }; });
  });
  slider.addEventListener('input', () => {
    if (!easeAct) return;
    easeAct.begun = true;
    for (const s of applyEase(easeAct.orig, easeAct.bys, w, Number(slider.value))) { easeAct.touched.add(s); queueWrite(s); }
    field2.value = (+Number(slider.value).toFixed(1)) + '';
    redraw();
  });
  const end = async () => {
    const a = easeAct; easeAct = null; if (!a) return;
    if (a.begun && a.touched.size) { for (const s of a.touched) flagsFromKeys(s); await commit('Ease', a.orig, [...a.touched], null, true); }
    updateEase();
  };
  slider.addEventListener('pointerup', end); slider.addEventListener('lostpointercapture', end); slider.addEventListener('change', end);
  field2.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { field2.blur(); updateEase(); return; }
    if (e.key !== 'Enter') return;
    const v = parseFloat(field2.value); field2.blur();
    const bys = selectedBySpline(); if (!isFinite(v) || !bys.size) { updateEase(); return; }
    edit('Ease', () => applyEase(snapshot([...bys.keys()]), bys, w, Math.max(0, Math.min(100, v))), [...bys.keys()]);
  });
  // drag the box: 0.5 % per pixel, live like the slider, one undo step on release
  numDrag(field2, {
    rate: (e) => 0.5 * numMul(e),
    begin: () => {
      const st = keyDragStart(); if (!st) return null;
      const p0 = parseFloat(field2.value);
      st.p0 = isFinite(p0) ? p0 : Number(slider.value); st.pct = null; st.touched = new Set();
      return st;
    },
    apply: (st, total) => {
      const pct = Math.round(Math.max(0, Math.min(100, st.p0 + total)) * 10) / 10;
      if (pct === st.pct) return;
      st.pct = pct;
      for (const s of applyEase(st.orig, st.bys, w, pct)) { st.touched.add(s); queueWrite(s); }
      field2.value = pct + ''; slider.value = pct;
      redraw();
    },
    end: async (st) => {
      if (st.touched.size) { for (const s of st.touched) flagsFromKeys(s); await commit('Ease', st.orig, [...st.touched], null, true); }
      updateEase();
    },
    cancel: (st) => { st.names = [...st.touched]; keyDragRestore(st); updateEase(); },   // only the curves it changed
  });
}

// ---------------- bottom toolbar icons ----------------
function syncBottomIcons() {
  $('bStretch').classList.toggle('on', !!UI.stretch);
  $('bEase').classList.toggle('on', !!UI.ease);
  // dimmed while there is nothing for them to act on (no keys selected); still clickable to switch the mode
  const idle = !sel.size;
  $('bStretch').style.opacity = idle && !UI.stretch ? '0.45' : '';
  $('bEase').style.opacity = idle && !UI.ease ? '0.45' : '';
}
$('bStretch').onclick = () => toggleStretch();
$('bEase').onclick = () => toggleEase();
easeBox.hidden = !UI.ease; tvBox.hidden = !!UI.ease; syncBottomIcons();
