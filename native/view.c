// Keyframes+ (by vizion1y) - the panel as a part of Fusion's Keyframes view.
// A widget of our own lies over everything in each Keyframes view (a child of Fusion::MultiView, every comp has one). Qt
// draws it together with the rest of Resolve: there is no window that has to follow, so it is in place in every picture.
// - What it shows comes from the panel's process: two lists of drawing steps (draw.c) and small pictures of the title bar,
//   the bottom bar and the text fields. It is kept, so the view can be drawn at any size without asking.
// - Mouse and keys go to the panel's process as small messages.
// - Undocked it is the same: Fusion moves its Keyframes view into a window of its own, as it does for all its views, and
//   ours goes along in it. Resolve's button for the view opens and closes that window then, without docking it.
// - Fusion's own widgets stay as they are underneath. The keyboard stays with them: a filter takes out the keys that the
//   panel uses, all others are Fusion's as always.
#include "draw.c"

// ---------------- what is shared with the panel's process ----------------
// one page of numbers, then the slots that lists and pictures come in. Both sides are the same computer: plain memory
enum { H_MAGIC, H_WINDOW, H_PID, H_BAD, H_SHOWN, H_TOP, H_X, H_Y, H_W, H_HEIGHT, H_FOCUS, H_TYPING, H_PAINTS, H_US, H_REPLAYS, H_REPLAY_US, H_VIEWS, H_RATIO, H_AFLOAT, H_FLOAT_X, H_FLOAT_Y, H_FLOAT_W, H_FLOAT_H, H_SLOT = 32, H_KEYS = 256, H_TIP = 768 };      // H_FLOAT_: where Fusion's floating window goes and is, in pixels of the screen. H_TIP: a tip's x, y, w, h, letters, and the text
enum { SLOTS = 6, SLOT = 4 << 20, FIRST = 4096, SHARED = FIRST + SLOTS * SLOT };
static volatile i32 *head;
enum { T_MOVE = 1, T_DOWN, T_UP, T_DOUBLE, T_WHEEL, T_ENTER, T_LEAVE, T_KEY, T_KEYUP, T_CHAR, T_FOCUS, T_SHOWN, T_SIZE, T_TAKEN, T_TIP, T_STAYS };

typedef struct { u8 qt[WIDGET_SIZE]; P view, own, keys; i32 seen; } VIEW;      // own: Fusion's Keyframes window in the view, keys: the part of it that has the keyboard
static P table[WIDGET_VIRTUALS + 1];                         // QWidget's virtual functions with ours among them
static VIEW *views[256]; static i32 count;
static i32 bad;                                              // something went wrong: nothing of ours runs any more
static VIEW *shown;                                          // the view that is on screen
static i32 moving;                                           // Fusion is just taking the view from one window to the other
static i32 hunt;                                             // none is: another comp's may come up, look for new ones for so many turns of the timer

// ---------------- what there is to draw ----------------
static W *lists[2]; static i32 lengths[2];                   // the scene (moves with the view), and what lies over it
static IMAGE picture; static i32 pw, ph, stale;              // the scene as a picture. stale: 1 some of it is out of date (grids[0]), 2 all of it
#define PIECE 0x3156464C
enum { PIECES = 12, P_FREE = 0, P_TOP, P_BOTTOM, P_MIDDLE };
typedef struct { i32 on, how, x, y, w, h, left, right, vw, vh; IMAGE image; } PART;
static PART parts[PIECES];

