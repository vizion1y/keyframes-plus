// Keyframes panel (by vizion1y) - Talking to Fusion: applying updates, writing keys, undo steps, the write check
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- data from Fusion ----------------
function attachFlags(s) {
  const fl = M.flags[s] || {};
  for (const k of M.keys[s] || []) k.f = fl[k.t] || [];
}

function applyTick(r) {
  if (!r.ok) {
    M.err = r.err;
    // Resolve runs but its scripting answers nothing: External scripting is off (first run). Shown in the middle,
    // once it has lasted a few seconds (Resolve still starting gives the same answer for a moment).
    if (/scriptapp\('Resolve'\) returned nothing/.test(r.err || '')) {
      scriptOffSince = scriptOffSince || performance.now();
      if (performance.now() - scriptOffSince > 4000) { scriptHint = true; baseStatus('tick', ''); setStatus(shownStatus()); }
      return;
    }
    baseStatus('tick', /^Python not found/.test(r.err || '') ? r.err : 'Fusion: ' + r.err); return;
  }
  if (scriptHint || scriptOffSince) { scriptHint = false; scriptOffSince = 0; setStatus(shownStatus()); }
  // Resolve is busy or switching comps: the worker leaves Fusion alone for a moment, everything stays as it is shown
  if (r.hold && r.comp === undefined) return;
  let dirty = !!M.err, moved = false;
  if (r.comp === null) { if (M.comp !== null) { M.comp = null; M.tools = []; M.keys = {}; M.flags = {}; sel.clear(); resetCompState(); buildRows(); } baseStatus('tick', 'No Fusion comp open'); redraw(); return; }
  if (r.comp !== M.comp) { M.comp = r.comp; M.keys = {}; M.flags = {}; sel.clear(); fitted = false;
    resetCompState(); for (const k in INP) delete INP[k]; inpEdits++; loadShy(); loadHid(); setStatus(shownStatus()); }      // a message in the middle goes to the status line
  M.err = null;
  if (r.fps) fps = r.fps;
  if (typeof r.playing === 'boolean' && r.playing !== playing) { dirty = true; playing = r.playing; if (playing) { tRecv = performance.now(); requestAnimationFrame(playLoop); } }
  if (typeof r.time === 'number' && r.time !== M.time) {
    if (playing) { const d = r.time - M.time; if (Math.abs(d) < 5) playDir = d > 0 ? 1 : -1; }
    M.time = r.time; tRecv = performance.now(); follow(); dirty = moved = true;
  }
  if (r.sel) M.sel = r.sel;
  if (r.struct) { const was = M.tools; M.tools = r.struct; followCurves(was); }
  if (r.range) rangeKnown = true;
  if (r.range && JSON.stringify(r.range) !== JSON.stringify(M.range)) {
    // a comp that just opened has Fusion's own 0 to 1000 until Resolve sets the clip's length: show that one, unless someone zoomed
    if ((r.range[0] !== M.range[0] || r.range[1] !== M.range[1]) && V.ppf === fitPpf) fitted = false;
    M.range = r.range; regCache = null; dirty = true;
  }
  if (r.markers && JSON.stringify(r.markers) !== JSON.stringify(M.markers)) { M.markers = r.markers; dirty = true; }
  let tlChanged = false;
  const tlBusy = (act && act.type === 'trim') || performance.now() - lastTrimLocal <= 500 || pendTrim.size || trimWriting || trimCommits;      // or bars from before the trim would come back
  if (r.tl && !tlBusy) { M.tl = r.tl; tlChanged = true; regCache = null; tlMissed = false; }
  else if (r.tl) tlMissed = true;      // the worker sends bars only when they change: ask for these again
  else if (tlMissed && !tlBusy) { tlMissed = false; tlNow = true; }
  const tnow = performance.now();
  if (r.keys) for (const s in r.keys) {
    if ((act && act.type === 'drag' && act.splines.includes(s)) || (lastLocal[s] != null && tnow - lastLocal[s] < 500)) { resyncNames.add(s); continue; }
    const old = M.keys[s];
    M.keys[s] = r.keys[s].map((k) => ({ uid: ++uidCounter, t: k[0], v: k[1], lt: k[2], lv: k[3], rt: k[4], rv: k[5], f: [] }));
    attachFlags(s);
    // after undo / redo the same keys stay selected, also when they moved: same count, so the n-th key is the n-th key
    if (undoSel && undoSel.until > tnow && old && old.length === M.keys[s].length) {
      const idx = []; old.forEach((k, i) => { if (sel.has(id(s, k.t))) { idx.push(i); sel.delete(id(s, k.t)); } });
      for (const i of idx) sel.add(id(s, M.keys[s][i].t));
    }
  }
  if (r.flags) for (const s in r.flags) {
    const m = {}; for (const t in r.flags[s]) m[Number(t)] = r.flags[s][t];
    M.flags[s] = m;
    if (!(act && act.type === 'drag' && act.splines.includes(s))) attachFlags(s);
  }
  if (r.struct || r.sel || tlChanged) { buildRows(); dirty = true; }
  if (r.keys || r.flags) {
    dirty = true;
    // drop selection entries whose keys no longer exist
    for (const x of [...sel]) { const [s, t] = splitId(x); if (!(M.keys[s] || []).some((k) => k.t === t)) sel.delete(x); }
  }
  // opening the panel or switching comps always shows the render range; only the vertical scroll is kept
  if (!fitted && M.range[0] != null && W > 0) { const y0 = restoreView() ? V.y0 : 0; fitRender(); V.y0 = y0; fitPpf = V.ppf; fitted = true; dirty = true; }
  takeKept();
  baseStatus('tick', '');
  if (dirty || readT) redrawRead(r.reading && !moved);
}
// While a comp that just opened is being read, its keys come in many small parts. Each picture takes time of Resolve's
// interface thread, which answers the reading too: ten a second are enough then. What the user does is drawn at once
let readT = null, readAt = -Infinity;
function redrawRead(reading) {
  const wait = reading && !act ? readAt + 100 - performance.now() : 0;
  if (wait > 0) { readT = readT || setTimeout(() => redrawRead(false), wait); return; }
  clearTimeout(readT); readT = null; readAt = performance.now(); redraw();
}

