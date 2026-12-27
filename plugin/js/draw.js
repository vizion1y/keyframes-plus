// Keyframes panel (by vizion1y) - Drawing: rows, keys, ruler, playhead, navigator, timeline bars, scrollbars
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- drawing ----------------
let drawQueued = false;
// redrawView: only what is seen of the comp has changed (scrolled, zoomed, another row or frame under the mouse), not the
// keys, the selection or the settings. What hangs on those is worked out once after every redraw()
let dataNew = true;
function redraw() { dataNew = true; shareSelSoon(); curvesSoon(); redrawView(); }
function redrawView() { if (!drawQueued) { drawQueued = true; if (NATIVE) nativeSoon(); else requestAnimationFrame(draw); } }
// scrolling keeps the rows as they are: only the end of the list stops it
function keepY() { V.y0 = Math.min(Math.max(0, V.y0), Math.max(0, rows.length * V.ROW - (H - V.RH - SB - 6))); }

function resize() {
  if (NATIVE) { nativeSize(); return; }
  dpr = window.devicePixelRatio || 1;
  const r = cv.getBoundingClientRect();
  W = Math.max(1, Math.floor(r.width)); H = Math.max(1, Math.floor(r.height));
  // the bitmap has some room and is cut off (object-fit): a new one for every step of a splitter makes pictures late
  const room = dpr === 1 ? 256 : 1, w = Math.ceil(Math.floor(W * dpr) / room) * room, h = Math.ceil(Math.floor(H * dpr) / room) * room;
  cv.style.objectFit = room > 1 ? 'none' : 'fill';
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }   // this clears the canvas: draw again right away, not a frame later
  buildRows(); drawQueued = false; draw();
}

function niceStep() {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  for (const s of steps) if (s * V.ppf >= 48) return s;
  return 10000;
}

const isHex6 = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
// selected keys get a thin ring when their colour is close to the normal key colour (e.g. a white or yellow accent);
// with the native red there is no ring, so the Resolve skin stays identical to Resolve
function needsRing(fill) {
  if (fill !== C.keySel || C.hollowKeys || !isHex6(C.keySel) || !isHex6(C.key)) return false;   // outlined keys (Graph) already read apart
  return Math.abs(lum(C.keySel) - lum(C.key)) < 0.25;
}
function selRing(x, y, kind, r) {
  ctx.beginPath();
  if (kind === 'stepIn' || kind === 'stepOut') { const a = r * 0.75 + 2.5; ctx.rect(x - a, y - a, a * 2, a * 2); }
  else if (kind === 'smooth') ctx.arc(x, y, r * 0.78 + 2.5, 0, Math.PI * 2);
  else { const q = r + 3; ctx.moveTo(x, y - q); ctx.lineTo(x + q, y); ctx.lineTo(x, y + q); ctx.lineTo(x - q, y); ctx.closePath(); }
  ctx.lineWidth = 1; ctx.strokeStyle = C.keySel; ctx.stroke();
}
function shape(x, y, kind, r, fill) {
  if (NATIVE) { ctx.sprite(kind, r, fill, x, y, r + (C.keyGlow ? 10 : 5), shapeDrawn); return; }
  shapeDrawn(x, y, kind, r, fill);
}
function shapeDrawn(x, y, kind, r, fill) {
  if (needsRing(fill)) { shapeOnly(x, y, kind, r, fill); selRing(x, y, kind, r); return; }
  shapeOnly(x, y, kind, r, fill);
}
function shapeOnly(x, y, kind, r, fill) {
  ctx.beginPath();
  if (kind === 'stepIn' || kind === 'stepOut') {
    // step in: filled on the left (the jump comes in), step out: filled on the right
    const a = r * 0.75;
    ctx.rect(x - a, y - a, a * 2, a * 2);
    ctx.fillStyle = C.stepFill; ctx.fill();
    ctx.beginPath(); ctx.rect(kind === 'stepIn' ? x - a : x, y - a, a, a * 2); ctx.fillStyle = fill; ctx.fill();
    ctx.beginPath(); ctx.rect(x - a, y - a, a * 2, a * 2);
    ctx.lineWidth = 1; ctx.strokeStyle = fill; ctx.stroke();
    return;
  }
  else if (kind === 'smooth') { ctx.arc(x, y, r * 0.78, 0, Math.PI * 2); }
  else if (kind === 'ease') { ctx.moveTo(x - r * 0.8, y - r); ctx.lineTo(x + r * 0.8, y - r); ctx.lineTo(x, y); ctx.lineTo(x + r * 0.8, y + r); ctx.lineTo(x - r * 0.8, y + r); ctx.lineTo(x, y); ctx.closePath(); }
  else if (kind === 'mixed') { ctx.moveTo(x, y - r * 0.8); ctx.lineTo(x + r * 0.8, y); ctx.lineTo(x, y + r * 0.8); ctx.lineTo(x - r * 0.8, y); ctx.closePath(); }
  else { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
  if (C.hollowKeys && fill === C.key) {   // skin option: unselected keys as outlines
    ctx.fillStyle = C.bg; ctx.fill(); ctx.lineWidth = 1.3; ctx.strokeStyle = fill; ctx.stroke(); return;
  }
  ctx.fillStyle = fill; ctx.fill();
  if (C.keyBevel && r >= 3) {   // skin option: a lit top edge, like a keycap
    ctx.save(); ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(x - r, y - r, r * 2, r * 0.7);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x - r, y + r * 0.35, r * 2, r); ctx.restore();
  }
  if (C.keyGlow && fill === C.keySel) { ctx.save(); ctx.shadowColor = rgbaOf(C.accent, 0.5); ctx.shadowBlur = 6; ctx.fill(); ctx.restore(); }
  ctx.lineWidth = 1; ctx.strokeStyle = C.keyStroke; ctx.stroke();
}
// keys of one curve. Dense baked / tracked curves: a run of 3+ keys closer than 2 px with the same look is one band
// (it looks the same as the overlapping glyphs, which cost one fill + stroke each), with its first and last key drawn
const VK = [], VX = [], VON = [];      // the visible keys: key, x, selected
function drawKeyRun(s, cy, tx, base, dim) {
  const ks = M.keys[s] || [], all = curveKeysOf(s), R = KEY_R(), pt = isPathXY(s), some = sel.size > 0; let n = 0;
  for (let i = 0; i < ks.length; i++) { const k = ks[i], x = xOf(k.t); if (x < tx - 8 || x > W + 8) continue; VK[n] = k; VX[n] = x; VON[n++] = some && sel.has(id(s, k.t)); }
  const one = (i) => {
    const k = VK[i], x = VX[i], on = VON[i], fill = on ? C.keySel : base;
    if (on && dim) ctx.globalAlpha = 1;
    shape(x, cy, pt ? pathKind(k, all) : kindOf(k, all), R, fill);
    if (pt) pointMark(x, cy, R, fill);
    if (on && dim) ctx.globalAlpha = C.dimAlpha || 0.45;
  };
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && VX[j + 1] - VX[j] < 2 && VON[j + 1] === VON[i]) j++;
    if (j - i >= 2) {
      const ax = VX[i], w = VX[j] - ax, on = VON[i], h = Math.round(R * 1.6);
      if (on && dim) ctx.globalAlpha = 1;
      ctx.fillStyle = on ? C.keySel : base; ctx.fillRect(ax, cy - h / 2, w, h);
      ctx.lineWidth = 1; ctx.strokeStyle = C.keyStroke; ctx.strokeRect(ax, cy - h / 2 - 0.5, w, h + 1);
      if (on && dim) ctx.globalAlpha = C.dimAlpha || 0.45;
      one(i); one(j);
    } else for (let q = i; q <= j; q++) one(q);
    i = j + 1;
  }
}
// a function of texts and numbers that is asked for the same few things in every picture
const kept1 = (f) => { const m = new Map(); return (a) => { let r = m.get(a); if (r === undefined) { if (m.size > 500) m.clear(); m.set(a, r = f(a)); } return r; }; };
const kept2 = (f) => { const of = new Map(); return (a, b) => { let m = of.get(a); if (!m) { if (of.size > 500) of.clear(); of.set(a, m = new Map()); } let r = m.get(b); if (r === undefined) { if (m.size > 100) m.clear(); m.set(b, r = f(a, b)); } return r; }; };
const greyOf = (hex) => { if (!isHex6(hex)) return hex; const v = Math.round([1, 3, 5].reduce((a, i) => a + parseInt(hex.slice(i, i + 2), 16), 0) / 3).toString(16).padStart(2, '0'); return '#' + v + v + v; };
const rgbaOf = kept2((hex, a) => 'rgba(' + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',') + ',' + a + ')');
// name column positions (a node-colour tile pushes the names right)
const NAME_X = () => (C.toolTile ? 40 : 26), CTRL_X = () => (C.toolTile ? 44 : 40);
const tileCol = (tile) => '#' + tile.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('');
// the node colour of a tool: its own tile colour if set, else its category's
let tlOf = null, tlByName = new Map();      // M.tl by name: M.tl is replaced as a whole, never changed
function nodeColOf(tool) {
  if (tlOf !== M.tl) { tlOf = M.tl; tlByName = new Map(); for (const x of M.tl) if (!tlByName.has(x.name)) tlByName.set(x.name, x); }
  const e = tlByName.get(tool.name);
  if (e && e.tile) return tileCol(e.tile);
  return NODE_COLORS[((e && e.cat) || tool.cat || '').split('\\')[0]] || null;
}