// ---------------- what a new list changes ----------------
// The picture is cut into tiles. Each has a number made of all steps that draw in it, in their order, with the clip, path and
// shadow they have there: the same number, the same pixels. So a new list is followed once without drawing, and only the
// tiles whose number is another one are drawn again
enum { TILES = 16384, ROWS = 2048, SPOTS = 8 };
typedef struct { i32 known, cut, w, h, vw, vh, tw, th, cols, rows, turn; i16 from[ROWS], to[ROWS]; u64 tile[2][TILES]; } GRID;      // from, to: the tiles of a row that are out of date
static GRID grids[2];
static void clean(GRID *g) { FOR(y, ROWS) { g->from[y] = 0x7fff; g->to[y] = -1; } }
static u64 mix(u64 h, u64 v) { h = (h ^ v) * 0x9E3779B97F4A7C15ull; return h ^ h >> 29; }
static u64 mixAll(u64 h, const W *w, i32 n) { FOR(i, n) h = mix(h, w[i].u); return h; }
static i32 changed(i32 which, const W *l, i32 n, i32 w, i32 h) {      // 0: it can't be told, everything
  GRID *g = &grids[which]; learn(l, n);
  i32 same = g->known && g->w == w && g->h == h && g->vw == l[L_VW].i && g->vh == l[L_VH].i; g->known = 0; g->cut = 1;
  if (w < 1 || h < 1 || w > 16000 || h > 16000) return 0;
  if (!same) {
    g->w = w; g->h = h; g->vw = l[L_VW].i; g->vh = l[L_VH].i; clean(g);
    for (g->tw = 32, g->th = 8;; g->tw *= 2, g->th *= 2) { g->cols = (w + g->tw - 1) / g->tw; g->rows = (h + g->th - 1) / g->th; if (g->rows <= ROWS && g->cols * g->rows <= TILES) break; }
  }
  u64 *was = g->tile[g->turn], *now = g->tile[g->turn = !g->turn]; memset(now, 0, (usize)(g->cols * g->rows) * 8);
  STATE s = { { 0, 0, w, h } }; s.seen = s.all; PT no = { 0, 0 }; BOX o;
  const W *a = l + l[L_STEPS].i, *end = l + n; u64 clip = 0, path = 0;
  for (i32 len; a < end; a += len) {
    len = a->u >> 8; i32 step = a->u & 255; if (len < 1 || len > end - a) break;
    i32 how = follow(&s, step, a + 1, len - 1, no, &o); if (how == NO) continue;
    if (step == S_PATH) path = mixAll(1, a, len);
    else if (step == S_CLIPPATH) clip = mix(clip, path);
    else if (step == S_CLIP || step == S_NOCLIP) clip = mixAll(1, a, len);
    if (how != DRAWS) continue;
    u64 v = mixAll(clip, a, len); if (step == S_FILL || step == S_FILLG || step == S_STROKE) v = mix(v, path);
    if (s.glow) { W b = { .f = (f32)s.blur }; v = mix(v, s.glow | (u64)b.u << 32); }
    i32 x0 = (i32)o.x0 / g->tw, x1 = up(o.x1 / g->tw), y0 = (i32)o.y0 / g->th, y1 = up(o.y1 / g->th);      // inside of w and h: see follow()
    for (i32 y = y0; y < y1; y++) { u64 *t = now + y * g->cols; for (i32 x = x0; x < x1; x++) t[x] = mix(t[x], v); }
  }
  g->known = 1; g->cut = s.cut; if (!same) return 0;
  FOR(y, g->rows) {
    u64 *t = now + y * g->cols, *b = was + y * g->cols; i32 x0 = 0, x1 = g->cols - 1;
    while (x0 <= x1 && t[x0] == b[x0]) x0++; while (x1 > x0 && t[x1] == b[x1]) x1--;
    if (x0 <= x1) { if (x0 < g->from[y]) g->from[y] = x0; if (x1 > g->to[y]) g->to[y] = x1; }
  }
  return 1;
}
// the tiles that are out of date as rectangles (r, b: after the last pixel). -1: so much that it is better to draw everything
static i32 spotsOf(const GRID *g, RC *r) {
  i32 n = 0; i64 sum = 0;
  FOR(y, g->rows) if (g->to[y] >= 0) {
    RC a = { g->from[y] * g->tw, y * g->th, (g->to[y] + 1) * g->tw, (y + 1) * g->th }; if (a.r > g->w) a.r = g->w; if (a.b > g->h) a.b = g->h;
    if (n) {      // one with the last one, unless that adds much
      RC *b = &r[n - 1], c = { a.l < b->l ? a.l : b->l, b->t, a.r > b->r ? a.r : b->r, a.b };
      i64 more = (i64)(c.r - c.l) * (c.b - c.t) - (i64)(b->r - b->l) * (b->b - b->t) - (i64)(a.r - a.l) * (a.b - a.t);
      if (n == SPOTS || more < 8000) { *b = c; continue; }
    }
    r[n++] = a;
  }
  FOR(i, n) sum += (i64)(r[i].r - r[i].l) * (r[i].b - r[i].t);
  return sum * 2 > (i64)g->w * g->h ? -1 : n;
}
// Parts are drawn on a sheet as large as the whole, and only what is right of it is copied from there: see play(). One for the scene, one for the view
static struct { IMAGE image; i32 w, h; } sheets[2];
static void dropSheet(i32 k) { if (sheets[k].w) q.endImage(sheets[k].image); sheets[k].w = 0; }
static P sheet(i32 k, i32 w, i32 h) {      // NULL: there is none, draw everything
  w *= (i32)ratio; h *= (i32)ratio;
  if (sheets[k].w != w || sheets[k].h != h) {
    dropSheet(k); q.newImage(sheets[k].image, w, h, 4); if (!q.imageBits(sheets[k].image)) { q.endImage(sheets[k].image); return NULL; }
    q.imageRatio(sheets[k].image, ratio); sheets[k].w = w; sheets[k].h = h;
  }
  return sheets[k].image;
}