// everything that belongs to the comp the panel was showing. Nothing queued for the old comp may reach the new one:
// curve names repeat across comps (the worker also refuses edits tagged with another comp)
function resetCompState() {
  rowSel.clear(); rowAnchor = null; rowCur = null; focusS = null;
  act = null; easeAct = null;                         // a drag or slider of the old comp: dropped, nothing written
  pend.clear(); pendTrim.clear();                     // queued preview writes of the old comp
  for (const k in expectSeq) expectSeq[k]++;          // pending "did Fusion take it" checks
  for (const k in lastLocal) delete lastLocal[k];
  resyncNames.clear();
  M.tl = []; regCache = null; tlNow = true;           // the new comp's bars come with the next timeline pass
}
function follow() {
  if (!UI.follow || (act && (act.type === 'scrub' || (act.type === 'drag' && !act.nudge)))) return;
  const a = tOf(TX()), b = tOf(W), span = b - a;
  if (playing) {
    // keep the playhead at a fixed spot and let the timeline slide underneath it
    const t = dispTime(), anchor = playDir > 0 ? 0.75 : 0.25;
    if ((playDir > 0 && t > a + span * anchor) || (playDir < 0 && t < a + span * anchor)) V.f0 = t - span * anchor;
    if (t < a || t > b) V.f0 = t - span * anchor;
    return;
  }
  if (M.time < a || M.time > b - 1) V.f0 = M.time - span * 0.1;
}