// a key locked to a path point (it holds the point's position; its value comes from the path): a small solid lock
// on the key's top right, half over it, in the key's colour with a dark edge. Drawn on whole device pixels from a
// pixel map (an odd width keeps it symmetric), a bigger map from key size L up.
const LOCK_PX = {
  s: ['..XXX..', '.X...X.', '.X...X.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX'],
  l: ['..XXXXX..', '.X.....X.', '.X.....X.', '.X.....X.', 'XXXXXXXXX', 'XXXXXXXXX', 'XXXX.XXXX', 'XXXX.XXXX', 'XXXXXXXXX'],
};
function pointMark(x, cy, R, fill) {
  const map = R >= 8 ? LOCK_PX.l : LOCK_PX.s, w = map[0].length, h = map.length;
  const u = Math.max(1, Math.round(dpr)) / dpr;   // one lock pixel = whole device pixels
  const snap = (v) => Math.round(v * dpr) / dpr;
  const x0 = snap(x + R * 0.8) - Math.floor(w / 2) * u, y0 = snap(cy - R * 0.75) - Math.floor(h / 2) * u;
  if (NATIVE) { ctx.sprite('lock', w, fill, x0, y0, 12, (x1, y1) => lockDrawn(x1, y1, map, u, fill)); return; }
  lockDrawn(x0, y0, map, u, fill);
}
function lockDrawn(x0, y0, map, u, fill) {
  const w = map[0].length, h = map.length, on = (i, j) => j >= 0 && j < h && i >= 0 && i < w && map[j][i] === 'X';
  // dark edge: every pixel touching the lock, so the shackle's inside and the keyhole read dark over the key too
  ctx.fillStyle = C.keyStroke || '#111';
  for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) {
    if (on(i, j)) continue;
    let n = false;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (on(i + di, j + dj)) n = true;
    if (n) ctx.fillRect(x0 + i * u, y0 + j * u, u, u);
  }
  ctx.fillStyle = fill;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (map[j][i] === 'X') ctx.fillRect(x0 + i * u, y0 + j * u, u, u);
}
// a path point key without handles (a path's only point; Fusion adds no Linear flag to the first point) is drawn
// as Linear: it gets a handle on the straight line to the next point once there is one
function pathKind(k, ks) {
  const kd = kindOf(k, ks);
  return kd === 'smooth' && k.lt == null && k.rt == null ? 'linear' : kd;
}
// ks: the key's spline (optional). Fusion keeps the Linear flag when you drag a handle in its Spline view,
// but then draws the curve from the handles: only call it linear while the handles still lie on the straight line.
let lastAt = 0;      // keys are asked for one after the other
function placeOf(k, ks) { if (ks[lastAt] !== k && ks[++lastAt] !== k) lastAt = Math.max(0, ks.indexOf(k)); return ks[lastAt] === k ? lastAt : -1; }
const offLine = (k, ht, hv, o) => { if (ht == null || !o || o.t === k.t) return false; const sl = (o.v - k.v) / (o.t - k.t); return Math.abs(hv - sl * ht) > 1e-4 + 1e-3 * Math.abs(o.v - k.v); };
function onLine(k, ks) {
  const i = placeOf(k, ks); if (i < 0) return true;
  return !(offLine(k, k.lt, k.lv, ks[i - 1]) || offLine(k, k.rt, k.rv, ks[i + 1]));
}
function kindOf(k, ks) {
  const f = k.f;
  if (f && f.length) {
    if (f.includes('StepIn')) return 'stepIn';
    if (f.includes('StepOut')) return 'stepOut';
    if (f.includes('Linear') && (!ks || onLine(k, ks))) return 'linear';
  }
  const flatL = k.lt == null || Math.abs(k.lv || 0) < 1e-9, flatR = k.rt == null || Math.abs(k.rv || 0) < 1e-9;
  if ((k.lt != null || k.rt != null) && flatL && flatR) return 'ease';
  // no Linear flag, but every handle lies on the straight line to its neighbour: Fusion draws it straight
  // (the first point of a Path gets no Linear flag, only a handle a third of the way to the next point)
  if (ks && (k.lt != null || k.rt != null) && placeOf(k, ks) >= 0 && onLine(k, ks)) return 'linear';
  return 'smooth';
}