static void forget(void) {
  FOR(i, 2) { if (lists[i]) give(lists[i]); lists[i] = NULL; grids[i].known = 0; dropSheet(i); }
  FOR(i, PIECES) if (parts[i].on) { q.endImage(parts[i].image); parts[i].on = 0; }
  if (pw) { q.endImage(picture); pw = ph = 0; }
  dropSprites(); dropLines(); stale = 2;
}
static void replay(void) {
  const W *l = lists[0]; i32 w = l[L_W].i, h = l[L_H].i, n = -1; RC r[SPOTS]; P on = NULL;
  if (w < 1 || h < 1 || w > 16000 || h > 16000) { stale = 0; return; }
  i64 t = ticks(); i32 dw = up(w * ratio), dh = up(h * ratio);
  if (dw != pw || dh != ph) { if (pw) q.endImage(picture); q.newImage(picture, dw, dh, 4); q.imageRatio(picture, ratio); pw = dw; ph = dh; stale = 2; }      // RGB32
  learn(l, lengths[0]);
  if (stale == 1 && (n = spotsOf(&grids[0], r)) >= 0) on = sheet(0, w, h);
  P p; RF all = { 0, 0, w, h }; COLOR bg = color(l[L_BG].u | 0xff000000); PT no = { 0, 0 };
  q.newPainter(&p, on ? on : picture); q.setHint(&p, 1, 1); q.setHint(&p, 2, 1);
  if (on) FOR(i, n) q.fillRect(&p, r[i].l, r[i].t, r[i].r - r[i].l, r[i].b - r[i].t, &bg); else q.fillRect(&p, 0, 0, w, h, &bg);
  play(&p, l + l[L_STEPS].i, lengths[0] - l[L_STEPS].i, &all, no, on ? r : NULL, n);
  q.endPainter(&p);
  if (on) {
    u8 *from = q.imageBits(on), *to = q.imageBits(picture); i32 row = q.imageRow(on), z = (i32)ratio;
    if (from && to) FOR(i, n) for (i32 y = r[i].t * z; y < r[i].b * z; y++) memcpy(to + (usize)y * row + r[i].l * z * 4, from + (usize)y * row + r[i].l * z * 4, (usize)(r[i].r - r[i].l) * z * 4);
  }
  clean(&grids[0]); stale = 0;
  head[H_REPLAYS]++; head[H_REPLAY_US] += (i32)(ticks() - t);
}
// a bar over the whole width: its left part, its right part at the right edge, and what is between them drawn out. Too
// narrow for both, the right one is cut off, as in the page itself
static void bar(P p, PART *a, i32 w, i32 y) {
  i32 rw = a->w - a->right, x = w - rw; if (x < a->left) x = a->left;
  PF at = { 0, y };
  if (x >= a->right) q.drawImageF(p, &at, a->image);
  else { RF to = { 0, y, x, a->h }, from = { 0, 0, x, a->h }; q.drawImagePart(p, &to, a->image, &from, 0); }
  if (x > a->right) { RF to = { a->right, y, x - a->right, a->h }, from = { a->right - 1, 0, 1, a->h }; q.drawImagePart(p, &to, a->image, &from, 0); }
  if (x != a->right) { RF to = { x, y, rw, a->h }, from = { a->right, 0, rw, a->h }; q.drawImagePart(p, &to, a->image, &from, 0); }
}
static i32 footOf(void) { i32 f = 0; FOR(i, PIECES) if (parts[i].on && parts[i].how == P_BOTTOM) f = parts[i].h; return f; }
static __declspec(noinline) void paint(VIEW *v, const RC *ask) {      // ask: what Qt wants
  i64 t = ticks(); i32 w = wide(v), h = high(v);
  f64 r = q.metric(device(v), 12) / 65536.0; if (r != ratio && r >= 1 && r < 8) { ratio = r; dropSprites(); dropSheet(0); dropSheet(1); stale = 2; }      // PdmDevicePixelRatioScaled
  if (stale && lists[0]) replay();
  RC some = *ask; if (some.l < 0) some.l = 0; if (some.t < 0) some.t = 0; if (some.r > w - 1) some.r = w - 1; if (some.b > h - 1) some.b = h - 1;
  i32 part = some.l <= some.r && some.t <= some.b && (some.l || some.t || some.r < w - 1 || some.b < h - 1);
  P on = whole(ratio) && (part || (lists[1] && grids[1].cut)) ? sheet(1, w, h) : NULL;
  P p; q.newPainter(&p, on ? on : device(v)); q.setHint(&p, 1, 1); q.setHint(&p, 2, 1); if (on) q.setClipRect(&p, &some, 1);
  const W *l = lists[0]; COLOR bg = color(l ? l[L_BG].u | 0xff000000 : 0xff282828);
  i32 x0 = l ? l[L_X].i : 0, y0 = l ? l[L_Y].i : 0;
  if (l && pw) {
    i32 sw = l[L_W].i, sh = l[L_H].i; PF at = { x0, y0 }; q.drawImageF(&p, &at, picture);
    if (y0 > 0) q.fillRect(&p, 0, 0, w, y0, &bg); if (x0 > 0) q.fillRect(&p, 0, 0, x0, h, &bg);      // the title bar may be lower than the list thinks
    if (x0 + sw < w) q.fillRect(&p, x0 + sw, 0, w - x0 - sw, h, &bg);
    if (y0 + sh < h) q.fillRect(&p, 0, y0 + sh, w, h - y0 - sh, &bg);
  } else q.fillRect(&p, 0, 0, w, h, &bg);
  if ((l = lists[1])) {
    i32 foot = footOf(); RC spot = { some.l - x0, some.t - y0, some.r + 1 - x0, some.b + 1 - y0 };
    PT grown = { w - l[L_VW].i, h - y0 - foot - l[L_VH].i }; RF all = { 0, 0, w - x0, h - y0 - foot };
    learn(l, lengths[1]);
    q.save(&p); q.translate(&p, x0, y0); play(&p, l + l[L_STEPS].i, lengths[1] - l[L_STEPS].i, &all, grown, on ? &spot : NULL, 1); q.restore(&p);
  }
  FOR(i, PIECES) { PART *a = &parts[i]; if (!a->on) continue;
    if (a->how == P_TOP) bar(&p, a, w, 0); else if (a->how == P_BOTTOM) bar(&p, a, w, h - a->h);
    else { PF at = { a->x, a->y }; if (a->how == P_MIDDLE) { at.x += (w - a->vw) / 2; at.y += (h - a->vh) / 2; } q.drawImageF(&p, &at, a->image); }
  }
  q.endPainter(&p);
  if (on) { PF at = { 0, 0 }; q.newPainter(&p, device(v)); q.drawImageF(&p, &at, on); q.endPainter(&p); }      // Qt takes only what it wants of it
  head[H_PAINTS]++; head[H_US] += (i32)(ticks() - t);
  v->seen = 1;
}

