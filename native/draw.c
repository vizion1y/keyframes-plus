// Keyframes+ (by vizion1y) - draws a list of steps from the panel (js/native.js) with Qt. Nothing in here knows Windows or
// Resolve: only Qt's painting functions, called through the table q (qt.h).
// A list: 32-bit words. Head (HEAD words), areas, small pictures (id, size, words, steps ...), then the steps:
// [step | words << 8, ...]. Whatever a list says, nothing outside of it is read.
#include "qt.h"

enum { S_RECT = 1, S_RECTG, S_PATH, S_FILL, S_STROKE, S_CLIP, S_NOCLIP, S_CLIPPATH, S_SPRITE, S_TEXT, S_SHADOW, S_FILLG, S_ANCHOR };
enum { L_MAGIC, L_WORDS, L_LAYER, L_SEQ, L_W, L_H, L_VW, L_VH, L_BG, L_SPRITES, L_STEPS, L_AREAS, L_X, L_Y, HEAD = 16 };
#define MAGIC 0x3156464B

typedef union { i32 i; u32 u; f32 f; } W;
typedef u64 IMAGE[4];                                          // QImage and more than it needs
static COLOR color(u32 c) { COLOR o = { 1, (u16)((c >> 24) * 257), (u16)((c >> 16 & 255) * 257), (u16)((c >> 8 & 255) * 257), (u16)((c & 255) * 257), 0 }; return o; }
static f64 least(f64 a, f64 b) { return a < b ? a : b; }
static f64 most(f64 a, f64 b) { return a > b ? a : b; }
static i32 down(f64 v) { i32 i = (i32)v; return i > v ? i - 1 : i; }
static i32 up(f64 v) { return -down(-v); }
static i32 whole(f64 v) { return v == (f64)(i32)v; }

// ---------------- fonts ----------------
typedef struct { u32 face; u64 font[2], metrics[1]; f64 ascent; } FONT;      // face: see js/native.js, text()
static FONT fonts[24]; static i32 fontCount;
static P textOf(P s, const char *t) { q.fromUtf8(s, t, -1); return s; }
static FONT *fontOf(u32 face) {
  face &= 0x7ff;
  FOR(i, fontCount) if (fonts[i].face == face) return &fonts[i];
  if (fontCount == N(fonts)) return &fonts[0];
  FONT *f = &fonts[fontCount++]; P s; f->face = face;
  // the panel's font (Resolve brings it), letters as in the panel's own page: smooth in grey, at their true widths
  q.appFont(f->font); q.setFamily(f->font, textOf(&s, face & 1 << 10 ? "Consolas" : "Open Sans")); q.freeString(&s);
  q.setStyleHint(f->font, face & 1 << 10 ? 7 : 0, 0x80 | 0x800); q.setHinting(f->font, 1);      // Monospace; PreferAntialias, NoSubpixelAntialias; PreferNoHinting
  q.setPixelSize(f->font, (face & 255) ? (face & 255) : 12);
  q.setWeight(f->font, face & 1 << 8 ? 63 : 50);               // DemiBold, Normal
  q.setItalic(f->font, (face >> 9 & 1) ? 1 : 0);
  q.newMetrics(f->metrics, f->font); f->ascent = q.ascent(f->metrics);
  return f;
}