// every 30 ms while Resolve or the panel is in use; while nobody touches them (the worker says so) or the panel is not
// on screen only a few times a second, until the main process reports activity
// while a new comp is read one answer follows the other (not when hidden, except for a page that has just started: it is about to show)
let tlMissed = false;
let rangeKnown = false;         // the comp's range has come, not only the one it starts with
const PAGE = Math.random();     // the worker only sends what changed: a page it doesn't know has nothing yet and gets everything
let msPoll = 0, loopT = null, lastLive = 0;   // lastLive: when Fusion could last have changed
async function loop() {
  loopT = null;
  let wait = 250;
  const t0 = performance.now(), askTl = tlNow, trimAt = lastTrimLocal;
  // bars asked for once a trim is completely written are the real ones, no need to wait
  const settled = askTl && !(act && act.type === 'trim') && !pendTrim.size && !trimWriting && !committing;
  tlNow = false;     // set again while the tick is on its way: the next one asks
  try {
    const r = await ask('tick', { page: PAGE, visible: visibleSplines(), timeline: isTL() || tlOnce, search: !!searchQ.trim(), tlNow: askTl, rows: isTL() ? visibleTools() : [], hidden: !panelShown, busy: !!(act || easeAct || writing || committing) });
    if (!r.ok || r.hold) tlNow = tlNow || askTl;
    else if (settled && lastTrimLocal === trimAt) lastTrimLocal = -Infinity;
    applyTick(r);
    if (r.ok) {
      if (!r.idle) lastLive = performance.now();
      wait = r.reading && (panelShown || performance.now() < 10000) ? 5 : r.playing && panelShown ? 8 : !panelShown ? (r.due ? 100 : 1000) : r.idle && !r.due ? 250 : 30;
    }
    msPoll = msPoll * 0.9 + (performance.now() - t0) * 0.1;
    if (resyncNames.size && !(act && act.type === 'drag') && !writing && !pend.size) {
      const names = [...resyncNames].filter((s) => performance.now() - (lastLocal[s] || 0) > 500);
      if (names.length) { names.forEach((s) => resyncNames.delete(s)); ask('resync', { names }); }
    }
  } catch (e) { tlNow = tlNow || askTl; baseStatus('tick', String(e)); }
  loopT = setTimeout(loop, wait);
}
function wake() { if (loopT) { clearTimeout(loopT); loop(); } }
window.kf.onWake(() => { if (panelShown) wake(); });

// ---------------- writing ----------------
const pend = new Set(); let writing = false;
function queueWrite(s) { pend.add(s); lastLocal[s] = performance.now(); pump(); }
async function pump() {
  if (writing || !pend.size) return;
  writing = true;
  const names = [...pend]; pend.clear();
  const writes = names.map((s) => ({ s, keys: (M.keys[s] || []).map((k) => [k.t, k.v, k.lt, k.lv, k.rt, k.rv, k.f || []]) }));
  const r = await ask('setkeys', { writes, comp: M.comp });
  if (!r.ok) showWarn('Write failed: ' + r.err);
  const t = performance.now(); for (const s of names) lastLocal[s] = t;
  writing = false;
  pump();
}
async function flushWrites() { while (writing || pend.size) { pump(); await new Promise((r) => setTimeout(r, 4)); } }

function flagsFromKeys(s) { const m = {}; for (const k of M.keys[s] || []) if (k.f && k.f.length) m[k.t] = k.f.slice(); M.flags[s] = m; }

