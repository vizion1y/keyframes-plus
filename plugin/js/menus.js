// Keyframes panel (by vizion1y) - Right-click menus, settings window, focus handling
// loaded in order by index.html; all files share one scope
'use strict';

// ---------------- right-click menu ----------------
const cmenu = $('cmenu');
function keyLabel(a) { return (BIND[a] || []).join(' / '); }
// hover tips show the current (custom) shortcuts
const TIPS = {
  fit: ['Fit', 'fit'], bEase: ['Ease', 'ease'], bStretch: ['Time Stretch', 'stretch'],
  modeBtn: ['Toggle Timeline Mode', 'mode'], viewSwitch: ['Spline', 'viewSwitch'],
};
function syncTips() {
  for (const el in TIPS) { const [t, a] = TIPS[el], k = keyLabel(a), n = $(el); if (n) n.title = k ? `${t}  (${k})` : t; }
  if (window.kf.switchKeys) window.kf.switchKeys(BIND.viewSwitch);      // it works in the Spline view too
}
function openCtx(items, x, y) {
  cmenu.innerHTML = items.map((it, i) => it === '-' ? '<div class="msep"></div>'
    : `<div class="mi${it.dis ? ' dis' : ''}${it.on ? ' on' : ''}" data-i="${i}">${it.label}<span class="sc">${it.key || ''}</span></div>`).join('');
  cmenu._items = items;
  cmenu.classList.add('open');
  const r = cmenu.getBoundingClientRect();
  cmenu.style.left = Math.max(SL() + 2, Math.min(x - OX, SW() - r.width - 2)) + 'px';
  cmenu.style.top = Math.max(ST() + 2, Math.min(y - OY, SH() - r.height - 2)) + 'px';
}
function closeCtx() { cmenu.classList.remove('open'); }
cmenu.addEventListener('mousedown', (e) => e.stopPropagation());
cmenu.addEventListener('click', (e) => {
  const el = e.target.closest('.mi'); if (!el || el.classList.contains('dis')) return;
  const it = cmenu._items[Number(el.dataset.i)]; closeCtx(); if (it && it.fn) it.fn();
});
document.addEventListener('mousedown', (e) => { if (!cmenu.contains(e.target)) closeCtx(); });
// Reset trim is in every right-click menu: for the clicked row's tool, or the selected ones if it is one of them (or on
// empty space)
function resetItem(row) {
  const picked = [...new Set(rows.filter((r) => rowSel.has(rowKey(r))).map((r) => r.tool.name))];
  const names = row && !picked.includes(row.tool.name) ? [row.tool.name] : picked;
  return { label: 'Reset trim', fn: () => resetTrim(names), dis: !names.length };
}
cv.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const ri = rowAtY(y), row = ri >= 0 ? rows[ri] : null;
  if (x < V.LW) {
    const items = [];
    if (row && !rowSel.has(rowKey(row))) { rowSel = new Set([rowKey(row)]); rowAnchor = ri; redraw(); }
    if (row) {
      focusS = TO_ROWS;
      items.push({ label: 'Select keys of selected rows', fn: () => { sel.clear(); for (const r2 of rows) if (rowSel.has(rowKey(r2))) for (const s2 of splinesOfRow(r2)) for (const k of M.keys[s2] || []) sel.add(id(s2, k.t)); redraw(); } });
      items.push({ label: 'Paste at playhead into selected rows', key: keyLabel('paste'), fn: () => pasteKeys(), dis: !clip });
      items.push({ label: 'Select tool in Fusion', fn: () => syncFusionSelection() });
      if (row.type === 'ctrl' && !row.r.s && row.r.kind !== 'mod') items.push({ label: row.r.kind === 'expr' ? 'Edit expression…' : 'Add expression…', fn: () => setTimeout(() => editExpr(row), 0) });
      { const kt = keyTargets(row); items.push({ label: 'Add key at playhead', key: keyLabel('addKey'), fn: () => addKeysAt(M.time, kt), dis: !kt.length }); }
      if (row.type === 'tool') items.push({ label: 'Rename', key: keyLabel('rename'), fn: () => setTimeout(() => startRename(row), 0) });
      if (row.type === 'ctrl') {
        const ctls = rows.filter((r2) => r2.type === 'ctrl' && rowSel.has(rowKey(r2)));
        const list = ctls.length ? ctls : [row];
        const on = !ctlHidden(row.tool, row.r);
        items.push({ label: on ? 'Hide' : 'Unhide', fn: () => { for (const c2 of list) { const k = ctlKey(c2.tool, c2.r); if (on) hidCtl.add(k); else hidCtl.delete(k); } saveHid(); if (on) rowSel.clear(); buildRows(); redraw(); } });
      }
      if (row.type === 'tool') {
        const names = rows.filter((r2) => r2.type === 'tool' && rowSel.has(rowKey(r2))).map((r2) => r2.tool.name);
        const on = !shy.has(row.tool.name);
        items.push({ label: on ? 'Hide' : 'Unhide', fn: () => { for (const n of names.length ? names : [row.tool.name]) { if (on) shy.add(n); else shy.delete(n); } saveShy(); if (on) rowSel.clear(); buildRows(); redraw(); } });
      }
      if (row.type === 'tool' || !isTL()) items.push({ label: isTL() ? 'Stagger selected tools…' : 'Stagger selected rows…', fn: () => stagger(e.clientX, e.clientY), dis: staggerCount() < 2 });
      items.push(resetItem(row));
      {
        // multi-selection: act on all selected tools, otherwise on this one
        const selTools = [...new Set(rows.filter((r2) => rowSel.has(rowKey(r2))).map((r2) => r2.tool.name))];
        if (selTools.length > 1) {
          const open = selTools.some((n) => !expanded[n]);
          items.push({ label: open ? 'Expand selected' : 'Collapse selected', key: keyLabel('expand'), fn: () => toggleExpand() });
        } else if (row.type === 'tool') items.push({ label: expanded[row.tool.name] ? 'Collapse' : 'Expand', key: keyLabel('expand'), fn: () => { expanded[row.tool.name] = !expanded[row.tool.name]; save('expanded', expanded); buildRows(); redraw(); } });
      }
      items.push('-');
    }
    if (!row) items.push(resetItem(null), '-');
    items.push({ label: 'Animated controls only', key: keyLabel('reveal'), on: !!reveal, fn: () => ACTIONS.reveal() });
    items.push('-');
    items.push({ label: 'Expand all', fn: () => { const kids = kidsIn(M.tools); for (const t of M.tools) if (t.rows.length || kids.has(t.name)) expanded[t.name] = true; save('expanded', expanded); buildRows(); redraw(); } });
    items.push({ label: 'Collapse all', fn: () => { for (const t of M.tools) expanded[t.name] = false; save('expanded', expanded); buildRows(); redraw(); } });
    openCtx(items, e.clientX, e.clientY); return;
  }
  // right-click on a key that is not selected selects it (like a normal click)
  // a row that only shows the hint about its trim has no bar to hit: its whole track counts
  if (isTL() && row && row.type === 'tool' && row.tl && (barHit(row, x) || (ghostOf(row.tl) && !hitKey(x, y)))) {
    if (!rowSel.has(rowKey(row))) { rowSel = new Set([rowKey(row)]); rowAnchor = ri; redraw(); }
    focusS = TO_ROWS;
    const names = shownSel().filter((k) => k.startsWith('tool:')).map((k) => k.slice(5));
    openCtx([resetItem(row),
      { label: 'Stagger selected tools…', fn: () => stagger(e.clientX, e.clientY), dis: names.length < 2 },
      { label: 'Zoom to selection', key: keyLabel('zoomSel'), fn: () => zoomToSelection() }], e.clientX, e.clientY);
    return;
  }
  const atT = Math.round(tOf(x));
  const atTarget = !row ? null : row.type === 'ctrl' ? (row.r.s ? { s: row.r.s } : { staticRow: row }) : { tool: row.tool.name };
  const hit = hitKey(x, y);
  if (hit && !hit.ids.every((x2) => sel.has(x2))) { sel.clear(); hit.ids.forEach((x2) => sel.add(x2)); focusS = targetOf(hit.row); redraw(); }
  const none = !sel.size;
  const kt = row ? keyTargets(row) : [];
  const kl = kt.length > 1 ? ` (${kt.length} properties)` : '';
  openCtx([
    { label: 'Add keyframe' + kl, fn: () => addKeysAt(atT, kt), dis: !kt.length },
    '-',
    { label: 'Smooth', key: keyLabel('smooth'), fn: () => setInterp('smooth'), dis: none },
    { label: 'Flatten', key: keyLabel('flat'), fn: () => setInterp('flat'), dis: none },
    { label: 'Linear', key: keyLabel('linear'), fn: () => setInterp('linear'), dis: none },
    { label: 'Step in', fn: () => setInterp('hold'), dis: none },
    { label: 'Step out', fn: () => setInterp('holdOut'), dis: none },
    '-',
    { label: 'Copy', key: keyLabel('copy'), fn: () => copyKeys(), dis: none },
    { label: 'Paste here (frame ' + atT + ')', fn: () => pasteKeys(atT, atTarget), dis: !clip },
    { label: 'Paste at playhead', key: keyLabel('paste'), fn: () => { if (row && !rowSel.has(rowKey(row))) pasteKeys(null, atTarget); else { if (row) focusS = TO_ROWS; pasteKeys(); } }, dis: !clip },   // the clicked row, or all selected ones if it is one of them
    { label: 'Delete', key: keyLabel('del'), fn: () => deleteSelected(), dis: none },
    '-',
    { label: 'Ease…', key: keyLabel('ease'), fn: () => { if (!UI.ease) toggleEase(); }, dis: none },
    { label: 'Time stretch', key: keyLabel('stretch'), on: !!UI.stretch, fn: () => toggleStretch() },
    { label: 'Reverse', key: keyLabel('reverse'), fn: () => reverseKeys(), dis: sel.size < 2 },
    resetItem(row),
    { label: 'Zoom to selection', key: keyLabel('zoomSel'), fn: () => zoomToSelection() },
  ], e.clientX, e.clientY);
});

