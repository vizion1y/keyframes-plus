// Keyframes panel (by vizion1y) - Drawing inside Fusion: what draw.js draws goes to Resolve as a list of drawing steps
// loaded in order by index.html; all files share one scope
'use strict';

// Fusion itself draws the panel's rows, keys, bars, ruler and playhead (native/view.c, a widget in Fusion's Keyframes
// view). draw.js doesn't know: it draws on a stand-in for a canvas context that writes every step into a list, and the list
// goes to Resolve. One list for everything that moves with the view (the scene, wider and higher than the view, so that a
// view that grows has something to show at once), one for what lies on it (playhead, scrollbars, selection box).
// Lists are 32-bit words: [step | words << 8, ...]. native/draw.c has the same table of steps.
const NATIVE = !!(window.kf && window.kf.native);
let nativeKeys = null;     // nativepage.js: tells Resolve which keys are the panel's, after a shortcut changed
const S_RECT = 1, S_RECTG = 2, S_PATH = 3, S_FILL = 4, S_STROKE = 5, S_CLIP = 6, S_NOCLIP = 7, S_CLIPPATH = 8, S_SPRITE = 9,
  S_TEXT = 10, S_SHADOW = 11, S_FILLG = 12, S_ANCHOR = 13;
const LIST_MAGIC = 0x3156464B, LIST_HEAD = 16, NO_HEAD = [];
const keepLook = (a, b) => { b.fillStyle = a.fillStyle; b.strokeStyle = a.strokeStyle; b.lineWidth = a.lineWidth; b.lineCap = a.lineCap; b.lineJoin = a.lineJoin; b.globalAlpha = a.globalAlpha; b.font = a.font;
  b.textAlign = a.textAlign; b.textBaseline = a.textBaseline; b.shadowColor = a.shadowColor; b.shadowBlur = a.shadowBlur; b.dash = a.dash; b.clipRect = a.clipRect; };      // what save() keeps

// It runs for every picture, up to a few hundred times a second: numbers go into arrays that are used again, and what is
// worked out from a text (a font, a colour, a key's look) is kept.
class DrawList {
  constructor() {
    this.words = new Int32Array(1 << 16); this.floats = new Float32Array(this.words.buffer); this.n = 0;
    this.measure = document.createElement('canvas').getContext('2d');
    this.colors = new Map(); this.fonts = new Map();
    this.looks = new Map(); this.sprites = 0; this.used = []; this.round = 0; this.spriteId = (Math.random() * 0x3fffffff) | 0;
    this.p = new Float64Array(1 << 12); this.rx = this.ry = this.rw = this.rh = 0; this.rectOnly = false;
    this.stack = []; this.reset();
  }
  // everything a canvas context starts with
  reset() {
    this.fillStyle = '#000000'; this.strokeStyle = '#000000'; this.lineWidth = 1; this.lineCap = 'butt'; this.lineJoin = 'miter';
    this.globalAlpha = 1; this.font = '10px sans-serif'; this.textAlign = 'left'; this.textBaseline = 'alphabetic';
    this.shadowColor = '#000000'; this.shadowBlur = 0; this.dash = null;
    this.clipRect = null; this.saved = 0; this.pn = 0; this.sent = false; this.shadow = '';
    this.cx = this.cy = 0; this.sx = this.sy = 0;
  }
  begin() { this.reset(); this.n = 0; this.used.length = 0; this.round++; this.areas = null; }
  lookChanged() { this.looks.clear(); this.sprites = 0; this.colors.clear(); }
  room(k) {
    if (this.n + k <= this.words.length) return;
    const w = new Int32Array(Math.max(this.words.length * 2, this.n + k)); w.set(this.words.subarray(0, this.n));
    this.words = w; this.floats = new Float32Array(w.buffer);
  }
  put4(step, a, b, c, d) { this.room(5); const f = this.floats, n = this.n; this.words[n] = step | 5 << 8; f[n + 1] = a; f[n + 2] = b; f[n + 3] = c; f[n + 4] = d; this.n = n + 5; }