// one undo step for a whole edit
function flagsReady(names) {
  return !names.some((s) => !M.flags[s]);
}
// one fresh read of all timeline bars, for edits outside Timeline mode
let tlOnce = false;
async function readBars() {
  const comp = M.comp, t0 = performance.now();
  while (performance.now() - lastTrimLocal < 520) await new Promise((r) => setTimeout(r, 20));   // bars are ignored right after a trim
  const old = M.tl;
  tlOnce = tlNow = true; wake();
  while (M.tl === old && M.comp === comp && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 20));
  tlOnce = false;
  if (M.tl === old && M.comp === comp) showWarn('Fusion has not sent the trims yet');
  return M.tl !== old && M.comp === comp;
}
// interactive starts (drags, trims, sliders): start as soon as the key types are there, if the button is still held
let btnDown = false;
window.addEventListener('mousedown', (e) => { if (e.button === 0) btnDown = true; }, true);
window.addEventListener('mouseup', (e) => { if (e.button === 0) btnDown = false; }, true);
window.addEventListener('blur', () => { btnDown = false; });
function whenFlags(names, start) {
  if (flagsReady(names)) { start(); return; }
  flashStatus('Reading key types…', 1500);
  waitFlags(names).then((ok) => { if (ok && btnDown && !act && !easeAct) { flashStatus('', 1); start(); } });
}
// key types are read a moment after the keys: wait for them (up to 5 s) instead of asking the user to try again
async function waitFlags(names) {
  const t0 = performance.now();
  while (!flagsReady(names)) {
    if (performance.now() - t0 > 5000) { showWarn('Fusion has not sent the key types yet'); return false; }
    await new Promise((r) => setTimeout(r, 30));
  }
  return true;
}
// ---------------- undo: Fusion's own history ----------------
// every panel action is written as ONE undoable Fusion step (worker "commit"); Ctrl+Z here = Ctrl+Z in Fusion
const ser = (k) => [k.uid != null ? k.uid : null, k.t, k.v, k.lt, k.lv, k.rt, k.rv, (k.f || []).slice()];
// commits still running: undo / redo waits for them, so it never reaches Fusion before the step it should undo
let committing = 0, trimCommits = 0;      // trimCommits: those with trims
async function commit(name, before, touched, trims, restore, places) {      // places: pasted Position keys (kfworker.py, path_paste)
  const items = [...new Set(touched)].map((s2) => ({ s: s2, orig: (before[s2] || []).map(ser), final: (M.keys[s2] || []).map(ser) }));
  if (!items.length && !(trims && trims.length) && !(places && places.length)) return;
  const comp = M.comp;   // the comp this edit was made in, taken before anything is awaited
  const cut = trims && trims.length ? 1 : 0;
  committing++; trimCommits += cut;
  try {
  await flushWrites(); await flushTrims();
  const r = await ask('commit', { name, items, trims: trims || [], restore: !!restore, comp, ...(places && places.length ? { places } : {}) });
  if (M.comp !== comp) return;   // switched comps meanwhile: nothing here belongs to the comp now shown
  if (r.ok && r.renamed) { renameCurves(r.renamed); for (const it of items) if (r.renamed[it.s]) it.s = r.renamed[it.s]; }
  if (!r.ok) showWarn('Fusion refused "' + name + '": ' + r.err);
  else for (const it of items) expectFromFusion(it.s, name, it.final);
  const t = performance.now(); for (const it of items) lastLocal[it.s] = t;
  for (const it of items) { resyncNames.add(it.s); for (const k of M.keys[it.s] || []) if (k.uid == null) k.uid = ++uidCounter; }
  if (cut) { lastTrimLocal = t; tlNow = true; }
  return r;
  } finally { committing--; trimCommits -= cut; }
}
// a path curve the worker replaced by an edited copy (deleted keys, key types of Position keys) has a new name: Fusion's
// undo brings the old curve back only under its own, free name. Keys, selections and rows follow it.
function renameCurves(map) {
  for (const o in map) {
    const n = map[o];
    if (M.keys[o]) { M.keys[n] = M.keys[o]; delete M.keys[o]; }
    if (M.flags[o]) { M.flags[n] = M.flags[o]; delete M.flags[o]; }
    if (lastLocal[o] != null) { lastLocal[n] = lastLocal[o]; delete lastLocal[o]; }
    if (resyncNames.delete(o)) resyncNames.add(n);
  }
  for (const t of M.tools) for (const r of t.rows || []) if (r.s && map[r.s]) r.s = map[r.s];
  pathSetOf = null;
  sel = new Set([...sel].map((x) => { const [s2, t] = splitId(x); return map[s2] ? id(map[s2], t) : x; }));
  rowSel = new Set([...rowSel].map((k) => k.startsWith('ctrl:') && map[k.slice(5)] ? 'ctrl:' + map[k.slice(5)] : k));
  if (focusS && map[focusS]) focusS = map[focusS];
  if (act && act.selOrig) {      // a drag that goes on
    act.splines = act.splines.map((s) => map[s] || s);
    act.selOrig = new Map([...act.selOrig].map(([s, ts]) => [map[s] || s, ts]));
    act.orig = Object.fromEntries(Object.entries(act.orig).map(([s, ks]) => [map[s] || s, ks]));
  }
  if (clip && clip.comp === M.comp) for (const it of clip.items) if (map[it.s]) it.s = map[it.s];
}
// the same for a curve replaced outside the panel (another tool, undo / redo in Fusion): a control whose curve is gone
// and that now has one under a new name keeps its keys and their selection; keys that no longer exist are dropped after
// the new curve is read. Usually found by the input the curve drives, else (a whole path was replaced) by its row.
function followCurves(was) {
  const list = (tools) => { const l = []; for (const t of tools) for (const r of t.rows || []) if (r.s) l.push([r.s, 'i|' + r.own + '|' + r.oid + '|' + (r.path || ''), 'r|' + t.name + '|' + r.label + '|' + r.sub + '|' + (r.path || '')]); return l; };
  const before = list(was), now = list(M.tools), had = new Set(before.map((x) => x[0])), has = new Set(now.map((x) => x[0]));
  if (before.every((x) => has.has(x[0]))) return;
  const at = new Map();
  for (const [s, input, row] of now) if (!had.has(s)) for (const k of [input, row]) at.set(k, at.has(k) && at.get(k) !== s ? null : s);   // null: not clear which
  const map = {};
  for (const [s, input, row] of before) if (!has.has(s)) { const n = at.get(input) || at.get(row); if (n) map[s] = n; }
  if (Object.keys(map).length) renameCurves(map);
}
// ---- after every edit: check that Fusion really has what the panel wrote (its scripting has quirks that can
// silently undo a write). Only real differences count: missing / extra keys, wrong frame, clearly different
// value or key type. Handle lengths are ignored, Fusion may limit them.
const expectSeq = {};
function expectFromFusion(s2, name, final) {
  const id = (expectSeq[s2] || 0) + 1; expectSeq[s2] = id;
  // new keys (no id yet) get their type from Fusion (e.g. a key added between Linear keys becomes Linear): don't judge it
  const want = final.map((k) => ({ t: k[1], v: k[2], f: k[0] == null ? null : typeSet(k[7]) }));
  setTimeout(() => {
    if (expectSeq[s2] !== id || (act && act.type === 'drag') || performance.now() - (lastLocal[s2] || 0) < 1000) return;   // edited again meanwhile
    const got = (M.keys[s2] || []).map((k) => ({ t: k.t, v: k.v, f: typeSet(k.f) }));
    const vals = want.map((k) => k.v), span = Math.max(1e-6, Math.max(...vals, 0) - Math.min(...vals, 0));
    const bad = got.length !== want.length || want.some((w, i) => { const g = got[i];
      return !g || Math.abs(g.t - w.t) > 1e-3 || Math.abs(g.v - w.v) > 1e-4 * span + 1e-6 || (w.f !== null && g.f !== w.f); });
    if (bad) showWarn('Fusion did not take "' + name + '" on ' + splineLabel(s2) + ' completely. Check the curve.');
  }, 1600);
}
const typeSet = (f) => (f || []).filter((x) => x === 'Linear' || x === 'StepIn' || x === 'StepOut').sort().join('+');
function splineLabel(s2) { for (const t of M.tools) for (const r of t.rows || []) if (r.s === s2) return t.name + ' · ' + r.label; return s2; }
let warnT = null;
function showWarn(text) {
  const el = $('warn'); el.textContent = text; el.title = text; el.hidden = false;   // full text on hover when cut off
  clearTimeout(warnT); warnT = setTimeout(() => { el.hidden = true; }, 8000);
}
$('warn').addEventListener('click', () => { $('warn').hidden = true; });

