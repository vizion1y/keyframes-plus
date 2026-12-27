// Keyframes panel (by vizion1y) - Navigation, stagger, hover info, rename, per-comp view, mini curves, adding keys
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- extras ----------------
// keys of the selected rows, otherwise of all shown rows
function navTimes() {
  const set = new Set();
  const src = shownSel().length ? rows.filter((r) => rowSel.has(rowKey(r))) : rows;
  for (const r of src) for (const t of keyTimesOfRow(r)) set.add(t);
  return [...set].sort((a, b) => a - b);
}
function jumpKey(dir) {
  const ts = navTimes(); if (!ts.length) return;
  const t = dir < 0 ? ts.filter((x) => x < M.time - 1e-6).pop() : ts.find((x) => x > M.time + 1e-6);
  if (t != null) scrubTo(t);
}
// Quick nudges count as one drag: they start from the same keys, so a key that is only passed stays, and become one undo
// step a moment after the last one (or with the next click or other key; see input.js)
const NUDGE_MS = 800;
let nudgeT = null;
function nudgeBy(d) {
  const a = act; a.dt += d;
  for (const s of moveFrom(a.orig, a.selOrig, a.dt)) queueWrite(s);
  redraw();
  clearTimeout(nudgeT); nudgeT = setTimeout(() => { if (act === a) finishAct(); }, NUDGE_MS);
}
function nudge(d) {
  if (act && act.nudge) { nudgeBy(d); return; }
  const bys = selectedBySpline(), names = [...bys.keys()];
  if (bys.size && flagsReady(names)) {
    act = { type: 'drag', nudge: true, dt: 0, moved: true, splines: names, selOrig: bys, orig: snapshot(names) };
    nudgeBy(d); return;
  }
  if (bys.size) { edit('Nudge keys', () => moveFrom(snapshot([...bys.keys()]), bys, d), [...bys.keys()]); return; }
  // no keys selected: in timeline mode nudge the selected bars (with their keys)
  if (isTL()) { const r = rows.find((x) => x.type === 'tool' && x.tl && rowSel.has(rowKey(x))); if (r) shiftTools(shownSel().filter((k) => k.startsWith('tool:')).map((k) => k.slice(5)), () => d, 'Nudge tools'); }
}
function zoomToSelection() {
  let a = Infinity, b = -Infinity;
  for (const x of sel) { const t = splitId(x)[1]; a = Math.min(a, t); b = Math.max(b, t); }
  if (!isFinite(a)) for (const r of rows) if (r.tl && rowSel.has(rowKey(r))) { const [b0, b1] = barOf(r.tl); if (b1 >= b0) { a = Math.min(a, b0); b = Math.max(b, b1 + 1); } }
  if (!isFinite(a)) { fit(); return; }
  const span = Math.max(4, b - a);
  V.ppf = Math.min(PPF_MAX, Math.max(PPF_MIN, (TW() - 60) / span));
  V.f0 = a - 30 / V.ppf;
  redraw();
}