// ---------------- settings ----------------
let recording = null;
const setp = $('settings');
const KEY_GROUPS = [
  ['Keys', ['addKey', 'smooth', 'flat', 'linear', 'hold', 'ease', 'reverse', 'stretch', 'del', 'copy', 'paste']],
  ['Edit', ['undo', 'redo', 'all', 'deselect', 'rename']],
  ['Playback & navigation', ['play', 'playRev', 'shuttleRev', 'stop', 'shuttleFwd', 'prevFrame', 'nextFrame', 'goStart', 'goEnd', 'prevKey', 'nextKey', 'nudgeL', 'nudgeR', 'nudgeL10', 'nudgeR10']],
  ['View', ['fit', 'zoomSel', 'mode', 'viewSwitch', 'snap', 'search', 'reveal', 'expand']],
  ['Rows', ['rowUp', 'rowDown', 'rowUpExt', 'rowDownExt', 'rowTop', 'rowBottom', 'rowTopExt', 'rowBottomExt']],
];
function renderSettings() {
  const opt = (k, label, hint) => `<label class="srow" title="${hint || ''}"><span>${label}</span><input type="checkbox" data-o="${k}" ${UI[k] ? 'checked' : ''}></label>`;
  let h = '<div class="shead">Settings<span class="sx" id="sclose">✕</span></div><div class="sbody">';
  h += '<div class="ssec">Display</div>';
  h += `<div class="srow"><span>Skin</span><select id="skin">${SKIN_ORDER.filter((k) => SKINS[k]).map((k) => `<option value="${k}" ${(UI.skin || 'resolve') === k ? 'selected' : ''}>${SKINS[k].name}</option>`).join('')}</select></div>`;
  // accent for every skin: the slashed swatch keeps the skin's own colour, then presets, then your own colour (opens the picker)
  const U = isHex(UI.accent) ? UI.accent.toLowerCase() : '', custom = U && !Object.values(ACCENTS).includes(U), pick = U || accentOf(UI.skin) || C.accent;
  if ((UI.skin || 'resolve') === 'resolve' || (SKINS[UI.skin] || {}).followsResolve) h += `<div class="srow" title="Resolve > Preferences > UI: gray background"><span>Resolve UI</span><select id="resolveUi">${[['', 'Auto'], ['default', 'Default'], ['grey', 'Grey']].map(([v, l]) => `<option value="${v}" ${(UI.resolveUi || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  h += `<div class="srow"><span>Accent</span><span class="swatches"><i class="sw none ${U ? '' : 'on'}" data-acc="none" title="Skin default"></i>` +
    Object.entries(ACCENTS).map(([k, c]) => `<i class="sw ${U === c ? 'on' : ''}" data-acc="${c}" style="background:${c}" title="${k[0].toUpperCase() + k.slice(1)}"></i>`).join('') +
    `<label class="sw custom ${custom ? 'on' : ''}" title="Custom" style="${custom ? 'background:' + U : ''}"><input type="color" id="accPick" value="${pick}"></label></span></div>`;
  h += `<label class="srow"><span>Tint selected rows</span><input type="checkbox" id="selTint" ${UI.selTint ? 'checked' : ''}></label>`;
  h += `<div class="srow"><span>Key size</span><select id="ksize">${['S', 'M', 'L', 'XL'].map((v) => `<option ${UI.keySize === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
  h += opt('miniCurves', 'Mini curves');
  h += '<div class="ssec">Playback</div>';
  h += opt('follow', 'Follow playhead');
  h += '<div class="ssec">Window</div>';
  h += opt('hoverFocus', 'Focus follows mouse');
  h += `<label class="srow"><span>Start with Resolve</span><input type="checkbox" id="autostart" ${autoOn ? 'checked' : ''}></label>`;
  h += '<div class="ssec">Updates</div>';
  h += `<div class="srow"><span>Version ${appVer || '–'}</span><span class="slink ${upd.state === 'new' ? 'new' : ''}" id="upd">${updLabel()}</span></div>`;
  h += '<div class="ssec">Shortcuts<span class="sreset" id="kreset">Reset</span></div>';
  const listed = new Set(KEY_GROUPS.flatMap((g) => g[1]));
  const groups = KEY_GROUPS.concat([['Other', Object.keys(ACTION_NAMES).filter((a) => !listed.has(a))]]);
  for (const [gname, acts] of groups) {
    const list = acts.filter((a) => ACTION_NAMES[a] && (a !== 'viewSwitch' || canSwitch));
    if (!list.length) continue;
    h += `<div class="ssub">${gname}</div>`;
    for (const a of list) {
      const chips = BIND[a].map((c, i) => `<span class="chip">${c}<b data-a="${a}" data-i="${i}">×</b></span>`).join('');
      h += `<div class="srow"><span>${ACTION_NAMES[a]}</span><span class="chips">${chips || (recording === a ? '' : '<span class="chip none">–</span>')}` +
        `<span class="chip add ${recording === a ? 'rec' : ''}" data-rec="${a}">${recording === a ? 'press keys…' : '+'}</span></span></div>`;
    }
  }
  h += '</div>';
  const sb = setp.querySelector('.sbody'), st = sb ? sb.scrollTop : 0;
  setp.innerHTML = h;
  setp.querySelector('.sbody').scrollTop = st;
}
let autoOn = false;
// update check: runs by itself once a day and when its link in the settings is clicked (kf.upd keeps the last
// answer). A newer version shows as a Download link to its release page and a small dot on the gear until that link
// is clicked.
let appVer = '', upd = { state: 'idle' };
const UPD = load('upd', { t: 0, latest: '', url: '', seen: '' });
const updLabel = () => ({ idle: 'Check for updates', busy: 'Checking…', ok: 'Up to date', fail: 'Couldn’t check', new: `Download ${upd.latest}` })[upd.state];
const verNewer = (a, b) => { const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const updDot = () => $('gear').classList.toggle('upd', upd.state === 'new' && UPD.seen !== upd.latest);
function checkUpdate(quiet) {
  if (upd.state === 'busy') return;
  const prev = upd; upd = { state: 'busy' }; if (!quiet) renderSettings();
  window.kf.checkUpdate().then((r) => {
    if (r && r.ok) { Object.assign(UPD, { t: Date.now(), latest: r.newer ? r.latest : '', url: r.newer ? r.url : '' }); save('upd', UPD); }
    upd = !r || !r.ok ? (quiet ? prev : { state: 'fail' }) : r.newer ? { state: 'new', latest: r.latest, url: r.url } : { state: 'ok' };
  }, () => { upd = quiet ? prev : { state: 'fail' }; }).then(() => { updDot(); if (setp.classList.contains('open')) renderSettings(); });
}
// a newer version found earlier counts until the panel itself is that version; then a check once a day
window.kf.version().then((v) => {
  appVer = v || '';
  if (verNewer(UPD.latest, appVer)) upd = { state: 'new', latest: UPD.latest, url: UPD.url };
  updDot();
  const daily = () => { if (Date.now() - UPD.t > 864e5) checkUpdate(true); };
  setTimeout(daily, 10000); setInterval(daily, 36e5);
});
function openSettings() {
  closeMenu(); renderSettings(); setp.classList.add('open');
  window.kf.autoGet().then((v) => { autoOn = !!v; const c = $('autostart'); if (c) c.checked = autoOn; });
}
function closeSettings() { recording = null; setp.classList.remove('open'); }
$('gear').onclick = () => (setp.classList.contains('open') ? closeSettings() : openSettings());
// a click anywhere else in the panel closes the settings too
document.addEventListener('mousedown', (e) => { if (setp.classList.contains('open') && !setp.contains(e.target) && !$('gear').contains(e.target)) closeSettings(); });
setp.addEventListener('click', (e) => {
  const t = e.target;
  if (t.id === 'sclose') { closeSettings(); return; }
  if (t.id === 'kreset') { for (const k in DEFAULT_KEYS) BIND[k] = DEFAULT_KEYS[k].slice(); saveKeys(true); renderSettings(); syncTips(); return; }
  if (t.dataset.rec) { recording = recording === t.dataset.rec ? null : t.dataset.rec; renderSettings(); return; }
  if (t.dataset.a) { BIND[t.dataset.a].splice(Number(t.dataset.i), 1); saveKeys(true); renderSettings(); syncTips(); }
  if (t.dataset.acc) setAccent(t.dataset.acc);
  if (t.id === 'upd') {
    if (upd.state !== 'new') { checkUpdate(); return; }
    window.kf.openRelease(upd.url); UPD.seen = upd.latest; save('upd', UPD); updDot();
  }
});
function setAccent(c) {   // 'none' = the skin's own accent
  UI.accent = c === 'none' ? '' : c; save('ui', UI); applySkin(UI.skin); renderSettings();
}
// the colour picker previews live while it is open and is kept when it closes
setp.addEventListener('input', (e) => {
  if (e.target.id !== 'accPick') return;
  UI.accent = e.target.value; applySkin(UI.skin);
  const sw = e.target.parentElement; sw.style.background = e.target.value;
});
setp.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'autostart') { window.kf.autoSet(t.checked).then((v) => { autoOn = !!v; t.checked = autoOn; }); return; }
  if (t.id === 'skin') { UI.skin = t.value; save('ui', UI); applySkin(UI.skin); renderSettings(); return; }
  if (t.id === 'accPick') { setAccent(t.value); return; }
  if (t.id === 'resolveUi') { UI.resolveUi = t.value; save('ui', UI); applySkin(UI.skin); return; }
  if (t.id === 'selTint') { UI.selTint = t.checked; save('ui', UI); applySkin(UI.skin); return; }
  if (t.id === 'ksize') { UI.keySize = t.value; applyKeySize(); }
  else if (t.dataset.o) {
    UI[t.dataset.o] = t.checked;
    if (t.dataset.o === 'hoverFocus') window.kf.hoverFocus(UI.hoverFocus);
  }
  save('ui', UI); buildRows(); redraw();
});
window.addEventListener('keydown', (e) => {
  if (!recording) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') { recording = null; renderSettings(); return; }
  { const rk = resolveKey(e); if (rk) { showWarn(rk.label); return; } }
  const c = comboOf(e); if (!c) return;
  for (const a in BIND) if (a !== recording && BIND[a].includes(c)) {   // a combo belongs to one action: say which one lost it
    BIND[a] = BIND[a].filter((x) => x !== c); showWarn(`${c} was moved from “${ACTION_NAMES[a] || a}”`);
  }
  BIND[recording].push(c); recording = null; saveKeys(true); renderSettings(); syncTips();
}, true);

// ---------------- close popups on any click outside the panel ----------------
// a click in Resolve or anywhere else on screen takes focus from the panel: close menus, settings and the key box.
// The native colour dialog also takes focus, so the settings stay open while it is up.
let pickerOpen = false;
setp.addEventListener('click', (e) => { if (e.target.id === 'accPick') pickerOpen = true; });
window.addEventListener('focus', () => { pickerOpen = false; });
window.addEventListener('blur', () => {
  if (pickerOpen) return;
  closeCtx(); closeMenu();
  if (setp.classList.contains('open')) closeSettings();
  kedit.hidden = true;
});

// ---------------- focus follows the mouse ----------------
// the main process releases focus to Resolve when the cursor leaves the panel, unless we are busy
let lastBusy = null;
setInterval(() => {
  const typing = typingIn(activeEl());   // a text field keeps focus; a used slider or checkbox does not
  const b = !!(mouseDown || act || easeAct || recording || typing || menu.classList.contains('open') || cmenu.classList.contains('open') || setp.classList.contains('open'));
  if (b !== lastBusy) { lastBusy = b; window.kf.busy(b); }
}, 80);
let mouseDown = false;
window.addEventListener('mousedown', () => { mouseDown = true; if (lastBusy !== true) { lastBusy = true; window.kf.busy(true); } }, true);
window.addEventListener('mouseup', () => { mouseDown = false; }, true);
window.addEventListener('mousemove', (e) => { if (!e.buttons) mouseDown = false; }, true);
document.documentElement.addEventListener('mouseenter', () => { if (UI.hoverFocus) window.kf.focus(true); });
window.kf.hoverFocus(!!UI.hoverFocus);

syncTips();
window.addEventListener('resize', resize);
resize();
applyDock(false);   // startup: do not open or close anything in Fusion
loop();