  // ---- colours ----
  color(c) {
    let v = this.colors.get(c);
    if (v === undefined) {
      let m;
      if (/^#[0-9a-f]{6}$/i.test(c)) v = [parseInt(c.slice(1), 16), 1];
      else if (/^#[0-9a-f]{3}$/i.test(c)) v = [parseInt(c[1] + c[1] + c[2] + c[2] + c[3] + c[3], 16), 1];
      else if ((m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(c))) v = [Math.round(+m[1]) << 16 | Math.round(+m[2]) << 8 | Math.round(+m[3]), m[4] === undefined ? 1 : +m[4]];
      else v = [0, c === 'transparent' ? 0 : 1];
      if (this.colors.size > 2000) this.colors.clear();
      this.colors.set(c, v);
    }
    return Math.round(255 * v[1] * this.globalAlpha) << 24 | v[0];
  }
  createLinearGradient(x0, y0, x1, y1) { return { kind: 0, p: [x0, y0, x1, y1, 0, 0], stops: [], addColorStop(t, c) { this.stops.push([t, c]); } }; }
  createRadialGradient(x0, y0, r0, x1, y1, r1) { return { kind: 1, p: [x0, y0, r0, x1, y1, r1], stops: [], addColorStop(t, c) { this.stops.push([t, c]); } }; }
  gradient(step, head, g) {
    const k = 1 + head.length + 8 + g.stops.length * 2; this.room(k);
    const w = this.words, f = this.floats; w[this.n++] = step | k << 8;
    for (const x of head) f[this.n++] = x;
    w[this.n++] = g.kind; for (const x of g.p) f[this.n++] = x;
    w[this.n++] = g.stops.length;
    for (const [t, c] of g.stops) { f[this.n++] = t; w[this.n++] = this.color(c); }
  }
  glow() {      // the shadow goes with every step after it, until it is another one
    const k = this.shadowBlur > 0 ? this.shadowColor + this.shadowBlur : '';
    if (k === this.shadow) return;
    this.shadow = k; this.room(3); const n = this.n; this.n = n + 3;
    this.words[n] = S_SHADOW | 3 << 8; this.words[n + 1] = k ? this.color(this.shadowColor) : 0; this.floats[n + 2] = this.shadowBlur > 0 ? this.shadowBlur : 0;
  }

  // ---- state ----
  save() { keepLook(this, this.stack[this.saved] || (this.stack[this.saved] = {})); this.saved++; }
  restore() {
    if (!this.saved) return;
    const was = this.clipRect;
    keepLook(this.stack[--this.saved], this);
    if (was !== this.clipRect) this.putClip();
  }
  putClip() { const c = this.clipRect; if (c) this.put4(S_CLIP, c[0], c[1], c[2], c[3]); else { this.room(1); this.words[this.n++] = S_NOCLIP | 1 << 8; } }
  clip() {
    const c = this.clipRect;
    if (!this.asRect()) { this.putPath(); this.room(1); this.words[this.n++] = S_CLIPPATH | 1 << 8; this.clipRect = c ? c.slice() : [-1e6, -1e6, 2e6, 2e6]; return; }      // only inside save / restore
    const rx = this.rx, ry = this.ry, x = c ? Math.max(c[0], rx) : rx, y = c ? Math.max(c[1], ry) : ry;
    const x1 = c ? Math.min(c[0] + c[2], rx + this.rw) : rx + this.rw, y1 = c ? Math.min(c[1] + c[3], ry + this.rh) : ry + this.rh;
    this.clipRect = [x, y, Math.max(0, x1 - x), Math.max(0, y1 - y)];
    this.putClip();
  }
  setTransform() {}      // the list is in the view's own pixels
  setLineDash(d) { this.dash = d && d.length ? d : null; }

  // ---- paths: [0, x, y] to, [1, x, y] line, [2, x1, y1, x2, y2, x, y] curve, [3] closed ----
  beginPath() { this.pn = 0; this.sent = false; }
  more(k) { if (this.pn + k > this.p.length) { const p = new Float64Array(this.p.length * 2); p.set(this.p); this.p = p; } this.sent = false; }
  moveTo(x, y) { this.more(3); const p = this.p, n = this.pn; p[n] = 0; p[n + 1] = x; p[n + 2] = y; this.pn = n + 3; this.cx = this.sx = x; this.cy = this.sy = y; }
  lineTo(x, y) { if (!this.pn) { this.moveTo(x, y); return; } this.more(3); const p = this.p, n = this.pn; p[n] = 1; p[n + 1] = x; p[n + 2] = y; this.pn = n + 3; this.cx = x; this.cy = y; }
  bezierCurveTo(a, b, c, d, x, y) { this.more(7); const p = this.p, n = this.pn; p[n] = 2; p[n + 1] = a; p[n + 2] = b; p[n + 3] = c; p[n + 4] = d; p[n + 5] = x; p[n + 6] = y; this.pn = n + 7; this.cx = x; this.cy = y; }
  closePath() { this.more(1); this.p[this.pn++] = 3; this.cx = this.sx; this.cy = this.sy; }
  rect(x, y, w, h) { this.rectOnly = !this.pn; this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); this.rx = x; this.ry = y; this.rw = w; this.rh = h; }
  asRect() { return this.pn === 13 && this.rectOnly && this.rx === this.p[1] && this.ry === this.p[2]; }      // the path is one rectangle: rx, ry, rw, rh
  quarter(x, y, r, a) {      // a quarter of a circle, from angle a on, clockwise
    const k = 0.5522847498 * r, c = Math.cos(a), s = Math.sin(a), c1 = -s, s1 = c;
    const x0 = x + c * r, y0 = y + s * r, x1 = x + c1 * r, y1 = y + s1 * r;
    if (!this.pn) this.moveTo(x0, y0); else if (Math.abs(this.cx - x0) + Math.abs(this.cy - y0) > 1e-3) this.lineTo(x0, y0);
    this.bezierCurveTo(x0 + c1 * k, y0 + s1 * k, x1 + c * k, y1 + s * k, x1, y1);
  }
  arc(x, y, r) { this.moveTo(x + r, y); for (let i = 0; i < 4; i++) this.quarter(x, y, r, i * Math.PI / 2); this.more(1); this.p[this.pn++] = 3; }      // only whole circles are drawn
  roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2); const P = Math.PI;
    this.moveTo(x + r, y); this.lineTo(x + w - r, y); this.quarter(x + w - r, y + r, r, -P / 2); this.lineTo(x + w, y + h - r); this.quarter(x + w - r, y + h - r, r, 0);
    this.lineTo(x + r, y + h); this.quarter(x + r, y + h - r, r, P / 2); this.lineTo(x, y + r); this.quarter(x + r, y + r, r, P); this.closePath();
  }
  arcTo(x1, y1, x2, y2, r) {      // only right angles are drawn: the two tangent points and the corner between them
    const d = (ax, ay, bx, by) => { const l = Math.hypot(bx - ax, by - ay) || 1; return [(bx - ax) / l, (by - ay) / l]; };
    const [ax, ay] = d(x1, y1, this.cx, this.cy), [bx, by] = d(x1, y1, x2, y2), k = (1 - 0.5522847498) * r;
    this.lineTo(x1 + ax * r, y1 + ay * r);
    this.bezierCurveTo(x1 + ax * k, y1 + ay * k, x1 + bx * k, y1 + by * k, x1 + bx * r, y1 + by * r);
  }
  putPath() {
    if (this.sent) return; this.sent = true;
    const p = this.p, k = this.pn; this.room(k + 1);
    const w = this.words, f = this.floats; let n = this.n; w[n++] = S_PATH | (k + 1) << 8;
    if (this.areas) for (let i = 0; i < k;) { const e = i + (p[i] === 3 ? 1 : p[i] === 2 ? 7 : 3); for (i++; i < e; i += 2) this.touch(p[i], p[i + 1], p[i], p[i + 1]); }
    for (let i = 0; i < k;) { const t = p[i], e = i + (t === 3 ? 1 : t === 2 ? 7 : 3); w[n++] = t; for (i++; i < e; i++) f[n++] = p[i]; }
    this.n = n;
  }
  fill() {
    if (!this.pn) return;
    this.glow();
    if (this.asRect()) { this.rectFill(this.rx, this.ry, this.rw, this.rh, this.fillStyle); return; }
    this.putPath();
    if (typeof this.fillStyle === 'string') { this.room(2); this.words[this.n] = S_FILL | 2 << 8; this.words[this.n + 1] = this.color(this.fillStyle); this.n += 2; } else this.gradient(S_FILLG, NO_HEAD, this.fillStyle);
  }
  // straight lines one pixel wide, level or upright: filled rectangles, exactly what a canvas makes of them
  straight() {
    if (this.lineWidth !== 1 || this.lineCap !== 'butt' || this.dash || this.shadowBlur > 0) return false;
    const p = this.p, k = this.pn; if (!k || k % 6) return false;
    for (let i = 0; i < k; i += 6) if (p[i] !== 0 || p[i + 3] !== 1 || (p[i + 1] !== p[i + 4] && p[i + 2] !== p[i + 5])) return false;
    for (let i = 0; i < k; i += 6) {
      const x0 = Math.min(p[i + 1], p[i + 4]), x1 = Math.max(p[i + 1], p[i + 4]), y0 = Math.min(p[i + 2], p[i + 5]), y1 = Math.max(p[i + 2], p[i + 5]);
      if (x0 === x1) this.rectFill(x0 - 0.5, y0, 1, y1 - y0, this.strokeStyle); else this.rectFill(x0, y0 - 0.5, x1 - x0, 1, this.strokeStyle);
    }
    return true;
  }
  stroke() {
    if (!this.pn) return;
    this.glow();
    if (this.straight()) return;
    this.putPath(); this.room(7);
    const w = this.words, f = this.floats, n = this.n; this.n = n + 7;
    w[n] = S_STROKE | 7 << 8; w[n + 1] = this.color(this.strokeStyle); f[n + 2] = this.lineWidth; w[n + 3] = this.lineCap === 'round' ? 1 : 0; w[n + 4] = this.lineJoin === 'round' ? 1 : 0;
    f[n + 5] = this.dash ? this.dash[0] : 0; f[n + 6] = this.dash ? this.dash[1] : 0;
  }
  rectFill(x, y, w, h, style) {
    if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    if (!w || !h) return;
    if (typeof style !== 'string') { this.gradient(S_RECTG, [x, y, w, h], style); return; }
    const c = this.color(style); if (!(c >>> 24)) return;
    if (this.areas) this.touch(x, y, x + w, y + h);
    this.room(6); const f = this.floats, n = this.n; this.n = n + 6;
    this.words[n] = S_RECT | 6 << 8; f[n + 1] = x; f[n + 2] = y; f[n + 3] = w; f[n + 4] = h; this.words[n + 5] = c;
  }
  fillRect(x, y, w, h) { this.glow(); this.rectFill(x, y, w, h, this.fillStyle); }
  strokeRect(x, y, w, h) {
    if (this.lineWidth === 1 && !this.dash && !(this.shadowBlur > 0)) {
      this.glow(); const c = this.strokeStyle;
      this.rectFill(x - 0.5, y - 0.5, w + 1, 1, c); this.rectFill(x - 0.5, y + h - 0.5, w + 1, 1, c);
      this.rectFill(x - 0.5, y + 0.5, 1, h - 1, c); this.rectFill(x + w - 0.5, y + 0.5, 1, h - 1, c); return;
    }
    const p = this.p, k = this.pn; this.p = new Float64Array(16); this.beginPath(); this.rect(x, y, w, h); this.stroke(); this.p = p; this.pn = k; this.sent = false;
  }

  // ---- text ----
  // what is known of this.font: how wide its texts are, how far below a text's middle its base line is, the word for draw.c
  face() {
    const k = this.font; if (this.faceIs && this.faceIs.font === k) return this.faceIs;
    let f = this.fonts.get(k);
    if (!f) {
      const px = Math.round(+(/([\d.]+)px/.exec(k) || [0, 12])[1]), bold = /^(?:italic )?(?:600|700|bold)/.test(k) ? 1 : 0;
      f = { font: k, widths: new Map(), clips: new Map(), base: null, word: px | bold << 8 | (/italic/.test(k) ? 1 : 0) << 9 | (/monospace/.test(k) ? 1 : 0) << 10 };
      this.fonts.set(k, f);
    }
    return (this.faceIs = f);
  }
  measureText(t) {
    const f = this.face(); let w = f.widths.get(t);
    if (w === undefined) {
      if (this.measure.font !== this.font) this.measure.font = this.font;
      w = { width: this.measure.measureText(t).width };
      if (f.widths.size > 8000) f.widths.clear();
      f.widths.set(t, w);
    }
    return w;
  }
  // t, or what fits of it into max pixels
  clipped(t, max, cut) {
    const f = this.face(); let c = f.clips.get(t);
    if (!c || c.max !== max) { if (f.clips.size > 4000) f.clips.clear(); f.clips.set(t, c = { max, is: cut(t, max) }); }
    return c.is;
  }
  base() {
    const f = this.face();
    if (f.base === null) {
      const m = this.measure; m.font = this.font;
      m.textBaseline = 'alphabetic'; const a = m.measureText('x').fontBoundingBoxAscent; m.textBaseline = 'middle'; f.base = a - m.measureText('x').fontBoundingBoxAscent;
      m.textBaseline = 'alphabetic';
    }
    return f.base;
  }
  fontsChanged() { this.fonts.clear(); this.faceIs = null; }
  text(t, x, y, color, outline) {
    t = String(t); if (!t) return;
    this.glow();
    if (this.areas) { const l = this.measureText(t).width; this.touch(x - l, y - 12, x + l, y + 12); }
    const face = this.face().word | (this.textAlign === 'center' ? 1 : this.textAlign === 'right' ? 2 : 0) << 11 | outline << 16;
    const n = Math.min(t.length, 2000), k = 6 + ((n + 1) >> 1); this.room(k);
    const w = this.words, at = this.n; w[at] = S_TEXT | k << 8; this.floats[at + 1] = x; this.floats[at + 2] = Math.round(this.textBaseline === 'middle' ? y + this.base() : y);
    w[at + 3] = this.color(color); w[at + 4] = face; w[at + 5] = n;
    for (let i = 0; i < n; i += 2) w[at + 6 + (i >> 1)] = t.charCodeAt(i) | (i + 1 < n ? t.charCodeAt(i + 1) : 0) << 16;
    this.n = at + k;
  }
  fillText(t, x, y) { if (typeof this.fillStyle === 'string') this.text(t, x, y, this.fillStyle, 0); }
  strokeText(t, x, y) { this.text(t, x, y, this.strokeStyle, Math.max(1, Math.floor(this.lineWidth / 2))); }

  // ---- small pictures: a key is drawn once and then only copied ----
  // kind, size and fill = everything its look depends on, r = how far it reaches from its middle; draw(x, y, kind, size,
  // fill) draws it there. One picture for every quarter of a pixel
  sprite(kind, size, fill, x, y, r, draw) {
    let a = this.looks.get(kind); if (!a) this.looks.set(kind, a = new Map());
    let b = a.get(fill); if (!b) a.set(fill, b = []);
    let at = null; for (let i = 0; i < b.length; i++) if (b[i].size === size) { at = b[i].at; break; }
    if (!at) b.push({ size, at: at = [] });
    const ix = Math.floor(x), iy = Math.floor(y), qx = Math.round((x - ix) * 4), qy = Math.round((y - iy) * 4), m = Math.ceil(r) + 1;
    let s = at[qx * 5 + qy];
    if (!s) {
      s = this.newSprite(kind, size, fill, m, qx / 4, qy / 4, draw);
      if (this.sprites > 600) { this.looks.clear(); this.sprites = 0; this.looks.set(kind, new Map([[fill, [{ size, at: at = [] }]]])); }
      at[qx * 5 + qy] = s; this.sprites++;
    }
    if (s.round !== this.round) { s.round = this.round; this.used.push(s); }
    this.room(5); const w = this.words, n = this.n; this.n = n + 5;
    w[n] = S_SPRITE | 5 << 8; w[n + 1] = s.id; w[n + 2] = ix - m; w[n + 3] = iy - m; this.floats[n + 4] = this.globalAlpha;
  }
  newSprite(kind, size, fill, m, fx, fy, draw) {
    const o = { words: this.words, floats: this.floats, n: this.n, p: this.p, pn: this.pn, sent: this.sent, clipRect: this.clipRect, shadow: this.shadow, alpha: this.globalAlpha };
    this.words = new Int32Array(512); this.floats = new Float32Array(this.words.buffer); this.n = 0; this.p = new Float64Array(256); this.pn = 0; this.clipRect = null; this.shadow = ''; this.globalAlpha = 1;
    this.save(); draw(m + fx, m + fy, kind, size, fill); this.restore();
    const s = { id: this.spriteId = (this.spriteId + 1) & 0x3fffffff, size: 2 * m + 1, words: this.words.slice(0, this.n), round: 0 };
    this.words = o.words; this.floats = o.floats; this.n = o.n; this.p = o.p; this.pn = o.pn; this.sent = o.sent; this.clipRect = o.clipRect; this.shadow = o.shadow; this.globalAlpha = o.alpha;
    return s;
  }

  // ---- parts that stay with the right (1, 0) or the lower (0, 1) edge while the view grows; where they draw is noted ----
  part(ax, ay) { this.room(3); this.words[this.n++] = S_ANCHOR | 3 << 8; this.words[this.n++] = ax; this.words[this.n++] = ay; (this.areas = this.areas || []).push([1e9, 1e9, -1e9, -1e9]); }
  touch(x0, y0, x1, y1) {
    if (!this.areas) return;
    const a = this.areas[this.areas.length - 1], m = 3 + this.lineWidth + 2 * this.shadowBlur;
    a[0] = Math.min(a[0], x0 - m); a[1] = Math.min(a[1], y0 - m); a[2] = Math.max(a[2], x1 + m); a[3] = Math.max(a[3], y1 + m);
  }

  // the finished list: head, small pictures, steps
  finish(layer, w, h, vw, vh, bg, x, y) {
    const areas = (this.areas || []).filter((a) => a[2] > a[0]).flatMap((a) => { const l = Math.floor(a[0]), t = Math.floor(a[1]); return [l, t, Math.ceil(a[2]) - l, Math.ceil(a[3]) - t]; });
    let d = 0; for (const s of this.used) d += 3 + s.words.length;
    const a = areas.length, at = LIST_HEAD + a + d, out = new Int32Array(at + this.n);
    out.set([LIST_MAGIC, out.length, layer, 0, w, h, vw, vh, this.color(bg), this.used.length, at, a / 4, x, y], 0);
    if (a) out.set(areas, LIST_HEAD);
    let i = LIST_HEAD + a; for (const s of this.used) { out[i] = s.id; out[i + 1] = s.size; out[i + 2] = s.words.length; out.set(s.words, i + 3); i += 3 + s.words.length; }
    out.set(this.words.subarray(0, this.n), at);
    return out;
  }
}