// move whole tools (trims + keys) by a per-tool offset; one undo step
// stagger = true: filters get a later start (in-point) instead of a shifted range
async function shiftTools(names, offsetOf, label, stagger) {
  const comp = M.comp, kids = await readKids(names); if (!kids || M.comp !== comp) return;
  const members = [];
  dropKids(names, kids).forEach((n, i) => {
    const r = rows.find((x) => x.type === 'tool' && x.tool.name === n && x.tl); if (!r) return;
    const [b0, b1] = barOf(r.tl), [r0, r1] = regionOf(r.tl);
    members.push({ r, row: r, n, name: n, b0, b1, r0, r1, d: offsetOf(i), orig: Object.assign({}, trimOf(r.tl)), splines: splinesOfRow(r) });
  });
  const linked = linkKids(members, kids);
  for (const l of linked) l.splines = splinesOfRow(l.row);
  const allS = members.concat(linked).flatMap((m) => m.splines);
  if (allS.length && !flagsReady(allS) && !(await waitFlags(allS))) return;
  if (M.comp !== comp) return;
  const ksnap = snapshot(allS), trims = [];
  const moveKeys = (m, d) => { for (const s2 of m.splines) { M.keys[s2] = ksnap[s2].map((k) => Object.assign({}, k, { t: k.t + d, f: (k.f || []).slice() })); flagsFromKeys(s2); } };
  for (const m of members) {
    if (!m.d) continue;
    const tr = Object.assign({}, m.orig);
    if (stagger && !tr.gen) {
      const [b0, b1] = barOf(m.r.tl), [r0] = regionOf(m.r.tl);
      if (b1 >= b0) tr.s = Math.max(r0, Math.min(b0 + m.d, b1));
    } else {
      movedTrim(m, tr, m.d);
      if (m.free) { if (isOpen(tr.s)) tr.s = m.b0 + m.d; if (isOpen(tr.e)) tr.e = m.b1 + m.d; }
    }
    setLocalTrim(m.r.tl, tr);
    trims.push(trimW(m.n, tr, m.orig));
    moveKeys(m, m.d);
    for (const l of m.kids) {
      moveKeys(l, m.d);
      const lt = stagger ? linkedEdge(l, 'start', tr.s, tr.e) : linkedMove(l, m.d);
      if (sameTrim(lt, l.orig)) continue;
      l.cur = lt; keepOwn(l, stagger ? 0 : m.d); setLocalTrim(l.row.tl, lt); trims.push(trimW(l.name, lt, l.orig));
    }
  }
  redraw();
  if (trims.length) commit(label, ksnap, allS, trims, false);
}

// stagger: selected tools one after another, each N frames later than the one before
const promptEl = $('prompt');
function askNumber(label, def, x, y) {
  return new Promise((resolve) => {
    promptEl.innerHTML = `<span>${label}</span><input type="text" value="${def}">`;
    promptEl.style.left = x + 'px'; promptEl.style.top = y + 'px'; promptEl.hidden = false;
    const inp = promptEl.querySelector('input'); inp.focus(); inp.select();
    numDrag(inp, { rate: (e) => 0.25 * numMul(e), begin: () => ({ v0: parseFloat(inp.value) || 0 }),
      apply: (st, total) => { inp.value = String(Math.round(st.v0 + total)); }, end: () => inp.select(), cancel: (st) => { inp.value = String(st.v0); } });
    const done = (v) => { promptEl.hidden = true; resolve(v); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(parseFloat(inp.value)); if (e.key === 'Escape') done(null); });
    inp.addEventListener('blur', () => done(null));
  });
}
// what Stagger moves, in the order it was selected: the first one stays, the next ones follow. A range (Shift+click) goes
// from the row clicked first to the other end, a box from top to bottom.
// Timeline mode with two or more tools: their bars, with the keys. Otherwise the selected rows, only their keys move: a
// tool as a whole, or its controls one by one if there is nothing else to stagger
function staggerSet() {
  const by = new Map(rows.map((r) => [rowKey(r), r])), picked = [...rowSel].map((k) => by.get(k)).filter(Boolean);
  const tools = isTL() ? picked.filter((r) => r.type === 'tool' && r.tl).map((r) => r.tool.name) : [];
  if (tools.length > 1) return { tools };
  const group = (list) => {
    const out = [], seen = new Set();
    for (const r of list) {
      const ss = splinesOfRow(r).filter((s2) => s2 && !seen.has(s2) && (M.keys[s2] || []).length);
      ss.forEach((s2) => seen.add(s2));
      if (ss.length) out.push(ss);
    }
    return out;
  };
  const ctls = picked.filter((r) => r.type === 'ctrl');
  let groups = group(isTL() ? ctls : picked);
  if (groups.length < 2) groups = group(ctls);
  return { groups };
}
async function stagger(x, y) {
  const { tools, groups } = staggerSet();
  if (!tools && groups.length < 2) { flashStatus(isTL() ? 'Select at least two tools, or two controls with keys' : 'Select at least two rows with keys', 1200); return; }
  const n = await askNumber('Stagger by frames', 5, x, y);
  if (n == null || !isFinite(n)) return;
  if (tools) { shiftTools(tools, (i) => Math.round(i * n), 'Stagger tools', true); return; }
  const all = groups.flat();
  edit('Stagger keys', () => {
    groups.forEach((ss, i) => {
      const d = Math.round(i * n); if (!d) return;
      for (const s2 of ss) M.keys[s2] = (M.keys[s2] || []).map((k) => Object.assign({}, k, { t: k.t + d, f: (k.f || []).slice() }));
    });
    sel.clear();
    return all;
  }, all);
}
// the menu entry, named by what is selected, the same in both modes
function staggerItem(x, y) {
  const { tools, groups } = staggerSet(), ks = shownSel(), n = ks.filter((k) => k.startsWith('tool:')).length;
  return { label: `Stagger selected ${!n ? 'controls' : n === ks.length ? 'tools' : 'rows'}…`, fn: () => stagger(x, y), dis: !tools && groups.length < 2 };
}