// ---------------- texts ----------------
// Qt lays a text out once and keeps that: laying it out takes ten times as long as drawing it
typedef struct { FONT *font; u32 hash, used; i32 count, plain; u16 *letters; u64 text[1]; f64 width; } LINE;
#define LINES 4096
static LINE lines[LINES]; static u32 lineClock;
static void dropLine(LINE *l) { if (l->font) { q.endStatic(l->text); give(l->letters); l->font = NULL; } }
static void dropLines(void) { FOR(i, LINES) dropLine(&lines[i]); }
// stays about as high as its size: no marks that pile up, no line breaks
static i32 plain(u32 c) { return (c >= 32 && c < 0x300) || (c >= 0x2010 && c < 0x2028) || (c >= 0x2030 && c < 0x20D0) || (c >= 0x2100 && c < 0x2C00); }
static LINE *lineOf(FONT *f, const u16 *t, i32 n) {
  u32 h = (u32)(f - fonts) + 1; FOR(i, n) h = (h ^ t[i]) * 16777619u;
  LINE *s = NULL; lineClock++;
  FOR(k, 8) {
    LINE *l = &lines[(h * 2654435761u + (u32)k) % LINES];
    if (l->font == f && l->hash == h && l->count == n) { i32 i = 0; while (i < n && l->letters[i] == t[i]) i++; if (i == n) { l->used = lineClock; return l; } }
    if (!s || !l->font || (s->font && l->used < s->used)) if (!s || s->font) s = l;
  }
  dropLine(s); if (!(s->letters = take((usize)n * 2))) return NULL;
  s->plain = 1; FOR(i, n) { s->letters[i] = t[i]; if (!plain(t[i])) s->plain = 0; }
  P w; q.newString(&w, t, n); s->width = q.advance(f->metrics, &w, -1); q.newStatic(s->text, &w); q.setTextFormat(s->text, 0); q.freeString(&w);      // PlainText
  s->font = f; s->hash = h; s->count = n; s->used = lineClock;
  return s;
}

// ---------------- small pictures ----------------
typedef struct { i32 id, size; IMAGE image; u8 has; u32 used; } SPRITE;
#define SPRITES 2048
static SPRITE sprites[SPRITES]; static u32 spriteClock;
static f64 ratio = 1;                                           // device pixels per pixel of Qt's (Resolve's own display scale)
static void dropSprites(void) { FOR(i, SPRITES) if (sprites[i].has) { q.endImage(sprites[i].image); sprites[i].has = 0; } }
static SPRITE *spriteOf(i32 id) { FOR(k, 8) { SPRITE *s = &sprites[(u32)(id * 2654435761u + k) % SPRITES]; if (s->has && s->id == id) { s->used = spriteClock; return s; } } return NULL; }