// ---------------- when to draw ----------------
// the next list goes when Resolve has taken the last one, and on average not more often than the screen shows pictures. Moves
// of the mouse don't come evenly: one that is early may go at once, the ones after it make up for that (next)
const N_ = { flying: 0, sentAt: 0, next: 0, gap: 7, timer: null, w: 0, h: 0, scene: null, over: null, top: 0, foot: 0, port: null };      // port: the way to main.js (preload.js)
const nativeTick = new MessageChannel(); nativeTick.port1.onmessage = () => { if (drawQueued) draw(); };
const nativeFree = (now) => !(N_.flying && now - N_.sentAt < 150) && now >= N_.next - N_.gap * 0.6;
function nativeSoon() {
  const now = performance.now();
  if (N_.flying && now - N_.sentAt < 150) return;      // nativeDrawn() goes on
  if (nativeFree(now)) { nativeTick.port2.postMessage(0); return; }
  if (!N_.timer) N_.timer = setTimeout(() => { N_.timer = null; takeMove(); if (drawQueued) draw(); }, N_.next - N_.gap * 0.6 - now);
}
setInterval(() => { if (NATIVE && drawQueued && N_.flying && performance.now() - N_.sentAt > 150) draw(); }, 100);      // Resolve is busy or shows nothing
function nativeDrawn() { N_.flying = Math.max(0, N_.flying - 1); if (N_.flying) return; const wait = drawQueued || moveWaits(); if (wait && nativeFree(performance.now())) { takeMove(); if (drawQueued) draw(); } else if (wait) nativeSoon(); }

