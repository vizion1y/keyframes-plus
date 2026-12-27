// Keyframes+ (by vizion1y) - the Windows side of the DLL: finding Qt's functions, the memory and the messages shared with the
// panel's process, and catching errors. This file, the names in qt.h and what loads the DLL into Resolve (kfworker.py) are what
// another system would need its own version of.
#include "win.h"
i32 _fltused = 1;
static void note(const char *what, P where);
static i32 caught(EXP *e, const char *what);
#define _exception_info() ((EXP *)_exception_info())
#include "view.c"

static P take(usize n) { return HeapAlloc(GetProcessHeap(), 8, n); }
static void give(P p) { HeapFree(GetProcessHeap(), 0, p); }
static P symbol(i32 lib, const char *name) { static const char *L[] = { "Qt5Core.dll", "Qt5Gui.dll", "Qt5Widgets.dll", "fusionsystem.dll", "fusionscript.dll" }; P m = GetModuleHandleA(L[lib]); return m ? GetProcAddress(m, name) : NULL; }
static P whole_target(P f) { u8 *c = f; return c[0] == 0xff && c[1] == 0x25 ? *(P *)(c + 6 + *(i32 *)(c + 2)) : f; }      // through an import's jump
static i64 ticks(void) { static i64 f; i64 t; if (!f) QueryPerformanceFrequency(&f); QueryPerformanceCounter(&t); return t * 1000000 / f; }

static P self, window, panel, alive;                         // us, our message window, the panel's window and process
static i32 round_;                                           // which time the panel is here, counted by its process
static char where_[300];                                     // the DLL's file: for the notes
#define EVENT 0x8F01                                         // to the panel, see tell()
static void tell(i32 type, u32 a, u32 b, i32 x, i32 y, i32 more) {
  if (panel) PostMessageA(panel, EVENT, (u64)(type & 255) | (u64)(a & 0xffff) << 8 | (u64)(b & 255) << 24 | (u64)(u32)more << 32, (u64)(u32)x | (u64)(u32)y << 32);
}
static void note(const char *what, P where) {
  char p[300], t[500]; u32 n = GetEnvironmentVariableA("TEMP", p, 200); if (!n || n > 200) return;
  wsprintfA(p + n, "\\vizion1y_kf_view_error.txt");
  P f = CreateFileA(p, 4, 3, NULL, 4, 0, NULL); if (f == (P)-1) return;      // FILE_APPEND_DATA, OPEN_ALWAYS
  wsprintfA(t, "%s at %p (module %p, %s)\r\n", what, where, self, where_);
  i32 l = 0; while (t[l]) l++; WriteFile(f, t, l, &n, NULL); CloseHandle(f);
}
static i32 caught(EXP *e, const char *what) { note(what, e->rec->addr); bad = 1; if (head) head[H_BAD] = 1; return 1; }

// ---------------- asked by the panel's process (nativeview.js) ----------------
// 0x8001 look for views, 0x8002 off with everything (the round it belongs to, or 0), 0x8010 here is the panel (its window, its
// process and the number of this round), 0x8011 slot n is full,
// 0x8012 the panel floats (1) or not (0), or its window is closed (2), see want(), 0x8019 our own: see settle(), 0x8017 the mouse went down on an edge (G_...) or the title of it,
// 0x8018 the text of a tip is there,
// 0x8013 mouse cursor, 0x8014 the keyboard to the panel, 0x8015 away from it, 0x8016 from the worker: the keyboard out of the
// way for a moment (1) and back (0), see lend()
static void quiet(void) { takeOff(); memset(down_, 0, sizeof down_); wanted = -1; stays = 0; settled = NULL; forget(); panel = NULL; if (alive) CloseHandle(alive); alive = NULL; KillTimer(window, 1); }
static __declspec(noinline) i64 answer(u32 m, u64 a, i64 b) {
  switch (m) {
    case 0x8001: return look();
    case 0x8010: if (inside_) return 0; quiet(); panel = (P)a; round_ = (i32)(b >> 32); alive = OpenProcess(0x100000, 0, (u32)b); memset((P)(head + H_KEYS), 0, 2048); head[H_TYPING] = 0; SetTimer(window, 1, 40, NULL); return 1;      // here I am: SYNCHRONIZE
    case 0x8011: if (!panel) { if (a < SLOTS) head[H_SLOT + 2 * a] = 0; return -1; }      // it was on its way when the panel left
      { i32 n = arrived((i32)a); if (!count && lists[0]) { hunt = 25; seek(); } tell(T_TAKEN, (u32)a, 0, n, 0, 0); return n; }
    case 0x8012: if (panel) want((i32)a); return 1;
    case 0x8019: settle(); return 1;
    case 0x8017: grab((i32)a); return 1;
    case 0x8018: tip(); return 1;
    case 0x8013: cursor((i32)a); return 1;
    case 0x8014: if (shown) takeKeys(shown); return 1;
    case 0x8015: letGoKeys(); return 1;
    case 0x8016: return lend((i32)a);
    case 0x8002: if (inside_) { PostMessageA(window, m, a, 0); return 1; } if (!a || (i32)a == round_) quiet(); return 1;      // not a late word about an earlier round
    case 0x113: if (!panel) return 0;
      { static i32 turn; place(); settle(); if ((!shown || !shown->own) && hunt > 0) { hunt--; seek(); } if (++turn % 25 == 0 && !inside_ && (!alive || WaitForSingleObject(alive, 0) == 0)) quiet(); return 0; }      // a timer. The panel is gone: Fusion's own view shows again
  }
  return 0;
}
static i64 proc(P h, u32 m, u64 a, i64 b) {
  if (bad == 1 && m == 0x113) { bad = 2; __try { FOR(i, count) q.hide(views[i]); } __except (1) {} }      // out of the way of Fusion's own view
  if ((m >= 0x8001 && m <= 0x80ff) || m == 0x113) { if (bad) return -1; __try { return answer(m, a, b); } __except (caught(_exception_info(), "message")) { return -2; } }
  return DefWindowProcA(h, m, a, b);
}
// On Resolve's interface thread. Answers "ready", or why not. name: of the window class and the shared memory, one per version
__declspec(dllexport) const char *kf_start(const char *name) {
  static char why[300], map[200];
  if (window) return "ready";
  const char *miss = start(); if (miss) { wsprintfA(why, "missing %s", miss); return why; }
  GetModuleHandleExA(5, (P)kf_start, &self); GetModuleFileNameA(self, where_, 290);      // stays loaded (PIN, FROM_ADDRESS)
  wsprintfA(map, "Local\\%s", name);
  P m = CreateFileMappingA((P)-1, NULL, 4, 0, SHARED, map); if (m) head = MapViewOfFile(m, 6, 0, 0, SHARED);
  if (!head) return "no shared memory";
  memset((P)head, 0, FIRST);                                 // a panel that outlived an earlier Resolve may have kept it
  WCA c = { 0 }; c.proc = proc; c.inst = self; c.name = name; RegisterClassA(&c);
  window = CreateWindowExA(0, name, "", 0, 0, 0, 0, 0, (P)-3, NULL, self, NULL);
  if (!window) return "no window";
  head[H_PID] = (i32)GetCurrentProcessId(); head[H_WINDOW] = (i32)(i64)window; head[H_MAGIC] = MAGIC;
  return "ready";
}
i32 DllMain(P h, u32 why, P r) { return 1; }