// undo / redo run one after another; each waits for running saves and checks again when its turn comes
let undoChain = Promise.resolve();
function undoRedo(which) {
  if (act || easeAct) return undoChain;   // never undo underneath a running drag
  const comp = M.comp;
  undoChain = undoChain.then(() => undoRedoNow(which, comp)).catch(() => {});
  return undoChain;
}
let undoSel = null;
async function undoRedoNow(which, comp) {
  while (committing) await new Promise((r) => setTimeout(r, 5));
  if (act || easeAct || M.comp !== comp || !M.comp) return;   // a new drag or another comp since the key press
  await flushWrites(); await flushTrims();
  for (const k in expectSeq) expectSeq[k]++;   // the edit being undone is no longer expected to be in Fusion
  const name = which === 'undo' ? 'Undo' : 'Redo';
  // Fusion can be slow (a heavy comp): after 10 s say it is still running, and finish normally when the answer comes
  const slow = setTimeout(() => flashStatus(name + ' still running…', 60000), 10000);
  const r = await ask(which);
  clearTimeout(slow); flashStatus('', 1);
  if (!r.ok) { showWarn(name + ' failed: ' + r.err); return; }
  // everything may have changed: take Fusion's state as it is now
  for (const k in lastLocal) delete lastLocal[k];
  // the bars that moved come with the answer: the timeline pass that follows takes a moment
  if (r.bars && !act && M.comp === comp) for (const e of M.tl) { const b = r.bars[e.name]; if (b) { if (b[2]) setLocalTrim(e, { s: b[0], e: b[1], gen: true }); else { [e.e0, e.e1] = b; regCache = null; } } }
  lastTrimLocal = -Infinity; tlNow = true; undoSel = { until: performance.now() + 3000 };   // keys stay selected (pruned when gone)
  staleInputs(Object.keys(INP));
  redraw();
}
const undo = () => undoRedo('undo'), redo = () => undoRedo('redo');

