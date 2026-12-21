// Keyframes panel (by vizion1y) - Key types (smooth / flat / linear / step), hold cycle, view fitting
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- interpolation: Shift+S / F / L / H ----------------
function setInterp(kind) {
  const bys = selectedBySpline();
  if (!bys.size) return;
  edit({ smooth: 'Smooth keys', flat: 'Flatten keys', linear: 'Linear keys', hold: 'Step in keys', holdOut: 'Step out keys' }[kind], () => {
    const touched = [];
    for (const [s, ts] of bys) {
      const ks = M.keys[s] || [];
      // a path row's neighbours are on its twin row too (one curve in Fusion)
      const tw = pathTwin(s), all = tw ? ks.concat(M.keys[tw] || []).sort((a, b) => a.t - b.t) : ks;
      ks.forEach((k) => {
        if (!ts.has(k.t)) return;
        const i = all.indexOf(k), p = all[i - 1], n = all[i + 1];
        let f = (k.f || []).filter((x) => x !== 'Linear' && x !== 'StepIn' && x !== 'StepOut');
        const dl = p ? (k.t - p.t) / 3 : null, dr = n ? (n.t - k.t) / 3 : null;
        if (kind === 'hold') { f.push('StepIn'); }
        else if (kind === 'holdOut') { f.push('StepOut'); }
        else {
          let sl = 0, sr = 0;
          if (kind === 'linear') { f.push('Linear'); sl = p ? (k.v - p.v) / (k.t - p.t) : 0; sr = n ? (n.v - k.v) / (n.t - k.t) : 0; }
          else if (kind === 'smooth') { const sl2 = p && n ? (n.v - p.v) / (n.t - p.t) : 0; sl = sr = sl2; }   // first / last key: flat, like Fusion's Smooth
          if (dl != null) { k.lt = -dl; k.lv = -sl * dl; } else { k.lt = null; k.lv = null; }
          if (dr != null) { k.rt = dr; k.rv = sr * dr; } else { k.rt = null; k.rv = null; }
        }
        k.f = f;
      });
      touched.push(s);
    }
    return touched;
  }, [...bys.keys()]);
}

// Shift+H cycles the selected keys: step in -> step out -> back to what they were before (type + handles, custom
// ones included). The state before the cycle is remembered per key (spline + frame) for this session; keys without
// a remembered state (e.g. stepped via the menu, or after a restart) go to linear instead.
const holdMemo = new Map();
const memoKey = (s2, t) => M.comp + '|' + s2 + '@' + t;   // per comp: other comps can have curves with the same name
function cycleHold() {
  const bys = selectedBySpline(); if (!bys.size) return;
  let cur = null;
  for (const [s2, ts] of bys) { const k = (M.keys[s2] || []).find((kk) => ts.has(kk.t)); if (k) { cur = k.f || []; break; } }
  const stepIn = cur && cur.includes('StepIn'), stepOut = cur && cur.includes('StepOut');
  if (!stepIn && !stepOut) {
    for (const [s2, ts] of bys) for (const k of M.keys[s2] || []) if (ts.has(k.t)) {
      const f = k.f || [];
      if (!f.includes('StepIn') && !f.includes('StepOut')) holdMemo.set(memoKey(s2, k.t), { f: f.slice(), lt: k.lt, lv: k.lv, rt: k.rt, rv: k.rv });
    }
    setInterp('hold'); return;
  }
  if (stepIn) { setInterp('holdOut'); return; }
  // step out -> back to the remembered curve
  if (![...bys].some(([s2, ts]) => [...ts].some((t) => holdMemo.has(memoKey(s2, t))))) { setInterp('linear'); return; }
  edit('Restore keys', () => {
    const touched = [];
    for (const [s2, ts] of bys) {
      const ks = M.keys[s2] || [];
      ks.forEach((k, i) => {
        if (!ts.has(k.t)) return;
        const m = holdMemo.get(memoKey(s2, k.t));
        if (m) { k.f = m.f.slice(); k.lt = m.lt; k.lv = m.lv; k.rt = m.rt; k.rv = m.rv; holdMemo.delete(memoKey(s2, k.t)); }
        else {   // nothing remembered for this key: linear
          const p = ks[i - 1], n = ks[i + 1];
          k.f = (k.f || []).filter((x) => x !== 'StepIn' && x !== 'StepOut' && x !== 'Linear').concat(['Linear']);
          if (p) { const d = (k.t - p.t) / 3; k.lt = -d; k.lv = -(k.v - p.v) / (k.t - p.t) * d; } else { k.lt = null; k.lv = null; }
          if (n) { const d = (n.t - k.t) / 3; k.rt = d; k.rv = (n.v - k.v) / (n.t - k.t) * d; } else { k.rt = null; k.rv = null; }
        }
      });
      touched.push(s2);
    }
    return touched;
  }, [...bys.keys()]);
}

function deleteSelected() {
  const bys = selectedBySpline();
  if (!bys.size) return;
  if ([...bys.keys()].some(isPathXY)) {
    showWarn(PATH_POS_DEL);
    for (const s of [...bys.keys()]) if (isPathXY(s)) bys.delete(s);
    if (!bys.size) return;
  }
  edit('Delete keys', () => {
    const touched = [];
    for (const [s, ts] of bys) { M.keys[s] = (M.keys[s] || []).filter((k) => !ts.has(k.t)); touched.push(s); }
    sel.clear();
    return touched;
  }, [...bys.keys()]);
}

// ---------------- view ----------------
// the comp's render range (in / out), falling back to the global range
function fitRender() {
  const a = M.range[2] != null ? M.range[2] : M.range[0] != null ? M.range[0] : 0;
  const b = M.range[3] != null ? M.range[3] : M.range[1] != null ? M.range[1] : 100;
  const span = Math.max(10, b - a + 1);
  V.ppf = Math.max(0.05, (TW() - 30) / span);
  V.f0 = a - 15 / V.ppf;
  redraw();
}
function fit() {
  const a = M.range[0] != null ? M.range[0] : 0, b = M.range[1] != null ? M.range[1] : 100;
  const span = Math.max(10, b - a + 1);
  V.ppf = Math.max(0.05, (TW() - 30) / span);
  V.f0 = a - 15 / V.ppf;
  redraw();
}