// ---------------- where the steps draw ----------------
typedef struct { f64 x0, y0, x1, y1; } BOX;
static BOX both(BOX a, BOX b) { BOX o = { most(a.x0, b.x0), most(a.y0, b.y0), least(a.x1, b.x1), least(a.y1, b.y1) }; return o; }      // no number in a: b's edge counts
static BOX around(f64 x, f64 y, f64 w, f64 h, f64 m) { BOX o = { least(x, x + w) - m, least(y, y + h) - m, most(x, x + w) + m, most(y, y + h) + m }; return o; }
static i32 reachOf(f64 blur) { i32 r = (i32)(blur * ratio * 0.45 + 0.5); return r < 1 ? 1 : r; }      // of each of the three averages, see line3()
static f64 smear(f64 blur) { return 3 * reachOf(blur) / ratio + 1; }      // how far a shadow reaches
// the next part of a path: its kind and its numbers, or -1
static i32 partOf(const W *a, i32 k, i32 *j, f64 *v) {
  if (*j >= k) return -1;
  i32 t = a[(*j)++].i, need = t == 3 ? 0 : t == 2 ? 6 : t == 0 || t == 1 ? 2 : -1; if (need < 0 || need > k - *j) return -1;
  FOR(e, need) { v[e] = a[*j + e].f; if (!(v[e] > -1e7 && v[e] < 1e7)) v[e] = 0; } *j += need;
  return t;
}
// What the steps so far have set. all: may be drawn on, seen: what the clip leaves of it, box: around the path, at: where the text begins
// cut: a shape goes over the edge of the clip. Qt works such a one out from its place in the window, everything else comes out the same anywhere
typedef struct { BOX all, seen, box; PF moved, at; f64 blur; u32 glow; const W *path; i32 words, cut; LINE *line; SPRITE *sprite; } STATE;
enum { NO, DRAWS, SETS };
static i32 within(const BOX *a, const BOX *b) { return a->x0 >= b->x0 && a->y0 >= b->y0 && a->x1 <= b->x1 && a->y1 <= b->y1; }
// Follows a step without drawing. DRAWS: inside of o and never outside. Too big an o costs time, too small a one leaves old
// pixels: what isn't clear reaches as far as the clip
static i32 follow(STATE *s, i32 step, const W *a, i32 k, PT grown, BOX *o) {
  f64 glow = s->glow ? smear(s->blur) + 1 : 0;
  switch (step) {
    case S_RECT: case S_RECTG: { if (k < (step == S_RECT ? 5 : 12)) return NO;
      if (!(whole(a[0].f) && whole(a[1].f) && whole(a[2].f) && whole(a[3].f))) { BOX b = around(a[0].f, a[1].f, a[2].f, a[3].f, 0); s->cut |= !within(&b, &s->seen); }
      *o = around(a[0].f, a[1].f, a[2].f, a[3].f, 1 + glow);
    } break;
    case S_PATH: {
      BOX b = { 1e9, 1e9, -1e9, -1e9 }; f64 v[6]; s->path = a; s->words = k; if (k && a[0].i) { b.x0 = b.y0 = b.x1 = b.y1 = 0; }      // without a first place Qt begins at 0, 0
      for (i32 j = 0, t; (t = partOf(a, k, &j, v)) >= 0;) for (i32 e = 0; e < (t == 3 ? 0 : t == 2 ? 6 : 2); e += 2) { b.x0 = least(b.x0, v[e]); b.x1 = most(b.x1, v[e]); b.y0 = least(b.y0, v[e + 1]); b.y1 = most(b.y1, v[e + 1]); }
      s->box = b;
    } return SETS;
    case S_FILL: case S_FILLG: case S_STROKE: {
      if (!s->path || k < (step == S_FILL ? 1 : step == S_FILLG ? 8 : 6) || s->box.x1 < s->box.x0) return NO;
      f64 pen = step == S_STROKE ? a[1].f : 0; BOX b = around(s->box.x0, s->box.y0, s->box.x1 - s->box.x0, s->box.y1 - s->box.y0, pen); s->cut |= !within(&b, &s->seen);
      f64 m = 1 + glow + (step == S_STROKE ? 2 * most(pen, 0) + 1 : 0);      // Qt's corners reach out for twice the pen's width at most
      *o = around(s->box.x0, s->box.y0, s->box.x1 - s->box.x0, s->box.y1 - s->box.y0, m);
    } break;
    case S_CLIP: if (k < 4) return NO; { BOX c = { a[0].f, a[1].f, a[0].f + a[2].f, a[1].f + a[3].f }; s->seen = both(c, s->all); } return SETS;
    case S_NOCLIP: s->seen = s->all; return SETS;
    case S_CLIPPATH: return s->path ? SETS : NO;
    case S_SPRITE: if (k < 4 || !(s->sprite = spriteOf(a[0].i))) return NO; *o = around(a[1].i, a[2].i, s->sprite->size, s->sprite->size, 1); break;
    case S_TEXT: {
      if (k < 5) return NO;
      u32 face = a[3].u; i32 c = a[4].i, align = face >> 11 & 3; if (c < 1 || c > 2 * (k - 5)) return NO;
      FONT *f = fontOf(face); LINE *l = s->line = lineOf(f, (const u16 *)(a + 5), c); if (!l) return NO;
      // Qt keeps the letters' places and moves them on by the difference, in 1/64 pixels: with other numbers they would depend on where the text has been before
      s->at.x = down((a[0].f - (align == 1 ? l->width / 2 : align ? l->width : 0)) * 64 + .5) / 64.0; s->at.y = down((a[1].f - f->ascent) * 64 + .5) / 64.0;
      if (!l->plain) { *o = s->seen; break; }
      f64 m = (f->face & 255 ? f->face & 255 : 12) + 8; *o = around(s->at.x, a[1].f - m, l->width, m, m);
    } break;
    case S_ANCHOR: if (k < 2) return NO; {      // what follows belongs to the right (1, 0) or the lower (0, 1) edge
      f64 x = (f64)grown.x * a[0].i, y = (f64)grown.y * a[1].i, dx = x - s->moved.x, dy = y - s->moved.y; BOX *b[] = { &s->all, &s->seen };
      FOR(i, 2) { b[i]->x0 -= dx; b[i]->x1 -= dx; b[i]->y0 -= dy; b[i]->y1 -= dy; }
      s->moved.x = x; s->moved.y = y;
    } return SETS;
    case S_SHADOW: if (k < 2) return NO; s->glow = a[0].u; s->blur = a[1].f; if (!(s->blur > 0 && s->blur < 100)) s->glow = 0; return SETS;
    default: return NO;
  }
  *o = both(*o, s->seen);
  return o->x1 > o->x0 && o->y1 > o->y0 ? DRAWS : NO;
}