// ---------------- what comes in ----------------
static void everything(void) { if (shown) q.update(shown, 0, 0, wide(shown), high(shown)); }
static void refresh(i32 k, i32 known) {      // where the new list draws something else
  const W *l = lists[0]; i32 x = l ? l[L_X].i : 0, y = l ? l[L_Y].i : 0; RC r[SPOTS]; i32 n = known ? spotsOf(&grids[k], r) : -1;
  if (n < 0) everything(); else if (shown) FOR(i, n) q.update(shown, r[i].l + x, r[i].t + y, r[i].r - r[i].l, r[i].b - r[i].t);
}
static void newScene(W *now, i32 n) {
  const W *was = lists[0]; i32 k = changed(0, now, n, now[L_W].i, now[L_H].i) && was && whole(ratio) && was[L_BG].u == now[L_BG].u && was[L_X].i == now[L_X].i && was[L_Y].i == now[L_Y].i;
  lists[0] = now; lengths[0] = n; if (!k) stale = 2; else if (!stale) stale = 1;
  refresh(0, stale == 1);
}
static void newOver(W *now, i32 n) {
  const W *l = lists[0]; i32 k = 0; if (!shown) grids[1].known = 0;
  else {      // in a view that has another size by now, things are where the list doesn't say
    i32 w = wide(shown) - (l ? l[L_X].i : 0), h = high(shown) - (l ? l[L_Y].i : 0) - footOf();
    k = changed(1, now, n, w, h) && whole(ratio) && now[L_VW].i == wide(shown) && now[L_VH].i == h;
  }
  lists[1] = now; lengths[1] = n; refresh(1, k); clean(&grids[1]);
}
static i32 arrived(i32 slot) {      // answers the list's number
  if (slot < 0 || slot >= SLOTS || head[H_SLOT + 2 * slot] != 1) return -1;
  const W *w = (const W *)((u8 *)head + FIRST + (usize)slot * SLOT); i32 n = head[H_SLOT + 2 * slot + 1], number = -1;
  if (n >= HEAD && n <= SLOT / 4 && w[0].u == MAGIC && goodList(w, n)) {
    i32 k = w[L_LAYER].i ? 1 : 0; W *was = lists[k], *now = take((usize)n * 4);
    if (now) {
      memcpy(now, w, (usize)n * 4); number = now[L_SEQ].i;
      if (goodList(now, n)) { if (k) newOver(now, n); else newScene(now, n); if (was) give(was); } else give(now);
    }
  } else if (n >= 8 && n <= SLOT / 4 && w[0].u == PIECE) {      // pictures: [magic, words, how many, width and height of the page], then id, how, x, y, w, h, left, right and its pixels each
    i32 i = 8, vw = w[3].i, vh = w[4].i, all = !whole(ratio); number = w[5].i; RC *g = shown ? inside(shown) : NULL;
    FOR(k, w[2].i) {
      if (i + 8 > n) break;
      i32 id = w[i].i, iw = w[i + 4].i, ih = w[i + 5].i; if (id < 0 || id >= PIECES || iw < 0 || ih < 0 || iw > 16000 || ih > 4000 || (i64)iw * ih > n - i - 8) break;
      PART *a = &parts[id], old = *a; const u32 *from = (const u32 *)(w + i + 8); i32 x0 = iw, x1 = 0, y0 = ih, y1 = 0;      // where it has other pixels than before
      if (a->on && (a->w != iw || a->h != ih)) { q.endImage(a->image); a->on = 0; }
      if (iw && ih) {
        if (!a->on) { q.newImage(a->image, iw, ih, w[i + 1].i == P_TOP || w[i + 1].i == P_BOTTOM ? 4 : 6); a->on = 1; }      // the bars are solid
        u8 *b = q.imageBits(a->image); i32 row = q.imageRow(a->image); if (b) FOR(y, ih) {
          u32 *to = (u32 *)(b + (usize)y * row); const u32 *f = from + (usize)y * iw; i32 l = 0, r = iw;
          while (l < iw && to[l] == f[l]) l++; if (l == iw) continue; while (r > l + 1 && to[r - 1] == f[r - 1]) r--;
          memcpy(to + l, f + l, (usize)(r - l) * 4); if (l < x0) x0 = l; if (r > x1) x1 = r; if (y < y0) y0 = y; y1 = y + 1;
        }
        a->how = w[i + 1].i; a->x = w[i + 2].i; a->y = w[i + 3].i; a->w = iw; a->h = ih; a->left = w[i + 6].i; a->right = w[i + 7].i; a->vw = vw; a->vh = vh;
        if (a->right < 1 || a->right > iw) a->right = iw; if (a->left < 0 || a->left > a->right) a->left = a->right;
      }
      i += 8 + iw * ih;
      if (!a->on || !old.on || old.how != a->how || old.x != a->x || old.y != a->y || old.w != a->w || old.h != a->h || old.left != a->left || old.right != a->right || old.vw != vw || old.vh != vh) { all = 1; continue; }
      if (!g || x0 >= x1) continue;
      i32 x = a->x, y = a->y, w_ = g ? wide(shown) : 0, h_ = g ? high(shown) : 0;      // see paint()
      if (a->how == P_TOP || a->how == P_BOTTOM) { x = 0; y = a->how == P_TOP ? 0 : h_ - a->h; if (w_ != a->w) { x0 = 0; x1 = w_; } }      // drawn out
      else if (a->how == P_MIDDLE) { x += (w_ - vw) / 2; y += (h_ - vh) / 2; }
      q.update(shown, x + x0, y + y0, x1 - x0, y1 - y0);
    }
    if (all) everything();
  }
  head[H_SLOT + 2 * slot] = 0;
  return number;
}