let bottomT = null, bottomAt = -1e9;
function bottomNow() { bottomT = null; bottomAt = performance.now(); updateBottom(); }
let lastViewKey = '', lastActive = null, lastPpf = 0, searchAt = '';
function draw() {
  drawQueued = false;
  const all = dataNew, at = NATIVE ? N_.top + ' ' + V.RH + ' ' + V.LW : ''; dataNew = false;
  if ((!NATIVE || at !== searchAt) && typeof placeSearch === 'function') { searchAt = at; placeSearch(); }      // it asks for the page's layout
  const vk = V.f0.toFixed(2) + V.ppf.toFixed(4) + V.y0; if (vk !== lastViewKey) { lastViewKey = vk; saveView(); }
  if (NATIVE) nativeDraw();
  else { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawScene(W, H); drawOver(); }
  const on = document.activeElement;      // a field that was left shows the key's values again
  if (all || on !== lastActive) {
    lastActive = on; clearTimeout(bottomT); bottomT = null;
    // drawn by Fusion, every number that changes there is a new picture of the page: enough of them while keys are dragged
    const wait = NATIVE && act && SNAP_DRAGS[act.type] ? bottomAt + 50 - performance.now() : 0;
    if (wait > 0) bottomT = setTimeout(bottomNow, wait); else bottomNow();
  }
  if (V.ppf !== lastPpf || on === zs) { lastPpf = on === zs ? 0 : V.ppf; syncZoom(); }
}
// everything that moves with the view. vw, vh: the view's size; drawn is W x H, which is more when Fusion draws
function drawScene(vw, vh) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  if (C.sideBg) { ctx.fillStyle = C.sideBg; ctx.fillRect(0, 0, V.LW, H); }   // skin option: own sidebar tone
  if (C.trackShade) {   // skin option: the track darkens towards the bottom, like a lit stage
    const g = ctx.createLinearGradient(0, V.RH, 0, vh); for (let i = 0; i <= 16; i++) { const t = i / 16, v = Math.round(255 * (1 - t)); g.addColorStop(t, `rgba(${v},${v},${v},${(0.025 + 0.195 * t).toFixed(4)})`); }   // white to black in steps: a canvas and Qt mix the two differently
    ctx.fillStyle = g; ctx.fillRect(V.LW, V.RH, W - V.LW, H - V.RH);
  }
  const tx = TX(), tw = TW();

  // outside comp range
  const g0 = M.range[0], g1 = M.range[1];
  if (g0 != null && g1 != null) {
    ctx.fillStyle = C.outside;
    const a = xOf(g0), b = xOf(g1 + 1);
    if (a > tx) ctx.fillRect(tx, V.RH, a - tx, H - V.RH);
    if (b < W) ctx.fillRect(Math.max(tx, b), V.RH, W - Math.max(tx, b), H - V.RH);
  }

  // grid + ruler
  const step = niceStep();
  { const gr = ctx.createLinearGradient(0, 0, 0, V.RH); gr.addColorStop(0, C.rulerTop); gr.addColorStop(1, C.rulerBot); ctx.fillStyle = gr; ctx.fillRect(tx, 0, tw, V.RH); }
  ctx.font = C.rulerFont || FONT_S; ctx.textBaseline = 'middle';
  const first = Math.floor(V.f0 / step) * step;
  for (let f = first; xOf(f) < W; f += step) {
    const x = Math.round(xOf(f)) + 0.5;
    if (x < tx) continue;
    ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(x, V.RH); ctx.lineTo(x, H); ctx.stroke();
    if (C.gridMinor && step >= 5) {   // skin option: graph-paper subdivisions
      ctx.strokeStyle = C.gridMinor; ctx.beginPath();
      for (let j = 1; j < 5; j++) { const xm = Math.round(xOf(f + (step * j) / 5)) + 0.5; if (xm > TX()) { ctx.moveTo(xm, V.RH); ctx.lineTo(xm, H); } }
      ctx.stroke();
    }
    ctx.strokeStyle = C.tick; ctx.beginPath(); ctx.moveTo(x, V.RH - 6); ctx.lineTo(x, V.RH); ctx.stroke();
    ctx.fillStyle = C.rulerText; ctx.fillText(String(f), x + 3, V.RH / 2 - 2);
    if (C.minorTicks && step >= 2) { const xm = Math.round(xOf(f + step / 2)) + 0.5; ctx.strokeStyle = C.tick; ctx.beginPath(); ctx.moveTo(xm, V.RH - 3); ctx.lineTo(xm, V.RH); ctx.stroke(); }
  }

  // markers (duration markers drawn as bars, clipped to the view)
  ctx.save(); ctx.beginPath(); ctx.rect(tx, 0, tw, V.RH); ctx.clip();
  if (UI.markers) for (const m of M.markers) drawMarker(m);
  ctx.restore();

  // rows
  ctx.save();
  ctx.beginPath(); ctx.rect(0, V.RH, W, H - V.RH); ctx.clip();
  const i0 = Math.max(0, Math.floor(V.y0 / V.ROW)), i1 = Math.min(rows.length, i0 + Math.ceil(H / V.ROW) + 1);
  for (let i = i0; i < i1; i++) {
    const row = rows[i], y = yOfRow(i), cy = y + V.ROW / 2;
    const isSel = toolOn(row.tool.name);
    const rs = rowOn(row);
    timesRow = null;
    const dim = C.spotlight && M.sel.length > 0 && !isSel;
    if (C.spotlight && isSel) {   // the selected tools sit on a lifted band
      ctx.fillStyle = C.spotBg; ctx.fillRect(0, y, W, V.ROW);
      if (C.stageGlow) {   // light falls on the band around the playhead
        const gx = xOf(M.time), g = ctx.createRadialGradient(gx, y + V.ROW / 2, 0, gx, y + V.ROW / 2, Math.max(260, (vw - V.LW) * 0.45));
        const lc = mixHex(C.accent, '#ffffff', 0.7);   // the light is mostly white, only tinted by the accent (a red stage looked like a warning)
        g.addColorStop(0, rgbaOf(lc, 0.13)); g.addColorStop(1, rgbaOf(lc, 0));
        ctx.fillStyle = g; ctx.fillRect(V.LW, y, W - V.LW, V.ROW);
      }
      if (row.type === 'tool') { ctx.fillStyle = C.spotEdge; ctx.fillRect(0, y, W, 1); }
      const nx = rows[i + 1]; if (!nx || nx.tool !== row.tool) {
        ctx.fillStyle = '#101010'; ctx.fillRect(0, y + V.ROW - 1, W, 1);
        if (C.bandShadow) { const g = ctx.createLinearGradient(0, y + V.ROW, 0, y + V.ROW + 8); g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, y + V.ROW, W, 8); }
      }
    }
    if (C.plotBg && row.type === 'ctrl' && row.r.s) { ctx.fillStyle = C.plotBg; ctx.fillRect(V.LW, y, W - V.LW, V.ROW); }   // skin option: control rows as darker plot wells
    if (C.rowLine) { ctx.fillStyle = C.rowLine; ctx.fillRect(V.LW, y + V.ROW - 1, W - V.LW, 1); }
    if (i % 2 && C.rowAlt) { ctx.fillStyle = C.rowAlt; ctx.fillRect(V.LW, y, W - V.LW, V.ROW); }   // every other track row slightly lighter (not the sidebar)
    if (rs) { ctx.fillStyle = C.nameRowSel; ctx.fillRect(0, y, V.LW, V.ROW); }
    // tools selected in Fusion: a neutral grey shade on the name, only when the list shows all tools (with
    // "Show only selected tools" every row is selected, so the shade would mean nothing)
    else if (row.type === 'tool' && isSel && !UI.onlySel) { ctx.fillStyle = C.fusionSel || greyOf(C.rowSel); ctx.fillRect(0, y, V.LW, V.ROW); }
    else if (i === hoverRow) { ctx.fillStyle = C.rowHover; ctx.fillRect(0, y, V.LW, V.ROW); }
    if (rs && C.selTint) { ctx.fillStyle = rgbaOf(C.accent, 0.07); ctx.fillRect(V.LW, y, W - V.LW, V.ROW); }
    if (rs && C.selBar) { ctx.fillStyle = C.accent; ctx.fillRect(0, y, 2, V.ROW); }
    if (dim) ctx.globalAlpha = C.dimAlpha || 0.45;
    ctx.font = FONT; ctx.textBaseline = 'middle';
    const ind = indentOf(row), nameX = NAME_X() + ind, ctrlX = CTRL_X() + ind;
    if (row.type === 'tool') {
      if (row.canOpen) {
        ctx.fillStyle = C.nameDim; ctx.beginPath();
        if (expanded[row.tool.name]) { ctx.moveTo(ind + 10, cy - 2); ctx.lineTo(ind + 18, cy - 2); ctx.lineTo(ind + 14, cy + 3); }
        else { ctx.moveTo(ind + 12, cy - 4); ctx.lineTo(ind + 17, cy); ctx.lineTo(ind + 12, cy + 4); }
        ctx.closePath(); ctx.fill();
      }
      if (C.toolTile) { const nc = nodeColOf(row.tool); if (nc) { ctx.fillStyle = nc; ctx.beginPath(); ctx.roundRect(ind + 26, cy - 4, 8, 8, 2); ctx.fill(); } }
      ctx.fillStyle = shy.has(row.tool.name) ? C.shy : isSel ? C.nameSel : C.name;
      ctx.font = shy.has(row.tool.name) ? 'italic ' + FONT : C.toolBold ? FONT_B : FONT;
      clipText(row.tool.name, nameX, cy, V.LW - nameX - 6 - navRoom(row));
      ctx.font = FONT;
    } else {
      const r = row.r;
      if (C.indentGuides && !row.flat) { const nc = C.guideByNode && nodeColOf(row.tool); ctx.fillStyle = nc ? rgbaOf(nc, 0.45) : 'rgba(255,255,255,0.08)'; ctx.fillRect(ind + 14, y, 1, V.ROW); }
      ctx.fillStyle = C.nameDim;
      const hid = hidCtl.size > 0 && ctlHidden(row.tool, r);
      if (hid) { ctx.globalAlpha = 0.45; ctx.font = 'italic ' + FONT; }
      if (row.flat) {   // reveal mode: no tool rows, so the control carries its tool's name
        ctx.fillStyle = C.via; clipText(row.tool.name + ' ›', 10, cy, V.LW - 16 - navRoom(row));
        const w = ctx.measureText(row.tool.name + ' › ').width;
        ctx.fillStyle = rs ? C.nameSel : C.name;
        clipText(r.label + viaSub(r), 10 + w, cy, V.LW - 16 - w - navRoom(row));
        if (r.kind === 'expr') drawExtraTrack(row, y, cy);
      } else if (r.kind === 'static') { ctx.fillStyle = C.static; clipText(r.label, ctrlX, cy, V.LW - ctrlX - 6 - navRoom(row)); }
      else if (r.kind === 'expr' || r.kind === 'mod') {
        clipText(r.label, ctrlX, cy, V.LW - ctrlX - 6 - navRoom(row));
        drawExtraTrack(row, y, cy);
      } else if (r.via) {
        clipText(r.label, ctrlX, cy, V.LW - ctrlX - 6 - navRoom(row));
        const w = ctx.measureText(r.label).width;
        ctx.fillStyle = C.via; clipText(viaSub(r) + '  (' + r.via + ')', ctrlX + w, cy, V.LW - ctrlX - 6 - w - navRoom(row));
      } else clipText(r.label, ctrlX, cy, V.LW - ctrlX - 6 - navRoom(row));
      if (hid) { ctx.globalAlpha = dim ? C.dimAlpha || 0.45 : 1; ctx.font = FONT; }
    }
    drawNav(row, cy, i);
    // keys
    ctx.save(); ctx.beginPath(); ctx.rect(tx, y, tw, V.ROW); ctx.clip();
    if (row.type === 'ctrl') {
      if ((UI.miniCurves || C.curveFill) && row.r.s && !isPathXY(row.r.s)) drawMiniCurve(row.r.s, y, rs);   // the Position row's values come from the path
      if (C.holdBars && row.r.s) {
        const ks = M.keys[row.r.s] || [];
        for (let j = 0; j < ks.length - 1; j++) if (Math.abs(ks[j].v - ks[j + 1].v) < 1e-9) {
          const a = xOf(ks[j].t), b = xOf(ks[j + 1].t); if (b < tx || a > W) continue;
          const both = sel.has(id(row.r.s, ks[j].t)) && sel.has(id(row.r.s, ks[j + 1].t));
          ctx.fillStyle = both ? C.keySelPart : C.holdBar; ctx.fillRect(a, cy - 2, b - a, 4);
        }
      }
      for (const s of splinesOfRow(row)) drawKeyRun(s, cy, tx, keyColor(row), dim);
    } else {
      if (row.tl) drawBar(row, y);
      if (!expanded[row.tool.name]) drawSummaryKeys(row, row.tl && C.barStyle === 'slim' ? cy - 3 : cy, tx, !!row.tl && C.barStyle !== 'slim');
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  timesRow = null;
  ctx.restore();

  // divider between names and track
  ctx.fillStyle = C.divider; ctx.fillRect(V.LW - 1, 0, 1, H);
}
const rowOn = (row) => rowSel.size > 0 && rowSel.has(rowKey(row));
let selOf = null, selNames = new Set();      // M.sel is replaced as a whole too
const toolOn = (name) => { if (selOf !== M.sel) { selOf = M.sel; selNames = new Set(selOf); } return selNames.has(name); };
// a row's key times, worked out once while it is drawn
let timesRow = null, timesNow = null;
function timesOf(row) { if (row !== timesRow) { timesNow = keyTimesOfRow(row); timesRow = row; } return timesNow; }
// what lies over the rows. ctx.part (only when Fusion draws): what follows belongs to the right (1, 0) or lower (0, 1) edge
function drawOver() {
  const tx = TX();
  if (NATIVE) ctx.part(0, 0);
  if (UI.stretch) drawStretch();

  // box select
  if (act && act.type === 'box' && act.moved) {
    const x = Math.min(act.x0, act.x1), y = Math.min(act.y0, act.y1), w = Math.abs(act.x1 - act.x0), h = Math.abs(act.y1 - act.y0);
    ctx.fillStyle = C.box; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = C.boxLine; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  }

  drawScrollbars();

  // playhead
  if (NATIVE) ctx.part(0, 0);
  const px = (playing ? xOf(dispTime()) : Math.round(xOf(M.time))) + 0.5;
  if (C.playGlow) { ctx.save(); ctx.shadowColor = isHex6(C.playHead) ? rgbaOf(C.playHead, 0.55) : C.playHead; ctx.shadowBlur = 5; }   // skin option: the playhead glows
  if (px >= tx && px <= W && C.playStyle === 'flag') {
    // frame number chip in the ruler, line below it
    const cx = px - 0.5, lbl = String(Math.round(M.time));
    ctx.font = '600 ' + FONT_S; const w = Math.max(20, Math.ceil(ctx.measureText(lbl).width) + 10), top = 3, h = 14;
    ctx.fillStyle = C.playShadow; ctx.fillRect(cx - 1, top + h, 3, H - top - h);
    ctx.fillStyle = C.play; ctx.fillRect(cx, top + h, 1, H - top - h);
    ctx.beginPath(); ctx.roundRect(Math.round(cx - w / 2) + 0.5, top + 0.5, w, h, 2); ctx.fillStyle = C.playHead; ctx.fill();
    ctx.strokeStyle = C.playHeadStroke; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = C.playText || '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(lbl, cx + 0.5, top + h / 2 + 1); ctx.textAlign = 'left';
  } else if (px >= tx && px <= W && C.playStyle === 'thin') {
    const cx = px - 0.5;
    ctx.fillStyle = C.play; ctx.fillRect(cx, 9, 1, H - 9);
    ctx.beginPath(); ctx.moveTo(cx - 5, 2); ctx.lineTo(cx + 6, 2); ctx.lineTo(cx + 0.5, 9); ctx.closePath(); ctx.fillStyle = C.playHead; ctx.fill();
  } else if (px >= tx && px <= W) {
    const cx = px - 0.5, top = 2;
    // line: red with a dark pixel on each side (like the native views)
    ctx.fillStyle = C.playShadow; ctx.fillRect(cx - 1, top + 12, 3, H - top - 12);
    ctx.fillStyle = C.play; ctx.fillRect(cx, top + 12, 1, H - top - 12);
    // head: 15px wide, 7px straight then a point, dark outline
    const head = () => { ctx.beginPath(); ctx.moveTo(cx - 7, top); ctx.lineTo(cx + 8, top); ctx.lineTo(cx + 8, top + 7); ctx.lineTo(cx + 0.5, top + 13); ctx.lineTo(cx - 7, top + 7); ctx.closePath(); };
    head(); ctx.fillStyle = C.playHead; ctx.fill();
    head(); ctx.strokeStyle = C.playHeadStroke; ctx.lineWidth = 1; ctx.stroke();
  }
  if (C.playGlow) ctx.restore();
}