// hover info
const tipEl = $('tip');
function showTip(e) {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let text = '';
  if (!act && x > TX() && y > V.RH) {
    const hit = hitKey(x, y);   // keys: no tip (only the bar tip in Timeline mode)
    if (hit) {
    } else if (isTL()) {
      const ri = rowAtY(y), row = ri >= 0 ? rows[ri] : null;
      if (row && row.tl && barHit(row, x)) { const [b0, b1] = barOf(row.tl); if (b1 >= b0) text = `${row.tool.name}   ${b0} – ${b1}   (${b1 - b0 + 1} frames)`; }
    }
  }
  if (!text) { tipEl.hidden = true; return; }
  tipEl.textContent = text; tipEl.hidden = false;
  tipEl.style.left = Math.min(e.clientX + 12, SW() - tipEl.offsetWidth - 4) + 'px';
  tipEl.style.top = (e.clientY + 16) + 'px';
}
cv.addEventListener('mousemove', showTip);
cv.addEventListener('mouseleave', () => { tipEl.hidden = true; });

// rename a tool inline (double-click its name or F2)
const renEl = $('renEd');
let renRow = null;
function startRename(row) {
  const i = rowIndexOf(row); if (i < 0) return;
  row = rows[i];
  if (POP.win) closeSettings();      // it has the keyboard, in a window of its own
  renRow = row;
  const r = cv.getBoundingClientRect();
  const nx = NAME_X() + indentOf(row);
  renEl.style.left = (r.left + nx - 2) + 'px'; renEl.style.top = (r.top + yOfRow(i) + 2) + 'px';
  renEl.style.width = (V.LW - nx - 4 - NAV_W) + 'px'; renEl.style.height = (V.ROW - 4) + 'px';
  renEl.value = row.tool.name; renEl.hidden = false; renEl.focus(); renEl.select();
}
async function doRename(oldName, newName) {
  const r = await ask('rename', { old: oldName, new: newName, comp: M.comp });
  if (!r.ok) { showWarn('Rename failed: ' + r.err); return null; }
  if (expanded[oldName] != null) { expanded[r.name] = expanded[oldName]; delete expanded[oldName]; save('expanded', expanded); }
  if (rowSel.has('tool:' + oldName)) rowSel = new Set([...rowSel].map((k) => k === 'tool:' + oldName ? 'tool:' + r.name : k));      // in its place: Stagger goes by the order
  if (focusS === toolTarget(oldName)) focusS = toolTarget(r.name);
  // the Hide state follows the tool to its new name
  if (shy.delete(oldName)) { shy.add(r.name); saveShy(); }
  const pre = oldName + '|', moved = [...hidCtl].filter((k) => k.startsWith(pre));
  if (moved.length) { for (const k of moved) { hidCtl.delete(k); hidCtl.add(r.name + '|' + k.slice(pre.length)); } saveHid(); }
  delete INP[oldName];
  return r.name;
}
renEl.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { renEl.hidden = true; renRow = null; return; }
  if (e.key !== 'Enter') return;
  const row = renRow; renEl.hidden = true; renRow = null;
  const nv = renEl.value.trim(); if (!row || !nv || nv === row.tool.name) return;
  const got = await doRename(row.tool.name, nv);

});
renEl.addEventListener('blur', () => { renEl.hidden = true; renRow = null; });