// ---------------- shadows ----------------
static u8 *blurred; static usize blurredRoom;
static u8 *room(usize n) {
  if (n > blurredRoom) { if (blurred) give(blurred); blurred = take(n); blurredRoom = blurred ? n : 0; }
  return blurred;
}
// what draw() paints, its shape blurred and in the shadow's colour: three times a running average is close to a Gauss curve
static void line3(u8 *p, u8 *t, i32 n, i32 step, i32 r) {
  FOR(k, 3) {
    u32 sum = 0, w = 2 * r + 1;
    for (i32 i = -r; i < n + r; i++) { i32 a = i + r, b = i - r - 1; if (a >= 0 && a < n) sum += p[a * step]; if (b >= 0 && b < n) sum -= p[b * step]; if (i >= 0 && i < n) t[i] = (u8)(sum / w); }
    FOR(i, n) p[i * step] = t[i];
  }
}
typedef struct { P path; u32 fill; P pen; RF rect; } SHAPE;     // a filled path, a drawn line or a rectangle
static void shape(P p, const SHAPE *s, u32 c) {
  COLOR k = color(c); u64 b[1];
  if (s->pen) q.strokePath(p, s->path, s->pen); else if (s->path) { q.newBrush(b, &k, 1); q.fillPath(p, s->path, b); q.endBrush(b); } else q.fillRectF(p, &s->rect, &k);
}
static void shadow(P p, const SHAPE *s, const RF *box, const STATE *is) {
  i32 r = reachOf(is->blur); f64 m = smear(is->blur); u32 c = is->glow; const BOX *seen = &is->seen;
  i32 x0 = down(most(box->x - m, seen->x0 - m)), y0 = down(most(box->y - m, seen->y0 - m)), x1 = up(least(box->x + box->w + m, seen->x1 + m)), y1 = up(least(box->y + box->h + m, seen->y1 + m));
  i32 w = up((x1 - x0) * ratio), h = up((y1 - y0) * ratio);
  if (w <= 0 || h <= 0 || (i64)w * h > 6000000) return;
  IMAGE image; P in; q.newImage(image, w, h, 6); q.imageRatio(image, ratio); q.imageFill(image, 0);
  q.newPainter(&in, image); q.setHint(&in, 1, 1); q.translate(&in, -x0, -y0); shape(&in, s, 0xff000000); q.endPainter(&in);
  u8 *a = room((usize)w * h + (w > h ? w : h)), *bits = q.imageBits(image); i32 row = q.imageRow(image);
  if (a && bits) {
    u8 *t = a + (usize)w * h; u32 ca = c >> 24, cr = c >> 16 & 255, cg = c >> 8 & 255, cb = c & 255;
    FOR(y, h) { u32 *l = (u32 *)(bits + (usize)y * row); FOR(x, w) a[y * w + x] = (u8)(l[x] >> 24); }
    FOR(y, h) line3(a + (usize)y * w, t, w, 1, r);
    FOR(x, w) line3(a + x, t, h, w, r);
    FOR(y, h) { u32 *l = (u32 *)(bits + (usize)y * row); FOR(x, w) { u32 v = a[y * w + x] * ca / 255; l[x] = v << 24 | cr * v / 255 << 16 | cg * v / 255 << 8 | cb * v / 255; } }
    PF at = { x0, y0 }; q.drawImageF(p, &at, image);
  }
  q.endImage(image);
}