// native look: a cap at each end (flat top, slanted inner bottom) and a translucent band between them
function drawMarker(m) {
  const col = MARKER_COLORS[m.color] || '#3c7ee0';
  const d = Math.max(1, m.d || 1);
  const a = xOf(m.t), b = xOf(m.t + d);
  const top = V.RH - 15, bot = V.RH - 3, capW = 5;
  if (b < TX() - 10 || a > W + 10) return;
  if (d > 1) {
    ctx.fillStyle = col; ctx.globalAlpha = 0.28;
    ctx.fillRect(a + capW, top + 5, Math.max(0, b - a - 2 * capW), bot - top - 5);
    ctx.globalAlpha = 1;
  }
  const cap = (x, dir) => {   // dir 1 = left cap (slant to the right), -1 = right cap
    ctx.beginPath();
    ctx.moveTo(x, top); ctx.lineTo(x + dir * capW, top);
    ctx.lineTo(x + dir * capW, bot); ctx.lineTo(x + dir * 2, bot - 3); ctx.lineTo(x, bot - 6);
    ctx.closePath(); ctx.fillStyle = col; ctx.fill();
  };
  if (d > 1) { cap(a, 1); cap(b, -1); return; }
  // single marker: centred on its frame, flat top, pointed bottom
  const w = 5;
  ctx.beginPath();
  ctx.moveTo(a - w, top); ctx.lineTo(a + w, top); ctx.lineTo(a + w, bot - 5); ctx.lineTo(a, bot); ctx.lineTo(a - w, bot - 5);
  ctx.closePath(); ctx.fillStyle = col; ctx.fill();
}

// expression text / modifier name in the track area
const exprKeys = (r) => (r.kind === 'expr' && r.modType === 'BezierSpline' ? M.keys[r.mod] || [] : []);
function drawExtraTrack(row, y, cy) {
  const r = row.r, x0 = TX() + 8;
  ctx.save(); ctx.beginPath(); ctx.rect(TX(), y, TW(), V.ROW); ctx.clip();
  if (r.kind === 'expr') {
    // the expression, then the keys it overrides as faint hollow outlines on top (inactive, not editable, no curve)
    // faint keys first, then the text with a thin outline in the background colour, so neither hides the other
    ctx.strokeStyle = C.faintKey; ctx.lineWidth = 1;
    for (const k of exprKeys(r)) {
      const kx = xOf(k.t); if (kx < TX() - 8 || kx > W + 8) continue;
      const rr = KEY_R() * 0.7;
      ctx.beginPath(); ctx.moveTo(kx, cy - rr); ctx.lineTo(kx + rr, cy); ctx.lineTo(kx, cy + rr); ctx.lineTo(kx - rr, cy); ctx.closePath(); ctx.stroke();
    }
    ctx.font = '12px Consolas, "Cascadia Mono", monospace';
    ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = C.bg; ctx.strokeText('= ' + r.expr, x0, cy);
    ctx.fillStyle = C.expr; ctx.fillText('= ' + r.expr, x0, cy);
    ctx.lineWidth = 1;
  } else {
    ctx.font = 'italic ' + FONT; ctx.fillStyle = C.mod;
    ctx.fillText(r.mod + (r.modType ? '  (' + r.modType + ')' : ''), x0, cy);
  }
  ctx.restore();
  ctx.font = FONT;
}

// ---- keyframe navigator ◀ ◆ ▶ (After Effects style)
const NAV_W = 44;   // from the first arrow to the right edge
// room the arrows / key button take on a row: none where nothing is drawn there
function navRoom(row) {
  if (row.type === 'ctrl') return row.r.kind === 'expr' || row.r.kind === 'mod' ? 0 : NAV_W;
  return !row.open && timesOf(row).length ? NAV_W : 0;   // an open tool row: its controls carry the arrows
}
const navX = () => ({ prev: V.LW - 38, key: V.LW - 25, next: V.LW - 12 });
function keyAtTime(s) { return (M.keys[s] || []).find((k) => Math.abs(k.t - M.time) < 1e-6); }
function drawNav(row, cy, i) {
  if (row.type === 'ctrl' && (row.r.kind === 'expr' || row.r.kind === 'mod')) return;
  if (row.type === 'tool' && row.open) return;
  const ts = timesOf(row);
  if (!ts.length && row.type === 'tool') return;
  const n = navX();
  if (C.navSel && i !== hoverRow && !rowOn(row) && !toolOn(row.tool.name)) {
    // quiet: only a small key mark on control rows (accent when a key sits at the playhead)
    if (row.type === 'ctrl' && !isPathXY(row.r.s)) {
      const on = !!rowKeyAt(row);
      ctx.beginPath(); ctx.moveTo(n.key, cy - 3); ctx.lineTo(n.key + 3, cy); ctx.lineTo(n.key, cy + 3); ctx.lineTo(n.key - 3, cy); ctx.closePath();
      ctx.fillStyle = on ? C.keySel : '#5a5a5a'; ctx.fill();
    }
    return;
  }
  const hasPrev = ts.some((t) => t < M.time - 1e-6), hasNext = ts.some((t) => t > M.time + 1e-6);
  // Resolve inspector style: thin chevrons, filled grey diamond, red when a key sits at the playhead
  ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // arrows only where there is a key to jump to
  ctx.strokeStyle = C.nav;
  if (hasPrev) { ctx.beginPath(); ctx.moveTo(n.prev + 2, cy - 4); ctx.lineTo(n.prev - 2, cy); ctx.lineTo(n.prev + 2, cy + 4); ctx.stroke(); }
  if (hasNext) { ctx.beginPath(); ctx.moveTo(n.next - 2, cy - 4); ctx.lineTo(n.next + 2, cy); ctx.lineTo(n.next - 2, cy + 4); ctx.stroke(); }
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  if (row.type === 'ctrl' && !isPathXY(row.r.s)) {   // no key button on a path's Position row: its keys are the path's points
    const on = !!rowKeyAt(row);
    ctx.beginPath(); ctx.moveTo(n.key, cy - 4); ctx.lineTo(n.key + 4, cy); ctx.lineTo(n.key, cy + 4); ctx.lineTo(n.key - 4, cy); ctx.closePath();
    ctx.fillStyle = on ? C.keySel : C.navKey; ctx.fill();
  }
}
function navClick(row, x) {
  // only where drawNav drew something: elsewhere the click belongs to the row (no invisible click zones)
  if (row.type === 'tool' && row.open) return false;
  if (row.type === 'ctrl' && (row.r.kind === 'expr' || row.r.kind === 'mod')) return false;
  const n = navX();
  const ts = keyTimesOfRow(row);
  if (!ts.length && row.type === 'tool') return false;
  const p = ts.filter((t) => t < M.time - 1e-6).pop(), q = ts.find((t) => t > M.time + 1e-6);
  if (p != null && Math.abs(x - n.prev) <= 6.5) { scrubTo(p); return true; }
  if (q != null && Math.abs(x - n.next) <= 6.5) { scrubTo(q); return true; }
  if (row.type === 'ctrl' && Math.abs(x - n.key) <= 8 && !row.r.s) {
    if (row.r.kind === 'static') animateRow(row);
    else flashStatus(row.r.kind === 'expr' ? 'Driven by an expression' : 'Driven by ' + row.r.mod, 1500);
    return true;
  }
  if (row.type === 'ctrl' && Math.abs(x - n.key) <= 6.5 && !isPathXY(row.r.s)) {
    const hit = rowKeyAt(row);
    if (hit) { const { s: ks, k } = hit; edit('Remove keyframe', () => { M.keys[ks] = (M.keys[ks] || []).filter((kk) => kk !== k); sel.delete(id(ks, k.t)); return [ks]; }, [ks]); }   // a linked Position key: removes the path point
    else {
      const s = row.r.s;
      const t = M.time;
      ask('value', { own: row.r.own, oid: row.r.oid, t }).then((r) => {
        if (!r.ok || typeof r.v !== 'number') { showWarn('Add key failed: ' + (r.err || 'no numeric value')); return; }
        edit('Add keyframe', () => {
          M.keys[s] = (M.keys[s] || []).filter((kk) => kk.t !== t).concat([{ t, v: r.v, lt: null, lv: null, rt: null, rv: null, f: [] }]).sort((a, b) => a.t - b.t);
          return [s];
        }, [s]);
      });
    }
    return true;
  }
  return false;
}

