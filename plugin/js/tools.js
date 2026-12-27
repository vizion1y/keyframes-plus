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
  ctx.fillStyle = C.stretchFill; ctx.fillRect(xa, V.RH, xb - xa, H - V.RH);
  for (const x of [xa, xb]) {
    const xr = Math.round(x);
    ctx.fillStyle = C.stretchLine; ctx.fillRect(xr - 0.5, V.RH, 1, H - V.RH);
    // grab handle at the top: lighter than the line, dark outline so it reads over keys and bars
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(xr - 4.5, V.RH + 1, 9, 18);
    ctx.fillStyle = C.stretchGrip; ctx.fillRect(xr - 3.5, V.RH + 2, 7, 16);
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
function toggleStretch() { UI.stretch = !UI.stretch; syncBottomIcons(); redraw(); }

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
  clip = { items: [], comp: M.comp }; focusS = null;
  for (const [s, ts] of bys) {
    const info = rowOfSpline(s);
    clip.items.push({ s, oid: info && info.r.oid, sub: info && info.r.sub, label: info ? info.r.label : s, tool: info && info.tool.name, keys: (M.keys[s] || []).filter((k) => ts.has(k.t)).map((k) => Object.assign({}, k, { t: k.t - t0, f: (k.f || []).slice() })) });
    if (isPathXY(s)) copyPlaces(clip.items[clip.items.length - 1], t0);
  }
}
// A path's Position keys are copied as places: Fusion takes their values from the path's points. The ease goes along as a share
// of the step to the next key
function copyPlaces(it, t0) {
  const all = curveKeysOf(it.s), times = it.keys.map((k) => k.t + t0);
  it.ease = times.map((t, n) => {
    const i = all.findIndex((x) => x.t === t), k = it.keys[n], p = all[i - 1], q = all[i + 1], part = (h, d) => (d ? h / d : 0);
    const kind = kindOf(all[i], all), type = { linear: ['Linear'], stepIn: ['StepIn'], stepOut: ['StepOut'] }[kind] || [];
    return [type, k.lt, p && k.lt != null ? part(k.lv, k.v - p.v) : null, k.rt, q && k.rt != null ? part(k.rv, q.v - k.v) : null];
  });
  const comp = M.comp;
  it.wait = flushWrites().then(() => ask('places', { s: it.s, times, comp })).catch(() => null).then((r) => { it.places = r && r.ok && r.pos ? { oid: r.oid, pos: r.pos } : null; delete it.wait; });
}
// target: undefined = what was clicked last (Ctrl+V, focusS), { s } = that control, { tool } = that tool's matching
// controls, { staticRow } = a control without keys yet, null = the copied curves themselves.
// A target that takes nothing is said so: the keys never land on the tool they came from instead.
async function pasteKeys(atT, target) {
  if (!clip || !clip.items.length) return;
  const T = atT != null ? atT : M.time, items = clip.items, comp = M.comp;
  committing++;      // copied a moment ago: an undo waits too
  try { for (const it of items) if (it.wait) await it.wait; } finally { committing--; }
  if (M.comp !== comp) return;
  const plan = new Map(), places = [];      // places: tools whose control gets a path with the copied Position keys
  const rank = new Map();         // a tool gets its own curve back, else the one with the same name, else the first that fits
  const inTool = (name) => {      // the matching controls of a tool that is listed
    const t = rows.some((r) => r.tool.name === name) && M.tools.find((x) => x.name === name); if (!t) return;
    const how = (it, r) => r.s === it.s ? 3 : r.label === it.label ? 2 : 1;
    for (const it of items) {
      const m = t.rows.filter((r) => r.oid === it.oid && r.sub === it.sub && (!isPathXY(it.s) || how(it, r) > 1)).sort((x, y) => how(it, y) - how(it, x))[0];
      if (m && !(rank.get(m.s) >= how(it, m))) { plan.set(m.s, it); rank.set(m.s, how(it, m)); }
      if (!m && isPathXY(it.s)) places.push([it, name]);
    }
  };
  const onto = (s) => {           // one control: a single curve goes onto it whatever it is, several go to their matches in its tool
    const at = rowOfSpline(s); if (!at) return;
    const xy = isPathXY(items[0].s), to = xy && !isPathXY(s) ? pathTwin(s) : s;      // Position keys go onto a path only
    if (items.length === 1) { if (to && rows.some((r) => r.tool.name === at.tool.name)) plan.set(to, items[0]); } else inTool(at.tool.name);
  };
  let empty = target && target.staticRow;
  if (target === undefined && focusS === TO_ROWS && rowSel.size) {
    const picked = rows.filter((r) => rowSel.has(rowKey(r)));
    for (const r of picked) { if (r.type === 'tool') inTool(r.tool.name); else if (r.r.s) onto(r.r.s); }
    if (picked.length === 1 && picked[0].type === 'ctrl' && !picked[0].r.s) empty = picked[0];
  } else if (target === undefined && focusS && focusS !== TO_ROWS) {
    if (focusS.startsWith(toolTarget(''))) inTool(focusS.slice(toolTarget('').length)); else onto(focusS);
  } else if (target && target.s) onto(target.s);
  else if (target && target.tool) inTool(target.tool);
  else if (!empty && clip.comp === M.comp) for (const it of items) if (rowOfSpline(it.s)) plan.set(it.s, it);   // in another comp the same names mean other tools
  if (empty && empty.r.kind === 'static') {
    const it = items.length === 1 ? items[0] : items.find((x) => (isPathXY(x.s) ? x.label === empty.r.label : x.oid === empty.r.oid && !x.sub));
    if (it && isPathXY(it.s)) places.push([it, empty.r.own, empty.r.oid]);
    else if (it) {
      const s = await animateRow(empty, it.keys[0].t + T); if (!s) return;
      M.keys[s] = [];      // the paste replaces the key animate() set
      plan.set(s, it); focusS = s;
    }
  }
  const go = [], placed = new Set();      // Position keys: each one is a point of the path, which Fusion makes
  const taken = new Set();                // the controls that get a path: one each
  const put = (it, to) => {
    const r = it.places; if (!r) return;
    const w = to(r), ctrl = w.tool && w.tool + '\n' + w.oid; if (ctrl && taken.has(ctrl)) return;
    const keys = it.keys.map((k, i) => r.pos[i] && [k.t + T, ...r.pos[i], ...it.ease[i]]).filter(Boolean);
    if (keys.length) { placed.add(it); if (ctrl) taken.add(ctrl); go.push({ label: it.label, keys, ...w }); }
  };
  for (const [s, it] of [...plan]) {
    if (!isPathXY(s) && !isPathXY(it.s)) continue;
    plan.delete(s);
    if (isPathXY(s) && isPathXY(it.s)) put(it, () => ({ s }));
  }
  places.sort((a, b) => (b[0].tool === b[1]) - (a[0].tool === a[1]));      // a tool gets its own keys back
  for (const [it, tool, oid] of places) put(it, (r) => ({ tool, oid: oid || r.oid }));
  const used = new Set([...plan.values(), ...placed]), left = items.filter((it) => !used.has(it));
  if (!plan.size && !go.length) { flashStatus('Nothing matching to paste onto', 2500); return; }
  const label = (it) => it.sub === 'Displacement' && !isPathXY(it.s) && [...placed].some((x) => x.label === it.label) ? it.sub : it.label + (items.some((x) => x !== it && x.label === it.label) && it.tool ? ' (' + it.tool + ')' : '');
  if (left.length) flashStatus('Not pasted: ' + [...new Set(left.map(label))].join(', '), 2500);
  const names = [...plan.keys()];
  const r = await edit('Paste keys', () => {
    sel.clear();
    for (const [s, item] of plan) {
      const add = item.keys.map((k) => Object.assign({}, k, { uid: null, t: k.t + T, f: (k.f || []).slice() }));
      const at = new Set(add.map((k) => k.t));
      M.keys[s] = (M.keys[s] || []).filter((k) => !at.has(k.t)).concat(add).sort((a, b) => a.t - b.t);
      for (const k of add) sel.add(id(s, k.t));
    }
    return names;
  }, names, go);
  if (r && r.unplaced) flashStatus(r.unplaced.length === go.length && !names.length ? 'Nothing matching to paste onto' : 'Not pasted: ' + [...new Set(r.unplaced)].join(', '), 2500);
}