// remember zoom / scroll per comp
let viewSaveT = null;
function saveView() {
  if (!M.comp) return;
  clearTimeout(viewSaveT);
  viewSaveT = setTimeout(() => { try { localStorage.setItem('kf.view.' + M.comp, JSON.stringify({ f0: V.f0, ppf: V.ppf, y0: V.y0 })); } catch (e) {} }, 400);
}
function restoreView() {
  try { const v = JSON.parse(localStorage.getItem('kf.view.' + M.comp)); if (v && v.ppf) { V.f0 = v.f0; V.ppf = v.ppf; V.y0 = v.y0 || 0; return true; } } catch (e) {}
  return false;
}

// Undocked, or docked again, the page starts anew in the other window (main.js, rightWindow). What is selected, copied and searched
// for goes along, and undocked also what the track shows (a view that opens shows the render range). The edits on their way
// to Fusion are waited for: a drag's undo step comes last
let kept = null;
window.kfKeep = async () => {
  if (act && act.nudge) finishAct();
  for (const t = performance.now(); (committing || writing || pend.size || trimWriting || pendTrim.size) && performance.now() - t < 3500;) await new Promise((r) => setTimeout(r, 5));
  if (clip) for (const it of clip.items) { if (it.wait) await it.wait; }
  return { comp: M.comp, sel: [...sel], rows: [...rowSel], focusS, reveal, clip, q: searchQ, v: fitted ? [V.f0, V.ppf, V.y0, fitPpf] : null };
};
if (window.kf && window.kf.onKept) window.kf.onKept((k) => { kept = k; clip = clip || k.clip; kept.until = performance.now() + 5000; takeKept(); });
function takeKept() {
  if (!kept) return;
  const late = performance.now() > kept.until;
  if (!M.comp || !M.tools.length) { if (late) kept = null; return; }
  if (kept.comp === M.comp && !sel.size && !rowSel.size && !searchQ) {
    if (!late && (!fitted || !rangeKnown || kept.sel.some((x) => !M.keys[splitId(x)[0]]))) return;      // their keys are still on the way
    for (const x of kept.sel) { const [s, t] = splitId(x); if ((M.keys[s] || []).some((k) => k.t === t)) sel.add(x); }
    for (const r of kept.rows) rowSel.add(r);
    focusS = kept.focusS; reveal = kept.reveal;
    if (kept.q) { searchEl.value = kept.q; searchQ = kept.q; }
    if (kept.v && !NATIVE && !late) [V.f0, V.ppf, V.y0, fitPpf] = kept.v;
    buildRows(); redraw();
  }
  kept = null;
}