async function edit(name, fn, names, places) {
  if (names && !(await waitFlags(names))) return;
  await flushWrites();
  const before = snapshot(names || Object.keys(M.keys));
  const touched = fn();
  for (const s2 of touched) flagsFromKeys(s2);
  redraw();
  const r = await commit(name, before, touched, null, false, places);
  redraw();
  return r;
}

// expand / collapse: the selected tools (also the tools of selected control rows), or every tool if none is selected.
// If any of them is closed they all open, otherwise they all close.
function toggleExpand(all) {
  let names = all ? [] : [...new Set(rows.filter((r) => rowSel.has(rowKey(r))).map((r) => r.tool.name))];
  if (!names.length) names = withKids(rows.filter((r) => r.type === 'tool').map((r) => r.tool.name));
  if (!names.length) return;
  const open = names.some((n) => !expanded[n]);
  for (const n of names) expanded[n] = open;
  save('expanded', expanded);
  // keep the selection on the tool rows when closing
  if (!open) { const keep = new Set(); for (const k of rowSel) { const r = rows.find((x) => rowKey(x) === k); if (r) keep.add('tool:' + r.tool.name); } rowSel = keep; }
  buildRows(); redraw();
}
// arrow keys in the name column: d = -1 / +1 one row, -Infinity / Infinity first / last row; extend keeps the anchor
function moveRowSel(d, extend) {
  if (!rows.length) return;
  let cur = rowCur != null && rowCur < rows.length && rowSel.has(rowKey(rows[rowCur])) ? rowCur : -1;
  if (cur < 0) { const idx = rows.map((r, i) => (rowSel.has(rowKey(r)) ? i : -1)).filter((i) => i >= 0); cur = idx.length ? (d < 0 ? idx[0] : idx[idx.length - 1]) : -1; }
  let to = d === -Infinity ? 0 : d === Infinity ? rows.length - 1 : cur < 0 ? (d > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, cur + d));
  if (extend) {
    if (rowAnchor == null || rowAnchor >= rows.length) rowAnchor = cur < 0 ? to : cur;
    rowSel = new Set(); pickRange(rowAnchor, to);
  } else { rowSel = new Set([rowKey(rows[to])]); rowAnchor = to; }
  rowCur = to;
  focusS = TO_ROWS;
  // keep the row on screen
  const top = to * V.ROW, view = H - V.RH - SB - 6;
  if (top < V.y0) V.y0 = top; else if (top + V.ROW > V.y0 + view) V.y0 = top + V.ROW - view;
  redraw();
}

function selectedBySpline() {
  const m = new Map();
  for (const x of sel) { const [s, t] = splitId(x); if (!m.has(s)) m.set(s, new Set()); m.get(s).add(t); }
  return m;
}