// ---------------- mouse and keys ----------------
static u32 modsOf(P e) { u32 m = E_MODS(e); return (m >> 25 & 1) | (m >> 26 & 1) << 1 | (m >> 27 & 1) << 2 | (m >> 30 & 1) << 3; }      // Shift, Ctrl, Alt, AltGr
static i32 shape_ = 0;
static void cursor(i32 s) { shape_ = s; if (shown) { u64 c[1]; q.newCursor(c, s); q.setCursor(shown, c); q.endCursor(c); } }
static P keyTarget(VIEW *v) { P k = v->keys; for (i32 i = 0; k && i < 8; i++) { P n = q.focusProxy(k); if (!n) break; k = n; } return k; }
static i32 leaving;                                          // meanwhile it was let go of
static i32 lent;                                             // the keyboard is with our widget itself for a moment, see lend(). Counts down
static i32 there(VIEW *v) { FOR(i, count) if (views[i] == v) return 1; return 0; }
static i32 inside_;                                          // in a call of Qt's that lets messages in: nothing of ours may go away meanwhile
static void front(P w) { inside_++; q.toFront(w); inside_--; }
static i32 floats(VIEW *v) { P top = v ? q.topOf(v) : NULL; return top && same(q.className(meta(top)), "Fusion::FloatViewFrame"); }
static P mainOf(P top) { P w = q.parentOf(top); return w ? q.topOf(w) : NULL; }      // Resolve's window, for a floating one
static void takeKeys(VIEW *v) { if (floats(v) && q.active() != q.topOf(v)) front(q.topOf(v)); P k = keyTarget(v); if (k && !lent && q.focused() != k) q.setFocus(k, 0); }      // MouseFocusReason, as after a click there
// Windows' keyboard or Qt's idea of the active window can be lost while the window is in front. A click wouldn't bring it back then,
// and no key would come at all, not even for Resolve
static void wake(VIEW *v) {
  P top = q.topOf(v), h = top ? (P)q.handleOf(top) : NULL; if (!h || GetForegroundWindow() != h) return;
  if (GetFocus() != h) SetFocus(h);
  if (q.active() != top) q.activate(top);
}
// What a script pastes into a comp, Fusion hands to the view that has the keyboard, and its Keyframes view asks for a curve to
// paste to then. The worker has it out of the way meanwhile; for the panel and its keys nothing changes
static void letGoKeys(void);
static i64 lend(i32 on) {
  if (!shown) return 0;
  if (on) {
    if (!shown->keys || (!lent && q.focused() != shown->keys)) return 0;
    lent = 250; leaving = 0; q.setFocusProxy(shown, NULL);                // for 10 s at most
    for (i32 i = 0; i < 4 && q.focused() != shown; i++) q.setFocus(shown, 0);      // Fusion gives it back to its own part now and then
    if (q.focused() == shown->keys) { q.clearFocus(shown->keys); if (q.focused() == shown->keys) lent = 0; }
    if (!lent) q.setFocusProxy(shown, shown->keys);
    return !!lent;
  }
  if (lent) { lent = 0; q.setFocusProxy(shown, shown->keys); if (q.focused() == shown || !q.focused()) takeKeys(shown); if (q.focused() != shown->keys) { head[H_FOCUS] = 0; tell(T_FOCUS, 0, 0, 0, 0, 0); } if (leaving) letGoKeys(); }
  return 1;
}
static void letGoKeys(void) {      // to the view. It may hand them on to the part it had them from last: then to nobody
  if (!shown || !head[H_FOCUS]) return;
  if (lent) { leaving = 1; return; }
  if (floats(shown)) { P main = mainOf(q.topOf(shown)); if (main) { front(main); return; } }
  q.setFocus(shown->view, 0); if (shown->keys && q.focused() == shown->keys) q.clearFocus(shown->keys);
}
static i32 pressed;                                          // the buttons that went down on us
// Its floating window is moved and resized from here, so it never lags behind the mouse. The page says what the press was on
enum { G_LEFT = 1, G_RIGHT = 2, G_TOP = 4, G_BOTTOM = 8, G_MOVE = 16, LEAST_W = 300, LEAST_H = 120 };
static i32 grip; static PT gripAt; static RC gripWas;        // where the mouse went down, and the window then
static void corner(P w, PT *at) { PT no = { 0, 0 }; q.mapToScreen(w, at, &no); }
static void pull(PT to) {
  RC r = gripWas; i32 dx = to.x - gripAt.x, dy = to.y - gripAt.y;
  if (grip & G_MOVE) { r.l += dx; r.r += dx; r.t += dy; r.b += dy; }
  if (grip & G_LEFT) { r.l += dx; if (r.l > r.r - LEAST_W + 1) r.l = r.r - LEAST_W + 1; }
  if (grip & G_RIGHT) { r.r += dx; if (r.r < r.l + LEAST_W - 1) r.r = r.l + LEAST_W - 1; }
  if (grip & G_TOP) { r.t += dy; if (r.t > r.b - LEAST_H + 1) r.t = r.b - LEAST_H + 1; }
  if (grip & G_BOTTOM) { r.b += dy; if (r.b < r.t + LEAST_H - 1) r.b = r.t + LEAST_H - 1; }
  q.setGeometry(q.topOf(shown), &r);
}
static void grab(i32 what) { grip = floats(shown) && (pressed & 1) ? what : 0; }      // 0: let go
static u8 mouse(VIEW *v, P e, i32 type) {
  PF *p = E_POS(e), *s = E_SCREEN(e); u32 b = E_BUTTON(e), all = E_BUTTONS(e); PT at = { down(s->x), down(s->y) };
  if (type == T_DOWN) grip = 0;
  if (v == shown && (grip || (type == T_DOWN && b == 1 && floats(v)))) {
    if (type == T_DOWN) { P top = q.topOf(v); PT o; corner(top, &o); gripAt = at; gripWas = (RC){ o.x, o.y, o.x + wide(top) - 1, o.y + high(top) - 1 }; }
    if (grip && !(all & 1)) { if (type == T_UP) pull(at); grip = 0; }
    if (grip) { pull(at); return 1; }
  }
  if (type == T_DOWN || type == T_DOUBLE) {
    wake(v); if (!there(v)) return 1;                        // SetFocus lets messages in that were sent to us: the panel may have gone
    takeKeys(v); pressed |= b;
  } else if (type == T_UP) pressed &= ~b; else pressed &= all;      // a button can be let go where we don't hear of it
  tell(type, b & 255, all & 255, down(p->x), down(p->y), modsOf(e) << 24);
  return 1;
}
// a key of the panel's? Told by the page: one byte per key and Shift, Ctrl, Alt. While something is typed or dragged all are
static i32 ours(u32 vk, u32 m) {
  if (!vk) return 0;
  if (head[H_TYPING] || pressed) return 1;
  return ((volatile u8 *)(head + H_KEYS))[vk * 8 + (m & 7)];
}
// Fusion asks about a shortcut a second time with an event of its own making, which has Qt's number of the key only
static u32 keyOf(P e) {
  static i32 last; static u32 was; u32 vk = E_VK(e) & 255;
  if (vk) { last = E_QKEY(e); was = vk; return vk; }
  return E_QKEY(e) && E_QKEY(e) == last ? was : 0;
}
static u32 down_[256 / 32];                                  // the keys whose press the panel got: it gets the release too
static u8 key(P e, i32 type) {
  u32 vk = keyOf(e), m = modsOf(e), was = down_[vk / 32] >> (vk % 32) & 1; i32 how = ours(vk, m);
  if (type == E_KEYUP) { if (!was) return !!E_REPEAT(e); if (!E_REPEAT(e)) down_[vk / 32] &= ~(1u << vk % 32); tell(T_KEYUP, vk, 0, 0, 0, m << 24); return 1; }
  if (!how) { if (!E_REPEAT(e)) return 0; if (type == E_SHORTCUT) accept(e); return 1; }      // Resolve gets a held key once
  if (type == E_SHORTCUT) { accept(e); return 1; }           // it comes again as a key then, and isn't a shortcut of Resolve's
  if (how == 2) return 1;                                    // nobody's: Fusion's own keyframes behind the panel would do something with it
  down_[vk / 32] |= 1u << vk % 32;
  tell(T_KEY, vk, E_REPEAT(e), 0, 0, m << 24);
  LIST *t = E_TEXT(e); i32 n = t ? ((i32 *)t)[1] : 0;        // QString: size, and where its text starts
  if (head[H_TYPING] && n > 0 && n < 9) { const u16 *s = (const u16 *)((u8 *)t + *(i64 *)((u8 *)t + 16)); FOR(i, n) if (s[i] >= 32 && s[i] != 127) tell(T_CHAR, s[i], 0, 0, 0, m << 24); }
  return 1;
}