// mini curve behind the keys of a control row
function drawMiniCurve(s, y, on) {
  const ks = curveKeysOf(s); if (!ks || ks.length < 2) return;   // a path's Displacement row: the whole curve, Position keys included
  let lo = Infinity, hi = -Infinity;
  for (const k of ks) { lo = Math.min(lo, k.v); hi = Math.max(hi, k.v); }
  if (!(hi > lo)) return;
  const pad = 4, top = y + pad, h = V.ROW - 2 * pad;
  const vy = (v) => top + h - ((v - lo) / (hi - lo)) * h;
  ctx.save(); ctx.beginPath(); ctx.rect(TX(), y, TW(), V.ROW); ctx.clip();
  ctx.strokeStyle = C.curveFill && on ? rgbaOf(C.accent, 0.75) : 'rgba(210,210,210,0.28)'; ctx.lineWidth = C.curveFill ? 1.2 : 1; ctx.beginPath();
  ctx.moveTo(TX(), vy(ks[0].v)); ctx.lineTo(xOf(ks[0].t), vy(ks[0].v));
  for (let i = 0; i < ks.length - 1; i++) {
    const a = ks[i], b = ks[i + 1], ka = kindOf(a, ks), kb = kindOf(b, ks);
    if (ka.startsWith('step') || kb.startsWith('step')) { ctx.lineTo(xOf(b.t), vy(a.v)); ctx.lineTo(xOf(b.t), vy(b.v)); continue; }
    if (ka === 'linear' && kb === 'linear') { ctx.lineTo(xOf(b.t), vy(b.v)); continue; }
    const c1t = a.t + (a.rt != null ? a.rt : (b.t - a.t) / 3), c1v = a.v + (a.rv != null ? a.rv : 0);
    const c2t = b.t + (b.lt != null ? b.lt : -(b.t - a.t) / 3), c2v = b.v + (b.lv != null ? b.lv : 0);
    ctx.bezierCurveTo(xOf(c1t), vy(c1v), xOf(c2t), vy(c2v), xOf(b.t), vy(b.v));
  }
  ctx.lineTo(W, vy(ks[ks.length - 1].v));
  if (C.curveGlow && on) { ctx.shadowColor = C.accent; ctx.shadowBlur = 6; ctx.strokeStyle = rgbaOf(C.accent, 0.9); }   // skin option: selected curves glow (restored with the clip)
  ctx.stroke();
  ctx.shadowBlur = 0;
  if (C.curveFill) {   // skin option: the area under the curve, fading down (accent on selected rows)
    ctx.lineTo(W, y + V.ROW); ctx.lineTo(TX(), y + V.ROW); ctx.closePath();
    const g = ctx.createLinearGradient(0, top, 0, y + V.ROW);
    g.addColorStop(0, on ? rgbaOf(C.accent, 0.24) : 'rgba(255,255,255,0.07)'); g.addColorStop(1, on ? rgbaOf(C.accent, 0.02) : 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fill();
  }
  ctx.restore();
}

// ---------------- add keys (right-click) ----------------
// the property rows a right-click acts on: the clicked row, or all selected rows if it is one of them
function keyTargets(row) {
  const src = row && rowSel.has(rowKey(row)) ? rows.filter((r) => rowSel.has(rowKey(r))) : (row ? [row] : []);
  const out = [], seen = new Set();
  for (const r of src) {
    const list = r.type === 'ctrl' ? [r] : rows.filter((x) => x.type === 'ctrl' && x.tool === r.tool && x.r.s).concat(r.tool.rows.filter((x) => !rows.some((y) => y.r === x)).map((x) => ({ type: 'ctrl', tool: r.tool, r: x })));
    for (const c2 of list) { const k = rowKey(c2); if (!seen.has(k) && c2.r.kind !== 'expr' && c2.r.kind !== 'mod') { seen.add(k); out.push(c2); } }
  }
  return out;
}
// shortcut: a key at the playhead on the selected control rows (a selected tool: its animated controls)
function keySelectedAtPlayhead() {
  const first = rows.find((r) => rowSel.has(rowKey(r)));
  if (!first) { flashStatus('Select a control first', 1400); return; }
  addKeysAt(M.time, keyTargets(first));
}
async function addKeysAt(t, targets) {
  t = Math.round(t);
  // a path's Position row takes no new keys here (each one is a point of the path: key the control in Fusion)
  // nor a Displacement row where a linked Position key already sits (that key's value comes from the path)
  const anim = targets.filter((r) => r.r.s && !isPathXY(r.r.s) && !(isPathDisp(r) && (M.keys[r.r.s + '#xy'] || []).some((k) => Math.abs(k.t - t) < 1e-6))), stat = targets.filter((r) => !r.r.s && r.r.kind === 'static');
  if (anim.length) {
    if (!(await waitFlags(anim.map((r) => r.r.s)))) return;
    const res = await ask('values', { t, items: anim.map((r) => ({ own: r.r.own || r.tool.name, oid: r.r.oid })) });
    if (!res.ok) { showWarn('Add key failed: ' + res.err); return; }
    await edit(anim.length > 1 ? 'Add keys' : 'Add key', () => {
      const touched = [];
      anim.forEach((r, i) => {
        const v = res.values[i]; if (typeof v !== 'number') return;
        const s2 = r.r.s;
        const ks = (M.keys[s2] || []).filter((k) => Math.abs(k.t - t) > 1e-6);
        // keep an existing key's type and handles if one was already there, otherwise a fresh smooth key
        const old = (M.keys[s2] || []).find((k) => Math.abs(k.t - t) <= 1e-6);
        ks.push(old ? Object.assign({}, old, { v }) : { t, v, lt: null, lv: null, rt: null, rv: null, f: [] });
        M.keys[s2] = ks.sort((a, b) => a.t - b.t);
        touched.push(s2);
      });
      return touched;
    }, anim.map((r) => r.r.s));
  }
  for (const r of stat) {
    await animateRow(r, t);
  }
  const n = anim.length + stat.length;
  if (!n) { flashStatus('Nothing to key here', 1400); }
}