// ---------------- the steps ----------------
static i32 gradientOf(const W *w, i32 n, P brush, u64 *g) {      // kind, six numbers, count, (place, colour) ...
  if (n < 8) return 0;
  i32 k = w[7].i; if (k < 1 || k > 32 || 8 + 2 * k > n) return 0;
  if (w[0].i) q.newRadial(g, w[4].f, w[5].f, w[6].f); else q.newLinear(g, w[1].f, w[2].f, w[3].f, w[4].f);
  FOR(i, k) { COLOR c = color(w[9 + 2 * i].u); q.setStop(g, most(0, least(1, w[8 + 2 * i].f)), &c); }
  q.brushOfGradient(brush, g);
  return 1;
}
static void clipTo(P p, BOX b) {
  RF r = { b.x0, b.y0, most(0, b.x1 - b.x0), most(0, b.y1 - b.y0) };
  if (whole(r.x) && whole(r.y) && whole(r.w) && whole(r.h)) { RC c = { (i32)r.x, (i32)r.y, (i32)(r.x + r.w) - 1, (i32)(r.y + r.h) - 1 }; q.setClipRect(p, &c, 1); } else q.setClipRectF(p, &r, 1);
}
// what: may be drawn on, in the list's own pixels. grown: how much wider and higher the view is by now than the list knows.
// spots, count: only here every pixel has to be right (l, t, and r, b after the last pixel). Steps that don't reach them are
// left out, all others are drawn as always. They are not clipped to the spots: Qt cuts many shapes off at the clip before it
// works out their pixels, and a cut one's can be another shade
static void play(P p, const W *w, i32 n, const RF *what, PT grown, const RC *spots, i32 count) {
  STATE s = { { what->x, what->y, what->x + what->w, what->y + what->h } }; s.seen = s.all;
  u64 path[1], brush[1], gradient[16]; const W *built = NULL; f64 opacity = 1; FONT *font = NULL;
  clipTo(p, s.all);
  for (i32 i = 0; i < n;) {
    i32 step = w[i].i & 255, len = w[i].u >> 8; const W *a = w + i + 1; i32 k = len - 1; BOX o; PF was = s.moved;
    if (len < 1 || len > n - i) break;
    i += len;
    i32 how = follow(&s, step, a, k, grown, &o); if (how == NO) continue;
    if (how == DRAWS && spots) {
      i32 hit = 0; FOR(e, count) hit |= o.x0 + s.moved.x < spots[e].r && o.x1 + s.moved.x > spots[e].l && o.y0 + s.moved.y < spots[e].b && o.y1 + s.moved.y > spots[e].t;
      if (!hit) continue;
    }
    if (step != S_SPRITE && opacity != 1) q.setOpacity(p, opacity = 1);
    if ((step == S_FILL || step == S_FILLG || step == S_STROKE || step == S_CLIPPATH) && built != s.path) {      // Qt hears of a path only when something is drawn with it
      if (built) q.endPath(path);
      q.newPath(path); built = s.path; f64 v[6];
      for (i32 j = 0, t; (t = partOf(built, s.words, &j, v)) >= 0;) if (t == 0) q.moveTo(path, v[0], v[1]); else if (t == 1) q.lineTo(path, v[0], v[1]); else if (t == 2) q.cubicTo(path, v[0], v[1], v[2], v[3], v[4], v[5]); else q.closePath(path);
    }
    RF box = { s.box.x0, s.box.y0, s.box.x1 - s.box.x0, s.box.y1 - s.box.y0 };
    switch (step) {
      case S_RECT: {
        COLOR c = color(a[4].u); RF r = { a[0].f, a[1].f, a[2].f, a[3].f };
        if (s.glow) { SHAPE z = { NULL, 0, NULL, r }; shadow(p, &z, &r, &s); }
        if (whole(r.x) && whole(r.y) && whole(r.w) && whole(r.h)) q.fillRect(p, (i32)r.x, (i32)r.y, (i32)r.w, (i32)r.h, &c); else q.fillRectF(p, &r, &c);
      } break;
      case S_RECTG: if (gradientOf(a + 4, k - 4, brush, gradient)) { RF r = { a[0].f, a[1].f, a[2].f, a[3].f }; q.fillRectB(p, &r, brush); q.endBrush(brush); q.endGradient(gradient); } break;
      case S_FILL: { SHAPE z = { path }; if (s.glow) shadow(p, &z, &box, &s); shape(p, &z, a[0].u); } break;
      case S_FILLG: if (gradientOf(a, k, brush, gradient)) { q.fillPath(p, path, brush); q.endBrush(brush); q.endGradient(gradient); } break;
      case S_STROKE: {
        COLOR c = color(a[0].u); u64 pen[1]; q.newBrush(brush, &c, 1);
        q.newPen(pen, brush, a[1].f, 1, a[2].i ? 0x20 : 0, a[3].i ? 0x80 : 0);
        static struct { i32 ref, size; u32 alloc, pad; i64 offset; f64 d[2]; } dash = { -1, 2, 0, 0, 24 };      // a QVector<double> of our own
        if (a[4].f > 0 && a[1].f > 0) { P d = &dash; dash.d[0] = a[4].f / a[1].f; dash.d[1] = a[5].f / a[1].f; q.setDash(pen, &d); }
        SHAPE z = { path, 0, pen }; RF b = { box.x - a[1].f, box.y - a[1].f, box.w + 2 * a[1].f, box.h + 2 * a[1].f };
        if (s.glow) shadow(p, &z, &b, &s);
        shape(p, &z, 0); q.endPen(pen); q.endBrush(brush);
      } break;
      case S_CLIP: case S_NOCLIP: clipTo(p, s.seen); break;
      case S_CLIPPATH: q.setClipPath(p, path, 2); break;
      case S_SPRITE: {
        PF at = { a[1].i, a[2].i }; if (a[3].f != opacity) q.setOpacity(p, opacity = a[3].f);
        q.drawImageF(p, &at, s.sprite->image);
      } break;
      case S_TEXT: {
        i32 out = a[3].u >> 16 & 7; LINE *l = s.line;
        if (l->font != font) { font = l->font; q.setFont(p, font->font); }
        // Another colour first: with the same one as before Qt goes on with what a stroke or an opacity since then has left, and
        // the letters come out a little different, depending on what was drawn before them
        COLOR ink = color(a[2].u ^ 0xffffff); q.setPenColor(p, &ink); ink = color(a[2].u); q.setPenColor(p, &ink);
        if (!out) q.drawStatic(p, &s.at, l->text);
        else for (i32 dy = -out; dy <= out; dy++) for (i32 dx = -out; dx <= out; dx++) if (dx || dy) { PF at = { s.at.x + dx, s.at.y + dy }; q.drawStatic(p, &at, l->text); }      // an outline
      } break;
      case S_ANCHOR: q.translate(p, s.moved.x - was.x, s.moved.y - was.y); break;
    }
  }
  if (built) q.endPath(path);
  if (opacity != 1) q.setOpacity(p, 1);
}