// ---------------- the widget ----------------
// A window of its own (of Windows') lies over everything that Qt draws into its parent. Fusion's part normally is none, but
// something else may have made it one: then ours has to be one too
static void above(VIEW *v) {
  if (!v->own || q.handleOf(v) || !q.handleOf(v->own)) return;
  u8 alone = q.appHas(4); q.appSet(4, 1);                    // AA_DontCreateNativeWidgetSiblings, and WA_DontCreateNativeAncestors: only ours, not everything around it
  q.setAttribute(v, 101, 1); q.makeHandle(v);
  q.appSet(4, alone); q.raise(v);
}
// ---------------- undocked ----------------
// Fusion has its own functions for that. They are called on the frame, all views of one comp in Resolve's window: which part
// of it is a widget was read in 21.1.1, and nothing is called if it isn't what it should be. Without them the panel stays docked
static struct { void (*pop)(P, P, u8); u8 (*can)(P, P); void (*open)(P, P, u8); u8 (*isOpen)(P, P); P (*newId)(P, const char *, u8); void (*endId)(P); P (*newText)(P, const char *); void (*endText)(P); void (*sizes)(P); P frame, widget; } fusion;
static const char *const FUSIONS[] = { "?SetViewPoppedOut@FuFrame@Fusion@@UEAAXAEBVFuID@2@_N@Z", "?CanViewPopOut@FuFrame@Fusion@@UEAA_NAEBVFuID@2@@Z", "?SetViewVisible@FuFrame@Fusion@@UEAAXAEBV?$FuStringT@D@2@_N@Z", "?IsViewVisible@FuFrame@Fusion@@UEAA_NAEBV?$FuStringT@D@2@@Z",
  "??0FuID@Fusion@@QEAA@PEBD_N@Z", "??1FuID@Fusion@@QEAA@XZ", "??0?$FuStringT@D@Fusion@@QEAA@PEBD@Z", "??1?$FuStringT@D@Fusion@@QEAA@XZ", "?UpdateLayout@FuFrame@Fusion@@QEAAXXZ", "??_7FusionSubWnd@Fusion@@6B@", "??_7FusionSubWnd@Fusion@@6BQObject@@@" };