// transform selected keys starting from a snapshot; fn(key copy) returns the new key
// keepEase: keep every handle's ease (its time length as a share of the gap to the neighbour key) and its angle
// when keys move, like Fusion does; otherwise a flattened key dragged closer to a neighbour changes its easing
function easeShares(list) {
  const m = new Map();
  list.forEach((k, i) => {
    const p = list[i - 1], n = list[i + 1];
    m.set(k.t, {
      l: p && k.lt != null && Math.abs(k.lt) > 1e-6 ? { f: -k.lt / (k.t - p.t), s: k.lv / k.lt } : null,
      r: n && k.rt != null && Math.abs(k.rt) > 1e-6 ? { f: k.rt / (n.t - k.t), s: k.rv / k.rt } : null,
    });
  });
  return m;
}
function transformFrom(orig, selOrig, fn, keepEase) {
  const touched = [];
  const newSel = new Set();
  for (const s in orig) {
    const st = selOrig.get(s) || new Set();
    const byT = new Map();
    for (const k of orig[s]) if (st.has(k.t)) { const n = fn(Object.assign({}, k, { f: (k.f || []).slice() })); n._o = k.t; byT.set(n.t, n); }
    const moved = [...byT.values()];
    const mt = new Set(moved.map((k) => k.t));
    const stay = orig[s].filter((k) => !st.has(k.t) && !mt.has(k.t)).map((k) => Object.assign({}, k, { _o: k.t }));
    M.keys[s] = stay.concat(moved).sort((a, b) => a.t - b.t);
    if (keepEase && !pathTwin(s)) {
      const shares = easeShares(orig[s]), ks = M.keys[s];
      ks.forEach((k, i) => {
        const e = shares.get(k._o); if (!e) return;
        const p = ks[i - 1], n = ks[i + 1];
        // Linear keys keep pointing along the (new) straight line, all others keep their angle
        const lin = (k.f || []).includes('Linear');
        if (e.l && p) { const len = Math.min(1, e.l.f) * (k.t - p.t), sl = lin ? (k.v - p.v) / (k.t - p.t) : e.l.s; k.lt = -len; k.lv = -len * sl; }
        if (e.r && n) { const len = Math.min(1, e.r.f) * (n.t - k.t), sl = lin ? (n.v - k.v) / (n.t - k.t) : e.r.s; k.rt = len; k.rv = len * sl; }
      });
    }
    for (const k of moved) newSel.add(id(s, k.t));
    touched.push(s);
  }
  // a path curve (two rows, one curve in Fusion): handles as Fusion keeps them when a key moves (measured): each
  // handle keeps its share of the gap to the neighbour, across both rows, and its value offset. Linear keys follow the line.
  if (keepEase) for (const s in orig) {
    const tw = pathTwin(s); if (!tw) continue;
    const old = orig[s].concat(orig[tw] || M.keys[tw] || []).sort((a, b) => a.t - b.t);
    const now = (M.keys[s] || []).concat(M.keys[tw] || []).sort((a, b) => a.t - b.t);
    const gap = new Map();
    old.forEach((k, i) => gap.set(k.t, [old[i - 1] ? k.t - old[i - 1].t : null, old[i + 1] ? old[i + 1].t - k.t : null]));
    for (const k of M.keys[s] || []) {
      const g = gap.get(k._o); if (!g) continue;
      const i = now.indexOf(k), p = now[i - 1], n = now[i + 1];
      const lin = (k.f || []).includes('Linear');
      if (k.lt != null && p && g[0]) { k.lt = k.lt * (k.t - p.t) / g[0]; if (lin) k.lv = k.lt * (k.v - p.v) / (k.t - p.t); }
      if (k.rt != null && n && g[1]) { k.rt = k.rt * (n.t - k.t) / g[1]; if (lin) k.rv = k.rt * (n.v - k.v) / (n.t - k.t); }
    }
  }
  for (const x of sel) { const [s] = splitId(x); if (!orig[s]) newSel.add(x); }
  sel = newSel;
  return touched;
}
function moveFrom(orig, selOrig, dt) { return transformFrom(orig, selOrig, (k) => { k.t += dt; return k; }, true); }

function snapshot(names) { const o = {}; for (const s of names) o[s] = (M.keys[s] || []).map((k) => Object.assign({}, k, { f: (k.f || []).slice() })); return o; }

// ---------------- the key selection, for other tools ----------------
// The selected keys are kept in selection.json in the settings folder (main.js writes it), so another tool can work on
// them. Written only when they change, and never in the middle of an edit: the times are the ones Fusion has.
let shareT = null, shared = '';
function shareSelSoon() { if (!shareT) shareT = setTimeout(shareSel, playing ? 200 : 50); }
function shareSel() {
  shareT = null;
  if (act || easeAct || writing || committing || pend.size) { shareSelSoon(); return; }
  const by = new Map();
  for (const [s, ts] of selectedBySpline()) {
    const real = isPathXY(s) ? pathTwin(s) : s, xy = real !== s;   // "#xy" is only the panel's name for a path's Position keys
    if (!by.has(real)) by.set(real, { keys: [], positionKeys: [] });
    const c = by.get(real); c.keys.push(...ts); if (xy) c.positionKeys.push(...ts);
  }
  const curves = [], asc = (a, b) => a - b;
  if (by.size) for (const t of M.tools) for (const r of t.rows || []) {
    const c = by.get(r.s); if (!c) continue;
    by.delete(r.s);
    curves.push({ curve: r.s, tool: r.own, input: r.oid, keys: c.keys.sort(asc), positionKeys: c.positionKeys.sort(asc) });
  }
  const comp = M.comp || '', i = comp.lastIndexOf('|'), clip = comp.slice(i + 1), name = comp.slice(0, Math.max(0, i));
  const o = { comp: M.comp ? { clip: clip === 'None' ? null : clip, name: name === 'None' ? '' : name } : null, visible: panelShown, curves };
  const k = JSON.stringify(o);
  if (k !== shared) { shared = k; window.kf.shareSelection(o); }
}
