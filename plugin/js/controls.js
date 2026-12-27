// Keyframes panel (by vizion1y) - Controls: animate, expressions, reading control lists, search
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- controls ----------------
async function animateRow(row, at) {
  const r = row.r, t = Math.round(at != null ? at : M.time), comp = M.comp;
  const res = await ask('animate', { tool: r.own, oid: r.oid, t, comp });
  if (!res.ok) { showWarn('Could not animate: ' + res.err); return null; }
  if (M.comp !== comp) return null;   // switched comps meanwhile: the key belongs to the other comp's model
  M.keys[res.s] = [{ uid: ++uidCounter, t, v: res.v, lt: null, lv: null, rt: null, rv: null, f: [] }];
  M.flags[res.s] = {};
  delete INP[r.own];
  return res.s;
}

// expression editor: a text field laid over the row's track area
const exprEd = $('exprEd');
let exprRow = null;
function editExpr(row) {
  const i = rowIndexOf(row); if (i < 0) return;
  row = rows[i];
  exprRow = row;
  const r = cv.getBoundingClientRect();
  exprEd.style.left = (r.left + TX() + 4) + 'px'; exprEd.style.top = (r.top + yOfRow(i) + 2) + 'px';
  exprEd.style.width = (TW() - 12) + 'px'; exprEd.style.height = (V.ROW - 4) + 'px';
  exprEd.value = row.r.expr || '';
  exprEd.hidden = false; exprEd.focus(); exprEd.select();
}
exprEd.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { exprEd.hidden = true; exprRow = null; return; }
  if (e.key !== 'Enter') return;
  const row = exprRow; exprEd.hidden = true; exprRow = null; if (!row) return;
  const res = await ask('setexpr', { tool: row.r.own || row.tool.name, oid: row.r.oid, expr: exprEd.value.trim(), comp: M.comp });
  if (!res.ok) { showWarn('Expression failed: ' + res.err); return; }
  row.r.expr = res.after; if (!res.after && row.r.kind === 'expr') row.r.kind = 'static';
  // the row shows it right away; the list is read again anyway
  const n = row.r.own || row.tool.name, i = INP[n] && INP[n].inputs.find((x) => x.id === row.r.oid);
  if (i) i.expr = res.after;
  staleInputs([n]); buildRows(); redraw();
});
exprEd.addEventListener('blur', () => { exprEd.hidden = true; exprRow = null; });

// fetch control states for the tool rows on screen, a few at a time (each read briefly occupies Fusion)
let inpBusy = false, inpNext = 0;   // inpNext: reading pauses this long, so the lists never take more than a share of Fusion's time
let inpEdits = 0;   // counts the edits that changed control states: an answer asked for before one is old
// these tools' controls changed: the lists stay on screen and are read again soon after the last such edit
function staleInputs(names) {
  inpEdits++; inpNext = performance.now() + 200;
  for (const n of names) if (INP[n]) INP[n] = { at: -Infinity, stale: true, inputs: INP[n].inputs };
}
// Not while Fusion plays: the worker waits for each read, and Fusion's busy thread makes that wait long enough to hold
// up the playhead. Playing changes no control lists, so the reads simply resume after the stop.
setInterval(async () => {
  if (inpBusy || !M.comp || playing || !panelShown || performance.now() < inpNext) return;
  const q = searchQ.trim();
  inpBusy = true;
  try {
    if (q) {
      const rids = [...new Set(M.tl.map((e) => e.regid))].filter((r2) => r2 && !(r2 in TYPEINP)).slice(0, 3);
      if (rids.length) {
        const r = await ask('typeinputs', { regids: rids });
        if (r.ok) Object.assign(TYPEINP, r.types); else rids.forEach((x) => { TYPEINP[x] = []; });
        buildRows(); redraw(); return;
      }
    }
    // read again only when something could have changed since: a list costs Fusion ~0.4 ms per control
    const now = performance.now(), need = [], known = (n) => INP[n] && !INP[n].stale, old = (n) => now - INP[n].at > 4000 && lastLive > INP[n].at;
    const i0 = Math.max(0, Math.floor(V.y0 / V.ROW)), i1 = Math.min(rows.length, i0 + Math.ceil(H / V.ROW) + 1);
    for (let i = i0; i < i1; i++) {
      const row = rows[i]; if (row.type !== 'tool') continue;
      const n = row.tool.name;
      // a collapsed tool without animated controls: read its inputs once, so its arrow shows only if it has something to open
      if (!(expanded[n] || q)) { if (!known(n) && (!row.canOpen || (INP[n] && !(row.tool.rows || []).length))) need.push(n); continue; }
      if (!known(n) || old(n)) need.push(n);
    }
    // U list: no tool rows on screen, read the listed tools (an expression hides a control there)
    if (reveal && !q) for (const t of M.tools) { if (need.length >= 2) break; if (inReveal(t.name) && t.rows.length && (!known(t.name) || old(t.name))) need.push(t.name); }
    // while searching, also read tools that are not on screen (their own controls, user controls included)
    if (!need.length && q) for (const e of M.tl) if (!known(e.name)) { need.push(e.name); if (need.length >= 2) break; }
    if (!need.length) return;
    // open tools first: their rows take the Inspector's order once the list is there, and shouldn't jump long after they came up. Then the arrows, then news
    const rank = (n) => known(n) ? 2 : expanded[n] || q ? 0 : 1;
    need.sort((a, b) => rank(a) - rank(b));
    const batch = need.slice(0, 2), again = batch.every(known);
    const edits = inpEdits, r = await ask('inputs', { tools: batch });
    if (edits !== inpEdits) return;
    inpNext = performance.now() + (performance.now() - now) * (again ? 9 : 1);
    if (r.ok) for (const t of r.tools) INP[t.name] = { at: performance.now(), inputs: t.inputs };
    for (const n of batch) if (!known(n)) INP[n] = { at: performance.now(), inputs: [] };
    buildRows(); redraw();
  } finally { inpBusy = false; }
}, 200);

// search: every control with that name, across the shown tools
const searchEl = $('search'), searchBox = $('searchbox');
// the lens expands into a text field; it folds back when empty and left
// the search field sits above the name column (like After Effects); it follows the column's width
function openSearch() { if (POP.win) closeSettings(); searchEl.focus(); searchEl.select(); }
function foldSearch() {}
function placeSearch() {
  const top = cv.offsetTop + Math.round((V.RH - 20) / 2), w = Math.max(60, V.LW - 12);
  if (searchBox._t !== top || searchBox._w !== w) { searchBox._t = top; searchBox._w = w; searchBox.style.top = top + 'px'; searchBox.style.width = w + 'px'; }
}
searchBox.addEventListener('mousedown', (e) => { if (e.target !== searchEl) { e.preventDefault(); openSearch(); } });
searchEl.addEventListener('input', () => { searchQ = searchEl.value; tlNow = true; V.y0 = 0; buildRows(); redraw(); });
searchEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { searchEl.value = ''; searchQ = ''; searchEl.blur(); foldSearch(); buildRows(); redraw(); } });