// the head is fine and everything it points to is in the list
static i32 goodList(const W *w, i32 n) {
  return n >= HEAD && w[L_MAGIC].u == MAGIC && w[L_WORDS].i == n && w[L_SPRITES].i >= 0 && w[L_AREAS].i >= 0 && w[L_AREAS].i <= 64
    && HEAD + 4 * w[L_AREAS].i <= n && w[L_STEPS].i >= HEAD + 4 * w[L_AREAS].i && w[L_STEPS].i <= n;
}
// the small pictures a list brings along: only new ones are drawn
static void learn(const W *w, i32 n) {
  spriteClock++;
  i32 i = HEAD + 4 * w[L_AREAS].i, end = w[L_STEPS].i;
  FOR(k, w[L_SPRITES].i) {
    if (i + 3 > end) return;
    i32 id = w[i].i, size = w[i + 1].i, len = w[i + 2].i; const W *steps = w + i + 3;
    if (len < 0 || len > end - i - 3 || size < 1 || size > 200) return;
    i += 3 + len;
    if (spriteOf(id)) continue;
    SPRITE *s = NULL; FOR(j, 8) { SPRITE *t = &sprites[(u32)(id * 2654435761u + j) % SPRITES]; if (!t->has) { s = t; break; } if (!s || t->used < s->used) s = t; }
    if (s->has) q.endImage(s->image);
    i32 d = up(size * ratio); q.newImage(s->image, d, d, 6); q.imageRatio(s->image, ratio); q.imageFill(s->image, 0);
    s->id = id; s->size = size; s->has = 1; s->used = spriteClock;
    P p; RF all = { 0, 0, size, size }; q.newPainter(&p, s->image); q.setHint(&p, 1, 1); q.setHint(&p, 2, 1); PT no = { 0, 0 }; play(&p, steps, len, &all, no, NULL, 0); q.endPainter(&p);
  }
}