function drawSummaryKeys(row, cy, tx, onBar) {
  const ss = splinesOfRow(row), n = ss.length, some = sel.size > 0, R = KEY_R() * (onBar ? 0.85 : 1), all = [], at = [], plain = onBar ? C.keyOnBar : sumKeyColor(row);
  for (const s of ss) { all.push(curveKeysOf(s)); at.push(0); }
  for (const t of timesOf(row)) {
    const x = xOf(t); if (x < tx - 8 || x > W + 8) continue;
    let found = 0, on = 0, kind = '';
    for (let i = 0; i < n; i++) {
      const ks = M.keys[ss[i]] || NO_KEYS; let j = at[i];
      while (j < ks.length && ks[j].t <= t - 1e-6) j++;      // the times come in order. A curve's keys do too
      at[i] = j;
      const k = j < ks.length && Math.abs(ks[j].t - t) < 1e-6 ? ks[j] : null; if (!k) continue;
      const kd = kindOf(k, all[i]); kind = !found++ || kind === kd ? kd : 'mixed';
      if (some && sel.has(id(ss[i], t))) on++;
    }
    shape(x, cy, kind || 'mixed', R, found && on === found ? C.keySel : on ? C.keySelPart : plain);
  }
}
const NO_KEYS = [];

// ---------------- timeline mode: tool bars ----------------
// bars take the node's colour: a custom tile colour if set, otherwise the category default
// native node colours per category (the tile stripe, measured from Fusion's Node Editor); everything else is the default grey.
// The timeline bar is that colour mixed down: 0.4 * colour + 24, which matches the native timeline bars.
const NODE_COLORS = { Transform: '#c6a077', Blur: '#ffa833', Color: '#9fc615', Generator: '#5f9920', Mask: '#996600',
  Matte: '#448f65', Paint: '#e98cb5', Warp: '#8c5a3f', Tracking: '#eb6e00', Particles: '#9973a0', Shape: '#954bcd',
  '3D': '#156284', USD: '#156284', VR: '#009899', 'I/O': '#79a8d0' };