enum { FRAME_WIDGET = 0x1E8 };                               // the same in both kinds of window
static i32 fusionKnown(void) {
  static i32 known; if (known) return known > 0;
  P *f = (P *)&fusion; known = 1; FOR(i, N(FUSIONS)) if (!(f[i] = symbol(i >= 4 && i < 8 ? FUSION_SCRIPT : FUSION, FUSIONS[i]))) known = -1;
  return known > 0;
}
static P frameOf(P w) {
  for (i32 i = 0; i < 12 && w; i++, w = q.parentOf(w)) if (AT(w, 0, P) == fusion.widget) { P f = (u8 *)w - FRAME_WIDGET; return AT(f, 0, P) == fusion.frame ? f : NULL; }
  return NULL;
}
// A docked view that opens takes its share of the width from Nodes, but Fusion doesn't give it back when it closes (the same
// is in viewswitch.lua). Where the share is taken already, the view opens with it and Nodes stays as it is. What Fusion keeps
// about each view is at frame + 188h, as its own SetViewVisible says: if not, that one opens the view as always
static struct { P (*find)(P, const char *); u8 (*isTable)(P); u8 (*yes)(P, u8); f64 (*number)(P, f64); P (*set)(P, u8); } value;
static const char *const VALUES[] = { "?FindKey@ScriptVal@Fusion@@QEAAAEAV12@PEBD@Z", "?IsTable@ScriptVal@Fusion@@QEBA_NXZ", "?ToBoolean@ScriptVal@Fusion@@QEBA_N_N@Z", "?ToNumber@ScriptVal@Fusion@@QEBANN@Z", "??4ScriptVal@Fusion@@QEAAAEAV01@_N@Z" };
static i32 openedWithShare(P f) {
  static i32 known; static const u8 LEA[] = { 0x48, 0x8D, 0x8D, 0x88, 1, 0, 0 };      // lea rcx, [rbp+188h]
  if (!known) {
    P *s = (P *)&value; known = 1; FOR(i, N(VALUES)) if (!(s[i] = symbol(FUSION_SCRIPT, VALUES[i]))) known = -1;
    FOR(i, N(LEA)) if (((const u8 *)fusion.open)[0x2E + i] != LEA[i]) known = -1;
  }
  P views = (u8 *)f + 0x188; if (known < 0 || !value.isTable(views)) return 0;
  P nodes = value.find(views, "Nodes"), spline = value.find(views, "Spline"), ours = value.find(views, "Keyframes");
  if (!value.isTable(nodes) || !value.isTable(ours) || !value.yes(value.find(nodes, "Show"), 0) || value.yes(value.find(ours, "Show"), 0)) return 0;
  if (value.isTable(spline) && value.yes(value.find(spline, "Show"), 0)) return 0;
  f64 share = value.number(value.find(ours, "RatioX"), 1); if (share <= 0 || share >= 1 || share + value.number(value.find(nodes, "RatioX"), 1) >= 1.01) return 0;
  value.set(value.find(ours, "Adjust"), 0); value.set(value.find(ours, "Show"), 1); fusion.sizes(f); return 1;
}
static i32 wanted = -1;                                      // floating or docked. -1: the panel hasn't said yet
static i32 stays;                                            // Fusion didn't undock it: not tried again
static P settled, window;                                    // the floating window that has its place
static void where(P top) {                                   // the panel's process keeps it for the next time
  P h = (P)q.handleOf(top); RC r; if (top != settled || !h || !GetWindowRect(h, &r)) return;
  head[H_FLOAT_X] = r.l; head[H_FLOAT_Y] = r.t; head[H_FLOAT_W] = r.r - r.l; head[H_FLOAT_H] = r.b - r.t;
}
static void again(void) { PostMessageA(window, 0x8019, 0, 0); }
static void place(void);
// The view that is open is brought to where it is wanted. The first time in each comp, as they all have their own
static void settle(void) {
  VIEW *v = shown; if (!v || !v->view || wanted < 0 || moving || inside_ || !q.visible(v) || !fusionKnown()) return;
  P top = q.topOf(v), name[4] = { 0 }; i32 off = floats(v), keys = head[H_FOCUS];
  if (GetAsyncKeyState(1) < 0 || GetAsyncKeyState(2) < 0 || GetAsyncKeyState(4) < 0) return;      // Fusion may be in the middle of a drag
  if (off) {      // back on the Fusion page Fusion shows its window even if it was closed there
    fusion.newText(name, "Keyframes"); i32 open = fusion.isOpen((u8 *)top - FRAME_WIDGET, name); fusion.endText(name);
    if (!open) { inside_++; q.hide(top); inside_--; return; }
  }
  if (off && wanted) {
    if (top == settled) return;
    settled = top; P h = (P)q.handleOf(top); i32 x = head[H_FLOAT_X], y = head[H_FLOAT_Y], w = head[H_FLOAT_W]; RC title = { x, y, x + w, y + 24 };
    if (h && w >= LEAST_W && head[H_FLOAT_H] >= LEAST_H && MonitorFromRect(&title, 0)) SetWindowPos(h, NULL, head[H_FLOAT_X], head[H_FLOAT_Y], head[H_FLOAT_W], head[H_FLOAT_H], 0x14);      // SWP_NOZORDER, SWP_NOACTIVATE
    place(); return;
  }
  if (off == wanted || stays) return;
  moving = 1; inside_++;
  if (wanted) {
    P f = frameOf(v->view); fusion.newId(name, "Keyframes", 1); if (f && fusion.can(f, name)) { settled = NULL; fusion.sizes(f); fusion.pop(f, name, 1); }      // Fusion takes note of the views' present sizes first, for the way back
    fusion.endId(name);
  } else {      // closing its window docks it, but closed: so it is opened there. All before anything is drawn
    P main = q.active() == top ? mainOf(top) : NULL; settled = NULL; q.close(top);
    P f = there(v) && !floats(v) ? frameOf(v->view) : NULL;
    if (f) { fusion.sizes(f); if (!openedWithShare(f)) { fusion.newText(name, "Keyframes"); fusion.open(f, name, 1); fusion.endText(name); } if (main) q.toFront(main); }
  }
  inside_--; moving = 0;
  if (there(v) && floats(v) != wanted) { stays = 1; tell(T_STAYS, 0, 0, 0, 0, 0); }
  place(); if (!stays && wanted && shown) settle();
  if (keys && shown == v) takeKeys(v);
}
static void want(i32 on) {      // 2: its window is closed, the view stays undocked
  if (on == 2) {
    if (!floats(shown) || moving || !fusionKnown()) return;
    P top = q.topOf(shown), name[4] = { 0 }; inside_++; q.hide(top); fusion.newText(name, "Keyframes"); fusion.open((u8 *)top - FRAME_WIDGET, name, 0); fusion.endText(name); inside_--; return;
  }
  if (on != wanted) stays = 0; wanted = on; if (on && !fusionKnown()) { stays = 1; tell(T_STAYS, 0, 0, 0, 0, 0); }
  settle();
}
static void place(void) {      // where the view is, for the panel's menus
  if (moving) return;
  VIEW *v = NULL; FOR(i, count) if (q.visible(views[i])) { v = views[i]; break; }
  i32 off = floats(v);
  if (v != shown || off != head[H_AFLOAT]) {
    if (lent) lend(0);
    shown = v; pressed = grip = 0; hunt = v && v->own ? 0 : 25;
    if (v) { cursor(shape_); everything(); head[H_FOCUS] = v->keys && q.focused() == v->keys; } else head[H_FOCUS] = 0;
    tell(T_SHOWN, !!v, off, v ? wide(v) : 0, v ? high(v) : 0, 0);
  }
  P top = v ? q.topOf(v) : NULL; i32 on = top && !q.minimized(top) && !(off && mainOf(top) && q.minimized(mainOf(top)));
  if (on) {
    above(v); q.raise(v);                                    // viewswitch.lua puts its icon on top of the view, over the panel's own buttons. Qt does nothing if ours is on top already
    PT at, no = { 0, 0 }; q.mapTo(v, &at, top, &no);
    head[H_TOP] = (i32)q.handleOf(top); head[H_X] = (i32)(at.x * ratio); head[H_Y] = (i32)(at.y * ratio); head[H_W] = wide(v); head[H_HEIGHT] = high(v); head[H_RATIO] = (i32)(ratio * 1000 + .5);
  }
  head[H_SHOWN] = on; head[H_AFLOAT] = off; head[H_VIEWS] = count;
  if (off && on) where(top);
  if (lent && !--lent) { lent = 1; lend(0); }
}
static void fit(VIEW *v) {      // as big as the view
  P of = v->view ? v->view : v; RC r = { 0, 0, wide(of) - 1, high(of) - 1 }; if (v->view) q.setGeometry(v, &r);
  if (v == shown) { tell(T_SIZE, 0, 0, r.r + 1, r.b + 1, 0); head[H_W] = r.r + 1; head[H_HEIGHT] = r.b + 1; }
}
// Qt asks for a tip once the mouse rests, and shows it, moves on to the next one and takes it away as everywhere in Fusion
static PT tipAt; static i32 tipOut;                          // tipOut: the mouse has left since
static void tip(void) {
  const i32 *t = (const i32 *)(head + H_TIP); i32 n = t[4]; PT o; P s; if (!shown || pressed || tipOut || n < 0 || n > 500) return;
  RC r = { t[0], t[1], t[0] + t[2] - 1, t[1] + t[3] - 1 }; corner(shown, &o);
  if (n && (tipAt.x < o.x + r.l || tipAt.x > o.x + r.r || tipAt.y < o.y + r.t || tipAt.y > o.y + r.b)) return;
  q.newString(&s, t + 5, n); q.showTip(&tipAt, &s, shown, &r); q.freeString(&s);
}
static u8 onEvent_(VIEW *v, P e) {
  switch (kind(e)) {
    case E_PAINT: paint(v, &AT(e, 24, RC)); return 1;             // QPaintEvent: the rectangle around all it wants
    case E_PRESS: return mouse(v, e, T_DOWN);
    case E_DOUBLE: return mouse(v, e, T_DOUBLE);
    case E_RELEASE: return mouse(v, e, T_UP);
    case E_MOVE: return mouse(v, e, T_MOVE);
    case E_WHEEL: { PT by = E_WHEEL_BY(e); PF *p = E_POS(e); accept(e);
      tell(T_WHEEL, 0, E_WHEEL_BUTTONS(e) & 255, down(p->x), down(p->y), (i32)(modsOf(e) << 24) | ((by.y ? by.y : by.x) & 0xffff) | (by.y ? 0 : 1 << 16)); return 1; }
    case E_CONTEXT: accept(e); return 1;
    case E_TIP: { PT *p = E_TIP_POS(e); tipAt = p[1]; tipOut = 0; accept(e); if (!pressed) tell(T_TIP, 0, 0, p->x, p->y, 0); return 1; }      // the page knows what is there, see tip()
    case E_LEAVE: tipOut = 1; tell(T_LEAVE, 0, 0, 0, 0, 0); break;
    case E_SHORTCUT: case E_KEY: case E_KEYUP: if (v == shown && lent && key(e, kind(e))) return 1; break;
    case E_SHOW: case E_HIDE: { u8 r = q.baseEvent(v, e); place(); if (shown) again(); return r; }
  }
  return 2;
}
static u8 onEvent(VIEW *v, P e) {
  if (!bad) __try { u8 r = onEvent_(v, e); if (r != 2) return r; } __except (caught(_exception_info(), "event")) {}
  return q.baseEvent(v, e);
}
static u8 onFilter(VIEW *v, P o, P e) {      // what happens to the view, and to the part of it that has the keyboard
  if (!bad) __try { switch (kind(e)) {
    case E_RESIZE: if (o == v->view) fit(v); break;
    case E_CHILD: if (o == v->view && E_CHILD_OF(e) != (P)v) { q.raise(v); if (!v->own) hunt = 25; } break;
    case E_NO_CHILD: if (o == v->view && E_CHILD_OF(e) == v->own) { v->own = v->keys = NULL; hunt = 25; } break;      // Fusion took its window out of the view. look() finds the next one
    case E_GONE: if (o == v->keys) { v->own = v->keys = NULL; hunt = 25; } break;      // the part with the keyboard is deleted: look() finds what comes in its place
    case E_SHORTCUT: case E_KEY: case E_KEYUP: if (o == v->keys && v == shown && lists[0]) return key(e, kind(e)); break;
    case E_FOCUS: case E_BLUR: if (o == v->keys && v == shown && !lent) { head[H_FOCUS] = kind(e) == E_FOCUS; if (kind(e) == E_BLUR) { memset(down_, 0, sizeof down_); pressed = 0; } tell(T_FOCUS, head[H_FOCUS], 0, 0, 0, 0); } break;
  } } __except (caught(_exception_info(), "filter")) {}
  return 0;
}
static P onEnd(VIEW *v, u32 how) {
  FOR(i, count) if (views[i] == v) { views[i] = views[--count]; break; }
  settled = NULL;
  if (shown == v) { shown = NULL; pressed = lent = grip = 0; hunt = 25; head[H_SHOWN] = head[H_AFLOAT] = head[H_FOCUS] = 0; }
  head[H_VIEWS] = count;
  q.endWidget(v);
  if (how & 1) give(v);
  return v;
}
static void attach(VIEW *v, P own) {      // Fusion's Keyframes window in the view, and the part of it that has the keyboard
  v->own = v->keys = own; P k = keyTarget(v);
  if (k) { v->keys = k; q.watchObject(k, v); q.setFocusProxy(v, k); }      // a click on ours leaves the keyboard there, instead of taking it to the view and back
}
static VIEW *widget(P parent) {
  if (count == N(views)) return NULL;
  VIEW *v = take(sizeof *v); if (!v) return NULL;
  q.newWidget(v, parent, 0);
  if (!table[0]) {
    P *own = AT(v, 0, P *); FOR(i, WIDGET_VIRTUALS + 1) table[i] = own[i - 1];
    table[1 + VT_EVENT] = onEvent; table[1 + VT_FILTER] = onFilter; table[1 + VT_END] = onEnd;
  }
  AT(v, 0, P *) = table + 1;
  views[count++] = v;
  q.setAttribute(v, 4, 1);                                   // WA_OpaquePaintEvent: what lies under it isn't drawn at all
  q.setAttribute(v, 9, 1);                                   // WA_NoSystemBackground
  q.setAttribute(v, 73, 1);                                  // WA_NoMousePropagation
  q.trackMouse(v, 1);
  return v;
}
static void lay(P view, P keys) {      // our widget over a view
  FOR(i, count) if (views[i]->view == view) { if (!views[i]->own) attach(views[i], keys); return; }
  VIEW *v = widget(view); if (!v) return;
  v->view = view; fit(v); q.watchObject(view, v);
  attach(v, keys);
  above(v); q.show(v); q.raise(v);
}
static void takeOff(void) { while (count) { VIEW *v = views[count - 1]; ((P (*)(P, u32))AT(v, 0, P *)[VT_END])(v, 1); } }      // Qt drops the filters with it

