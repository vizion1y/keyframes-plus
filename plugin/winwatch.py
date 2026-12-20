# Keyframes panel - Resolve window tracker (by vizion1y)
# A separate small process: the Fusion worker can stall inside Resolve's scripting calls (e.g. while Resolve's
# window is dragged), and none of its threads run then. This process only asks Windows where Resolve's main window
# is and prints every change as one JSON line. main.js sends the window handle on stdin; closing stdin ends it.
import sys, os, json, time, threading, ctypes
from ctypes import wintypes

u = ctypes.windll.user32
wm = ctypes.windll.winmm
try:
    u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))   # per-monitor v2: real pixels, like the worker
except Exception:
    pass
try:
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

hwnd = [0]


def reader():
    for line in sys.stdin:
        try:
            hwnd[0] = int(json.loads(line).get("hwnd") or 0)
        except Exception:
            pass
    os._exit(0)   # main.js went away


threading.Thread(target=reader, daemon=True).start()

last = None
last_down = None
fine = False
while True:
    down = bool(u.GetAsyncKeyState(1) & 0x8000)
    h = hwnd[0]
    if h:
        rc = wintypes.RECT()
        if u.GetWindowRect(wintypes.HWND(h), ctypes.byref(rc)):
            try:
                sc = (u.GetDpiForWindow(wintypes.HWND(h)) or 96) / 96.0
            except Exception:
                sc = 1.0
            r = (rc.left / sc, rc.top / sc, (rc.right - rc.left) / sc, (rc.bottom - rc.top) / sc)
            if r != last or down != last_down:   # the button state counts too: holding still mid-drag is not the end
                last, last_down = r, down
                sys.stdout.write(json.dumps({"x": r[0], "y": r[1], "w": r[2], "h": r[3], "down": down}) + "\n")
                sys.stdout.flush()
    if down != fine:
        fine = down   # 1 ms timer resolution only while the mouse is held
        (wm.timeBeginPeriod if fine else wm.timeEndPeriod)(1)
    time.sleep(0.004 if down else 0.05)
