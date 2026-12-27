// Keyframes panel (by vizion1y) - Drawing inside Fusion: keys, the parts that go over as pictures, lists and tips
// loaded in order by index.html; all files share one scope
'use strict';

// This page isn't on the screen then (main.js: an offscreen window). Its rows and keys go to Resolve as lists (native.js), its
// title bar, bottom bar and text fields as pictures, and the mouse and the keys come back from there.

if (NATIVE) (() => {
  document.documentElement.classList.add('native');
  window.addEventListener('message', (e) => { if (e.source === window && e.data === 'kf:listPort') { N_.port = e.ports[0]; N_.port.onmessage = nativeDrawn; redraw(); } });
  window.kf.onSize((w, h, hz) => { if (hz) N_.gap = Math.max(5, 1000 / hz - 0.5); nativeSize(w, h); });
  window.kf.onAgain(() => { N_.scene = N_.over = N_.pieces = null; N_.flying = 0; drawQueued = false; redraw(); pieces(); lastTable = ''; keyTable(); window.kf.typing(typing); });      // Resolve has nothing (yet)

  // ---------------- the parts that go over as pictures ----------------
  // [id, how, x, y, w, h, left, right]. how 0: at x, y, 1: over the whole width at the top, 2: the same at the bottom, 3: in the
  // middle. left, right: the bar is drawn out between its left part (that wide at least) and its right part (from there on)
  const box = (el) => { const r = el.getBoundingClientRect(); return el.hidden || !r.width || !r.height ? null : [Math.floor(r.left), Math.floor(r.top), Math.ceil(r.right) - Math.floor(r.left), Math.ceil(r.bottom) - Math.floor(r.top)]; };
  const bar = (id, how, el, gap, right) => { const r = box(el), g = gap.getBoundingClientRect(), x = Math.round(right.getBoundingClientRect().left); return r && [id, how, 0, r[1], r[2], r[3], Math.max(0, x - Math.floor(g.width)), x]; };
  let soon = false;
  function pieces() {
    soon = false;
    const p = [bar(0, 1, $('header'), $('status'), document.querySelector('.zoomgrp')), bar(1, 2, $('bottom'), document.querySelector('#bottom .spacer'), document.querySelector('#bottom .spacer').nextElementSibling)];
    [$('searchbox'), $('renEd'), $('exprEd')].forEach((el, i) => { const r = box(el); if (r) p.push([2 + i, 0, ...r, 0, 0]); });
    const m = $('msg'); if (m.textContent) { const g = document.createRange(); g.selectNodeContents(m); const r = box({ getBoundingClientRect: () => g.getBoundingClientRect() }); if (r) p.push([5, 3, ...r, 0, 0]); }
    const list = p.filter(Boolean), k = JSON.stringify(list);
    if (k !== N_.pieces) { N_.pieces = k; window.kf.pieces(list, window.innerWidth, window.innerHeight); }
  }
  const later = () => { if (!soon) { soon = true; requestAnimationFrame(pieces); } };
  new MutationObserver(later).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'title'] });
  { const o = new ResizeObserver(() => { later(); if (nativeBars()) nativeSize(); }); o.observe($('header')); o.observe($('bottom')); }
  window.addEventListener('resize', later); document.fonts.ready.then(later); later();

  // ---------------- keys ----------------
  // Resolve has the keyboard. For every key it knows what to do from a table made here: 0 its own, 1 the panel's, 2 nobody's
  // (what Fusion's own Keyframes view would do with it behind the panel). names: what each key types with Shift, Ctrl, Alt
  const CODES = { 8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Escape', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown',
    45: 'Insert', 46: 'Delete', 186: 'Semicolon', 187: 'Equal', 188: 'Comma', 189: 'Minus', 190: 'Period', 191: 'Slash', 192: 'Backquote', 219: 'BracketLeft', 220: 'Backslash', 221: 'BracketRight', 222: 'Quote', 226: 'IntlBackslash',
    106: 'NumpadMultiply', 107: 'NumpadAdd', 109: 'NumpadSubtract', 110: 'NumpadDecimal', 111: 'NumpadDivide' };
  let names = {};
  const codeOf = (vk) => CODES[vk] || (vk >= 65 && vk <= 90 ? 'Key' + String.fromCharCode(vk) : vk >= 48 && vk <= 57 ? 'Digit' + (vk - 48) : vk >= 96 && vk <= 105 ? 'Numpad' + (vk - 96) : vk >= 112 && vk <= 135 ? 'F' + (vk - 111) : '');
  // a key as an event of this page: mods 1 Shift, 2 Ctrl, 4 Alt
  function keyEvent(type, vk, mods, repeat) {
    const code = codeOf(vk), t = (names[vk] || [])[mods], altGr = (mods & 6) === 6 && !!t, fixed = /^(Backspace|Tab|Enter|Escape|Page|End|Home|Arrow|Insert|Delete|F\d)/.test(code);
    const key = fixed ? code : t || (names[vk] || [])[mods & 1] || (code === 'Space' ? ' ' : code) || 'Unidentified';
    const e = new KeyboardEvent(type, { key, code, keyCode: vk, which: vk, shiftKey: !!(mods & 1), ctrlKey: !!(mods & 2), altKey: !!(mods & 4), modifierAltGraph: altGr, repeat: !!repeat, bubbles: true, cancelable: true, view: window });
    return e;
  }
  let lastTable = '', adrift = false;
  new MutationObserver(() => { const on = document.body.classList.contains('undocked'); if (on !== adrift) { adrift = on; keyTable(); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  function keyTable() {
    const t = new Uint8Array(2048);
    for (let vk = 8; vk < 256; vk++) {
      if (!codeOf(vk) || vk === 91) continue;
      for (let m = 0; m < 8; m++) {
        const e = keyEvent('keydown', vk, m);
        const rk = resolveKey(e); if (rk && !adrift) continue;      // floating the panel hands these on to Resolve itself (input.js)
        const c = comboOf(e); let mine = !!rk || !!c && Object.keys(BIND).some((a) => ACTIONS[a] && BIND[a].includes(c));
        t[vk * 8 + m] = mine ? 1 : passable(e) || (vk === 115 && m & 4) || (vk === 9 && m & 6) ? 0 : 2;      // Alt+F4 and the like stay Windows'
      }
    }
    const k = t.join(''); if (k !== lastTable) { lastTable = k; window.kf.keyTable(t); }
  }
  window.kf.onKeyNames((n) => { names = n; keyTable(); });
  nativeKeys = keyTable; setInterval(keyTable, 2000); window.addEventListener('focus', () => setTimeout(keyTable, 50));      // shortcuts changed here, or Fusion's own
  // Typing: into a field of this window the keys go as real ones (main.js). Everything else is an event for the page's code
  let typing = false;
  const typingNow = () => { const on = typingIn(document.activeElement); if (on !== typing) { typing = on; window.kf.typing(on); } };
  document.addEventListener('focusin', typingNow); document.addEventListener('focusout', () => setTimeout(typingNow, 0));
  window.kf.onKey((down, vk, mods, repeat) => { (document.activeElement || document.body).dispatchEvent(keyEvent(down ? 'keydown' : 'keyup', vk, mods, repeat)); });

  // ---------------- what a page without a screen lacks ----------------
  // lists to pick from open as a menu
  const shut = (s) => cmenu.classList.contains('open') && cmenu._items === s._list;
  const openList = (s) => { const r = s.getBoundingClientRect(); s._list = [...s.options].filter((o) => !o.hidden).map((o) => ({ label: o.textContent, dis: o.disabled, on: o.selected, fn: () => { if (s.value === o.value) return; s.value = o.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); } })); openCtx(s._list, r.left, 0); cmenu.style.top = Math.max(ST() + 2, r.top - cmenu.offsetHeight) + 'px'; };
  window.addEventListener('mousedown', (e) => {
    const s = e.target.closest && e.target.closest('select'); if (!s || s.disabled || popHas(s) || e.button !== 0) return;
    e.preventDefault(); if (!shut(s)) setTimeout(() => openList(s), 0);      // a second click closes it
  }, true);
  // by key: Space, F4 or Alt+arrow opens and closes it, arrows move in it, Enter or Space takes the entry, Escape leaves it
  const step = (l, by) => { const i = l.findIndex((o) => o.on); let n = i + by; while (l[n] && l[n].dis) n += by; if (!l[n]) return; if (l[i]) l[i].on = false; l[n].on = true; [...cmenu.children].forEach((c, k) => c.classList.toggle('on', k === n)); };
  let listKey = '';      // held down: once is enough
  window.addEventListener('keydown', (e) => {
    const s = e.target; if (s.tagName !== 'SELECT' || popHas(s)) return;
    const open = shut(s), arrow = /^Arrow(Up|Down)$/.test(e.key), turn = e.key === ' ' || e.key === 'F4' || (e.altKey && arrow);
    if (!turn && !(open && (arrow || e.key === 'Enter' || e.key === 'Escape'))) return;
    e.preventDefault(); e.stopPropagation();
    if (arrow && !turn) return step(s._list, e.key === 'ArrowUp' ? -1 : 1);
    if (listKey === e.key) return;
    listKey = e.key;
    if (!open) return openList(s);
    closeCtx(); const it = s._list.find((o) => o.on); if (it && (e.key === ' ' || e.key === 'Enter')) it.fn();
  }, true);
  window.addEventListener('keypress', (e) => { if (e.target.tagName === 'SELECT' && (e.key === ' ' || e.key === 'Enter')) e.preventDefault(); }, true);      // the browser's own list
  window.addEventListener('keyup', () => { listKey = ''; }, true); window.addEventListener('blur', () => { listKey = ''; });
  window.addEventListener('dragstart', (e) => e.preventDefault());      // selected text: it would take the mouse away
  // sliders: the mouse that Electron plays is no mouse to a slider's own code, which loses it as soon as it is off the knob
  window.addEventListener('mousedown', (e) => {
    const s = e.target; if (s.type !== 'range' || s.disabled || e.button !== 0) return;
    e.preventDefault(); s.focus();
    const min = +s.min, max = +s.max, step = +s.step || 1, knob = 8, was = s.value;      // knob: as wide as in index.html
    const put = (ev) => { const r = s.getBoundingClientRect(), v = min + Math.min(1, Math.max(0, (ev.clientX - r.left - knob / 2) / (r.width - knob))) * (max - min), old = s.value; s.value = min + Math.round((v - min) / step) * step; if (s.value !== old) s.dispatchEvent(new Event('input', { bubbles: true })); };
    const end = () => { window.removeEventListener('mousemove', put, true); window.removeEventListener('mouseup', end, true); if (s.value !== was) s.dispatchEvent(new Event('change', { bubbles: true })); s.dispatchEvent(new Event('lostpointercapture')); };
    window.addEventListener('mousemove', put, true); window.addEventListener('mouseup', end, true); put(e);
  }, true);
  // tips: Fusion's own, which asks what there is where the mouse rests (view.c)
  window.kf.onTipAt((x, y) => {
    const at = document.elementFromPoint(x, y), el = at && at.closest('[title]'); if (!el || !el.title || el === cv) return;
    const r = el.getBoundingClientRect(); window.kf.tip(el.title, [Math.floor(r.left), Math.floor(r.top), Math.ceil(r.width), Math.ceil(r.height)]);
  });
  nativeSize();
})();