static P keyframes;                                          // the class of Fusion's Keyframes view, once one was seen
static P found[256][2]; static i32 finds;
static void consider(P o) { P p = q.parentOf(o); if (p && finds < N(found) && same(q.className(meta(p)), "Fusion::MultiView")) { found[finds][0] = p; found[finds++][1] = o; } }
static __declspec(noinline) i32 look(void) {
  LIST *l, *c; finds = 0;
  if (!keyframes) {
    q.allWidgets(&l); for (i32 i = l->begin; i < l->end; i++) { P m = meta(l->at[i]); if (m == keyframes || (!keyframes && same(q.className(m), "Fusion::KeyFrameWindow"))) { keyframes = m; consider(l->at[i]); } }
  } else {
    q.topLevels(&l); for (i32 i = l->begin; i < l->end; i++) if (!q.parentOf(l->at[i])) { c = NONE; q.findChildren(l->at[i], &NONAME, keyframes, &c, 1); for (i32 k = c->begin; k < c->end; k++) consider(c->at[k]); drop(c); }
  }
  drop(l);
  if (lists[0]) { FOR(i, finds) lay(found[i][0], found[i][1]); place(); }
  else FOR(i, finds) if (q.visible(found[i][0])) { head[H_W] = wide(found[i][0]); head[H_HEIGHT] = high(found[i][0]); }      // how big the panel has to be
  return finds;
}
// the same again and again, for a view that is about to come. Every search goes through all of Resolve's widgets: a tenth of the time at most
static void seek(void) { static i64 next; i64 t = ticks(); if (t < next) return; look(); i64 now = ticks(); next = now + 10 * (now - t); }
// answers what is missing, or NULL
static const char *start(void) {
  P *f = (P *)&q; FOR(i, N(NAMES)) if (!(f[i] = symbol(NAMES[i].lib, NAMES[i].name))) return NAMES[i].name;
  const char *v = q.version(); if (v[0] != '5' || v[1] != '.' || v[2] != '1' || v[3] != '5' || v[4] != '.') return "Qt 5.15";
  NONE = symbol(CORE, "?shared_null@QListData@@2UData@1@B"); NONAME = symbol(CORE, "?shared_null@QArrayData@@2QBU1@B");
  P *t = symbol(WIDGETS, "??_7QWidget@@6BQObject@@@");
  if (!NONE || !NONAME || !t) return "Qt's data";
  if (whole_target(t[VT_EVENT]) != (P)q.baseEvent || whole_target(t[VT_FILTER]) != (P)q.baseFilter) return "Qt's order of functions";
  return NULL;
}