const barOfNode = (hex) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.4 + 24).toString(16).padStart(2, '0')).join('');
const CAT_COLORS = {};
for (const k in NODE_COLORS) CAT_COLORS[k] = barOfNode(NODE_COLORS[k]);
const catColor = (cat) => CAT_COLORS[(cat || '').split('\\')[0]] || '#525252';
const lum = kept1((hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; });
// key colours (one place, so a skin could change them per row)
function keyColor(row) { return C.key; }
function sumKeyColor(row) { const nc = C.sumByNode && nodeColOf(row.tool); return nc ? mixHex(nc, C.keySum, 0.65) : C.keySum; }
const mixed = kept2((ab, t) => { const [a, b] = ab.split('|'); return '#' + [1, 3, 5].map((i) => { const x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16); return Math.round(x + (y - x) * t).toString(16).padStart(2, '0'); }).join(''); }), mixHex = (a, b, t) => mixed(a + '|' + b, t);
const shade = kept2((hex, f) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join(''));
function barColors(e) {
  let fill = catColor(e.cat);
  if (e.tile) fill = tileCol(e.tile);
  return [fill, shade(fill, 1.25)];
}
// trim of a timeline entry in panel terms: s/e frames (untrimmed = +-1e9), plus the visible bar
function trimOf(e) {
  if (e.gen) { const [a, b] = regionOf(e); return { s: a, e: b, gen: true }; }
  return { s: e.e0, e: Math.abs(e.e1) >= 1e8 ? e.e1 : Math.floor(e.e1), gen: false };
}
// input range of a tool, worked out like the native timeline: generators from their own extent,
// filters from what their required image inputs deliver (followed upstream). Fusion's region attributes can lag.
let regCache = null;
function regionOf(e, seen) {
  if (!regCache) regCache = {};
  if (regCache[e.name]) return regCache[e.name];
  let r;
  if (e.gen) r = [e.gi != null ? e.gi : e.r0, e.go != null ? e.go : Math.floor(e.r1)];
  else if (e.src && e.src.length) {
    seen = seen || new Set(); seen.add(e.name);
    r = [-Infinity, Infinity];
    for (const n of e.src) {
      const se = M.tl.find((x) => x.name === n);
      // one source can be reached over several paths: `seen` alone would take it for a loop and use Fusion's older range
      const sr = regCache[n] || (se && !seen.has(n) ? regionOf(se, seen) : [e.r0, Math.floor(e.r1)]);
      r = [Math.max(r[0], sr[0]), Math.min(r[1], sr[1])];
    }
  } else r = [e.r0, Math.floor(e.r1)];
  // an open-ended extent (+-1e9, e.g. sEllipse) is drawn only across the render range, like Fusion's own bars
  if (M.range[2] != null && r[0] <= -1e8) r = [M.range[2], r[1]];
  if (M.range[3] != null && r[1] >= 1e8) r = [r[0], M.range[3]];
  regCache[e.name] = r;
  return r;
}
// visible bar = what the tool really renders: its input range cut by the trim
function barOf(e) {
  if (!e.gen && e.conn === false) return [NaN, NaN];          // filter without input: no bar
  const [r0, r1] = regionOf(e);
  if (e.gen) return [r0, r1];
  const b0 = Math.max(r0, e.e0), b1 = Math.min(r1, Math.floor(e.e1));
  return [b0, b1];
}
// a trim that lies completely outside the input range: drawn as a dashed outline so it can be reached again
function ghostOf(e) {
  if (e.gen || e.conn === false) return null;
  const [b0, b1] = barOf(e); if (b1 >= b0) return null;
  if (Math.abs(e.e0) >= 1e8 && Math.abs(e.e1) >= 1e8) return null;
  const [r0, r1] = regionOf(e);
  const g0 = Math.abs(e.e0) >= 1e8 ? r0 : Math.floor(e.e0), g1 = Math.abs(e.e1) >= 1e8 ? r1 : Math.floor(e.e1);
  return g1 >= g0 ? [g0, g1] : [g0, g0];
}
function drawBar(row, y) {
  const [b0, b1] = barOf(row.tl);
  if (!(b1 >= b0)) {
    const g = ghostOf(row.tl); if (!g) return;
    const x0 = Math.round(xOf(g[0])), x1 = Math.round(xOf(g[1] + 1)), top = y + 2, h = V.ROW - 4;
    ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = rowOn(row) ? C.ghostSel : C.ghost;
    ctx.strokeRect(x0 + 0.5, top + 0.5, Math.max(4, x1 - x0) - 1, h - 1); ctx.restore();
    ctx.font = FONT_S; ctx.fillStyle = C.ghostText; ctx.textBaseline = 'middle';
    ctx.fillText(isOff(trimOf(row.tl)) ? 'cut off by its group (right-click: Reset trim)' : 'trim outside input (right-click: Reset trim)', x0 + 6, top + h / 2);
    return;
  }
  let x0 = Math.round(xOf(b0)), x1 = Math.round(xOf(b1 + 1));
  if (x1 - x0 < 6) { const c = (x0 + x1) / 2; x0 = Math.round(c - 3); x1 = x0 + 6; }
  const [fill, edge] = barColors(row.tl);
  const on = rowOn(row);   // the panel selection = the bars that trim/move together
  const top = y + 2, h = V.ROW - 4;
  if (C.barStyle === 'neon') {   // skin option: a glowing outline in the node colour over a dark body
    const node = nodeColOf(row.tool) || C.barDefault, nc = on ? shade(node, 1.25) : node;
    ctx.fillStyle = rgbaOf(isHex6(nc) ? nc : '#808080', on ? 0.2 : 0.1); ctx.beginPath(); ctx.roundRect(x0 + 0.5, top + 1.5, x1 - x0 - 1, h - 3, 4); ctx.fill();
    ctx.save(); ctx.shadowColor = nc; ctx.shadowBlur = on ? 8 : 5; ctx.strokeStyle = nc; ctx.lineWidth = on ? 1.6 : 1.2; ctx.stroke(); ctx.restore();
    ctx.font = FONT_S; ctx.textBaseline = 'middle'; ctx.fillStyle = on ? C.barText : mixHex(nc, '#ffffff', 0.45);
    const a = String(b0), b = String(b1), wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
    if (x1 - x0 > wa + 14 && clearOfKeys(row, x0 + 7, x0 + 7 + wa)) ctx.fillText(a, x0 + 7, top + h / 2 + 1);
    if (x1 - x0 > wa + wb + 28 && clearOfKeys(row, x1 - 8 - wb, x1 - 8)) ctx.fillText(b, x1 - 8 - wb, top + h / 2 + 1);
    return;
  }
  if (C.barStyle === 'slim' || C.barStyle === 'edge') {
    const node = nodeColOf(row.tool) || C.barDefault;
    const nc = on ? shade(node, 1.15) : mixHex(node, C.bg, 0.25);
    ctx.font = FONT_S; ctx.textBaseline = 'middle';
    const a = String(b0), b = String(b1);
    if (C.barStyle === 'slim') {   // thin bar along the row bottom, numbers just outside its ends
      ctx.fillStyle = nc; ctx.beginPath(); ctx.roundRect(x0, y + V.ROW - 7, x1 - x0, 4, 2); ctx.fill();
      ctx.fillStyle = on ? C.barText : C.ghostText;
      const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
      ctx.textAlign = 'right'; if (clearOfKeys(row, x0 - 4 - wa, x0 - 4)) ctx.fillText(a, x0 - 4, y + V.ROW - 5);
      ctx.textAlign = 'left'; if (clearOfKeys(row, x1 + 4, x1 + 4 + wb)) ctx.fillText(b, x1 + 4, y + V.ROW - 5);
      return;
    }
    // edge: dark body, coloured top edge and in / out handles
    ctx.fillStyle = mixHex(fill, C.bg, on ? 0.2 : 0.45); ctx.fillRect(x0, top, x1 - x0, h);
    ctx.fillStyle = nc; ctx.fillRect(x0, top, x1 - x0, 2); ctx.fillRect(x0, top, 3, h); ctx.fillRect(x1 - 3, top, 3, h);
    ctx.font = FONT; ctx.fillStyle = C.barText;
    const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
    if (x1 - x0 > wa + 14 && clearOfKeys(row, x0 + 7, x0 + 7 + wa)) ctx.fillText(a, x0 + 7, top + h / 2 + 1);
    if (x1 - x0 > wa + wb + 28 && clearOfKeys(row, x1 - 8 - wb, x1 - 8)) ctx.fillText(b, x1 - 8 - wb, top + h / 2 + 1);
    return;
  }
  ctx.fillStyle = on ? shade(fill, 1.3) : fill; ctx.fillRect(x0, top, x1 - x0, h);
  ctx.strokeStyle = on ? shade(fill, 1.9) : edge; ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, top + 0.5, x1 - x0 - 1, h - 1);
  // start / end numbers inside the bar
  ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.fillStyle = lum(fill) > 0.55 ? '#141414' : C.barText;   // readable on light bars
  const a = String(b0), b = String(b1), wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
  if (x1 - x0 > wa + 10 && clearOfKeys(row, x0 + 4, x0 + 4 + wa)) ctx.fillText(a, x0 + 4, top + h / 2);
  if (x1 - x0 > wa + wb + 20 && clearOfKeys(row, x1 - 5 - wb, x1 - 5)) ctx.fillText(b, x1 - 5 - wb, top + h / 2);
}
// a bar's start / end number is left out where a key of the row would sit on it
function clearOfKeys(row, xa, xb) {
  if (row.open) return true;   // an open tool's keys are on the rows below
  const r = KEY_R() + 1;
  return !timesOf(row).some((t) => { const kx = xOf(t); return kx + r > xa && kx - r < xb; });
}
function barHit(row, x) {
  if (!row || !row.tl) return null;
  let [b0, b1] = barOf(row.tl);
  if (!(b1 >= b0)) { const g = ghostOf(row.tl); if (!g) return null; return xOf(g[0]) <= x && x <= xOf(g[1] + 1) + 4 ? 'ghost' : null; }
  let x0 = xOf(b0), x1 = xOf(b1 + 1);
  // narrow bars: left half grabs the start, right half the end, so a tiny bar can always be widened again
  if (x1 - x0 < 14) { const c = (x0 + x1) / 2; if (x >= c - 9 && x <= c + 9) return x < c ? 'start' : 'end'; return null; }
  if (Math.abs(x - x0) <= 5) return 'start';
  if (Math.abs(x - x1) <= 5) return 'end';
  if (x > x0 && x < x1) return 'move';
  return null;
}
const pendTrim = new Map(); let trimWriting = false;
function queueTrim(name, tr) { pendTrim.set(name, tr); lastTrimLocal = performance.now(); pumpTrim(); }
async function flushTrims() { while (trimWriting || pendTrim.size) { pumpTrim(); await new Promise((r) => setTimeout(r, 4)); } }
async function pumpTrim() {
  if (trimWriting || !pendTrim.size) return;
  trimWriting = true;
  const writes = [...pendTrim.entries()].map(([tool, t]) => ({ tool, s: t.s, e: t.e, gen: t.gen })); pendTrim.clear();
  const r = await ask('settrim', { writes, comp: M.comp });
  if (!r.ok) showWarn('Trim failed: ' + r.err);
  lastTrimLocal = performance.now(); trimWriting = false; pumpTrim();
}
// apply a trim locally (optimistic) so the bar follows the mouse
function setLocalTrim(e, tr) {
  regCache = null;   // ranges downstream follow
  if (tr.gen) { e.r0 = tr.s; e.r1 = tr.e + 0.9999; e.gi = tr.s; e.go = tr.e; }
  else { e.e0 = tr.s; e.e1 = Math.abs(tr.e) >= 1e8 ? tr.e : tr.e + 0.9999; }
}
// a group that makes its own image: the range Fusion reports for it follows the tools inside a moment later
function freeRegion(m, tr) {
  const e = m.row.tl; regCache = null;
  if (!isOpen(e.r0)) e.r0 = Math.min(m.r0, isOpen(tr.s) ? m.r0 : tr.s);
  if (!isOpen(e.r1)) e.r1 = Math.max(m.r1, isOpen(tr.e) ? m.r1 : tr.e) + 0.9999;
}
// a linked tool whose sources aren't known here (3D and material tools: only images are followed): its range in Fusion
// is from before the drag, so it goes along until Fusion's own one is read again
function linkedRegion(l, part, d, tr) {
  const e = l.row.tl; if (l.gen || (e.src || []).length) return;
  const [r0, r1] = l.raw; e.r0 = r0; e.r1 = r1; regCache = null;
  if (!d) return;
  if (!isOpen(r0)) { if (part === 'move') e.r0 = Math.min(r0, r0 + d); else if (part === 'start' && l.b0 === l.of.b0) e.r0 = Math.min(r0, tr.s); }
  if (!isOpen(r1)) { if (part === 'move') e.r1 = Math.max(r1, r1 + d); else if (part === 'end' && l.b1 === l.of.b1) e.r1 = Math.max(r1, tr.e + 0.9999); }
}
// all bars that trim/move together: the grabbed one plus every selected tool row
function trimGroup(row) {
  const out = [row];
  for (const r of rows) if (r !== row && r.type === 'tool' && r.tl && rowSel.has(rowKey(r)) && rowSel.has(rowKey(row))) out.push(r);
  return out;
}

