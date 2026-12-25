// Keyframes panel (by vizion1y) - Menus and popups while the panel sits inside Fusion's Keyframes view
// loaded in order by index.html; all files share one scope
'use strict';

// The view cuts everything off at its edge, so menus, settings and the small edit boxes live in a window of their own: a
// transparent one over the whole display (main.js places it; clicks pass through wherever nothing is open). Both windows
// share this page's code: the elements are moved over, and what listens on the page also listens there. Positions stay in
// the panel's coordinates: the popup window's body lies exactly where the panel is (POP.x, POP.y).
// Without kf.inside (the panel as a window on top of the view) nothing here is used.
const POPUPS = ['menu', 'cmenu', 'settings', 'kedit', 'prompt', 'tip'];
const POP = { win: null, x: 0, y: 0, down: false };
const popHas = (el) => !!POP.win && el.ownerDocument === POP.win.document;
// the element that has the keyboard, in whichever of the two windows is active
const activeEl = () => (POP.win && POP.win.document.hasFocus() ? POP.win.document : document).activeElement;
// where an element starts from the left, measured like a mouse event's clientX: in the panel's own window
const leftOf = (el) => el.getBoundingClientRect().left + (popHas(el) ? OX - POP.x : 0);

if (window.kf.inside) (() => {
  document.documentElement.classList.add('inside');

  // Windows doesn't tell a window inside another program's window when the keyboard leaves it for that program:
  // main.js watches that, and its word counts for both windows together
  const listen = window.addEventListener;
  for (const t of ['focus', 'blur']) listen.call(window, t, (e) => { if (e.isTrusted && e.target === window) e.stopImmediatePropagation(); }, true);
  window.kf.onFocused((on) => {
    if (!on && document.activeElement) document.activeElement.blur();      // a name or an expression being typed is done, as when a window loses the keyboard
    window.dispatchEvent(new Event(on ? 'focus' : 'blur'));
  });
  listen.call(window, 'mousedown', () => window.kf.grab(), true);

  const pw = window.open('about:blank', 'kfpop'); if (!pw) return;
  const pd = pw.document, root = pd.documentElement, body = pd.body;
  POP.win = pw;

  // look: the same styles (they change with the skin) and classes; 'placed' makes the page behind them transparent
  const base = pd.createElement('base'); base.href = document.baseURI; pd.head.append(base);
  const copies = new Map();
  const styles = () => {
    for (const s of document.head.querySelectorAll('style')) {
      let c = copies.get(s); if (!c) { c = pd.createElement('style'); copies.set(s, c); pd.head.append(c); }
      if (c.textContent !== s.textContent) c.textContent = s.textContent;
    }
  };
  const classes = () => {
    root.className = document.documentElement.className; root.classList.add('placed'); root.classList.remove('inside');
    body.className = document.body.className;
  };
  styles(); classes();
  new MutationObserver(styles).observe(document.head, { childList: true, subtree: true, characterData: true });
  for (const el of [document.documentElement, document.body]) new MutationObserver(classes).observe(el, { attributes: true, attributeFilter: ['class'] });
  for (const id of POPUPS) body.append(document.getElementById(id));

  window.kf.onPop((r) => {
    POP.x = r.x; POP.y = r.y;
    Object.assign(body.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  });

  // what the scripts after this one listen for on the page
  const BOTH = new Set(['mousedown', 'mousemove', 'mouseup', 'keydown', 'keyup', 'change']);
  for (const [from, to] of [[window, pw], [document, pd]]) {
    const add = from.addEventListener, rem = from.removeEventListener;
    from.addEventListener = (t, f, o) => { add.call(from, t, f, o); if (BOTH.has(t)) to.addEventListener(t, f, o); };
    from.removeEventListener = (t, f, o) => { rem.call(from, t, f, o); if (BOTH.has(t)) to.removeEventListener(t, f, o); };
  }
  for (const P of [MouseEvent.prototype, pw.MouseEvent.prototype]) for (const [k, off] of [['clientX', 'x'], ['clientY', 'y']]) {
    const get = Object.getOwnPropertyDescriptor(P, k).get;
    Object.defineProperty(P, k, { configurable: true, enumerable: true, get() { const v = get.call(this); return this.view === pw ? v - POP[off] + (off === 'x' ? OX : OY) : v; } });
  }
  pw.addEventListener('mousedown', () => { POP.down = true; }, true);
  pw.addEventListener('mouseup', () => { POP.down = false; }, true);
  pw.addEventListener('mousemove', (e) => { if (!e.buttons) POP.down = false; }, true);

  // menus are clicked without taking the keyboard from the panel; what is typed into needs it
  const set = pd.getElementById('settings'), boxes = ['kedit', 'prompt'].map((id) => pd.getElementById(id));
  let typed = false;
  const typing = () => {
    const on = set.classList.contains('open') || boxes.some((b) => !b.hidden);
    if (on !== typed) { typed = on; window.kf.popFocus(on); }
  };
  for (const el of [set, ...boxes]) new MutationObserver(typing).observe(el, { attributes: true, attributeFilter: ['class', 'hidden'] });
})();