// ---------------- ease in / out sliders (Ctrl+T) ----------------
const easeBox = $('easeBox'), tvBox = $('tvBox');
function toggleEase() { UI.ease = !UI.ease; save('ui', UI); easeBox.hidden = !UI.ease; tvBox.hidden = !!UI.ease; syncBottomIcons(); updateEase(); }
function neighbours(s, t) { const ks = curveKeysOf(s); const i = ks.findIndex((k) => k.t === t); return { k: ks[i], p: ks[i - 1], n: ks[i + 1] }; }
const isLin = (k) => (k.f || []).includes('Linear');
// does the curve leave / reach key k on the straight line to its neighbour o? Between two such ends the length of the
// handles changes nothing. Equal values count only for Linear keys: a flat key can be eased before its value is set.
function straightTo(k, o) {
  if (isLin(k)) return true;
  const [ht, hv] = o.t < k.t ? [k.lt, k.lv] : [k.rt, k.rv]; if (ht == null || o.v === k.v) return false;
  const y = (o.v - k.v) / (o.t - k.t) * ht;
  return Math.abs(hv - y) <= 1e-3 * Math.abs(y);
}
const straight = (a, b) => straightTo(a, b) && straightTo(b, a);
function easeOf(s, t) {
  let { k, p, n } = neighbours(s, t); if (!k) return null;
  if (p && straight(p, k)) p = null;
  if (n && straight(k, n)) n = null;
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
    // a path row's neighbours are on its twin row too (one curve in Fusion)
    const tw = pathTwin(s), whole = (l) => tw ? l.concat(orig[tw] || M.keys[tw] || []).sort((a, b) => a.t - b.t) : l;
    const all = whole(ks), was = whole(orig[s]);
    let changed = false;
    ks.forEach((k) => {
      if (!ts.has(k.t)) return;
      const i = all.indexOf(k), p = all[i - 1], n = all[i + 1];
      const j = which === 'i' ? i - 1 : i + 1, o = all[j]; if (!o || straight(was[i], was[j])) return;
      // like Fusion's own ease: the value sets only the handle's length in time (percent of the way to the
      // neighbour key); the handle keeps its angle. A vertical handle has no time length to change, so it stays.
      // A Linear key's handles point straight at its neighbours. It loses the Linear mark, which ignores handles.
      if (isLin(k)) {
        k.f = k.f.filter((x) => x !== 'Linear');
        if (p) { const len = k.lt ? Math.abs(k.lt) : (k.t - p.t) / 3; k.lt = -len; k.lv = -len * (k.v - p.v) / (k.t - p.t); }
        if (n) { const len = k.rt ? Math.abs(k.rt) : (n.t - k.t) / 3; k.rt = len; k.rv = len * (n.v - k.v) / (n.t - k.t); }
      }
      const [ht, hv, dir] = which === 'i' ? [k.lt, k.lv, -1] : [k.rt, k.rv, 1];
      if (ht != null && Math.abs(ht) < 1e-6) return;
      const x = dir * Math.max(0.001, (pct / 100) * Math.abs(o.t - k.t)), y = ht ? x * hv / ht : 0;
      if (which === 'i') { k.lt = x; k.lv = y; } else { k.rt = x; k.rv = y; }
      changed = true;
    });
    if (!changed) continue;   // no neighbour on that side, or a straight line: nothing to ease, leave the curve alone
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
    const bys0 = selectedBySpline(); if (!bys0.size || slider.disabled) return;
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
  $('bStretch').style.opacity = idle && !UI.stretch ? '0.7' : '';
  $('bEase').style.opacity = idle && !UI.ease ? '0.7' : '';
}
$('bStretch').onclick = () => toggleStretch();
$('bEase').onclick = () => toggleEase();
easeBox.hidden = !UI.ease; tvBox.hidden = !!UI.ease; syncBottomIcons();