// ---------------- groups and macros: the bar also controls the tools inside ----------------
// Fusion ignores a trim on the group itself: the tools after it are connected to the tool inside. So the group's bar
// passes its changes on: a move shifts every tool inside, an edge cuts the tools that reach past it (they come back when
// the edge does). A tool inside keeps its own bar and can still be trimmed by itself.
const isGroup = (e) => !!e && (e.regid === 'GroupOperator' || e.regid === 'MacroOperator');
const isOpen = (v) => Math.abs(v) >= 1e8;
const isOff = (t) => t.s > t.e;
// the tools inside the groups among `names`, nested ones included: { group: [names] }, null when it can't be read
async function readKids(names) {
  const groups = names.filter((n) => isGroup(M.tl.find((e) => e.name === n)));
  if (!groups.length) return {};
  let r;
  committing++;      // an undo waits for the edit that comes now
  try { r = await ask('kids', { groups, comp: M.comp }); } finally { committing--; }
  if (!r.ok || !r.kids) { showWarn('Reading the group failed: ' + (r.err || 'no answer')); return null; }
  return r.kids;
}
// What a tool's range is without the cuts of its group: comp|tool -> { set: the trim the group's bar left it with,
// own: the range it had before, +-Infinity for an edge that goes with the group's }. Only used while the tool still has `set`.
const ownTrims = new Map();
function linkedOf(e, m) {
  const orig = Object.assign({}, trimOf(e)), [b0, b1] = barOf(e), mem = ownTrims.get(M.comp + '|' + e.name);
  let own;
  if (mem && mem.set.s === orig.s && mem.set.e === orig.e) own = mem.own;
  else if (isOff(orig)) own = { s: orig.s, e: orig.e };
  else own = { s: isOpen(orig.s) || b0 === m.b0 ? -Infinity : orig.s, e: isOpen(orig.e) || b1 === m.b1 ? Infinity : orig.e };
  const tool = M.tools.find((t) => t.name === e.name) || { name: e.name, rows: [] };
  return { row: { type: 'tool', tool, tl: e }, name: e.name, orig, own, b0, b1, raw: [e.r0, e.r1], gen: !!e.gen, splines: [], of: m };
}
// the tools inside every group of `members`; kids: from readKids
function linkKids(members, kids) {
  const out = [], done = new Set(members.map((m) => m.name));
  for (const m of members) for (const n of kids[m.name] || []) {
    const e = !done.has(n) && M.tl.find((x) => x.name === n);
    if (e) { done.add(n); out.push(linkedOf(e, m)); }
  }
  // a filter that only gets images from generators in here follows them by itself: an open end can stay open
  const by = new Map(out.map((l) => [l.name, l]));
  const rides = (l, seen) => l.gen || (!seen.has(l.name) && l.row.tl.src.length > 0
    && l.row.tl.src.every((n) => by.has(n) && rides(by.get(n), new Set(seen).add(l.name))));
  for (const l of out) l.rides = !l.gen && rides(l, new Set());
  for (const m of members) {
    m.kids = out.filter((l) => l.of === m);
    // a group that makes its own image: no input limits it, only what the tools inside can reach
    m.free = isGroup(m.row.tl) && !(m.row.tl.src || []).length && m.kids.some((l) => l.gen);
  }
  return out;
}
// the selected tools without those inside a selected group (they follow the group); `keep` stays in any case
const dropKids = (names, kids, keep) => {
  const inside = new Set(names.flatMap((n) => kids[n] || []));
  return names.filter((n) => n === keep || !inside.has(n));
};
function linkedMove(l, d) {
  const t = Object.assign({}, l.orig);
  if (!d) return t;
  const bar = !l.gen && !l.rides && l.b1 >= l.b0;
  if (!isOpen(t.s)) t.s += d; else if (bar) t.s = l.b0 + d;
  if (!isOpen(t.e)) t.e += d; else if (bar) t.e = l.b1 + d;
  return t;
}
// part: the group's edge that moved; s / e: where the group's edges are now
function linkedEdge(l, part, s, e) {
  const t = Object.assign({}, l.orig), off = isOff(l.orig);
  const stay = (v) => (l.rides || l.row.tl.conn === false) && isOpen(v);
  if ((part !== 'end' || off) && !stay(l.orig.s)) t.s = Math.max(l.own.s, s);
  if ((part !== 'start' || off) && !stay(l.orig.e)) t.e = Math.min(l.own.e, e);
  if (t.s <= t.e) return t;
  if (off) return Object.assign({}, l.orig);
  // nothing left. Fusion refuses an end before the start, so the filter gets a range between two frames; a generator
  // always has at least one frame
  const at = part === 'start' ? (l.b1 >= l.b0 ? l.b1 : t.e) : (l.b1 >= l.b0 ? l.b0 : t.s);
  return { s: l.gen ? at : at + 0.5, e: at, gen: l.gen };
}
function keepOwn(l, d) {
  if (!l.cur) return;
  const own = d ? { s: l.own.s + d, e: l.own.e + d } : l.own;
  ownTrims.set(M.comp + '|' + l.name, { set: { s: l.cur.s, e: l.cur.e }, own });
}
const sameTrim = (a, b) => a.s === b.s && a.e === b.e;

async function startTrim(row, part, x, kids) {
  if (!kids) {
    const names = trimGroup(row).map((r) => r.tool.name);
    if (names.some((n) => isGroup(M.tl.find((e) => e.name === n)))) {
      kids = await readKids(names);
      if (!kids || !btnDown || act) return;
      row = rows.find((r) => rowKey(r) === rowKey(row) && r.tl); if (!row) return;   // the rows were built again meanwhile
    } else kids = {};
  }
  const grab = trimGroup(row), use = new Set(dropKids(grab.map((r) => r.tool.name), kids, row.tool.name));
  const members = grab.filter((r) => use.has(r.tool.name)).map((r) => {
    const [b0, b1] = barOf(r.tl);
    const ks = part === 'move' ? splinesOfRow(r) : [];
    const gen = !!r.tl.gen;
    const [rr0, rr1] = regionOf(r.tl);
    return { row: r, name: r.tool.name, orig: Object.assign({}, trimOf(r.tl)), b0, b1, splines: ks, gen, r0: rr0, r1: rr1 };
  });
  let linked = linkKids(members, kids);
  if (part === 'move') for (const l of linked) l.splines = splinesOfRow(l.row);
  const names = new Set(members.concat(linked).map((m) => m.name));
  const fedBy = (e, seen) => (e.src || []).some((n) => { if (names.has(n)) return true; if (seen.has(n)) return false; seen.add(n); const se = M.tl.find((x) => x.name === n); return se ? fedBy(se, seen) : false; });
  // An untrimmed bar has no room of its own: moved, it stays where it is and only its keys go along (an untrimmed group
  // stays with everything inside). Not when a tool that does move feeds it.
  if (part === 'move') {
    for (const m of members) m.stays = !m.gen && !m.free && isOpen(m.orig.s) && isOpen(m.orig.e);
    for (let again = true; again;) {
      again = false; names.clear();
      for (const m of members) if (!m.stays) for (const x of [m, ...m.kids]) names.add(x.name);
      for (const m of members) if (m.stays && fedBy(m.row.tl, new Set([m.name]))) { m.stays = false; again = true; }
    }
    for (const m of members) if (m.stays && isGroup(m.row.tl)) { m.splines = []; m.kids = []; linked = linked.filter((l) => l.of !== m); }
  }
  const all = members.concat(linked);
  for (const m of members) m.fedByGroup = !m.gen && fedBy(m.row.tl, new Set([m.name]));
  const allS = all.flatMap((m) => m.splines);
  if (allS.length && !flagsReady(allS)) { whenFlags(allS, () => startTrim(row, part, x, kids)); return; }
  const g = members[0];
  act = { type: 'trim', part, x0: x, moved: false, members, linked, b0: g.b0, b1: g.b1, ksnap: snapshot(allS), d: 0, selBefore: new Set(sel) };
}
// snapping follows the grabbed bar: its edge to the playhead, and to the comp's first / last frame.
// A moved bar snaps its start to the first frames and its end to the last ones, whichever is nearer.
function snapTrim(a, raw, d) {
  let bd = Infinity;
  const near = (from, to, px) => {
    if (to == null) return;
    const dist = Math.abs(from + raw - to) * V.ppf;
    if (dist < px && dist < bd) { bd = dist; d = to - from; }
  };
  const [g0, g1, r0, r1] = M.range;   // global and render range: both are comp edges when they differ
  near(a.part === 'end' ? a.b1 : a.b0, M.time, 8);
  if (a.part !== 'end') { near(a.b0, g0, 10); near(a.b0, r0, 10); }
  if (a.part !== 'start') { near(a.b1, g1, 10); near(a.b1, r1, 10); }
  return d;
}
// a moved bar. Only limits that exist shift: an untrimmed tool stays untrimmed, its keys still move. A bar trimmed on
// one side only moves as a whole, like in Resolve: its open side is set too, unless it is back at the end of its input
function movedTrim(m, tr, d) {
  if (tr.gen || !isOpen(m.orig.s)) tr.s = m.orig.s + d;
  if (tr.gen || !isOpen(m.orig.e)) tr.e = m.orig.e + d;
  if (tr.gen || !d || m.fedByGroup || isOpen(m.orig.s) === isOpen(m.orig.e) || !(m.b1 >= m.b0)) return;
  if (isOpen(m.orig.s) && m.b0 + d > m.r0) tr.s = m.b0 + d;
  if (isOpen(m.orig.e) && m.b1 + d < m.r1) tr.e = m.b1 + d;
}
function moveTrim(x) {
  const a = act;
  const moveKeys = (m, by) => {
    for (const s2 of m.splines) {
      M.keys[s2] = a.ksnap[s2].map((k) => Object.assign({}, k, { t: k.t + by, f: (k.f || []).slice() }));
      flagsFromKeys(s2); queueWrite(s2);
    }
  };
  let d = Math.round((x - a.x0) / V.ppf);
  if (!a.moved && Math.abs(x - a.x0) < 3) return;
  if (a.members.every((m) => m.stays && !m.splines.length)) return;   // nothing that could move
  if (snapOn() && !a.members[0].stays) d = snapTrim(a, (x - a.x0) / V.ppf, d);
  // filters cannot reach beyond what their input delivers: limit the offset for the whole group.
  // Not when their source is trimmed in the same drag: then the limit moves along with it.
  for (const m of a.members) if (!m.gen && !m.fedByGroup && !m.free && !m.stays) {
    if (a.part === 'start') d = Math.max(d, m.r0 - m.b0);
    else if (a.part === 'end') d = Math.min(d, m.r1 - m.b1);
    else { d = Math.max(d, m.r0 - m.b0); d = Math.min(d, m.r1 - m.b1); }
  }
  a.moved = true;
  if (d === a.d) return;
  a.d = d;
  for (const m of a.members) {
    if (m.stays) { moveKeys(m, d); continue; }
    const tr = Object.assign({}, m.orig);
    // at least one frame stays
    if (a.part === 'start') tr.s = Math.min(m.b0 + d, m.b1);
    else if (a.part === 'end') tr.e = Math.max(m.b1 + d, m.b0);
    else {
      movedTrim(m, tr, d);
      if (m.free && d) { tr.s = isOpen(m.orig.s) ? m.b0 + d : tr.s; tr.e = isOpen(m.orig.e) ? m.b1 + d : tr.e; }
      moveKeys(m, d);
    }
    setLocalTrim(m.row.tl, tr);
    if (m.free) freeRegion(m, tr);
    queueTrim(m.name, tr);
    m.cur = tr;
    for (const l of m.kids || []) {
      const lt = !d ? Object.assign({}, l.orig) : a.part === 'move' ? linkedMove(l, d) : linkedEdge(l, a.part, tr.s, tr.e);
      if (a.part === 'move') moveKeys(l, d);
      linkedRegion(l, a.part, d, lt);
      if (sameTrim(lt, l.cur || l.orig)) continue;
      setLocalTrim(l.row.tl, lt); queueTrim(l.name, lt); l.cur = lt;
    }
  }
  if (a.part === 'move') sel.clear();
  redraw();
}
// the start or the end of the selected bars to the playhead: its frame becomes their first / last one. Longer again too, as far
// as the input reaches. A bar that would have nothing left stays as it is
async function trimToPlayhead(part) {
  if (!isTL()) { flashStatus('Trimming needs Timeline mode', 1500); return; }
  const names = rows.filter((r) => r.type === 'tool' && rowSel.has(rowKey(r))).map((r) => r.tool.name);
  if (!names.length) { flashStatus('Select a tool first', 1400); return; }
  const comp = M.comp, T = Math.round(M.time), start = part === 'start';
  const kids = await readKids(names); if (!kids || M.comp !== comp || act) return;
  const members = [];
  for (const n of dropKids(names, kids)) {
    const row = rows.find((r) => r.type === 'tool' && r.tl && r.tool.name === n); if (!row) continue;
    const [b0, b1] = barOf(row.tl), [r0, r1] = regionOf(row.tl);
    members.push({ row, name: n, orig: Object.assign({}, trimOf(row.tl)), b0, b1, r0, r1 });
  }
  linkKids(members, kids);
  // sources first: what comes after them can reach as far as they do now
  const order = [], done = new Set();
  const visit = (e) => { if (!e || done.has(e.name)) return; done.add(e.name); for (const s of e.src || []) visit(M.tl.find((x) => x.name === s)); const m = members.find((x) => x.name === e.name); if (m) order.push(m); };
  for (const m of members) visit(m.row.tl);
  const trims = [];
  let outside = false;
  for (const m of order) {
    const e = m.row.tl, [b0, b1] = barOf(e), [r0, r1] = regionOf(e);
    if (!(b1 >= b0) || (start ? T > b1 : T < b0)) { outside = true; continue; }
    const free = e.gen || m.free, to = free ? T : start ? Math.max(T, r0) : Math.min(T, r1), was = start ? b0 : b1;
    if (to === was) continue;
    const tr = Object.assign({}, m.orig, start ? { s: to } : { e: to });
    setLocalTrim(e, tr); if (m.free) freeRegion(m, tr);
    trims.push(trimW(m.name, tr, m.orig));
    for (const l of m.kids) {
      const lt = linkedEdge(l, part, tr.s, tr.e);
      linkedRegion(l, part, to - was, lt);
      if (sameTrim(lt, l.orig)) continue;
      l.cur = lt; keepOwn(l, 0); setLocalTrim(l.row.tl, lt); trims.push(trimW(l.name, lt, l.orig));
    }
  }
  redraw();
  if (trims.length) commit('Trim tool' + (order.length > 1 ? 's' : ''), {}, [], trims, false);
  else if (outside) flashStatus('The playhead is outside the bar', 1500);
}
const trimW = (tool, tr, orig) => ({ tool, s: tr.s, e: tr.e, gen: !!tr.gen, orig: orig ? { s: orig.s, e: orig.e, gen: !!orig.gen } : null });
// how far a tool may reach inside the groups around it, leaving out the groups in `skip`
function groupLimits(name, skip) {
  let s = -1e9, e = 1e9;
  const seen = new Set();
  for (let t = M.tools.find((x) => x.name === name); t && t.par && !seen.has(t.par); t = M.tools.find((x) => x.name === t.par)) {
    seen.add(t.par);
    const g = !skip.has(t.par) && M.tl.find((x) => x.name === t.par); if (!g) continue;
    const tr = trimOf(g); if (isOff(tr)) continue;
    s = Math.max(s, tr.s); e = Math.min(e, tr.e);
  }
  return s <= e ? { s, e } : { s: -1e9, e: 1e9 };
}
async function resetTrim(names) {
  const comp = M.comp;
  if (!isTL() && !(await readBars())) return;      // Keyframes mode doesn't keep the bars up to date
  const kids = await readKids(names); if (!kids || M.comp !== comp) return;
  // a group or macro: everything inside it too, also trims made on the tools themselves
  const trims = [], picked = new Set(names.concat(...names.map((n) => kids[n] || [])));
  for (const n of picked) {
    const e = M.tl.find((x) => x.name === n); if (!e) continue;
    ownTrims.delete(M.comp + '|' + n);
    // generators: their own extent back to the render range; others: no enabled region. Inside a group: as long as its bar
    const before = trimOf(e), lim = groupLimits(n, picked);
    if (e.gen && M.range[2] == null) continue;
    const after = e.gen ? { s: Math.max(M.range[2], lim.s), e: Math.min(M.range[3], lim.e), gen: true } : { s: lim.s, e: lim.e, gen: false };
    if (after.s > after.e || sameTrim(before, after) || (!e.gen && isOpen(before.s) && isOpen(before.e))) continue;
    setLocalTrim(e, after); trims.push(trimW(n, after, before));
  }
  redraw();
  if (trims.length) commit('Reset trim', {}, [], trims, false);
  else flashStatus('No trim to reset', 1500);
}