const sameList = (a, b) => { if (!a || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
// how high the bars above and below are. Asking the page works its layout out, so it is asked when they changed (nativepage.js)
const nativeTop = () => N_.top;
function nativeBars() { const t = $('header').offsetHeight, f = $('bottom').offsetHeight, other = t !== N_.top || f !== N_.foot; N_.top = t; N_.foot = f; return other; }
function nativeDraw() {
  if (!N_.w || !N_.port) return;
  // The scene is wider and higher than the view, in whole steps: a view that grows shows something at once, and while it is
  // resized the list stays the same
  const w = W, h = H, top = nativeTop();
  W = Math.ceil((w + 200) / 256) * 256; H = Math.ceil((h + 100) / 128) * 128;
  ctx.begin(); let scene;
  try { drawScene(w, h); scene = ctx.finish(0, W, H, 0, 0, C.bg, 0, top); } finally { W = w; H = h; }
  ctx.begin(); drawOver();
  const over = ctx.finish(1, w, h, w, h, C.bg, 0, top), lists = [];
  if (!sameList(N_.scene, scene)) lists.push(N_.scene = scene);
  if (!sameList(N_.over, over)) lists.push(N_.over = over);
  if (!lists.length) return;
  N_.flying = lists.length; N_.sentAt = performance.now(); N_.next = Math.max(N_.next, N_.sentAt) + N_.gap;
  N_.port.postMessage(lists);
}
// the view has another size: known at once from there, the page's own window follows a moment later
function nativeSize(w, h) {
  if (w) { if (w === N_.w && h === N_.h) return; N_.w = w; N_.h = h; }
  if (!N_.w) return;
  nativeBars();
  dpr = 1; W = Math.max(1, N_.w); H = Math.max(1, N_.h - N_.top - N_.foot);
  buildRows(); drawQueued = true; nativeSoon();
}
