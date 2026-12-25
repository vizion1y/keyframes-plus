# Keyframes panel - Resolve window tracker (by vizion1y)
# A separate small process: the Fusion worker can stall inside Resolve's scripting calls (e.g. while Resolve's
# window is dragged), and none of its threads run then. This process only asks Windows where Resolve's main window
# is and prints every change as one JSON line. main.js sends the window handle on stdin; closing stdin ends it.
# It also reports activity ({"act": true}): a click, key press or wheel in Resolve or the panel, a held mouse button,
# another window coming to the front, Resolve minimized or restored. Without any of those nothing in Fusion changes
# except while it plays, so the panel stops asking Fusion all the time.
# And it guards the panel's process: the panel's window is a child of Resolve's, so Resolve's interface can wait for it.
# If it stops answering, its process is ended (Resolve then goes on with its own view) and started again; if it crashed it
# is only started again. After the third time in a row main.js puts it on top of the view instead of inside.
import sys, os, json, time, threading, subprocess, ctypes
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
pids = set()   # the panel's processes and Resolve's
guarded = [None]   # {hwnd, pid, cmd, msg}
ended = [False]
quitting = [False]


class LII(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]


lii = LII(ctypes.sizeof(LII), 0)
pt = wintypes.POINT()
seen = [None]


def pid_of(h):
    p = wintypes.DWORD()
    u.GetWindowThreadProcessId(wintypes.HWND(h), ctypes.byref(p))
    return p.value


def key_down():
    # every key is asked, so each one's "pressed since the last look" bit is cleared
    hit = False
    for vk in range(1, 255):
        if u.GetAsyncKeyState(vk) & 0x8001:
            hit = True
    return hit


def activity(h, down):
    fg = u.GetForegroundWindow() or 0
    u.GetLastInputInfo(ctypes.byref(lii))
    u.GetCursorPos(ctypes.byref(pt))
    cur = (fg, bool(u.IsIconic(wintypes.HWND(h))), down, lii.dwTime, (pt.x, pt.y))
    was, seen[0] = seen[0], cur
    if was is None or cur[:2] != was[:2]:
        return True
    if cur == was and not down:
        return False
    if pid_of(fg) not in pids:
        return False
    # plain mouse movement changes nothing in Fusion
    return down or was[2] or (cur[3] != was[3] and (cur[4] == was[4] or key_down()))


def reader():
    for line in sys.stdin:
        try:
            m = json.loads(line)
            if m.get("quit"):      # closed on purpose: however it ends, it isn't started again
                quitting[0] = True
                continue
            h = int(m.get("hwnd") or 0)
            pids.update(m.get("pids") or [])
            if h:
                pids.add(pid_of(h))
            hwnd[0] = h
            guarded[0] = m.get("guard") or guarded[0]
            if guarded[0] and not proc[0]:
                proc[0] = k32.OpenProcess(0x101001, False, guarded[0]["pid"])   # terminate, query, wait
        except Exception:
            pass
    if ended[0]:
        return
    ended[0] = True   # main.js went away: on purpose, or it crashed
    p, code = proc[0], wintypes.DWORD(0)
    if p:
        k32.WaitForSingleObject(p, 10000)
        k32.GetExitCodeProcess(p, ctypes.byref(code))
        uncover()
    if not quitting[0] and 0x80000000 <= code.value < 0xFFFFFFFF:   # Windows' crash codes; PowerShell's Stop-Process leaves 0xFFFFFFFF
        again()
    os._exit(0)


k32 = ctypes.windll.kernel32
k32.OpenProcess.restype = wintypes.HANDLE
for f in (k32.WaitForSingleObject, k32.TerminateProcess):
    f.argtypes = [wintypes.HANDLE, wintypes.DWORD]
k32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
proc = [None]      # the panel's process: may be waited for, asked for its exit code and ended
t_start = time.perf_counter()


def uncover():      # Resolve's helper puts away what the panel's window sat on (kfworker.py, INSIDE_JOB: FOLLOW)
    if guarded[0].get("msg"):
        u.PostMessageW(wintypes.HWND(hwnd[0]), guarded[0]["msg"], ctypes.c_size_t(1 << 34), ctypes.c_ssize_t(0))


def again():
    n = 0 if time.perf_counter() - t_start > 600 else int(os.environ.get("KF_HANGS") or 0)
    if n < 3:
        time.sleep(1)
        subprocess.Popen(guarded[0]["cmd"], env=dict(os.environ, KF_HANGS=str(n + 1)), creationflags=0x08000008, close_fds=True)   # detached, no console window


def answers(h, ms):
    r = ctypes.c_size_t()
    return bool(u.SendMessageTimeoutW(wintypes.HWND(h), 0, 0, 0, 0x2, ms, ctypes.byref(r)))   # WM_NULL, give up on a hung window


def guard():
    since = 0
    while True:
        time.sleep(0.5)
        g = guarded[0]
        if not g or not u.IsWindow(wintypes.HWND(g["hwnd"])) or answers(g["hwnd"], 1000):
            since = 0
            continue
        now = time.perf_counter()
        since = since or now
        # while Resolve itself is busy (a project loads) the panel may be waiting for it
        if now - since < (3 if answers(hwnd[0], 300) else 12):
            continue
        if answers(g["hwnd"], 1000):      # Resolve was busy until now, and the panel with it
            since = 0
            continue
        if u.IsWindow(wintypes.HWND(g["hwnd"])) and pid_of(g["hwnd"]) == g["pid"]:
            ended[0] = True
            if proc[0]:
                k32.TerminateProcess(proc[0], 1)
                k32.WaitForSingleObject(proc[0], 5000)
                uncover()
            if not quitting[0]:
                again()
        os._exit(0)


threading.Thread(target=reader, daemon=True).start()
threading.Thread(target=guard, daemon=True).start()


def say(o):
    try:
        sys.stdout.write(json.dumps(o) + "\n")
        sys.stdout.flush()
    except OSError:       # the panel is gone: reader() does the rest
        time.sleep(60)
        os._exit(0)


last = None
last_down = None
fine = was_held = False
t_act = 0.0
while True:
    b = [u.GetAsyncKeyState(k) for k in (1, 2, 4)]
    h = hwnd[0]
    down = bool(b[0] & 0x8000)
    held = any(k & 0x8000 for k in b)
    if h and not was_held and any(k & 0x8001 for k in b):   # a mouse button was pressed
        say({"press": True})
    was_held = held
    if h:
        rc = wintypes.RECT()
        # where Resolve's window is, for the panel that lies on top of it (main-overlay.js)
        if not guarded[0] and u.GetWindowRect(wintypes.HWND(h), ctypes.byref(rc)):
            try:
                sc = (u.GetDpiForWindow(wintypes.HWND(h)) or 96) / 96.0
            except Exception:
                sc = 1.0
            r = (rc.left / sc, rc.top / sc, (rc.right - rc.left) / sc, (rc.bottom - rc.top) / sc)
            if r != last or down != last_down:   # the button state counts too: holding still mid-drag is not the end
                last, last_down = r, down
                say({"x": r[0], "y": r[1], "w": r[2], "h": r[3], "down": down})
        if activity(h, down) and time.perf_counter() - t_act > 0.3:
            t_act = time.perf_counter()
            say({"act": True})
    if (down and not guarded[0]) != fine:
        fine = not fine   # 1 ms timer resolution only while the mouse is held
        (wm.timeBeginPeriod if fine else wm.timeEndPeriod)(1)
    time.sleep(0.004 if fine else 0.025)