// ---------------- scrollbars (like the Spline view) ----------------
// What the horizontal bar stands for: the render range and a tenth of it on each side, wherever the keys lie.
// Outside of it the view gets by wheel, panning and zoom; the thumb then rests at that end.
function hExtent() {
  const [a, b] = renderRange(), pad = Math.max(1, b - a) * 0.1;
  return [a - pad, b + pad];
}
function hBar() {
  const drag = act && act.type === 'hscroll' ? act : null, [a, b] = drag ? drag.ext : hExtent();
  const x0 = TX() + 4, x1 = W - (vNeeded() ? SB + 6 : 4), tw = Math.max(0, x1 - x0), view = TW() / V.ppf;
  const tlen = Math.min(tw, Math.max(24, view / (b - a) * tw));
  const free = tw - tlen, go = Math.max(0, b - a - view);   // how far the thumb and the view can go
  const tx = drag ? drag.tx : x0 + (go > 0 ? Math.min(1, Math.max(0, (V.f0 - a) / go)) * free : 0);
  return { x0, tw, a, b, tx, tlen, free, go, y: H - SB - 3 };
}
// drag the thumb: from a view outside the bar's span the way back in is eased over the first pixels, so nothing jumps
function hDrag(d, x) {
  const h = d.h;
  if (!(h.go > 0 && h.free > 0)) return;
  const tx = Math.min(h.x0 + h.free, Math.max(h.x0, h.tx + x - d.x0));
  d.way += Math.abs(tx - d.tx); d.tx = tx;
  V.f0 = h.a + (tx - h.x0) / h.free * h.go + d.out * Math.max(0, 1 - d.way / 24);
  redrawView();
}
// a click beside the thumb: nearly one view further, up to the end of the span
function hPage(h, dir) {
  if (h.go > 0) { V.f0 = Math.min(h.a + h.go, Math.max(h.a, V.f0 + dir * TW() / V.ppf * 0.9)); redrawView(); }
}
function vNeeded() { return rows.length * V.ROW > H - V.RH - SB - 6; }
function vBar() {
  const y0 = V.RH + 4, y1 = H - SB - 8, th = y1 - y0;
  const total = rows.length * V.ROW, view = H - V.RH - SB - 6;
  return { y0, th, total, view, ty: y0 + (V.y0 / total) * th, tlen: Math.max(20, (view / total) * th), x: W - SB - 3 };
}
function pill(x, y, w, h, col) {
  const r = Math.min(w, h) / 2;
  ctx.fillStyle = col; ctx.beginPath();   // rounded on the short sides, horizontal or vertical
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
  // a thin dark outline, like Resolve's own thumbs, so the thumb stays visible over bars and keys
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
}
function drawScrollbars() {
  const h = hBar();
  if (NATIVE) ctx.part(0, 1);
  pill(h.tx, h.y, h.tlen, SB, (act && act.type === 'hscroll') ? C.scrollActive : C.scroll);
  if (NATIVE) ctx.part(1, 0);
  if (vNeeded()) { const v = vBar(); pill(v.x, v.ty, SB, v.tlen, (act && act.type === 'vscroll') ? C.scrollActive : C.scroll); }
}
function scrollHit(x, y) {
  const h = hBar();
  if (x >= TX() && y >= h.y - 3 && y <= h.y + SB + 3) return { type: 'h', onThumb: x >= h.tx && x <= h.tx + h.tlen, h };
  if (vNeeded()) { const v = vBar(); if (x >= v.x - 3 && y >= V.RH) return { type: 'v', onThumb: y >= v.ty && y <= v.ty + v.tlen, v }; }
  return null;
}

function clipText(s, x, y, maxW) {
  if (maxW <= 4) return;
  ctx.fillText(NATIVE ? ctx.clipped(s, maxW, cutText) : cutText(s, maxW), x, y);
}
function cutText(s, maxW) {
  let t = s;
  if (ctx.measureText(t).width > maxW) {
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    t += '…';
  }
  return t;
}

// the canvas draws with the bundled font once it is loaded (canvas text does not wait for it by itself)
const fontsIn = () => { if (NATIVE) ctx.fontsChanged(); redraw(); };
window.addEventListener('load', () => {      // after every script is in
  Promise.all([document.fonts.load(FONT), document.fonts.load(FONT_B), document.fonts.load(FONT_S)]).then(fontsIn).catch(() => {});
  document.fonts.addEventListener('loadingdone', fontsIn);      // its second file comes with the first name that has a letter like ő
});
