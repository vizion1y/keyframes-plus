# Keyframes panel - Fusion worker (by vizion1y)
# External scripting (fusionscript). Talks to the panel over stdin/stdout, one JSON object per line.
import sys, os, re, json, time, tempfile, threading, zlib

MOD = r"C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Developer\Scripting\Modules"
if MOD not in sys.path:
    sys.path.append(MOD)


_out_lock = threading.Lock()

# a small rotating log, so a bug report has something to look at: %LOCALAPPDATA%\vizion1y-keyframes\worker.log
DATA_DIR = os.path.join(os.environ.get("LOCALAPPDATA") or tempfile.gettempdir(), "vizion1y-keyframes")
try:
    import logging, logging.handlers
    os.makedirs(DATA_DIR, exist_ok=True)
    _lh = logging.handlers.RotatingFileHandler(os.path.join(DATA_DIR, "worker.log"), maxBytes=512 * 1024, backupCount=2, encoding="utf-8")
    _lh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log = logging.getLogger("kf")
    log.addHandler(_lh)
    log.setLevel(logging.INFO)
except Exception:
    import logging
    log = logging.getLogger("kf")
    log.addHandler(logging.NullHandler())
try:
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")   # the panel sends UTF-8 (tool names, expressions)
except Exception:
    pass


def _finite(o):
    if isinstance(o, float):
        return o if o == o and o not in (float("inf"), float("-inf")) else None
    if isinstance(o, dict):
        return dict((k, _finite(v)) for k, v in o.items())
    if isinstance(o, (list, tuple)):
        return [_finite(v) for v in o]
    return o


def out(o):
    try:
        s = json.dumps(o, allow_nan=False) + "\n"
    except Exception:
        try:
            s = json.dumps(_finite(o), allow_nan=False, default=str) + "\n"
        except Exception as e:
            s = json.dumps({"id": o.get("id") if isinstance(o, dict) else None, "ok": False, "err": "reply not encodable: %s" % e}) + "\n"
    with _out_lock:
        sys.stdout.write(s)
        sys.stdout.flush()


try:
    import DaVinciResolveScript as dvr
    resolve = dvr.scriptapp("Resolve")
    fu = resolve.Fusion() if resolve else None
    if not fu:
        raise RuntimeError("scriptapp('Resolve') returned nothing - is External scripting set to Local?")
except Exception as e:
    out({"id": 0, "ok": False, "err": "worker init: " + str(e)})
    log.error("init failed: %s", e)
    sys.exit(1)

out({"id": 0, "ok": True, "ready": True, "py": sys.version.split()[0]})
log.info("worker started, pid %d, python %s", os.getpid(), sys.version.split()[0])

def _lua_tmp():
    d = tempfile.gettempdir()
    try:
        d.encode("ascii")
        return d
    except UnicodeEncodeError:
        pass
    try:
        import ctypes
        buf = ctypes.create_unicode_buffer(1024)
        if ctypes.windll.kernel32.GetShortPathNameW(d, buf, 1024):
            buf.value.encode("ascii")
            return buf.value
    except Exception:
        pass
    for d2 in (os.path.join(os.environ.get("PUBLIC", r"C:\Users\Public"), "Documents"), os.environ.get("PUBLIC", ""), r"C:\ProgramData"):
        try:
            d2.encode("ascii")
            if d2 and os.path.isdir(d2) and os.access(d2, os.W_OK):
                return d2
        except Exception:
            pass
    return d


TMP = _lua_tmp()


def _pid_alive(pid):
    try:
        import ctypes
        k = ctypes.windll.kernel32
        h = k.OpenProcess(0x1000, False, int(pid))   # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return ctypes.GetLastError() == 5          # access denied: it exists
        code = ctypes.c_ulong(0)
        k.GetExitCodeProcess(h, ctypes.byref(code))
        k.CloseHandle(h)
        return code.value == 259                       # STILL_ACTIVE
    except Exception:
        return True


def _tmp_cleanup(all_old=False):
    # result files are per worker process (vizion1y_kf_<job>_<pid>.txt[.tmp]): remove ours on a normal exit, and on
    # start those of workers that are no longer running (main.js may have had to kill one, which skips atexit)
    import glob, re
    for f in glob.glob(os.path.join(TMP, "vizion1y_kf_*")):
        m_ = re.search(r"_(\d+)\.txt", os.path.basename(f))
        if not m_:
            continue
        pid = int(m_.group(1))
        try:
            if pid == os.getpid() or (all_old and not _pid_alive(pid)):
                os.remove(f)
        except Exception:
            pass


try:
    import atexit
    _tmp_cleanup(True)
    atexit.register(_tmp_cleanup)
except Exception:
    pass
FLAGS_FILE = os.path.join(TMP, "vizion1y_kf_flags_%d.txt" % os.getpid()).replace("\\", "/")


def now():
    return time.perf_counter()


class S:
    comp = None
    comp_name = None
    comp_tag = None       # see comp_tag(); scripts carry it, so they never run on another comp
    no_comp = True        # the last look found no comp
    tools = []            # [{name, regid, rows:[{s, label, via, sub}]}] in comp order
    splines = {}          # spline name -> spline object
    sent = {}             # spline name -> serialized keys last sent
    flags = {}            # spline name -> {frame(str): [flag, ...]}
    paths = {}            # path curves (see add_mod_rows)
    renamed = {}          # curves a commit replaced: old name -> new name
    flags_pending = set()
    flags_token = 0
    flags_wait = None     # (token, names, t0)
    count_sig = None
    t_struct = 0.0
    t_sel = 0.0
    sel_wait = None       # pending selection read: (token, asked at)
    t_keys = 0.0
    t_slow = 0.0
    t_rr = 0.0
    t_tl = 0.0
    t_tlvis = 0.0
    tl_now = False        # the panel wants the bars now, changed or not
    tl_sig = None
    gen = {}              # tool name -> has GlobalIn/GlobalOut (generator extent)
    cats = {}             # RegID -> registry category (Generator, Transform, Mask, ...)
    reqimg = {}           # RegID (macros and groups: "RegID#tool name") -> ids of required image inputs
    scan_wait = None      # pending structure read: (token, asked at)
    scan = None           # the structure read under way, see scan_start
    scan_sig = None       # tool / curve count and last names (see META_LUA) of the last structure read
    scan_o = []           # "O" lines of the last structure read (every tool, in comp order)
    scan_s = []           # its "S" / "D" / "V" lines (every curve and what it drives)
    tl_wait = None        # pending timeline read: (token, asked at, "sweep" / "vis")
    conn = {}             # tool name -> (checked at, required image input connected, source tool names)
    warm = None           # Keyframes-mode prewarm of the timeline caches: None = not looked yet, {RegID: tool} = to read, True = done
    warm_wait = None      # pending prewarm pass: (token, asked at)
    spare_wait = None     # pending clean-up of left-over path curves: (token, asked at)
    spare_done = set()    # comps cleaned up this session (kept across comp switches)
    warm_from = 1         # prewarm listing: index in the tool list to go on from (None = listing done)
    warm_part = {}        # RegID -> (next input index, required image ids so far) of a list read only in part
    t_warm = 0.0
    rr_index = 0
    rr_play = 0
    playing = False
    t_comp = 0.0
    t_idle = 0.0
    time = None
    sel = []
    struct_ver = 0
    force = True
    keys_want = {}        # spline name -> True: curves to read by the next keys pass (in order asked)
    keys_force = set()    # of those, ones sent even if unchanged
    keys_wait = None      # pending keys pass: (token, names, asked at, kgen)
    kgen = 0              # bumped by every edit / undo: a keys pass asked before it may hold old keys
    meta_wait = None      # pending meta pass (tool counts, range, markers): (token, asked at)
    meta_send = True      # send range + markers with the next meta pass
    t_change = 0.0        # when a tick last had news from Fusion
    rr_left = 0           # curves off screen still to be read once after the last activity
    cost = {}             # Lua job -> ms of Fusion's time its last pass took
    tl = []               # timeline entries last read, in comp order
    tl_run = None         # timeline sweep under way: {"from", "acc", "n", "send"}
    t_marks = 0.0
    trims = {}            # comp -> trim steps for undo / redo, see trim_sync (kept across comp switches)
    t_trims = 0.0
    par = None            # tool name -> the group or macro it sits in, None = not read yet
    flags_look = []       # key types written by the running commit, looked at again at its end: (curve, object, entries)
    kids_wait = None
    kids_run = None
    kids_due = False
    t_kids = 0.0
    paths = {}            # Path modifier Displacement curves (real name -> True): two rows, see add_mod_rows


XY = "#xy"   # name suffix of the row that shows a path curve's locked (position) keys


def real_of(n):
    return n[:-len(XY)] if n.endswith(XY) else n


def reset():
    S.reqimg = dict((k, v) for k, v in S.reqimg.items() if "#" not in k)   # macros and groups belong to their comp
    S.comp = None; S.comp_name = None; S.comp_tag = None; S.playing = False; S.tools = []; S.splines = {}; S.sent = {}; S.flags = {}; S.paths = {}; S.renamed = {}
    S.flags_pending = set(); S.flags_wait = None; S.count_sig = None; S.force = True; S.sel = []; S.tl_wait = None; S.gen = {}
    S.warm = None; S.warm_wait = None; S.scan_wait = None; S.sel_wait = None; S.warm_from = 1; S.warm_part = {}
    S.keys_want = {}; S.keys_force = set(); S.keys_wait = None; S.meta_wait = None; S.meta_send = True
    S.par = None; S.kids_wait = None; S.kids_due = False
    S.spare_wait = None; S.scan = None; S.scan_o = []; S.scan_s = []; S.tl = []; S.tl_run = None; S.cost = {}; S.rr_left = 0; S.tl_sig = None


def attr(o, k):
    try:
        return o.GetAttrs(k)
    except Exception:
        try:
            return (o.GetAttrs() or {}).get(k)
        except Exception:
            return None


# ---------------- when Fusion has to be left alone ----------------
# While Resolve closes a comp (another project is loaded, by hand or by a script) nothing should be running that uses it.
# Its main thread is busy then and answers nothing, not even an empty window message. So background reads are held while
# it does not answer or a dialog of it is open, and for a moment after a comp went away or another one came.
# That alone is not enough: a read that goes on while the switch starts can still crash Resolve 21.1.1. So every single
# question to Resolve passes the same check (Live here, the wrapped objects in the script helper). Measured with three
# programs reading without a pause: 18 project switches without a crash, without the check a crash on the first one.
class Hold(BaseException):      # not an Exception: "except Exception" around a single read must not swallow it
    pass


GATE = {"until": 0.0,      # nothing is sent before this time
        "none": 0.0,       # there was no comp: not asked again before this time
        "bad": None,       # since when Resolve does not answer
        "ok": 0.0,         # when it last did
        "verify": False}   # it was busy for long: the comp of the same name may be another one now
BUSY_MS = 150


def hold(sec):
    GATE["until"] = max(GATE["until"], now() + sec)


def win_answers(h):
    # an empty message, answered by Resolve's main thread as soon as it is free (well under 1 ms when idle). Asked of
    # Windows, not of Fusion.
    import ctypes
    from ctypes import wintypes
    f = ctypes.windll.user32.SendMessageTimeoutW
    f.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT, wintypes.UINT, ctypes.c_void_p]
    f.restype = ctypes.c_ssize_t
    r = ctypes.c_size_t(0)
    return bool(f(h, 0, 0, 0, 0x0002, BUSY_MS, ctypes.byref(r)))   # WM_NULL, SMTO_ABORTIFHUNG


def gate(h, edit=False):
    """raises Hold when nothing may be sent to Fusion now. edit: an edit by the user, not stopped by an open dialog"""
    t = now()
    if t < GATE["until"]:
        raise Hold()
    if not h:
        raise Hold()
    if not edit:
        import ctypes
        if not ctypes.windll.user32.IsWindowEnabled(h):   # a dialog (project manager, loading, saving)
            raise Hold()
    if not win_answers(h):
        if GATE["bad"] is None:
            GATE["bad"] = t
        hold(0.02)
        raise Hold()
    t2 = now()
    bad, GATE["bad"] = GATE["bad"], None
    if bad is not None and t2 - bad > 0.8:
        GATE["verify"] = True
        hold(0.5)
        raise Hold()
    GATE["ok"] = t2


class Mode(threading.local):
    edit = False      # this thread works on an edit, which waits for Resolve instead of giving up half-way
    gone = False      # the comp went away meanwhile: nothing more is asked or written until the edit is over

    def __init__(self):
        self.old = []     # objects no longer used: letting go of one is a message to Resolve too, see calm


_mode = Mode()


def calm():
    """in front of every question to Resolve"""
    if _mode.gone:
        raise RuntimeError("the comp was closed")
    t0 = now()
    while True:
        try:
            gate(_win.get("hwnd"), edit=True)
            break
        except Hold:
            if not _mode.edit:
                raise
            if now() - t0 > 20.0:
                _mode.gone = True
                raise RuntimeError("Resolve is busy")
            time.sleep(0.005)
    if _mode.edit and now() - t0 > 0.4:
        # a long wait in the middle of an edit: only go on when it is still the same comp
        try:
            same = comp_tag(fu._o.GetCurrentComp()) == S.comp_tag
        except Exception:
            same = False
        if not same:
            _mode.gone = True
            raise RuntimeError("the comp was closed")
    del _mode.old[:]


_REMOTE = ("PyRemoteObject", "PyFunctionCall")


def bare(v):
    return v._o if type(v) is Live else v


def live(v):
    # objects of Resolve, also those in a table it answers with, get the check
    if type(v).__name__ in _REMOTE:
        return Live(v)
    if type(v) is dict:
        return dict((k, Live(x) if type(x).__name__ in _REMOTE else x) for k, x in v.items())
    if type(v) is list:
        return [Live(x) if type(x).__name__ in _REMOTE else x for x in v]
    return v


class Live(object):
    """an object of Resolve; every use of it asks calm() first"""
    __slots__ = ("_o",)

    def __init__(self, o):
        object.__setattr__(self, "_o", o)

    def __getattr__(self, k):
        calm()
        return live(getattr(self._o, k))

    def __setattr__(self, k, v):
        calm()
        setattr(self._o, k, bare(v))

    def __call__(self, *a):
        calm()
        return live(self._o(*[bare(x) for x in a]))

    def __str__(self):
        return str(self._o)

    def __del__(self):
        try:
            _mode.old.append(self._o)
        except Exception:      # the worker is ending
            pass


def comp_gone(why):
    log.info("comp %s is gone (%s)", S.comp_name, why)
    reset()
    _item.update(t=0.0, id=None, it=None, tl=None)
    for h in S.trims.values():      # tool objects of a closed comp: found again by name
        for st in h["log"]:
            st["tools"] = {}
    hold(1.0)


def comp_tag(c):
    # the address in "Composition (0x...)": the same comp opened again has the same name but is another object
    import re
    m_ = re.search(r"\(0x([0-9A-Fa-f]+)\)", str(c))
    return m_.group(1) if m_ else None


def comp_now(edit=False, wait=8.0):
    # the comp for a command that is not a background read: waits while Resolve is busy, like a call into it would
    t0 = now()
    while True:
        try:
            gate(resolve_window(), edit)
            return get_comp()
        except Hold:
            if now() - t0 > wait:
                raise RuntimeError("Resolve is busy")
            time.sleep(0.02)


_item = {"t": 0.0, "id": None, "it": None, "tl": None}


def current_item_id():
    # comps of different clips can share the name "Composition 1": use the timeline item's id too
    t = now()
    if t - _item["t"] > 0.5:
        try:
            tl = resolve.GetProjectManager().GetCurrentProject().GetCurrentTimeline()
            it = tl.GetCurrentVideoItem() if tl else None
            _item["id"] = it.GetUniqueId() if it else None
            _item["it"], _item["tl"] = it, tl
        except Exception:
            _item["id"] = _item["it"] = _item["tl"] = None
        _item["t"] = t
    return _item["id"]


_reconn = {"t": 0.0}


def reconnect():
    # a worker that connected while Resolve was still starting can hold a Fusion object that never gets a comp:
    # fetch Resolve / Fusion again (at most once a second)
    global resolve, fu
    t = now()
    if t - _reconn["t"] < 1.0:
        return False
    _reconn["t"] = t
    try:
        calm()
        r2 = live(dvr.scriptapp("Resolve"))
        f2 = r2.Fusion() if r2 else None
        if f2:
            resolve, fu = r2, f2
            return True
    except Exception:
        pass
    return False


resolve, fu = live(resolve), live(fu)


def get_comp():
    if now() < GATE["none"]:
        return None
    t0 = now()
    try:
        c = fu.GetCurrentComp()
    except Exception:
        c = None
    if c is None and reconnect():
        try:
            c = fu.GetCurrentComp()
        except Exception:
            c = None
    if c is None:
        if S.comp is not None:
            comp_gone("no comp")
        GATE["none"] = now() + 0.25
        GATE["until"] = 0.0       # nothing to protect; the first comp that shows up is given its time below
        S.no_comp = True
        return None
    if now() - t0 > 0.8:          # Resolve was busy in the middle of the question: ask again
        GATE["verify"] = True
        hold(0.5)
        raise Hold()
    if GATE["verify"]:
        _item["t"] = 0.0
    nm = "%s|%s" % (attr(c, "COMPS_FileName") or attr(c, "COMPS_Name"), current_item_id())
    if S.comp is not None and GATE["verify"] and nm == S.comp_name and comp_tag(c) != S.comp_tag:
        comp_gone("opened again")
        raise Hold()
    GATE["verify"] = False
    if S.comp is None or nm != S.comp_name:
        reset()
        S.comp_name = nm
        S.comp = c
        S.comp_tag = comp_tag(c)
        hold(0.4 if S.no_comp else 0.15)   # it may still be loading
        S.no_comp = False
        raise Hold()
    S.comp = c
    return c


# ---------------- structure: which controls are animated ----------------
def first_output(tool):
    try:
        ol = tool.GetOutputList() or {}
        for k in sorted(ol):
            return ol[k]
    except Exception:
        pass
    return None


def connected_inputs(tool):
    o = first_output(tool)
    if o is None:
        return []
    try:
        d = o.GetConnectedInputs() or {}
        return [d[k] for k in sorted(d)]
    except Exception:
        return []



# ---------------- whole-comp reads in one Lua pass ----------------
# Asking Fusion about each tool from outside costs a round trip per call (≈0.3 ms × attributes × tools);
# a Lua script reads everything at once, see HOST_LUA. Results come back through a temp file with a token.
_lua_tok = [0]
LUA_FILES = {}


def lua_file(job):
    if job not in LUA_FILES:
        LUA_FILES[job] = os.path.join(TMP, "vizion1y_kf_%s_%d.txt" % (job, os.getpid())).replace("\\", "/")
    return LUA_FILES[job]


LUA_TAIL = r"""
out[#out + 1] = "#ms\t" .. math.floor((os.clock() - t0__) * 1000 + 0.5)
out[#out + 1] = "#token\t%d"
local f = io.open("%s.tmp", "w")
if f then f:write(table.concat(out, "\n")) f:close() os.remove("%s") os.rename("%s.tmp", "%s") end
"""

LUA_HEAD = r"""
local out = {}
local t0__ = os.clock()
local function esc(v) return (tostring(v == nil and "" or v):gsub("[\t\r\n]", " ")) end
-- which cache entry holds a tool's required image inputs: one per tool type, but macros and groups each have their own
local function reqkey(rid, n) if rid == "MacroOperator" or rid == "GroupOperator" then return rid .. "#" .. esc(n) end return rid end
local function over(ms) return (os.clock() - t0__) * 1000 > ms end
local function n1(v) if type(v) == "table" then v = v[1] end if v == nil then return "" end return string.format("%.10g", v) end
local function sortedvals(tbl) local ks = {} for k in pairs(tbl or {}) do ks[#ks + 1] = k end table.sort(ks) local r = {} for _, k in ipairs(ks) do r[#r + 1] = tbl[k] end return r end
"""


# Around every script. A comp that is gone has no methods left: then the script ends at once, without an error (an error
# would be reported to the closed comp), and answers "#dead".
LUA_GUARD = r"""
local function run__()
%s
end
local function alive__()
  local ok, a = pcall(function() return comp and comp.GetToolList and comp:GetAttrs() end)
  return ok and type(a) == "table" and next(a) ~= nil
end
local ok__, err__ = false, nil
local here__ = alive__()
if here__ then
  ok__, err__ = pcall(run__)
  if not ok__ then here__ = alive__() end
end
if here__ then
  if not ok__ then
%s
  end
else
%s
end
"""
LUA_DEAD = r"""
  local f = io.open("%s.tmp", "w")
  if f then f:write("#dead\n#token\t%d") f:close() os.remove("%s") os.rename("%s.tmp", "%s") end
"""


LUA_ERRFILE = os.path.join(TMP, "vizion1y_kf_err_%d.txt" % os.getpid()).replace("\\", "/")
LUA_ERR = r"""
  local f = io.open("%s", "a")
  if f then f:write(tostring(err__) .. "\n") f:close() end
"""


def lua_errors():
    # script errors since the last look, into the worker's log
    try:
        with open(LUA_ERRFILE, "r", encoding="utf-8", errors="replace") as fh:
            es = fh.read().split("\n")
        os.remove(LUA_ERRFILE)
    except OSError:
        return
    for e in sorted(set(x for x in es if x)):
        log.warning("script error: %s", e)


def lua_guard(lua, f=None, tok=0):
    # an error in a script that has its comp goes to the log
    return LUA_GUARD % (lua, LUA_ERR % LUA_ERRFILE, LUA_DEAD % (f, tok, f, f, f) if f else "")


# The scripts do not run inside Resolve (comp.Execute): there they all share one Lua state with Resolve's main thread, on
# a thread of their own. A script running at the moment a comp is closed crashed Resolve 21.1.1, seen both in the
# script's thread and in the main thread. They run in Resolve's own script program instead, connected like any external
# script: every call waits its turn, and Resolve is not touched while it is busy. A pass over a comp takes 1.5 to 2 times
# as long, but no longer holds up Fusion's thread as a whole. One line of input is one script (line breaks sent as \1).
HOST_LUA = r"""
local ffi = require("ffi")
ffi.cdef [[
  intptr_t SendMessageTimeoutA(void *h, unsigned int msg, uintptr_t w, intptr_t l, unsigned int flags, unsigned int ms, uintptr_t *res);
  void Sleep(uint32_t ms);
  uint64_t GetTickCount64(void);
]]
local user32, k32, res = ffi.load("user32"), ffi.C, ffi.new("uintptr_t[1]")
local hwnd, tag, gone, raw
local function ready() return user32.SendMessageTimeoutA(hwnd, 0, 0, 0, 2, 150, res) ~= 0 end

-- in front of every question to Resolve: waits while its main thread is busy. After a long wait the comp may be another
-- one: then this script is over, every further question in it fails
local function stop() gone = true error("gone", 0) end
local function calm()
  if gone then stop() end
  if ready() then return end
  local t = k32.GetTickCount64()
  repeat
    k32.Sleep(5)
    if k32.GetTickCount64() - t > 15000 then stop() end
  until ready()
  if k32.GetTickCount64() - t > 300 then
    k32.Sleep(500)
    if not ready() then stop() end
    local ok, c = pcall(function() return tostring(raw:GetCurrentComp()) end)
    if not ok or tag == "" or not c:find("0x" .. tag, 1, true) then stop() end
  end
end

local inner = setmetatable({}, {__mode = "k"})
local function bare(v) return inner[v] or v end
local live
local function pass(fn, ...)
  local a, n = {...}, select("#", ...)
  for i = 1, n do if a[i] ~= nil then a[i] = bare(a[i]) end end
  calm()
  local r = {fn(unpack(a, 1, n))}
  local m = table.maxn(r)
  for i = 1, m do r[i] = live(r[i]) end
  return unpack(r, 1, m)
end
local O = {
  __index = function(o, k) calm() return live(inner[o][k]) end,
  __newindex = function(o, k, v) calm() inner[o][k] = bare(v) end,
  __call = function(o, ...) return pass(inner[o], ...) end,
  __tostring = function(o) return tostring(inner[o]) end,
}
live = function(v)
  local t = type(v)
  if t == "userdata" then local o = setmetatable({}, O) inner[o] = v return o end
  if t == "function" then return function(...) return pass(v, ...) end end
  if t == "table" then for k, x in pairs(v) do if type(x) == "userdata" then v[k] = live(x) end end end
  return v
end

local function connect()
  calm()
  local r = bmd.scriptapp("Resolve")
  calm()
  raw = r and r:Fusion()
end
collectgarbage("stop")
for line in io.lines() do
  local code
  tag, hwnd, code = line:match("^(%x*) (%d+) (.*)$")
  if code then hwnd = ffi.cast("void *", tonumber(hwnd)) end
  local fn = code and loadstring((code:gsub("\1", "\n")))
  if fn then
    gone = false
    local comp
    local ok = pcall(function()
      if not raw then connect() end
      comp = live(raw):GetCurrentComp()
    end)
    if not ok and not gone then
      ok = pcall(function() connect() comp = live(raw):GetCurrentComp() end)
    end
    -- another comp than the one the script was written for: the same as none
    if not ok or (comp and tag ~= "" and not tostring(comp):find("0x" .. tag, 1, true)) then comp = nil end
    setfenv(fn, setmetatable({comp = comp or false, fu = live(raw), print = function() end}, {__index = _G}))
    pcall(fn)
    fn, comp = nil, nil
    -- letting go of Resolve's objects is a message to it too: only at a calm moment, else after the next script
    if ready() then collectgarbage("collect") collectgarbage("stop") end
  end
end
"""
HOST_FILE = os.path.join(TMP, "vizion1y_kf_host_%d.txt" % os.getpid())
HOST = {"p": None, "t": 0.0}


def fuscript_exe():
    # next to the Resolve.exe that runs, or above the Python this worker runs in
    import ctypes
    from ctypes import wintypes
    k = ctypes.windll.kernel32
    dirs = []
    h = k.OpenProcess(0x1000, False, int(_win.get("pid") or 0))
    if h:
        buf = ctypes.create_unicode_buffer(1024)
        n = wintypes.DWORD(1024)
        if k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)):
            dirs.append(os.path.dirname(buf.value))
        k.CloseHandle(h)
    dirs.append(os.path.dirname(os.path.dirname(sys.executable)))
    for d in dirs:
        f = os.path.join(d, "fuscript.exe")
        if os.path.isfile(f):
            return f
    return None


def host_run(tag, lua):
    import subprocess
    p = HOST["p"]
    if p is None or p.poll() is not None:
        if now() - HOST["t"] < 2.0:
            raise Hold()          # it does not stay up: not started again and again
        HOST["t"] = now()
        exe = fuscript_exe()
        if exe is None:
            raise RuntimeError("fuscript.exe not found")
        with open(HOST_FILE, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(HOST_LUA)
        p = HOST["p"] = subprocess.Popen([exe, "-l", "lua", HOST_FILE], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                                         stderr=subprocess.DEVNULL, creationflags=0x08000000)
        log.info("script helper started, pid %d", p.pid)
    try:
        p.stdin.write((tag + " %d " % (_win.get("hwnd") or 0) + lua.replace("\r", "").replace("\n", "\1") + "\n").encode("utf-8"))
        p.stdin.flush()
    except OSError:
        HOST["p"] = None
        raise Hold()


def lua_send(c, lua, f=None, tok=0):
    """runs a script on the comp, in the helper; the only place that does. Raises Hold when Fusion has to be left alone"""
    if now() - GATE["ok"] > (0.1 if S.playing else 0.01):
        gate(_win.get("hwnd"), edit=True)     # the caller has looked for dialogs
    host_run(S.comp_tag or "", lua_guard(lua, f, tok))


def is_dead(lines):
    # the answer of a script whose comp was gone
    if lines and lines[0] == "#dead":
        comp_gone("a script found it closed or changed")
        raise Hold()


def lua_request(c, job, body):
    _lua_tok[0] += 1
    tok = _lua_tok[0]
    f = lua_file(job)
    try:
        os.remove(f)
    except Exception:
        pass
    lua_send(c, LUA_HEAD + body + LUA_TAIL % (tok, f, f, f, f), f, tok)
    return tok


def lua_inside(c, job, body):
    # the scripts that have to run inside Resolve itself, once per start: the button text and the helper for the Keyframes
    # view. They don't use the comp.
    _lua_tok[0] += 1
    tok = _lua_tok[0]
    f = lua_file(job)
    try:
        os.remove(f)
    except Exception:
        pass
    c.Execute(LUA_HEAD + body + LUA_TAIL % (tok, f, f, f, f))
    return tok


def lua_collect(job, tok):
    try:
        with open(lua_file(job), "r", encoding="utf-8", errors="replace") as fh:
            ls = fh.read().split("\n")
    except Exception:
        return None
    if len(ls) > 1 and ls[-1] == "#token\t%d" % tok:
        is_dead(ls)
        try:
            S.cost[job] = float(ls[-2].split("\t")[1])
        except Exception:
            pass
        return ls[:-2]
    return None


def lua_wait(c, job, body, timeout=5.0):
    t0 = now()
    while True:      # part of an edit: wait for Resolve instead of giving up half-way
        try:
            tok = lua_request(c, job, body)
            break
        except Hold:
            if S.comp is None or now() - t0 > timeout:
                raise RuntimeError("the comp was closed" if S.comp is None else "Resolve is busy")
            time.sleep(0.02)
    t0 = now()
    while now() - t0 < timeout:
        r = lua_collect(job, tok)
        if r is not None:
            return r
        time.sleep(0.003)
    return None


# The structure is read in slices, because every pass holds up Fusion's own thread (measured: 830 tools = 220 ms in one
# go, a visible hitch in the viewer). A slice stops at its time budget and says where to go on ("L"). Every slice also
# reports the tool and curve counts ("N"), so a comp that changes in between is noticed.
SLICE_MS = 20
SCAN_N = r"""
local tl, sl = sortedvals(comp:GetToolList(false)), sortedvals(comp:GetToolList(false, "BezierSpline"))
out[#out + 1] = "N\t" .. #tl .. "\t" .. #sl .. "\t" .. esc(tl[1] and tl[#tl].Name) .. "\t" .. esc(sl[1] and sl[#sl].Name)
local function tline(t)
  local a = t:GetAttrs()
  out[#out + 1] = "O\t" .. esc(a.TOOLS_Name) .. "\t" .. esc(a.TOOLS_RegID) .. "\t" .. (a.TOOLB_Visible == false and "0" or "1")
end
"""

# every tool, from index `from`
SCAN_TOOLS_LUA = SCAN_N + r"""
for i = from, #tl do
  if i > from and over(budget) then out[#out + 1] = "L\t" .. i break end
  tline(tl[i])
end
"""

# only the tools that came or went since the last read. Fusion lists tools in the order they were made: the ones that
# stay keep their order and new ones (also ones an undo brings back) go to the end. So a stretch of the list is
# unchanged when its last name still sits at the same offset, which a binary search finds in a few reads.
SCAN_DIFF_LUA = SCAN_N + r"""
local at = {}
for i, n in ipairs(old) do at[n] = i end
local a, c = 1, 1
while c <= #tl do
  if over(budget) then out[#out + 1] = "F" break end
  local function same(k) return esc(tl[c + k].Name) == old[a + k] end
  local n = math.min(#old - a, #tl - c)
  if n >= 0 and same(0) then
    local lo, hi = 0, n
    if same(n) then lo = n end
    while lo < hi do
      local mid = math.ceil((lo + hi) / 2)
      if same(mid) then lo = mid else hi = mid - 1 end
    end
    out[#out + 1] = "E\t" .. a .. "\t" .. (a + lo)
    a, c = a + lo + 1, c + lo + 1
  else
    local q = at[esc(tl[c].Name)]
    if q and q > a then a = q else tline(tl[c]) c = c + 1 end
  end
end
"""

# the curves and what they drive, from index `from`
SCAN_CURVES_LUA = SCAN_N + r"""
local function firstout(t) local ol = sortedvals(t:GetOutputList()) return ol[1] end
for i = from, #sl do
  if i > from and over(budget) then out[#out + 1] = "L\t" .. i break end
  local s = sl[i]
  local sname = s:GetAttrs().TOOLS_Name
  out[#out + 1] = "S\t" .. esc(sname)
  local o = firstout(s)
  for _, inp in ipairs(sortedvals(o and o:GetConnectedInputs() or {})) do
    local owner = inp:GetTool()
    local oa = owner:GetAttrs()
    local ia = inp:GetAttrs()
    if oa.TOOLB_Visible == false then
      local oo = firstout(owner)
      for _, tinp in ipairs(sortedvals(oo and oo:GetConnectedInputs() or {})) do
        local real = tinp:GetTool()
        local ra = real:GetAttrs()
        local ta = tinp:GetAttrs()
        out[#out + 1] = "V\t" .. esc(ra.TOOLS_Name) .. "\t" .. esc(ra.TOOLS_RegID) .. "\t" .. esc(ta.INPS_ID) .. "\t" .. esc(ta.INPS_Name) ..
          "\t" .. esc(oa.TOOLS_Name) .. "\t" .. esc(ia.INPS_ID) .. "\t" .. esc(ia.INPS_Name) .. "\t" .. esc(oa.TOOLS_RegID)
      end
    else
      out[#out + 1] = "D\t" .. esc(oa.TOOLS_Name) .. "\t" .. esc(oa.TOOLS_RegID) .. "\t" .. esc(ia.INPS_ID) .. "\t" .. esc(ia.INPS_Name)
    end
  end
end
"""


def scan_start(c, t, diff=False):
    # diff: only the counts changed, so the tools that stayed are kept from the last read; otherwise read everything
    # (a rename, an undo, a new comp)
    S.scan = {"step": "diff" if diff and S.scan_o else "tools", "from": 1, "o": [], "s": [], "sig": None,
              "tries": (S.scan or {}).get("tries", 0) + 1, "first": not S.scan_o}
    S.count_sig = "scan"     # set to None meanwhile (an edit, a rename) = out of date again, see scan_tick
    scan_ask(c, t)


def scan_ask(c, t):
    r = S.scan
    # the first read of a comp may take a bit longer per slice: there is nothing on screen yet
    head = "local from, budget = %d, %d\n" % (r["from"], 120 if r["first"] else SLICE_MS)
    if r["step"] == "diff":
        head += "local old = {%s}\n" % ",".join(json.dumps(ln.split("\t")[1], ensure_ascii=False) for ln in S.scan_o)
    body = {"diff": SCAN_DIFF_LUA, "tools": SCAN_TOOLS_LUA, "curves": SCAN_CURVES_LUA}[r["step"]]
    try:
        S.scan_wait = (lua_request(c, "scan", head + body), t)
    except Hold:
        S.count_sig = None       # not asked: read everything again
        raise


def scan_tick(c, t):
    """picks up a slice and asks for the next one; True when a new structure is complete"""
    lines = lua_collect("scan", S.scan_wait[0])
    r = S.scan
    if lines is None:
        if t - S.scan_wait[1] <= 3.0:
            return False
        S.scan_wait = None
        if r["tries"] < 3:
            scan_start(c, t)
            return False
        S.scan = None            # Lua never answers: one read from outside
        S.count_sig = None
        S.scan_o = []; S.scan_s = []
        scan_slow(c)
        return True
    S.scan_wait = None
    more, sig, broken = None, None, False
    for ln in lines:
        p = ln.split("\t")
        if p[0] == "N" and len(p) >= 5:
            sig = (int(p[1]), int(p[2]), p[3], p[4])
        elif p[0] == "L":
            more = int(p[1])
        elif p[0] == "F":        # too much changed for a quick look
            broken = True
        elif p[0] == "E" and len(p) >= 3:
            r["o"].extend(S.scan_o[int(p[1]) - 1:int(p[2])])
        elif p[0] == "O":
            r["o"].append(ln)
        else:
            r["s"].append(ln)
    if broken or sig is None or (r["sig"] is not None and sig != r["sig"]):
        # the comp changed between two slices: start again (after a few tries take what there is, the next count check
        # sees the difference)
        if broken or r["tries"] < 5:
            scan_start(c, t)
            return False
    r["sig"] = r["sig"] or sig
    if more is not None:
        r["from"] = more
        scan_ask(c, t)
        return False
    if r["step"] != "curves":
        # a plain tool was added and nothing else happened: the curves still drive the same controls
        kept = set(S.scan_o)
        added = [ln for ln in r["o"] if ln not in kept]
        plain = (r["step"] == "diff" and S.scan_sig is not None and sig[1] == S.scan_sig[1] and sig[3] == S.scan_sig[3]
                 and len(r["o"]) == len(kept) + len(added) and not any(ln.endswith("\t0") for ln in added))
        if not plain:
            r["step"], r["from"] = "curves", 1
            scan_ask(c, t)
            return False
        r["s"] = S.scan_s
    S.scan = None
    S.scan_sig = r["sig"]
    if S.count_sig == "scan":
        S.count_sig = r["sig"]
    new = r["o"] != S.scan_o or r["s"] != S.scan_s
    S.scan_o, S.scan_s = r["o"], r["s"]
    if new:      # a macro or group that is gone: another one can get its name
        names = set(ln.split("\t")[1] for ln in S.scan_o)
        S.reqimg = dict((k, v) for k, v in S.reqimg.items() if "#" not in k or k.split("#", 1)[1] in names)
    scan_from(c, S.scan_o + S.scan_s)
    return new


TL_LUA = r"""
-- req (required image inputs per tool type) and gens (generator per tool) are cached by the worker and
-- injected above this script: reading an input list is by far the most expensive call
-- names: only these tools (the rows on screen); otherwise all, from index `from` until the time budget is used up
local list = {}
if names then for _, n in ipairs(names) do list[#list + 1] = comp:FindTool(n) end
else list = sortedvals(comp:GetToolList(false)) out[#out + 1] = "N\t" .. #list end
for i = from, #list do
  if i > from and over(budget) then out[#out + 1] = "L\t" .. i break end
  local t = list[i]
  local a = t:GetAttrs()
  if a.TOOLB_Visible ~= false then
    local rid = a.TOOLS_RegID
    local key = reqkey(rid, a.TOOLS_Name)
    local gen = gens[a.TOOLS_Name]
    if gen == nil then gen = t.GlobalOut ~= nil out[#out + 1] = "G\t" .. esc(a.TOOLS_Name) .. "\t" .. (gen and "1" or "0") end
    local tile = "-"
    local tc = t.TileColor
    if type(tc) == "table" and tc.R then tile = n1(tc.R) .. "," .. n1(tc.G) .. "," .. n1(tc.B) end
    local conn, srcs = "-", {}
    if not gen then
      if not req[key] then
        req[key] = {}
        for _, i in ipairs(sortedvals(t:GetInputList())) do
          local ia = i:GetAttrs()
          if ia.INPS_DataType == "Image" and ia.INPB_Required then req[key][#req[key] + 1] = ia.INPS_ID end
        end
        out[#out + 1] = "R\t" .. key .. "\t" .. table.concat(req[key], ",")
      end
      conn = "1"
      for _, iid in ipairs(req[key]) do
        local inp = t[iid]
        local o = inp and inp:GetConnectedOutput()
        if o then srcs[#srcs + 1] = esc(o:GetTool():GetAttrs().TOOLS_Name) else conn = "0" end
      end
    end
    local gi, go = "", ""
    if gen then gi = n1(t:GetInput("GlobalIn")) go = n1(t:GetInput("GlobalOut")) end
    out[#out + 1] = table.concat({ esc(a.TOOLS_Name), esc(rid), gen and "1" or "0", tile, conn, table.concat(srcs, ","), gi, go,
      n1(a.TOOLNT_Region_Start), n1(a.TOOLNT_Region_End), n1(a.TOOLNT_EnabledRegion_Start), n1(a.TOOLNT_EnabledRegion_End) }, "\t")
  end
end
"""


WARM_LUA = r"""
-- prewarm for timeline mode, in slices of about 30 ms of Fusion time (it runs on Fusion's thread, so a longer pass
-- stutters the viewer): the first passes list the tool types whose input list is not cached yet (and which tools
-- are generators), going on from tool index `from`; later passes read those lists, going on from the input where
-- the last pass stopped (one Text+ alone has ~300 inputs, ~130 ms)
local over = function() return over(30) end
if from then
  local seen = {}
  local list = sortedvals(comp:GetToolList(false))
  for k = from, #list do
    if k > from and over() then out[#out + 1] = "L\t" .. k break end
    local t = list[k]
    local a = t:GetAttrs()
    if a.TOOLB_Visible ~= false then
      local n, rid = a.TOOLS_Name, a.TOOLS_RegID
      local gen = gens[n]
      if gen == nil then gen = t.GlobalOut ~= nil out[#out + 1] = "G\t" .. esc(n) .. "\t" .. (gen and "1" or "0") end
      local key = reqkey(rid, n)
      if not gen and not req[key] and not seen[key] then seen[key] = true out[#out + 1] = "U\t" .. key .. "\t" .. esc(n) end
    end
  end
else
  local nread, stop = 0, false
  for rid, n in pairs(todo) do
    if stop or (nread > 0 and over()) then break end
    local t = comp:FindTool(n)
    if t then
      local p = part[rid]
      local r = p and p[2] or {}
      local inputs = sortedvals(t:GetInputList())
      local done = true
      for j = p and p[1] or 1, #inputs do
        if nread > 0 and over() then
          out[#out + 1] = "P\t" .. esc(rid) .. "\t" .. j .. "\t" .. table.concat(r, ",") done = false stop = true break
        end
        nread = nread + 1
        local ia = inputs[j]:GetAttrs()
        if ia.INPS_DataType == "Image" and ia.INPB_Required then r[#r + 1] = ia.INPS_ID end
      end
      if done then out[#out + 1] = "R\t" .. esc(rid) .. "\t" .. table.concat(r, ",") end
    else
      out[#out + 1] = "X\t" .. esc(rid)
    end
  end
end
"""


def warm_script():
    def q(x):
        return '"' + str(x).replace('\\', '').replace('"', '') + '"'
    todo = ",".join("[%s]=%s" % (q(r), q(n)) for r, n in (S.warm if isinstance(S.warm, dict) else {}).items())
    req = ",".join("[%s]=true" % q(r) for r in S.reqimg)
    gens = ",".join("[%s]=%s" % (q(n), "true" if v else "false") for n, v in S.gen.items())
    part = ",".join("[%s]={%d,{%s}}" % (q(r), i, ",".join(q(x) for x in ids)) for r, (i, ids) in S.warm_part.items())
    frm = "nil" if S.warm_from is None else str(int(S.warm_from))
    return ("local todo = {%s}\nlocal req = {%s}\nlocal gens = {%s}\nlocal part = {%s}\nlocal from = %s\n"
            % (todo, req, gens, part, frm)) + WARM_LUA


# Undo / redo of a path point delete leave copies of the path's Displacement curve behind, connected to nothing
# (see PSWAP_LUA). Once per comp and session, while idle, delete every BezierSpline that drives nothing and is named
# like a path's Displacement curve ("...Displacement", "...Displacement1", "..._1"): a path's curve that drives
# nothing does nothing. A mark (SetData) can't tell them apart: Fusion's undo brings a curve back without data set in
# that step (measured). No undo entry. Measured: deleting them, even with undo history there, leaves undo / redo
# intact (an undo past a point delete brings its copy back).
SPARE_LUA = r"""
local dead = {}
for _, s in pairs(comp:GetToolList(false, "BezierSpline") or {}) do
  local used = false
  for _, o in pairs(s:GetOutputList() or {}) do
    for _ in pairs(o:GetConnectedInputs() or {}) do used = true end
  end
  if not used then
    if string.find(s:GetAttrs().TOOLS_Name or "", "Displacement[%d_]*$") then dead[#dead + 1] = s end
  end
end
if #dead > 0 then
  comp:StartUndo("Keyframes+ clean-up")
  for _, s in ipairs(dead) do s:Delete() end
  comp:EndUndo(false)
end
out[#out + 1] = "D\t" .. #dead
"""


def spare_tick(c, m, t):
    if S.spare_wait is not None:
        lines = lua_collect("spare", S.spare_wait[0])
        if lines is None and t - S.spare_wait[1] < 5.0:
            return
        S.spare_wait = None
        n = sum(int(ln.split("\t")[1]) for ln in (lines or []) if ln.startswith("D\t"))
        if n:
            log.info("removed %d left-over path curve(s) from %s", n, S.comp_name)
            S.count_sig = None
        return
    if S.comp_name in S.spare_done or m.get("busy") or S.playing:
        return
    S.spare_done.add(S.comp_name)
    try:
        S.spare_wait = (lua_request(c, "spare", SPARE_LUA), t)
    except Hold:
        S.spare_done.discard(S.comp_name)
        raise
    except Exception:
        pass


def warm_tick(c, m, t, res):
    if m.get("busy"):
        return   # a drag or a slider is running: leave Fusion's thread to the preview
    # read the expensive timeline facts (input lists per tool type) a slice at a time while Keyframes mode is idle,
    # then fetch the timeline bars once, so the first switch to Timeline mode shows them right away
    if S.warm_wait is not None:
        lines = lua_collect("warm", S.warm_wait[0])
        if lines is None and t - S.warm_wait[1] < 3.0:
            return
        S.warm_wait = None
        if lines is None:
            return
        todo = S.warm if isinstance(S.warm, dict) else {}
        listing, more = S.warm_from is not None, None
        for ln in lines:
            p = ln.split("\t")
            if p[0] == "U" and len(p) >= 3:
                todo[p[1]] = p[2]
            elif p[0] == "R" and len(p) >= 3:
                S.reqimg[p[1]] = [x for x in p[2].split(",") if x]
                todo.pop(p[1], None)
                S.warm_part.pop(p[1], None)
            elif p[0] == "P" and len(p) >= 4:   # input list read in part: go on from input p[2] next pass
                S.warm_part[p[1]] = (int(p[2]), [x for x in p[3].split(",") if x])
            elif p[0] == "L" and len(p) >= 2:   # tool listing cut at the time budget: go on from tool p[1]
                more = int(p[1])
            elif p[0] == "X" and len(p) >= 2:
                todo.pop(p[1], None)   # tool gone: the first timeline pass reads this type itself
                S.warm_part.pop(p[1], None)
            elif p[0] == "G" and len(p) >= 3:
                S.gen[p[1]] = p[2] == "1"
        if listing:
            S.warm_from = more
        S.warm = todo
        if not todo and S.warm_from is None:
            S.warm = True
            if not (m.get("timeline") or m.get("search")) and S.tl_wait is None and S.tl_run is None:
                tl_sweep(c, t, True)
        return
    if S.warm is True or S.force or m.get("timeline") or m.get("search") or res.get("playing") or S.tl_wait is not None or S.tl_run is not None:
        return
    if t - S.t_warm > 0.25:
        S.t_warm = t
        S.warm_wait = (lua_request(c, "warm", warm_script()), t)


def fnum(x):
    try:
        return float(x) if x not in ("", None) else None
    except Exception:
        return None


def tl_sweep(c, t, send):
    # all tools, a slice per tick
    S.t_tl = t
    S.tl_run = {"from": 1, "acc": [], "n": None, "send": send, "ms": 0.0}
    try:
        S.tl_wait = (lua_request(c, "tl", tl_script()), t, "sweep")
    except Hold:
        S.tl_now = True
        raise


def tl_tick(c, m, t, res):
    """timeline bars, always read inside Fusion and picked up by a later tick. The rows on screen are read once a second;
    the whole comp in slices, less often the longer it takes"""
    want = m.get("timeline") or m.get("search")
    if m.get("tlNow") or S.force:
        S.tl_now = True
        S.tl_wait = None; S.tl_run = None       # a sweep under way may hold bars from before the edit: read again
    if S.tl_wait is not None:
        lines = lua_collect("tl", S.tl_wait[0])
        if lines is None:
            if t - S.tl_wait[1] > 3.0:
                S.tl_wait = None; S.tl_run = None
            return
        kind = S.tl_wait[2]
        S.tl_wait = None
        got = parse_timeline(lines)
        n = next((int(ln.split("\t")[1]) for ln in lines if ln.startswith("N\t")), None)
        more = next((int(ln.split("\t")[1]) for ln in lines if ln.startswith("L\t")), None)
        run, send = S.tl_run, False
        if kind == "vis":
            by = dict((e["name"], e) for e in got)
            S.tl = [by.get(e["name"], e) for e in S.tl]
        elif run is not None:
            run["ms"] += S.cost.get("tl", 0.0)
            if run["n"] is not None and n != run["n"]:
                tl_sweep(c, t, run["send"])     # tools came or went between two slices
                return
            run["n"] = n
            run["acc"].extend(got)
            if more is not None:
                run["from"] = more
                S.tl_wait = (lua_request(c, "tl", tl_script()), t, "sweep")
                return
            S.tl, send, S.tl_run = run["acc"], run["send"], None
            S.cost["tl_all"] = run["ms"]
            S.t_tl = t
        sig = json.dumps(S.tl)
        if sig != S.tl_sig or send:
            S.tl_sig = sig
            res["tl"] = S.tl
    if not want or S.tl_wait is not None:
        return
    every = max(1.0 if m.get("timeline") else 2.0, min(15.0, S.cost.get("tl_all", 0.0) * 0.015))   # at most ~7 % of Fusion's time
    if res["idle"]:
        every = max(every, 10.0)
    if S.tl_now or t - S.t_tl > every:
        tl_sweep(c, t, S.tl_now)
        S.tl_now = False
    elif every > 1.0 and S.tl and t - S.t_tlvis > (2.0 if res["idle"] else 1.0):
        names = [n for n in (m.get("rows") or [])][:60]
        S.t_tlvis = t
        if names:
            S.tl_wait = (lua_request(c, "tl", tl_script(names)), t, "vis")


def tl_script(names=None):
    # the cached tool-type / generator facts, as Lua tables in front of the timeline script
    def q(x):
        return '"' + str(x).replace('\\', '').replace('"', '') + '"'
    req = ",".join("[%s]={%s}" % (q(r), ",".join(q(i) for i in ids)) for r, ids in S.reqimg.items())
    gens = ",".join("[%s]=%s" % (q(n), "true" if v else "false") for n, v in S.gen.items())
    if names is None:
        head = "local names, from, budget = nil, %d, %d\n" % (S.tl_run["from"], SLICE_MS if S.tl else 60)
    else:
        head = "local names, from, budget = {%s}, 1, %d\n" % (",".join(q(n) for n in names), SLICE_MS)
    return head + "local req = {%s}\nlocal gens = {%s}\n" % (req, gens) + TL_LUA


def parse_timeline(lines):
    out = []
    for ln in lines:
        p = ln.split("\t")
        if p[0] == "R" and len(p) >= 3:
            S.reqimg[p[1]] = [x for x in p[2].split(",") if x]
            continue
        if p[0] == "G" and len(p) >= 3:
            S.gen[p[1]] = p[2] == "1"
            continue
        if len(p) < 12:
            continue
        n, rid, gen = p[0], p[1], p[2] == "1"
        if rid not in S.cats:
            try:
                S.cats[rid] = (fu.GetRegAttrs(rid) or {}).get("REGS_Category")
            except Exception:
                S.cats[rid] = None
        tile = [float(x) for x in p[3].split(",")] if p[3] != "-" else None
        S.gen[n] = gen
        out.append({"name": n, "regid": rid, "cat": S.cats[rid], "tile": tile,
                    "conn": None if gen else p[4] == "1", "src": [x for x in p[5].split(",") if x] if not gen else [],
                    "gi": fnum(p[6]), "go": fnum(p[7]), "r0": fnum(p[8]), "r1": fnum(p[9]), "e0": fnum(p[10]), "e1": fnum(p[11]),
                    "gen": gen})
    return out


def cat_of(rid):
    if rid not in S.cats:
        try:
            S.cats[rid] = (fu.GetRegAttrs(rid) or {}).get("REGS_Category")
        except Exception:
            S.cats[rid] = None
    return S.cats[rid]


# Fusion has two Path modifiers with the same points and locked keys: PolyPath (AddModifier) and Path (comp:Path() in
# scripts). Taken for an ordinary curve, a key type written to a locked key unlocks it and Fusion moves the others.
PATH_IDS = ("PolyPath", "Path")


def add_mod_rows(rows, sname, label, via, iid, iname, mod_regid, paths):
    # a Path modifier keeps two kinds of keys on its Displacement curve: keys locked to the path's points (where the
    # position was keyed, LockedY) and free Displacement keys. They are shown as two rows of one curve: the locked
    # keys as "<curve>#xy" (their values come from the path and can't be edited), the free keys under the curve's name.
    if mod_regid in PATH_IDS and iid == "Displacement":
        paths[sname] = True
        rows.append({"s": sname + XY, "label": label, "via": via, "sub": "Position", "own": via, "oid": iid, "path": "xy"})
        rows.append({"s": sname, "label": label, "via": via, "sub": iname, "own": via, "oid": iid, "path": "d"})
    else:
        rows.append({"s": sname, "label": label, "via": via, "sub": iname, "own": via, "oid": iid})


def scan_from(c, lines):
    try:
        scan_apply(c, lines)
    except Hold:
        S.count_sig = None; S.scan_o = []; S.scan_s = []
        raise


def scan_apply(c, lines):
    order, regids, tools, splines, shown, paths = {}, {}, {}, [], [], {}
    sname = None
    for ln in lines:
        p = ln.split("\t")
        if p[0] == "O" and len(p) >= 3:
            order.setdefault(p[1], len(order)); regids[p[1]] = p[2]
            if len(p) < 4 or p[3] != "0":   # modifiers (Visible false) show under the tool they drive
                shown.append(p[1])
        elif p[0] == "S" and len(p) >= 2:
            sname = p[1]; splines.append(sname)
        elif p[0] == "D" and len(p) >= 5 and sname:
            tools.setdefault(p[1], {"name": p[1], "regid": p[2], "cat": cat_of(p[2]), "rows": []})
            tools[p[1]]["rows"].append({"s": sname, "label": p[4] or p[3], "via": None, "sub": None, "own": p[1], "oid": p[3]})
        elif p[0] == "V" and len(p) >= 8 and sname:
            tools.setdefault(p[1], {"name": p[1], "regid": p[2], "cat": cat_of(p[2]), "rows": []})
            add_mod_rows(tools[p[1]]["rows"], sname, p[4] or p[3], p[5], p[6], p[7] or p[6], p[8] if len(p) > 8 else None, paths)
    # spline objects for reading keys / writing: a fresh lookup by name (a cached object can be stale)
    S.splines = {}
    for n in splines:
        try:
            sp = c.FindTool(n)
        except Exception:
            sp = None
        if sp is not None:
            S.splines[n] = sp
            if n in paths:
                S.splines[n + XY] = sp
    S.paths = paths
    # every tool of the comp is listed, animated or not, like Fusion's own Keyframes view
    for n in shown:
        if n not in tools:
            tools[n] = {"name": n, "regid": regids[n], "cat": cat_of(regids[n]), "rows": []}
    S.tools = sorted(tools.values(), key=lambda t: order.get(t["name"], 1e9))
    S.struct_ver += 1
    for n in list(S.sent):
        if n not in S.splines:
            S.sent.pop(n, None); S.flags.pop(n, None)
    S.flags_pending |= set(n for n in S.splines if n not in S.flags)


GROUPS = ("GroupOperator", "MacroOperator")
# which tools sit in which group or macro, from group `from`; without `names` only how many
KIDS_LUA = r"""
for i = from, #groups do
  if i > from and over(budget) then out[#out + 1] = "L\t" .. i break end
  local g = comp:FindTool(groups[i])
  local ks = sortedvals(g and g:GetChildrenList())
  local r = {"K", esc(groups[i])}
  if names then for _, k in ipairs(ks) do r[#r + 1] = esc(k.Name) end else r[3] = tostring(#ks) end
  out[#out + 1] = table.concat(r, "\t")
end
"""


def group_names():
    return [x["name"] for x in S.tools if x["regid"] in GROUPS]


def par_apply():
    par = S.par or {}
    for x in S.tools:
        x["par"] = par.get(x["name"])


def kids_ask(c, t, run):
    head = "local groups, from, budget, names = {%s}, %d, %d, %s\n" % (
        ",".join(json.dumps(n, ensure_ascii=False) for n in run["groups"]), run["from"], SLICE_MS, "true" if run["full"] else "false")
    S.kids_run = run
    try:
        S.kids_wait = (lua_request(c, "kids", head + KIDS_LUA), t)
    except Hold:
        S.kids_due = True
        raise


def kids_tick(c, t, res):
    # read after every new structure. While the panel is in use the number of tools in each group is looked at now and
    # then: a tool can be dragged into or out of a group without a change in the number of tools of the comp
    if S.kids_wait is not None:
        lines = lua_collect("kids", S.kids_wait[0])
        if lines is None and t - S.kids_wait[1] < 3.0:
            return
        S.kids_wait = None
        run, more = S.kids_run, None
        for ln in lines or []:
            p = ln.split("\t")
            if p[0] == "K":
                run["got"][p[1]] = p[2:]
            elif p[0] == "L":
                more = int(p[1])
        if more is not None and not S.kids_due:
            run["from"] = more
            kids_ask(c, t, run)
            return
        if lines is not None and not run["full"]:
            S.kids_due = S.kids_due or any(str(sum(1 for v in (S.par or {}).values() if v == g)) != k[0] for g, k in run["got"].items())
        elif S.par is None or (lines is not None and more is None):
            par = dict((n, g) for g, ks in run["got"].items() for n in ks)
            if par != S.par:
                S.par = par
                par_apply()
                res["struct"] = S.tools
    if not S.tools or S.scan_wait is not None:
        return
    if S.kids_due or not (res["idle"] or S.playing) and t - S.t_kids > 5.0:
        S.t_kids = t
        full, S.kids_due = S.kids_due or S.par is None, False
        names = group_names()
        if names:
            kids_ask(c, t, {"groups": names, "from": 1, "full": full, "got": {}})
        elif S.par is None:
            S.par = {}


def scan_slow(c):
    all_tools = c.GetToolList(False) or {}
    order = {}
    objs = {}
    for i, k in enumerate(sorted(all_tools)):
        t = all_tools[k]
        n = attr(t, "TOOLS_Name")
        if n:
            order[n] = i
            objs[n] = t
    try:
        splines = c.GetToolList(False, "BezierSpline") or {}
    except Exception:
        splines = {}
    if not splines:
        splines = dict((i, objs[n]) for i, n in enumerate(objs) if attr(objs[n], "TOOLS_RegID") == "BezierSpline")
    tools = {}
    paths = {}
    S.splines = {}
    for k in sorted(splines):
        sp = splines[k]
        sname = attr(sp, "TOOLS_Name")
        if not sname:
            continue
        S.splines[sname] = sp
        for inp in connected_inputs(sp):
            try:
                owner = inp.GetTool()
                oname = attr(owner, "TOOLS_Name")
                ia = inp.GetAttrs() or {}
            except Exception:
                continue
            visible = attr(owner, "TOOLB_Visible")
            if visible is False:
                # owner is a modifier (e.g. Path): show under the tool it drives
                for tinp in connected_inputs(owner):
                    try:
                        real = tinp.GetTool()
                        rname = attr(real, "TOOLS_Name")
                        ta = tinp.GetAttrs() or {}
                    except Exception:
                        continue
                    tools.setdefault(rname, {"name": rname, "regid": attr(real, "TOOLS_RegID"), "rows": []})
                    add_mod_rows(tools[rname]["rows"], sname, ta.get("INPS_Name") or ta.get("INPS_ID"), oname, ia.get("INPS_ID"),
                                 ia.get("INPS_Name") or ia.get("INPS_ID"), attr(owner, "TOOLS_RegID"), paths)
                    if sname in paths:
                        S.splines[sname + XY] = sp
            else:
                tools.setdefault(oname, {"name": oname, "regid": attr(owner, "TOOLS_RegID"), "rows": []})
                tools[oname]["rows"].append({"s": sname, "label": ia.get("INPS_Name") or ia.get("INPS_ID"),
                                             "via": None, "sub": None, "own": oname, "oid": ia.get("INPS_ID")})
    S.paths = paths
    # every tool of the comp is listed, animated or not, like Fusion's own Keyframes view
    for n in objs:
        if n not in tools and attr(objs[n], "TOOLB_Visible") is not False:
            tools[n] = {"name": n, "regid": attr(objs[n], "TOOLS_RegID"), "rows": []}
    S.tools = sorted(tools.values(), key=lambda t: order.get(t["name"], 1e9))
    S.struct_ver += 1
    for n in list(S.sent):
        if n not in S.splines:
            S.sent.pop(n, None); S.flags.pop(n, None)
    S.flags_pending |= set(n for n in S.splines if n not in S.flags)


# Fusion's Python bridge never frees a table it hands to Python: measured in Resolve 21.1.1, one GetKeyFrames() of a
# 151-key curve keeps ~200 KB, GetToolList(False) ~7 KB, comp GetAttrs() / GetMarkers() ~3 KB, for good. Read on every
# tick that grew the worker by ~0.5 MB a second (290 MB after a while). So everything the tick reads over and over
# comes from Lua passes inside Fusion as text (Lua frees its tables), and Python only calls Fusion directly for
# edits and one-off reads.

KEYS_LUA = r"""
local paths = {%s}
for i, n in ipairs({%s}) do
  if i > 1 and over(20) then break end   -- the rest is asked for again (long curves take a few ms each)
  local s = comp:FindTool(n)
  if s then
    local k = s:GetKeyFrames() or {}
    local ts = {}
    for t in pairs(k) do if type(t) == "number" then ts[#ts + 1] = t end end
    table.sort(ts)
    -- a path curve: its keys locked to the path's points go to the "#xy" row, the free ones to the curve's own row
    local lk = paths[n] and lockedtimes(s, n)
    local row, xrow = {"K", n}, {"K", n .. "#xy"}
    for _, t in ipairs(ts) do
      local e = k[t]
      local r = (lk and islocked(lk, t)) and xrow or row
      if type(e) == "table" then
        local lh, rh = e.LH or {}, e.RH or {}
        r[#r + 1] = g(t) .. "," .. g(e[1]) .. "," .. g(lh[1]) .. "," .. g(lh[2]) .. "," .. g(rh[1]) .. "," .. g(rh[2])
      else
        r[#r + 1] = g(t) .. "," .. g(e)
      end
    end
    out[#out + 1] = table.concat(row, "\t")
    if lk then out[#out + 1] = table.concat(xrow, "\t") end
  else
    out[#out + 1] = "X\t" .. n
  end
end
"""

# the times of a path curve's keys that are locked to the path's points (Flags.LockedY, only in SaveSettings)
LOCK_LUA = r"""
local function keyflags(s, n)
  local ok, st = pcall(function() return s:SaveSettings() end)
  local kf = ok and st and st.Tools and st.Tools[n] and st.Tools[n].KeyFrames or {}
  local r = {}
  for t, e in pairs(kf) do
    if type(t) == "number" and type(e) == "table" and type(e.Flags) == "table" then r[#r + 1] = {t, e.Flags} end
  end
  return r
end
local function lockedtimes(s, n)
  local r = {}
  for _, x in ipairs(keyflags(s, n)) do if x[2].LockedY then r[#r + 1] = x[1] end end
  return r
end
local function islocked(lk, t)
  for _, x in ipairs(lk) do if math.abs(x - t) < 1e-6 then return true end end
  return false
end
"""

META_LUA = r"""
-- the last names catch one tool replaced by another between two looks (same count): new tools go to the end of the list
local tl, sl = sortedvals(comp:GetToolList(false)), sortedvals(comp:GetToolList(false, "BezierSpline"))
out[#out + 1] = "C\t" .. #tl .. "\t" .. #sl .. "\t" .. esc(tl[1] and tl[#tl].Name) .. "\t" .. esc(sl[1] and sl[#sl].Name)
local a = comp:GetAttrs() or {}
out[#out + 1] = "R\t" .. g(a.COMPN_GlobalStart) .. "\t" .. g(a.COMPN_GlobalEnd) .. "\t" .. g(a.COMPN_RenderStart) .. "\t" .. g(a.COMPN_RenderEnd)
for k, v in pairs(comp:GetMarkers() or {}) do
  if type(v) == "table" then
    out[#out + 1] = "M\t" .. g(v.time or k) .. "\t" .. g(v.duration or 1) .. "\t" .. esc(v.name) .. "\t" .. esc(v.color)
  end
end
"""

LUA_G = 'local function g(v) if type(v) ~= "number" then return "" end return string.format("%.17g", v) end\n'


def num(x):
    return float(x) if x != "" else None


def parse_keys_line(p):
    ks = []
    for e in p[2:]:
        f = e.split(",")
        if len(f) == 6:
            ks.append([num(f[0]), num(f[1]), num(f[2]), num(f[3]), num(f[4]), num(f[5])])
        elif len(f) == 2:
            ks.append([num(f[0]), num(f[1]), None, None, None, None])
    return ks


def refresh_keys(names, res=None, force=False):
    # asks for the curves: the next keys pass reads them inside Fusion, a later tick sends what changed
    for n in names:
        if n in S.splines:
            S.keys_want[n] = True
            if force:
                S.keys_force.add(n)


def keys_tick(c, t, res):
    if S.keys_wait is not None:
        tok, names, t0, kg = S.keys_wait
        lines = lua_collect("keys", tok)
        if lines is not None and kg != S.kgen:
            lines = None; t0 = -1e9          # an edit ran meanwhile: these may be the old keys, read again
        if lines is not None or t - t0 > 2.0:
            S.keys_wait = None
            if lines is None:
                for n in names:
                    S.keys_want.setdefault(n, True)
            else:
                changed = {}
                read = set(ln.split("\t", 2)[1] for ln in lines if "\t" in ln)
                for n in names:
                    if real_of(n) not in read:
                        S.keys_want.setdefault(n, True)
                for ln in lines:
                    p = ln.split("\t")
                    if p[0] == "X" and len(p) >= 2 and p[1] in S.splines:
                        S.count_sig = None     # gone (e.g. Fusion's undo of a path edit brings the old name back): rescan
                    if p[0] != "K" or len(p) < 2 or p[1] not in S.splines:
                        continue
                    n = p[1]
                    ks = parse_keys_line(p)
                    sig = json.dumps(ks)
                    if n in S.keys_force or S.sent.get(n) != sig:
                        S.sent[n] = sig
                        changed[n] = ks
                        S.flags_pending.add(n)
                    S.keys_force.discard(n)
                if changed:
                    res.setdefault("keys", {}).update(changed)
    if S.keys_wait is None and S.keys_want:
        S.keys_want = {n: True for n in S.keys_want if n in S.splines}
        names = list(S.keys_want)[:40]
        for n in names:
            S.keys_want.pop(n)
        if names:
            real = list(dict.fromkeys(real_of(n) for n in names))
            body = LUA_G + LOCK_LUA + KEYS_LUA % (",".join("[%s]=true" % json.dumps(n) for n in real if n in S.paths),
                                                   ",".join(json.dumps(n) for n in real))
            try:
                S.keys_wait = (lua_request(c, "keys", body), names, t, S.kgen)
            except (Exception, Hold):
                for n in names:
                    S.keys_want.setdefault(n, True)


# ---------------- flags (Linear / StepIn ...) via Lua, written to a file ----------------
def request_flags(c):
    if S.flags_wait is not None or not S.flags_pending:
        return
    names = sorted(S.flags_pending)[:40]
    S.flags_pending -= set(names)
    S.flags_token += 1
    tok = S.flags_token
    real = list(dict.fromkeys(real_of(n) for n in names))
    lua_names = ",".join('"%s"' % n.replace('"', '') for n in real)
    lua_paths = ",".join('["%s"]=true' % n.replace('"', '') for n in real if n in S.paths)
    # a path curve's flags go to its two rows: keys locked to the path's points (LockedY, which is not sent) to "#xy"
    lua = (
        'local out = {} '
        'local paths = {%s} '
        'for _, n in ipairs({%s}) do '
        '  local s = comp:FindTool(n) '
        '  if s then '
        '    local ok, st = pcall(function() return s:SaveSettings() end) '
        '    local kf = ok and st and st.Tools and st.Tools[n] and st.Tools[n].KeyFrames '
        '    if kf then for t, k in pairs(kf) do '
        '      if type(k) == "table" and type(k.Flags) == "table" then '
        '        local fl = {} for fk, fv in pairs(k.Flags) do if fv and string.sub(fk, 1, 2) ~= "__" and fk ~= "LockedY" then fl[#fl + 1] = fk end end '
        '        local rn = (paths[n] and k.Flags.LockedY) and (n .. "#xy") or n '
        '        if #fl > 0 then out[#out + 1] = rn .. "\\t" .. string.format("%%.17g", t) .. "\\t" .. table.concat(fl, ",") end '
        '      end end end '
        '    out[#out + 1] = n .. "\\t#" '
        '    if paths[n] then out[#out + 1] = n .. "#xy\\t#" end '
        '  end '
        'end '
        'out[#out + 1] = "#token\\t%d" '
        'local f = io.open("%s.tmp", "w") if f then f:write(table.concat(out, "\\n")) f:close() os.remove("%s") os.rename("%s.tmp", "%s") end'
    ) % (lua_paths, lua_names, tok, FLAGS_FILE, FLAGS_FILE, FLAGS_FILE, FLAGS_FILE)
    try:
        lua_send(c, lua, FLAGS_FILE, tok)
        S.flags_wait = (tok, names, now())
    except (Exception, Hold):
        S.flags_pending |= set(names)


def collect_flags(res):
    if S.flags_wait is None:
        return
    tok, names, t0 = S.flags_wait
    try:
        with open(FLAGS_FILE, "r", encoding="utf-8", errors="replace") as f:
            lines = f.read().split("\n")
    except Exception:
        lines = []
    if not lines or lines[-1] != "#token\t%d" % tok:
        if now() - t0 > 2.0:
            S.flags_wait = None   # give up, retry later
            S.flags_pending |= set(names)
        return
    is_dead(lines)
    S.flags_wait = None
    got = {}
    for ln in lines[:-1]:
        p = ln.split("\t")
        if len(p) == 2 and p[1] == "#":
            got.setdefault(p[0], {})
        elif len(p) == 3:
            try:
                got.setdefault(p[0], {})[str(float(p[1]))] = p[2].split(",")
            except Exception:
                pass
    for n, fl in got.items():
        S.flags[n] = fl
    if got:
        res.setdefault("flags", {}).update(got)


# ---------------- all controls of tools (search, non-animated rows, expressions, modifiers) ----------------
INPUTS_FILE = os.path.join(TMP, "vizion1y_kf_inputs_%d.txt" % os.getpid()).replace("\\", "/")
_inp_token = [0]

INPUTS_LUA = r"""
local want = { %s }
local all = %s
local ti, ki = %d, %d   -- go on from this tool / this input
local t0 = os.clock()
local list = {}
if all then
  local tl = comp:GetToolList(false)
  local ks = {} for k in pairs(tl) do ks[#ks + 1] = k end table.sort(ks)
  for _, k in ipairs(ks) do list[#list + 1] = tl[k] end
else
  for _, n in ipairs(want) do local t = comp:FindTool(n) if t then list[#list + 1] = t end end
end
local skip = { NestControl = true, SeparatorControl = true, SpacerControl = true, LabelControl = true, ButtonControl = true }
local function esc(v) return (tostring(v or ""):gsub("[\t\r\n]", " ")) end
local out = {}
local more
for n = ti, #list do
  local t = list[n]
  local ta = t:GetAttrs()
  if ta.TOOLB_Visible ~= false then
    local first = n == ti and ki or 1
    if first == 1 then out[#out + 1] = "T\t" .. esc(ta.TOOLS_Name) .. "\t" .. esc(ta.TOOLS_RegID) end
    local il = t:GetInputList() or {}
    local ks = {} for k in pairs(il) do ks[#ks + 1] = k end table.sort(ks)
    for j = first, #ks do
      if j > first and os.clock() - t0 > 0.03 then more = n .. "\t" .. j break end
      local inp = il[ks[j]]
      local a = inp:GetAttrs()
      local typ = a.INPS_DataType
      if (typ == "Number" or typ == "Point") and not a.INPB_Passive and (a.INPS_Name or "") ~= "" and not skip[a.INPID_InputControl or ""] then
        local cr, cn = "", ""
        local o = inp:GetConnectedOutput()
        if o then local ca = o:GetTool():GetAttrs() cr = ca.TOOLS_RegID or "" cn = ca.TOOLS_Name or "" end
        local ex = ""
        local okx, e = pcall(function() return inp:GetExpression() end)
        if okx and e then ex = e end
        out[#out + 1] = "I\t" .. esc(a.INPS_ID) .. "\t" .. esc(a.INPS_Name) .. "\t" .. typ .. "\t" .. esc(cr) .. "\t" .. esc(cn) .. "\t" .. esc(ex)
      end
    end
  end
  if more then break end
end
if more then out[#out + 1] = "L\t" .. more end
out[#out + 1] = "#token\t%d"
local f = io.open("%s.tmp", "w")
if f then f:write(table.concat(out, "\n")) f:close() os.remove("%s") os.rename("%s.tmp", "%s") end
"""


def read_inputs(c, names, all_tools):
    # in slices of about 30 ms: one Text+ has ~300 inputs, read in one go that held Fusion's thread for ~130 ms
    lines, at = [], (1, 1)
    while at is not None:
        ls = read_inputs_slice(c, names, all_tools, at)
        at = None
        if ls and ls[-1].startswith("L\t"):
            p = ls.pop().split("\t")
            at = (int(p[1]), int(p[2]))
        lines += ls
    tools = []
    for ln in lines:
        p = ln.split("\t")
        if p[0] == "T" and len(p) >= 3:
            tools.append({"name": p[1], "regid": p[2], "inputs": []})
        elif p[0] == "I" and len(p) >= 7 and tools:
            tools[-1]["inputs"].append({"id": p[1], "name": p[2], "type": p[3], "cr": p[4], "cn": p[5], "expr": p[6]})
    return tools


def read_inputs_slice(c, names, all_tools, at):
    _inp_token[0] += 1
    tok = _inp_token[0]
    lua = INPUTS_LUA % (",".join('"%s"' % n.replace('"', '') for n in (names or [])), "true" if all_tools else "false",
                        at[0], at[1], tok, INPUTS_FILE, INPUTS_FILE, INPUTS_FILE, INPUTS_FILE)
    try:
        os.remove(INPUTS_FILE)   # never read an answer left over from an earlier run
    except Exception:
        pass
    lua_send(c, lua, INPUTS_FILE, tok)
    t0 = now()
    while now() - t0 < 3.0:
        try:
            with open(INPUTS_FILE, "r", encoding="utf-8", errors="replace") as f:
                ls = f.read().split("\n")
            if ls and ls[-1] == "#token\t%d" % tok:
                is_dead(ls)
                return ls[:-1]
        except Hold:
            raise RuntimeError("the comp was closed")
        except Exception:
            pass
        time.sleep(0.003)
    raise RuntimeError("reading controls timed out")


_typeinp = {}


def type_inputs(c, regids):
    # control names are the same for every tool of a type: read one sample tool per type, cache it
    out = {}
    for rid in regids:
        if rid in _typeinp:
            out[rid] = _typeinp[rid]
            continue
        sample = None
        try:
            tl = c.GetToolList(False, rid) or {}
            for k in sorted(tl):
                sample = attr(tl[k], "TOOLS_Name")
                if sample:
                    break
        except Exception:
            sample = None
        if not sample:
            out[rid] = []
            continue
        d = read_inputs(c, [sample], False)
        names = [{"id": i["id"], "name": i["name"], "type": i["type"]} for i in (d[0]["inputs"] if d else [])]
        _typeinp[rid] = names
        out[rid] = names
    return out


def animate(c, tool_name, oid, t):
    tool = c.FindTool(tool_name)
    if tool is None:
        raise RuntimeError("tool not found")
    inp = getattr(tool, oid, None)
    dt = attr(inp, "INPS_DataType") if inp is not None else None
    if dt != "Number":
        # a BezierSpline animates one number; Points need a path, which this panel does not create
        raise RuntimeError("only number controls can be animated here (%s is %s)" % (oid, dt or "unknown"))
    v = tool.GetInput(oid, float(t))
    # AddModifier keys the current frame with the value there: put the playhead on t for it
    t_saved = c.CurrentTime
    moved = abs(t_saved - float(t)) > 1e-9
    c.StartUndo("Keyframes+ animate")
    try:
        if moved:
            c.CurrentTime = float(t)
        try:
            tool.AddModifier(oid, "BezierSpline")
        finally:
            if moved:
                c.CurrentTime = t_saved
        o = getattr(tool, oid).GetConnectedOutput()
        sp = o.GetTool() if o else None
        if sp is None:
            raise RuntimeError("could not animate " + oid)
    finally:
        c.EndUndo(True)
    S.count_sig = None
    return {"s": attr(sp, "TOOLS_Name"), "v": v}


def unanimate(c, tool_name, oid, t):
    tool = c.FindTool(tool_name)
    if tool is None:
        raise RuntimeError("tool not found")
    v = tool.GetInput(oid, float(t))
    c.StartUndo("Keyframes+ unanimate")
    try:
        o = getattr(tool, oid).GetConnectedOutput()
        sp = o.GetTool() if o else None
        tool.ConnectInput(oid, None)
        if sp is not None and attr(sp, "TOOLS_RegID") == "BezierSpline":
            sp.Delete()
        if v is not None:
            tool.SetInput(oid, v)
    finally:
        c.EndUndo(True)
    S.count_sig = None
    return {"v": v}


def set_expr(c, tool_name, oid, expr):
    tool = c.FindTool(tool_name)
    if tool is None:
        raise RuntimeError("tool not found")
    inp = getattr(tool, oid)
    before = inp.GetExpression() or ""
    c.StartUndo("Expression")
    try:
        inp.SetExpression(expr or "")
    finally:
        c.EndUndo(True)
    return {"before": before, "after": inp.GetExpression() or ""}


# ---------------- docking ----------------
_win = {"hwnd": None, "pid": None}


_exe_ok = {}


def _is_resolve_window(hh):
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    k = ctypes.windll.kernel32
    pid = wintypes.DWORD()
    u.GetWindowThreadProcessId(hh, ctypes.byref(pid))
    if pid.value in _exe_ok:
        return _exe_ok[pid.value]
    ok = False
    h = k.OpenProcess(0x1000, False, pid.value)
    if h:
        buf = ctypes.create_unicode_buffer(1024)
        n = wintypes.DWORD(1024)
        if k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)):
            ok = os.path.basename(buf.value).lower() == "resolve.exe"
        k.CloseHandle(h)
    _exe_ok[pid.value] = ok
    return ok


def resolve_window():
    # Resolve's main window. At startup the splash / project manager also carry the "DaVinci Resolve" title and
    # get hidden later (an owned panel would then stay hidden too), so only a visible window counts, the largest one.
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    h = _win["hwnd"]
    if h and u.IsWindow(h) and u.IsWindowVisible(h) and (time.time() - _win.get("t", 0) < 2.0):
        return h
    try:
        u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        pass
    found = []
    def cb(hh, _):
        if u.IsWindowVisible(hh):
            n = u.GetWindowTextLengthW(hh)
            b = ctypes.create_unicode_buffer(n + 1)
            u.GetWindowTextW(hh, b, n + 1)
            # the title alone also matches e.g. a browser tab about Resolve: the window must belong to Resolve.exe
            if b.value.startswith("DaVinci Resolve") and _is_resolve_window(hh):
                rc = wintypes.RECT()
                u.GetWindowRect(hh, ctypes.byref(rc))
                found.append(((rc.right - rc.left) * (rc.bottom - rc.top), hh))
        return True
    u.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)(cb), 0)
    _win["t"] = time.time()
    if found:
        hh = max(found)[1]
        _win["hwnd"] = hh
        pid = wintypes.DWORD()
        u.GetWindowThreadProcessId(hh, ctypes.byref(pid))
        _win["pid"] = pid.value
        return hh
    _win["hwnd"] = None
    return None


# the Keyframes view object, looked up again only when the comp changes, the view was hidden, or every 5 s: the
# table GetViewList() hands to Python is never freed (~1.7 KB a call; the dock check runs 10 times a second)
_kview = {"v": None, "comp": None, "t": 0.0}


_VIEWN = ("VIEWN_Left", "VIEWN_Top", "VIEWN_Right", "VIEWN_Bottom")


def view_attrs(v, whole):
    # a view's full GetAttrs() table is never freed either (~0.5 KB a call, and the dock checks run 10-20 times a
    # second): read the four numbers one by one (no table, ~1.5 ms). While the mouse button is down (a splitter or
    # the window being dragged) the one-call table is used, so the four edges always come from the same moment.
    if whole:
        return v.GetAttrs()
    a = {}
    for k in _VIEWN:
        a[k] = v.GetAttrs(k)
        if not isinstance(a[k], (int, float)):
            return None
    return a


def mouse_down():
    import ctypes
    return bool(ctypes.windll.user32.GetAsyncKeyState(1) & 0x8000)


def keyframes_view(c):
    v = (c.CurrentFrame.GetViewList() or {}).get("Keyframes")
    _kview.update(v=v, comp=S.comp_name, t=time.perf_counter())
    return v


def dock_window(mypids):
    # the part of dock_info that asks only Windows
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    h = resolve_window()
    if not h:
        return None
    PANEL_PIDS.update(mypids or [])
    fg = u.GetForegroundWindow()
    pid = wintypes.DWORD()
    u.GetWindowThreadProcessId(fg, ctypes.byref(pid))
    return {"fg": pid.value == _win["pid"] or pid.value in (mypids or []), "minimized": bool(u.IsIconic(h)), "rh": int(h), "rpid": _win.get("pid")}


_dock_last = {}


def dock_held(mypids):
    # Fusion is left alone for a moment (see gate): the panel stays where it was
    w = dock_window(mypids)
    return dict(_dock_last or {"visible": False}, **w) if w else {"visible": False}


def dock_info(c, mypids, rect=True):
    global _dock_last
    r = dock_look(c, mypids, rect)
    _dock_last = r
    return r


def dock_look(c, mypids, rect=True):
    import ctypes
    u = ctypes.windll.user32
    r = {"visible": False}
    w = dock_window(mypids)
    if not w:
        return r
    h = w["rh"]
    try:
        r["visible"] = bool(c.IsViewShowing("Keyframes"))
    except Exception:
        r["visible"] = False
    r.update(w)
    try:
        r["page"] = resolve.GetCurrentPage()
    except Exception:
        r["page"] = None
    if not r["visible"]:
        _kview["v"] = None   # shown again it may be another view object
        return r
    if not rect:             # the panel sits inside the view: Resolve places it
        return r
    a = None
    v = _kview["v"]
    if v is not None and _kview["comp"] == S.comp_name and time.perf_counter() - _kview["t"] < 5.0:
        try:
            a = view_attrs(v, mouse_down())
        except Exception:
            a = None
    if not a or "VIEWN_Left" not in a:
        v = keyframes_view(c)
        if v is None:
            r["visible"] = False
            return r
        a = view_attrs(v, mouse_down())
        if not a:
            r["visible"] = False
            return r
    dpi = 96
    try:
        dpi = u.GetDpiForWindow(h)
    except Exception:
        pass
    s = dpi / 96.0
    # Fusion's view rectangles are screen coordinates (maximized the window sits at 0,0, so it did not show)
    r["rect"] = {"x": a["VIEWN_Left"] / s, "y": a["VIEWN_Top"] / s,
                 "w": (a["VIEWN_Right"] - a["VIEWN_Left"] + 1) / s, "h": (a["VIEWN_Bottom"] - a["VIEWN_Top"] + 1) / s}
    return r


# ---- dock watcher: follows the Keyframes view while Resolve's layout changes (splitter drags, window moves).
# Runs on its own thread with its own scripting connection, so it never waits behind a Fusion read of the main loop.
# ~1 ms per check: every 8 ms while something moves, every 50 ms for two seconds after a click or key in Resolve or
# the panel (the layout only changes through one of those), otherwise twice a second. The mouse and keyboard are asked
# of Windows only, every ~30 ms, which costs next to nothing.
# While the view is closed it waits for it to open ("wait") and reports that at once, so the panel covers Fusion's own
# view before or just as it is drawn. A view opens by a click or a key: only right after one of those in Resolve it is
# asked for every ~10 ms, for five seconds every 100 ms, otherwise twice a second.
DW = {"on": False, "wait": False, "th": None}
PANEL_PIDS = set()   # the panel's own processes (from the dock request)


class LastInput(object):
    """tells a click or key press in Resolve from plain mouse movement, without asking Resolve anything"""

    def __init__(self):
        import ctypes
        from ctypes import wintypes

        class LII(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]
        self.ct, self.wt, self.u = ctypes, wintypes, ctypes.windll.user32
        self.lii = LII(ctypes.sizeof(LII), 0)
        self.pt = wintypes.POINT()
        self.last = None

    def front(self):
        pid = self.wt.DWORD()
        self.u.GetWindowThreadProcessId(self.u.GetForegroundWindow(), self.ct.byref(pid))
        return pid.value == _win.get("pid") or pid.value in PANEL_PIDS

    def pressed(self):
        # the mouse moved, which alone says nothing: is a key or button down too, or was one since the last look?
        hit = False
        for vk in range(1, 255):
            if self.u.GetAsyncKeyState(vk) & 0x8001:
                hit = True
        return hit

    def acted(self, front):
        """front: Resolve or the panel is the active window; input anywhere else does not count"""
        self.u.GetLastInputInfo(self.ct.byref(self.lii))
        self.u.GetCursorPos(self.ct.byref(self.pt))
        cur = (self.lii.dwTime, (self.pt.x, self.pt.y), bool(self.u.GetAsyncKeyState(1) & 0x8000))
        was, self.last = self.last, cur
        if was is None or cur == was or not front:
            return False
        return cur[2] != was[2] or (cur[0] != was[0] and (cur[1] == was[1] or self.pressed()))


def watch_held(down):
    # the watcher's questions wait too: returns None when it may ask, otherwise since when it had to wait. While the
    # mouse button is down nothing is being closed, and a layout that is being dragged can keep Resolve busy: only a
    # running hold counts then
    held = False
    if down:
        held = now() < GATE["until"]
    else:
        try:
            gate(_win.get("hwnd"))
        except Hold:
            held = True
    DW["held"] = (DW.get("held") or now()) if held else None
    return DW["held"]


def dock_watch(gen):
    import ctypes
    u = ctypes.windll.user32
    wm = ctypes.windll.winmm
    r2 = c2 = v = None
    v_comp = None
    t_view = 0.0
    t_ref = 0.0
    last = None
    last_down = False
    t_change = 0.0
    fine = False
    s = 1.0
    inp = LastInput()
    t_act = t_ask = t_open = 0.0
    shown = False
    try:
        while DW["on"] and DW.get("gen") == gen:   # switched off and on quickly: the older thread stops
            t = time.perf_counter()
            if DW["wait"]:
                front = inp.front()
                if inp.acted(front):
                    t_act = t
                burst = t - t_act < 0.5
                if burst != fine:
                    fine = burst
                    (wm.timeBeginPeriod if fine else wm.timeEndPeriod)(1)
                if not shown and not burst and t - t_ask < (0.1 if t - t_act < 5.0 else 0.5):
                    time.sleep(0.01)   # nothing is asked of Resolve here
                    continue
                t_ask = t
                if watch_held(False):
                    time.sleep(0.02)
                    continue
                was = shown
                try:
                    if r2 is None:
                        r2 = live(dvr.scriptapp("Resolve"))
                    c2 = r2.Fusion().CurrentComp if r2 else None
                    shown = bool(c2 is not None and c2.IsViewShowing("Keyframes") and r2.GetCurrentPage() == "fusion"
                                 and not u.IsIconic(_win.get("hwnd") or 0))
                except Hold:
                    shown = was
                    time.sleep(0.01)
                    continue
                except Exception:
                    r2 = c2 = v = None
                    shown = False
                    time.sleep(0.5)
                if not shown:
                    time.sleep(0.01)
                    continue
                if not was:
                    v = None      # shown again it may be another view object
                    last = None
            else:
                shown = False
                if inp.acted(inp.front()):
                    t_act = t
                if t - t_act > 2.0 and t - t_change > 2.0 and t - t_ask < 0.5 and not mouse_down():
                    time.sleep(0.025)   # nothing is asked of Resolve here
                    continue
                t_ask = t
                since = watch_held(mouse_down())
                if since:
                    if now() - since > 0.3:
                        v = None          # another comp may come: look its view up again
                    time.sleep(0.02)
                    continue
            try:
                if r2 is None:
                    r2 = live(dvr.scriptapp("Resolve"))
                if v is None or t - t_ref > 0.5:
                    # the comp / view objects and the scaling can change: check twice a second. The view list is
                    # read again only for another comp or every 5 s (its table is never freed, see _kview)
                    t_ref = t
                    c2 = r2.Fusion().CurrentComp if r2 else None
                    ck = attr(c2, "COMPS_FileName") or attr(c2, "COMPS_Name") if c2 else None
                    if v is None or ck != v_comp or t - t_view > 5.0:
                        v = (c2.CurrentFrame.GetViewList() or {}).get("Keyframes") if c2 else None
                        v_comp = ck
                        t_view = t
                    h = _win.get("hwnd") or 0
                    try:
                        s = (u.GetDpiForWindow(h) if h else 96) / 96.0
                    except Exception:
                        s = 1.0
                if v is not None:
                    down = bool(u.GetAsyncKeyState(1) & 0x8000)
                    a = view_attrs(v, down)
                if v is not None and a:   # no numbers (view closed): skip the sample, the 5 s lookup finds it again
                    rect = (a["VIEWN_Left"] / s, a["VIEWN_Top"] / s,
                            (a["VIEWN_Right"] - a["VIEWN_Left"] + 1) / s, (a["VIEWN_Bottom"] - a["VIEWN_Top"] + 1) / s)
                    # mouse button state: while a splitter / the window is dragged the panel follows the mouse itself
                    # and uses these samples (sent on every poll while held) to correct it and to see the edge stop
                    if DW["wait"] and t - t_open > 0.25:   # repeated until the panel says it follows the view
                        t_open = t
                        out({"id": None, "ev": "open", "rect": {"x": rect[0], "y": rect[1], "w": rect[2], "h": rect[3]}})
                    if rect != last or down != last_down or (down and t - t_change < 1.0):
                        if rect != last:
                            t_change = t
                        last = rect
                        last_down = down
                        out({"id": None, "ev": "rect", "down": down,
                             "rect": {"x": rect[0], "y": rect[1], "w": rect[2], "h": rect[3]}})
            except Hold:
                pass
            except Exception:
                r2 = c2 = v = None
                time.sleep(0.5)
            moving = t - t_change < 1.0
            if moving != fine:
                # Windows sleeps in ~16 ms steps unless asked for 1 ms timing; ask only while following a drag
                fine = moving
                (wm.timeBeginPeriod if fine else wm.timeEndPeriod)(1)
            time.sleep(0.008 if moving else 0.05)
    finally:
        if fine:
            wm.timeEndPeriod(1)


def set_dock_watch(on, wait=False):
    DW["wait"] = wait
    if on and not DW["on"]:
        DW["on"] = True
        DW["gen"] = DW.get("gen", 0) + 1
        DW["th"] = threading.Thread(target=dock_watch, args=(DW["gen"],), daemon=True)
        DW["th"].start()
    elif not on:
        DW["on"] = False


def set_owner(our):
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    h = resolve_window()
    if not h:
        raise RuntimeError("Resolve window not found")
    # right above Resolve before it becomes the owner: Windows keeps an owner below its windows, so a panel window that
    # is still behind other programs would pull Resolve down there with its next change
    p = u.SetWindowPos
    p.argtypes = [wintypes.HWND, wintypes.HWND] + [ctypes.c_int] * 4 + [ctypes.c_uint]
    above = u.GetWindow(wintypes.HWND(int(h)), 3)               # GW_HWNDPREV
    if int(above or 0) != int(our):
        p(int(our), int(above or 0), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200)   # NOSIZE|NOMOVE|NOACTIVATE|NOOWNERZORDER
    f = u.SetWindowLongPtrW
    f.restype = ctypes.c_void_p
    f.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_void_p]
    f(wintypes.HWND(int(our)), -8, ctypes.c_void_p(int(h)))   # GWLP_HWNDPARENT = owner
    g = u.GetWindow
    g.restype = wintypes.HWND
    g.argtypes = [wintypes.HWND, ctypes.c_uint]
    owner = g(wintypes.HWND(int(our)), 4)                       # GW_OWNER
    return {"owned": bool(owner) and int(owner) == int(h), "rh": int(h)}


def plain_window(our):
    import ctypes
    from ctypes import wintypes
    res = {}
    try:
        dwm = ctypes.windll.dwmapi
        h = wintypes.HWND(int(our))
        v = ctypes.c_int(1)                       # DWMWCP_DONOTROUND
        res["corners"] = dwm.DwmSetWindowAttribute(h, 33, ctypes.byref(v), 4)
        b = ctypes.c_uint(0xFFFFFFFE)             # DWMWA_COLOR_NONE: no 1px border
        res["border"] = dwm.DwmSetWindowAttribute(h, 34, ctypes.byref(b), 4)
        n = ctypes.c_int(1)                       # DWMNCRP_DISABLED: no non-client shadow
        res["ncrender"] = dwm.DwmSetWindowAttribute(h, 2, ctypes.byref(n), 4)
    except Exception as e:
        res["err"] = str(e)
    return res


# ---------------- Resolve's "Keyframes" button ----------------
# The button in the bar above the Fusion page opens the view the panel covers, so it reads "Keyframes+" while the
# panel is in use. Resolve offers no way to do this: a script inside Resolve asks Qt, on Resolve's interface thread,
# to give the button another text. Nothing is stored, Resolve starts with its own text again.
# - Everything is looked up and compared first (Qt 5, the button's name, class and present text). If anything
#   differs - another Resolve version, another language - nothing is touched.
# - Asked once per worker, when the Fusion page is showing and Resolve is idle. Repeated only when the accent changes, or
#   when Resolve's interface thread had no time for it (just after Resolve's start): a few times, later each time, and
#   under another message name (TRY), since the message of the first try may still be on its way.
# - BUTTON_MARK exists while it runs. Found at the next start, Resolve did not survive the last try: this Resolve
#   version gets a plain "+" from then on, and is left alone if it didn't survive that either.
# The interface thread gets a Lua state of its own: Fusion's shared one must never run on two threads. A message hook
# hands it over: a few bytes of native code pass every message on, except ours, which calls lua_pcall there.
# HWND = the window whose thread runs it, JOB = the job, which gets HWND, its own Lua state and the number of the window
# message NAME (only if a name is given). A job that returns a function stays: its state is not closed.
HAND_LUA = r"""
local ok, answer = pcall(function()
  jit.off(true, true)   -- this script only, not Fusion's whole Lua state
  local ffi = require("ffi")
  if ffi.arch ~= "x64" then return "not x64" end
  for _, d in ipairs{
    'void* kfp_module(const char*) __asm__("GetModuleHandleA");',
    'void* kfp_address(void*, const char*) __asm__("GetProcAddress");',
    'uint32_t kfp_pid(void) __asm__("GetCurrentProcessId");',
    'void* kfp_alloc(void*, size_t, uint32_t, uint32_t) __asm__("VirtualAlloc");',
    'int kfp_protect(void*, size_t, uint32_t, uint32_t*) __asm__("VirtualProtect");',
  } do pcall(ffi.cdef, d) end
  local C = ffi.C
  local function address(dll, name)
    local m = C.kfp_module(dll)
    local p = m ~= nil and C.kfp_address(m, name) or nil
    if p == nil then error("missing " .. name, 0) end
    return p
  end
  local function fn(dll, name, sig) return ffi.cast(sig, address(dll, name)) end
  local LUA, USER = "lua5.1.dll", "user32.dll"
  local newstate = fn(LUA, "luaL_newstate", "void*(*)(void)")
  local openlibs = fn(LUA, "luaL_openlibs", "void(*)(void*)")
  local load = fn(LUA, "luaL_loadstring", "int(*)(void*, const char*)")
  local pushnumber = fn(LUA, "lua_pushnumber", "void(*)(void*, double)")
  local typeOf = fn(LUA, "lua_type", "int(*)(void*, int)")
  local tolstring = fn(LUA, "lua_tolstring", "const char*(*)(void*, int, size_t*)")
  local close = fn(LUA, "lua_close", "void(*)(void*)")
  local pcallAt, nextHook = address(LUA, "lua_pcall"), address(USER, "CallNextHookEx")
  local threadOf = fn(USER, "GetWindowThreadProcessId", "uint32_t(*)(void*, uint32_t*)")
  local setHook = fn(USER, "SetWindowsHookExA", "void*(*)(int, void*, void*, uint32_t)")
  local unhook = fn(USER, "UnhookWindowsHookEx", "int(*)(void*)")
  local register = fn(USER, "RegisterWindowMessageA", "uint32_t(*)(const char*)")
  local send = fn(USER, "SendMessageTimeoutA", "intptr_t(*)(void*, uint32_t, uintptr_t, intptr_t, uint32_t, uint32_t, uintptr_t*)")

  local h = ffi.cast("void*", ffi.cast("uintptr_t", HWND))
  local pid = ffi.new("uint32_t[1]")
  local thread = threadOf(h, pid)
  if thread == 0 or pid[0] ~= C.kfp_pid() then return "not Resolve's window" end
  local message = register("KeyframesPlus.Button" .. (NAME or "") .. (TRY or ""))      -- one per job: two scripts may run at the same time
  local ours = NAME and register(NAME) or 0
  if message == 0 or (NAME and ours == 0) then return "no message" end

  local L = newstate()
  if L == nil then return "no Lua state" end
  openlibs(L)
  if load(L, JOB) ~= 0 then close(L) return "job does not compile" end
  pushnumber(L, HWND) pushnumber(L, tonumber(ffi.cast("uintptr_t", L))) pushnumber(L, ours)

  local b = {}
  local function add(...) for _, v in ipairs{...} do b[#b + 1] = v end end
  local function add32(v) for i = 0, 3 do add(math.floor(v / 256 ^ i) % 256) end end
  local function addPtr(p)
    local raw = ffi.new("uintptr_t[1]", ffi.cast("uintptr_t", p))
    local c = ffi.cast("uint8_t*", raw)
    for i = 0, 7 do add(c[i]) end
  end
  -- hook(code rcx, wParam rdx, CWPSTRUCT* r8)
  add(0x85, 0xC9, 0x78, 57)                          -- test ecx, ecx / js next
  add(0x41, 0x81, 0x78, 0x10) add32(message)         -- cmp dword [r8+16], message
  add(0x75, 47)                                      -- jne next
  add(0x48, 0x83, 0xEC, 0x28)                        -- sub rsp, 28h
  add(0x48, 0xB9) addPtr(L)                          -- mov rcx, L
  add(0xBA) add32(3)                                 -- mov edx, 3   (arguments)
  add(0x41, 0xB8) add32(1)                           -- mov r8d, 1   (results)
  add(0x45, 0x31, 0xC9)                              -- xor r9d, r9d
  add(0x48, 0xB8) addPtr(pcallAt) add(0xFF, 0xD0)    -- mov rax, lua_pcall / call rax
  add(0x48, 0x83, 0xC4, 0x28, 0x31, 0xC0, 0xC3)      -- add rsp, 28h / xor eax, eax / ret
  assert(#b == 61)                                   -- next: CallNextHookEx(0, code, wParam, lParam)
  add(0x4D, 0x89, 0xC1, 0x49, 0x89, 0xD0, 0x89, 0xCA, 0x31, 0xC9)
  add(0x48, 0xB8) addPtr(nextHook) add(0xFF, 0xE0)
  local mem = C.kfp_alloc(nil, 4096, 0x3000, 0x04)
  if mem == nil then close(L) return "no memory" end
  local p = ffi.cast("uint8_t*", mem)
  for i, v in ipairs(b) do p[i - 1] = v end
  if C.kfp_protect(mem, 4096, 0x20, ffi.new("uint32_t[1]")) == 0 then close(L) return "not executable" end

  local hook = setHook(4, mem, nil, thread)          -- WH_CALLWNDPROC, that thread only
  if hook == nil then close(L) return "no hook" end
  -- a time limit: the interface thread may itself be waiting for this script thread (closing a project)
  local done = send(h, message, 0, 0, 0, 2000, nil)
  unhook(hook)                                       -- the 4 KB stay: a message may still be passing through
  if done == 0 then return "busy" end                -- L stays too: the job may still be running
  if typeOf(L, -1) == 6 then return "ready" end
  local s = tolstring(L, -1, nil)
  local r = s ~= nil and ffi.string(s) or "no answer"
  close(L)
  return r
end)
out[#out + 1] = "B\t" .. esc(answer)
"""

# The "+" is a drawing (raised, in the panel's accent colour): two labels on the button, one for the open view and one for
# the closed. Qt itself shows the right one (the button's toggled signal), no
# script is called for that. Spaces behind the name make room for it. Where the name ends is looked up in a picture of the
# button. ACCENT = 0xRRGGBB, or nil for a plain "+" - also what it falls back to if anything about the drawing fails.
BUTTON_JOB = r"""
local hwnd = ...
jit.off()
local ffi = require("ffi")
ffi.cdef('void* GetModuleHandleA(const char*); void* GetProcAddress(void*, const char*);')
local function address(dll, name)
  local m = ffi.C.GetModuleHandleA(dll)
  local p = m ~= nil and ffi.C.GetProcAddress(m, name) or nil
  if p == nil then error("missing " .. name, 0) end
  return p
end
local function fn(dll, name, sig) return ffi.cast(sig, address(dll, name)) end
local CORE, GUI, WIDGETS = "Qt5Core.dll", "Qt5Gui.dll", "Qt5Widgets.dll"
local version = fn(CORE, "qVersion", "const char*(*)(void)")
local fromUtf8 = fn(CORE, "?fromUtf8@QString@@SA?AV1@PEBDH@Z", "void*(*)(void*, const char*, int)")
local free = fn(CORE, "??1QString@@QEAA@XZ", "void(*)(void*)")
local same = fn(CORE, "??8@YA_NAEBVQString@@0@Z", "bool(*)(const void*, const void*)")
local inherits = fn(CORE, "?inherits@QObject@@QEBA_NPEBD@Z", "bool(*)(const void*, const char*)")
local findChild = fn(CORE, "?qt_qFindChild_helper@@YAPEAVQObject@@PEBV1@AEBVQString@@AEBUQMetaObject@@V?$QFlags@W4FindChildOption@Qt@@@@@Z",
  "void*(*)(const void*, const void*, const void*, int)")
local buttonType = address(WIDGETS, "?staticMetaObject@QPushButton@@2UQMetaObject@@B")
local widgetOf = fn(WIDGETS, "?find@QWidget@@SAPEAV1@_K@Z", "void*(*)(uintptr_t)")
local getText = fn(WIDGETS, "?text@QAbstractButton@@QEBA?AVQString@@XZ", "void*(*)(const void*, void*)")
local setText = fn(WIDGETS, "?setText@QAbstractButton@@QEAAXAEBVQString@@@Z", "void(*)(void*, const void*)")

if not ffi.string(version()):match("^5%.15%.") then return "other Qt" end
local window = widgetOf(hwnd)
if window == nil then return "no window" end
local kept = {}
local function str(s) local q = ffi.new("void*[1]") fromUtf8(q, s, #s) kept[#kept + 1] = q return q end
local native, plain = str("Keyframes"), str("Keyframes+")
local ON, OFF, SPACE = "KeyframesPlus.On", "KeyframesPlus.Off", "\194\160"
local button = findChild(window, str("btnFusionToggleLayersInSSM"), buttonType, 1)   -- 1 = Qt::FindChildrenRecursively

local function drop()      -- the labels of an earlier drawing
  local labelType = address(WIDGETS, "?staticMetaObject@QLabel@@2UQMetaObject@@B")
  local setName = fn(CORE, "?setObjectName@QObject@@QEAAXAEBVQString@@@Z", "void(*)(void*, const void*)")
  local later = fn(CORE, "?deleteLater@QObject@@QEAAXXZ", "void(*)(void*)")
  local setHidden = fn(WIDGETS, "?setHidden@QWidget@@QEAAX_N@Z", "void(*)(void*, bool)")
  for _, name in ipairs{ ON, OFF } do
    local w = findChild(button, str(name), labelType, 0)
    if w ~= nil then setHidden(w, true) setName(w, str("")) later(w) end
  end
end

local function prepare()      -- looks up everything the drawing needs before anything is changed, returns what draws it
  local alloc = fn("ucrtbase.dll", "malloc", "void*(*)(size_t)")      -- what Qt's delete frees
  local newLabel = fn(WIDGETS, "??0QLabel@@QEAA@PEAVQWidget@@V?$QFlags@W4WindowType@Qt@@@@@Z", "void*(*)(void*, void*, int)")
  local setPixmap = fn(WIDGETS, "?setPixmap@QLabel@@QEAAXAEBVQPixmap@@@Z", "void(*)(void*, const void*)")
  local setStyle = fn(WIDGETS, "?setStyleSheet@QWidget@@QEAAXAEBVQString@@@Z", "void(*)(void*, const void*)")
  local setAttribute = fn(WIDGETS, "?setAttribute@QWidget@@QEAAXW4WidgetAttribute@Qt@@_N@Z", "void(*)(void*, int, bool)")
  local setGeometry = fn(WIDGETS, "?setGeometry@QWidget@@QEAAXHHHH@Z", "void(*)(void*, int, int, int, int)")
  local setHidden = fn(WIDGETS, "?setHidden@QWidget@@QEAAX_N@Z", "void(*)(void*, bool)")
  local raise = fn(WIDGETS, "?raise@QWidget@@QEAAXXZ", "void(*)(void*)")
  local fontOf = fn(WIDGETS, "?font@QWidget@@QEBAAEBVQFont@@XZ", "const void*(*)(const void*)")
  local parentOf = fn(WIDGETS, "?parentWidget@QWidget@@QEBAPEAV1@XZ", "void*(*)(const void*)")
  local grab = fn(WIDGETS, "?grab@QWidget@@QEAA?AVQPixmap@@AEBVQRect@@@Z", "void*(*)(void*, void*, const int*)")
  local checkable = fn(WIDGETS, "?isCheckable@QAbstractButton@@QEBA_NXZ", "bool(*)(const void*)")
  local checked = fn(WIDGETS, "?isChecked@QAbstractButton@@QEBA_NXZ", "bool(*)(const void*)")
  local setName = fn(CORE, "?setObjectName@QObject@@QEAAXAEBVQString@@@Z", "void(*)(void*, const void*)")
  local connect = fn(CORE, "?connect@QObject@@SA?AVConnection@QMetaObject@@PEBV1@PEBD01W4ConnectionType@Qt@@@Z",
    "void*(*)(void*, const void*, const char*, const void*, const char*, int)")
  local connected = fn(CORE, "??1Connection@QMetaObject@@QEAA@XZ", "void(*)(void*)")
  local sendPosted = fn(CORE, "?sendPostedEvents@QCoreApplication@@SAXPEAVQObject@@H@Z", "void(*)(void*, int)")
  local newInfo, freeInfo = fn(GUI, "??0QFontInfo@@QEAA@AEBVQFont@@@Z", "void*(*)(void*, const void*)"), fn(GUI, "??1QFontInfo@@QEAA@XZ", "void(*)(void*)")
  local pixelSize = fn(GUI, "?pixelSize@QFontInfo@@QEBAHXZ", "int(*)(const void*)")
  local newMetrics, freeMetrics = fn(GUI, "??0QFontMetrics@@QEAA@AEBVQFont@@@Z", "void*(*)(void*, const void*)"), fn(GUI, "??1QFontMetrics@@QEAA@XZ", "void(*)(void*)")
  local advance = fn(GUI, "?horizontalAdvance@QFontMetrics@@QEBAHAEBVQString@@H@Z", "int(*)(const void*, const void*, int)")
  local freePixmap, freeImage = fn(GUI, "??1QPixmap@@UEAA@XZ", "void(*)(void*)"), fn(GUI, "??1QImage@@UEAA@XZ", "void(*)(void*)")
  local toImage = fn(GUI, "?toImage@QPixmap@@QEBA?AVQImage@@XZ", "void*(*)(const void*, void*)")
  local fromImage = fn(GUI, "?fromImage@QPixmap@@SA?AV1@AEBVQImage@@V?$QFlags@W4ImageConversionFlag@Qt@@@@@Z", "void*(*)(void*, const void*, int)")
  local newImage = fn(GUI, "??0QImage@@QEAA@HHW4Format@0@@Z", "void*(*)(void*, int, int, int)")
  local ratioOf = fn(GUI, "?devicePixelRatio@QImage@@QEBANXZ", "double(*)(const void*)")
  local setRatio = fn(GUI, "?setDevicePixelRatio@QPixmap@@QEAAXN@Z", "void(*)(void*, double)")
  local bits, line = fn(GUI, "?bits@QImage@@QEAAPEAEXZ", "uint8_t*(*)(void*)"), fn(GUI, "?bytesPerLine@QImage@@QEBAHXZ", "int(*)(const void*)")
  local wide, high = fn(GUI, "?width@QImage@@QEBAHXZ", "int(*)(const void*)"), fn(GUI, "?height@QImage@@QEBAHXZ", "int(*)(const void*)")
  local depth = fn(GUI, "?depth@QImage@@QEBAHXZ", "int(*)(const void*)")
  if not checkable(button) then error("not checkable", 0) end

  -- a "+" of 7.3 px next to a 15 px name, its middle 5 px above the name's middle
  local font, info, metrics = fontOf(button), ffi.new("void*[4]"), ffi.new("void*[4]")
  newInfo(info, font)
  local px = pixelSize(info)
  freeInfo(info)
  if px < 6 or px > 60 then error("font size " .. px, 0) end
  local size = 7.3 * px / 15

  -- from here on the button changes; an error leads to the plain "+"
  return function()
    drop()
    newMetrics(metrics, font)
    local spaces = ""
    repeat
      spaces = spaces .. SPACE
      local n = advance(metrics, str(spaces), -1)
    until n >= size or #spaces > 60
    freeMetrics(metrics)
    setText(button, str("Keyframes" .. spaces))
    local p = parentOf(button)                              -- the bar makes room at once, not a moment later
    while p ~= nil do sendPosted(p, 76) p = parentOf(p) end      -- QEvent::LayoutRequest

    -- where the name ends: the last column that differs from the button's ground, in the middle half of its height
    local shot, image = ffi.new("void*[8]"), ffi.new("void*[8]")
    grab(button, shot, ffi.new("int[4]", 0, 0, -2, -2))     -- all of it
    toImage(shot, image)
    freePixmap(shot)
    local ratio, w, h, last = ratioOf(image), wide(image), high(image), nil
    if depth(image) == 32 and w > 0 and h > 0 then
      local d, bpl, most, by = bits(image), line(image), 0, {}
      for x = 0, w - 1 do
        by[x] = 0
        for y = math.floor(h / 4), math.floor(h * 3 / 4) do
          local at, ground = y * bpl + x * 4, y * bpl
          local v = math.abs(d[at] - d[ground]) + math.abs(d[at + 1] - d[ground + 1]) + math.abs(d[at + 2] - d[ground + 2])
          if v > by[x] then by[x] = v end
        end
        most = math.max(most, by[x])
      end
      if most > 90 then for x = w - 1, 0, -1 do if by[x] > most / 6 then last = x + 1 break end end end
    end
    freeImage(image)
    if not last or ratio < 0.5 then error("no name in the picture", 0) end

    -- the drawing on whole pixels of the screen, so it stays sharp
    local thick = math.max(1, math.floor(size * ratio / 5.5 + 0.5))
    local arm = math.floor((size * ratio - thick) / 2 + 0.6)
    local long, gap = thick + 2 * arm, math.max(1, math.floor(ratio * px / 15 + 0.5))
    if w - last < gap + long then error(("no room, name ends at %d of %d"):format(last, w), 0) end
    local left = math.floor(last / ratio)                   -- the label starts at a whole point, the drawing at a whole pixel
    local inset = last + gap - math.floor(left * ratio + 0.5)
    local top = h / 2 - 5 * px / 15 * ratio - long / 2
    local topPt = math.max(0, math.floor(top / ratio))
    local down = math.max(0, math.floor(top - topPt * ratio + 0.5))
    local wPt, hPt = math.ceil((inset + long) / ratio), math.ceil((down + long) / ratio)
    local wPx, hPx = math.floor(wPt * ratio + 0.5), math.floor(hPt * ratio + 0.5)
    local function label(name, strong)                      -- strong: 0 to 1
      local img, pix = ffi.new("void*[8]"), ffi.new("void*[8]")
      newImage(img, wPx, hPx, 6)                            -- ARGB32_Premultiplied
      local d, bpl = bits(img), line(img)
      if d == nil then freeImage(img) error("no picture", 0) end
      ffi.fill(d, bpl * hPx)
      for y = 0, long - 1 do
        for x = 0, long - 1 do
          if (x >= arm and x < arm + thick) or (y >= arm and y < arm + thick) then
            local at = (y + down) * bpl + (x + inset) * 4
            for i = 0, 2 do d[at + i] = math.floor(ACCENT / 256 ^ i) % 256 * strong + 0.5 end      -- blue, green, red
            d[at + 3] = 255 * strong + 0.5
          end
        end
      end
      fromImage(pix, img, 0)
      freeImage(img)
      setRatio(pix, ratio)
      local mem = alloc(256)                                -- a QLabel is 48 bytes
      if mem == nil then freePixmap(pix) error("no memory", 0) end
      local w = newLabel(mem, button, 0)
      setHidden(w, true)
      setName(w, str(name))
      setAttribute(w, 51, true)                             -- WA_TransparentForMouseEvents
      setStyle(w, str("background: none; border: none; padding: 0; margin: 0; min-width: 0; min-height: 0;"))
      setPixmap(w, pix)
      freePixmap(pix)
      setGeometry(w, left, topPt, wPt, hPt)
      raise(w)
      return w
    end
    local on, off = label(ON, 1), label(OFF, 0.8)
    local c = ffi.new("void*[2]")
    connect(c, button, "2toggled(bool)", on, "1setVisible(bool)", 0) connected(c)
    connect(c, button, "2toggled(bool)", off, "1setHidden(bool)", 0) connected(c)
    setHidden(on, not checked(button))
    setHidden(off, checked(button))
    return ("drawn, name %d px, plus %d px at %d %d, scale %g, button %d"):format(px, long, left, topPt, ratio, w / ratio)
  end
end

local answer
if button == nil then answer = "no button"
elseif not inherits(button, "UiIconTextButton") then answer = "other button"
else
  local text = ffi.new("void*[1]")
  getText(button, text)
  local is = same(text, native) and "native" or same(text, plain) and "plain"
  if not is then      -- drawn earlier: the name and spaces
    local s = "Keyframes"
    for _ = 1, 40 do s = s .. SPACE if same(text, str(s)) then is = "drawn" break end end
  end
  free(text)
  if not is then answer = "other text"
  else
    local ok, r = true, nil
    if ACCENT then
      ok, r = pcall(prepare)
      if ok then ok, r = pcall(r) end
    end
    if ACCENT and ok then answer = r
    elseif ok and is == "plain" then answer = "already"
    else
      pcall(drop)
      setText(button, plain)
      answer = "renamed"
    end
    if not ok then answer = "plain, " .. tostring(r) end
  end
end
for _, q in ipairs(kept) do free(q) end
return answer
"""

BUTTON_MARK = os.path.join(DATA_DIR, "button-rename.txt")
BUTTON_RED = "#d93025"      # without an accent
# state: "new" (to be done), "ask" (waiting for the answer), "check" (answered, does Resolve go on?), "done"
_button = {"state": "new", "since": None, "tok": 0, "t": 0.0, "want": None, "has": None, "keep": None, "busy": 0}


def resolve_version():
    try:
        return str(resolve.GetVersionString())
    except Exception:
        return ""


def button_idle(h):
    # no dialog open (Resolve disables its main window then) and the interface thread answers at once
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    h = wintypes.HWND(int(h))
    if not u.IsWindowEnabled(h):
        return False
    return bool(u.SendMessageTimeoutW(h, 0, 0, 0, 0x0002, 100, None))   # WM_NULL, SMTO_ABORTIFHUNG


def button_tick(c, r, accent):
    """called with every dock answer (4-10 times a second), never waits for the button.
    accent: "#rrggbb", "" (none) or None (the page hasn't told yet)"""
    b = _button
    t = now()
    if accent is not None and not re.fullmatch("#[0-9a-f]{6}", accent):
        accent = BUTTON_RED
    if b["state"] == "done":
        if b["has"] is None or accent in (None, b["has"]):      # has: the accent of the drawing, None if there is none
            return
        b.update(state="new", since=None)
    try:
        if b["state"] == "new":
            if r.get("page") != "fusion" or r.get("minimized") or not r.get("rh"):
                b["since"] = None
                return
            if b["since"] is None or accent != b["want"]:
                b.update(since=t, want=accent)
            # the page has settled; or the accent, while it is being picked
            if t - b["since"] < (3.0 * 2 ** b["busy"] if b["has"] is None else 0.7):
                return
            if accent is None and t - b["since"] < 10.0:
                return
            if not button_idle(r["rh"]):
                b["since"] = None
                return
            b["state"] = "done"   # whatever happens below: only this one try
            marked, had = False, b["has"]
            b["has"] = None
            try:
                v = resolve_version()
                if not v or int(r["rh"]) >> 31:      # (Lua has no room for such a window number)
                    return
                try:
                    with open(BUTTON_MARK, encoding="utf-8") as fh:
                        was = fh.read().split() + ["", "", ""]
                    if was[0] == v and was[1] != str(_win.get("pid")):      # the same process is still there: it survived
                        if was[2] != "drawn" and was[1] != "-":
                            log.info("Keyframes button: left alone, Resolve %s did not survive the last rename", v)
                            return
                        b["keep"] = "%s -" % v
                except FileNotFoundError:
                    pass
                color = None if b["keep"] else accent or BUTTON_RED
                with open(BUTTON_MARK, "w", encoding="utf-8") as fh:
                    fh.write("%s %s%s" % (v, _win.get("pid"), " drawn" if color else ""))
                marked = True
                b["tok"] = lua_inside(c, "button", "local HWND, TRY = %d, %d\nlocal JOB = [==[local ACCENT = %s\n%s]==]\n" % (
                    int(r["rh"]), b["busy"], "0x" + color[1:] if color else "nil", BUTTON_JOB) + HAND_LUA)
            except Hold:              # Resolve is busy, nothing was sent: later
                if marked:
                    button_unmark()
                b.update(state="new", since=None, has=had)
                raise
            b["t"] = t
            b["state"] = "ask"
        elif b["state"] == "ask":
            lines = lua_collect("button", b["tok"])
            if lines is None and t - b["t"] < 10.0:
                return
            answer = lines[0].split("\t")[-1] if lines else "no answer"
            log.info("Keyframes button: %s", answer)
            if answer.startswith("drawn"):
                b["has"] = b["want"] or BUTTON_RED
            b["busy"] = b["busy"] + 1 if answer == "busy" else 0
            b["t"] = t
            b["state"] = "check"
        elif t - b["t"] > 1.0 and button_idle(r.get("rh") or 0):   # Resolve is still fine: the mark can go
            b.update(state="new" if 0 < b["busy"] < 6 else "done", since=None)
            button_unmark()
    except Exception as e:
        b["state"] = "done"
        log.warning("Keyframes button: %s", e)


def button_unmark():
    if _button["keep"]:      # the drawing stays off for this Resolve version
        with open(BUTTON_MARK, "w", encoding="utf-8") as fh:
            fh.write(_button["keep"])
    else:
        os.remove(BUTTON_MARK)


# ---------------- the panel inside Fusion's Keyframes view ----------------
# The panel's window is a child window in Resolve's window, over the Keyframes view and only as far as that reaches (see
# the sheet below): it moves, is cut off, goes and comes together with the view. For that the view needs a window handle of
# its own, which Resolve's views don't have. INSIDE_JOB is a small helper that lives on Resolve's interface thread from
# then on, in a Lua state of its own. Asked by a window message (from inside.js) it looks for the Keyframes views (every
# comp has one), has Qt give each a handle and answers with the handle of the one that is visible, or with all of them.
# In between it only hears of what happens to these views and to Resolve's window.
# - Put there once per Resolve session, when the Fusion page is showing and Resolve is idle, the same way as the button
#   text above. A second panel start finds it there and uses it again.
# - Everything is looked up first (Qt 5.15, the classes, every function). If anything is missing nothing is touched and
#   the panel lies on top of the view, as it does without all this.
# - INSIDE_MARK exists while it is being put there. Found by another Resolve process, that one did not survive it: this
#   helper leaves this Resolve version alone from then on.
# - When Resolve closes, the panel's window would be destroyed with it: the sheet hands it to the desktop first.
# - Qt places a view with a handle of its own by where the widgets around it are at that moment and forgets it when they
#   move later. The helper compares and corrects: whenever the view itself moved, and when main.js asks (settleView).
INSIDE_JOB = r"""
local hwnd, state, message = ...
jit.off()
local ffi = require("ffi")
ffi.cdef [[
  void* GetModuleHandleA(const char*); void* GetProcAddress(void*, const char*);
  void* VirtualAlloc(void*, size_t, uint32_t, uint32_t); int VirtualProtect(void*, size_t, uint32_t, uint32_t*);
]]
local function address(dll, name)
  local m = ffi.C.GetModuleHandleA(dll)
  local p = m ~= nil and ffi.C.GetProcAddress(m, name) or nil
  if p == nil then error("missing " .. name, 0) end
  return p
end
-- every C type is parsed once: a state has room for 65536 and never frees one
local function fn(dll, name, sig) return ffi.cast(sig, address(dll, name)) end
local CORE, GUI, WIDGETS, USER, LUA = "Qt5Core.dll", "Qt5Gui.dll", "Qt5Widgets.dll", "user32.dll", "lua5.1.dll"
local version = fn(CORE, "qVersion", "const char*(*)(void)")
if not ffi.string(version()):match("^5%.15%.") then return "other Qt" end
if fn(USER, "SendMessageW", "intptr_t(*)(uintptr_t, uint32_t, uintptr_t, intptr_t)")(hwnd, message, 0, 0) == 0x4B46 then return "ready" end      -- it is here already
local allWidgets = fn(WIDGETS, "?allWidgets@QApplication@@SA?AV?$QList@PEAVQWidget@@@@XZ", "void*(*)(void*)")
local topLevels = fn(WIDGETS, "?topLevelWidgets@QApplication@@SA?AV?$QList@PEAVQWidget@@@@XZ", "void*(*)(void*)")
local findChildren = fn(CORE, "?qt_qFindChildren_helper@@YAXPEBVQObject@@AEBVQString@@AEBUQMetaObject@@PEAV?$QList@PEAX@@V?$QFlags@W4FindChildOption@Qt@@@@@Z",
  "void(*)(const void*, const void*, const void*, void**, int)")
local empty = ffi.cast("void*", address(CORE, "?shared_null@QListData@@2UData@1@B"))      -- a QList without anything
local noName = ffi.new("void*[1]", address(CORE, "?shared_null@QArrayData@@2QBU1@B"))      -- a null QString
local dispose = fn(CORE, "?dispose@QListData@@SAXPEAUData@1@@Z", "void(*)(void*)")
local className = fn(CORE, "?className@QMetaObject@@QEBAPEBDXZ", "const char*(*)(const void*)")
local parentOf = fn(CORE, "?parent@QObject@@QEBAPEAV1@XZ", "void*(*)(const void*)")
local isVisible = fn(WIDGETS, "?isVisible@QWidget@@QEBA_NXZ", "bool(*)(const void*)")
local windowOf = fn(WIDGETS, "?window@QWidget@@QEBAPEAV1@XZ", "void*(*)(const void*)")
local toGlobal = fn(WIDGETS, "?mapToGlobal@QWidget@@QEBA?AVQPoint@@AEBV2@@Z", "void*(*)(const void*, int*, const int*)")
local setAttribute = fn(WIDGETS, "?setAttribute@QWidget@@QEAAXW4WidgetAttribute@Qt@@_N@Z", "void(*)(void*, int, bool)")
local winId = fn(WIDGETS, "?winId@QWidget@@QEBA_KXZ", "uintptr_t(*)(const void*)")
local handleOf = fn(WIDGETS, "?windowHandle@QWidget@@QEBAPEAVQWindow@@XZ", "void*(*)(const void*)")
local setGeometry = fn(GUI, "?setGeometry@QWindow@@QEAAXAEBVQRect@@@Z", "void(*)(void*, const int*)")
local geometry = fn(GUI, "?geometry@QWindow@@QEBA?AVQRect@@XZ", "void*(*)(const void*, int*)")
local widgetOf = fn(WIDGETS, "?find@QWidget@@SAPEAV1@_K@Z", "void*(*)(uintptr_t)")
local windowRect = fn(USER, "GetWindowRect", "int(*)(uintptr_t, int*)")
local showWindow = fn(USER, "ShowWindow", "int(*)(uintptr_t, int)")
local movePos = fn(USER, "SetWindowPos", "int(*)(uintptr_t, uintptr_t, int, int, int, int, unsigned)")
local repaint = fn(WIDGETS, "?repaint@QWidget@@QEAAXHHHH@Z", "void(*)(void*, int, int, int, int)")
local appTest = fn(CORE, "?testAttribute@QCoreApplication@@SA_NW4ApplicationAttribute@Qt@@@Z", "bool(*)(int)")
local appSet = fn(CORE, "?setAttribute@QCoreApplication@@SAXW4ApplicationAttribute@Qt@@_N@Z", "void(*)(int, bool)")
local childOf = fn(USER, "GetWindow", "uintptr_t(*)(uintptr_t, unsigned)")
local ancestor = fn(USER, "GetAncestor", "uintptr_t(*)(uintptr_t, unsigned)")
local findWindow = fn(USER, "FindWindowExA", "uintptr_t(*)(uintptr_t, uintptr_t, const char*, const char*)")
local getProp = fn(USER, "GetPropA", "void*(*)(uintptr_t, const char*)")
local setProp = fn(USER, "SetPropA", "int(*)(uintptr_t, const char*, void*)")
local GDI = "gdi32.dll"
local rectRegion = fn(GDI, "CreateRectRgn", "void*(*)(int, int, int, int)")
local getDC, releaseDC = fn(USER, "GetDCEx", "void*(*)(uintptr_t, void*, uint32_t)"), fn(USER, "ReleaseDC", "int(*)(uintptr_t, void*)")
local putBits = fn(GDI, "StretchDIBits", "int(*)(void*, int, int, int, int, int, int, int, int, const void*, const void*, uint32_t, uint32_t)")
local storeOf = fn(WIDGETS, "?backingStore@QWidget@@QEBAPEAVQBackingStore@@XZ", "void*(*)(const void*)")
local imageOf = fn(GUI, "?paintDevice@QBackingStore@@QEAAPEAVQPaintDevice@@XZ", "void*(*)(void*)")
local storeSize = fn(GUI, "?size@QBackingStore@@QEBA?AVQSize@@XZ", "int*(*)(const void*, int*)")
local bitsOf = fn(GUI, "?constBits@QImage@@QEBAPEBEXZ", "const char*(*)(const void*)")
local depthOf, wideOf = fn(GUI, "?depth@QImage@@QEBAHXZ", "int(*)(const void*)"), fn(GUI, "?width@QImage@@QEBAHXZ", "int(*)(const void*)")
local highOf, lineOf = fn(GUI, "?height@QImage@@QEBAHXZ", "int(*)(const void*)"), fn(GUI, "?bytesPerLine@QImage@@QEBAHXZ", "int(*)(const void*)")
local fillRect = fn(USER, "FillRect", "int(*)(void*, const int*, void*)")
local grey = fn(GDI, "CreateSolidBrush", "void*(*)(uint32_t)")(0x282828)
local compatible, section = fn(GDI, "CreateCompatibleDC", "void*(*)(void*)"), fn(GDI, "CreateDIBSection", "void*(*)(void*, const void*, uint32_t, void**, void*, uint32_t)")
local selectObject, deleteObject, deleteDC = fn(GDI, "SelectObject", "void*(*)(void*, void*)"), fn(GDI, "DeleteObject", "int(*)(void*)"), fn(GDI, "DeleteDC", "int(*)(void*)")
local blend = fn(GDI, "GdiAlphaBlend", "int(*)(void*, int, int, int, int, void*, int, int, int, int, uint32_t)")
local flushDC = fn(GDI, "GdiFlush", "int(*)(void)")
local minimized = fn(USER, "IsIconic", "int(*)(uintptr_t)")
local keyState = fn(USER, "GetKeyState", "int16_t(*)(int)")
local tell = fn(USER, "PostMessageW", "int(*)(uintptr_t, uint32_t, uintptr_t, intptr_t)")
local regionBox = fn(USER, "GetWindowRgnBox", "int(*)(uintptr_t, int*)")
local setRegion = fn(USER, "SetWindowRgn", "int(*)(uintptr_t, void*, int)")
local mapPoints = fn(USER, "MapWindowPoints", "int(*)(uintptr_t, uintptr_t, int*, unsigned)")
local createWindow = fn(USER, "CreateWindowExA", "uintptr_t(*)(uint32_t, const char*, const char*, uint32_t, int, int, int, int, uintptr_t, uintptr_t, void*, void*)")
local getLong = fn(USER, "GetWindowLongPtrW", "intptr_t(*)(uintptr_t, int)")
local setLong = fn(USER, "SetWindowLongPtrW", "intptr_t(*)(uintptr_t, int, intptr_t)")
local MetaFn, voidp, voidpp, voidppp = ffi.typeof("const void*(*)(const void*)"), ffi.typeof("void*"), ffi.typeof("void**"), ffi.typeof("void***")
local charp, intp, intpp, uptrpp, intptr = ffi.typeof("char*"), ffi.typeof("int*"), ffi.typeof("int**"), ffi.typeof("uintptr_t**"), ffi.typeof("intptr_t")
local widgetSet = ffi.cast(voidpp, address(WIDGETS, "?allWidgets@QWidgetPrivate@@2PEAV?$QSet@PEAVQWidget@@@@EA"))
local zero, list, found = ffi.new("int[2]"), ffi.new("void*[1]"), ffi.new("void*[1]")
local spot, base, box, is, rc = ffi.new("int[2]"), ffi.new("int[2]"), ffi.new("int[4]"), ffi.new("int[4]"), ffi.new("int[4]")

local function code(write)      -- native code from a list of bytes
  local b = {}
  local function add(...) for _, v in ipairs{...} do b[#b + 1] = v end end
  local function add32(v) for i = 0, 3 do add(math.floor(v / 256 ^ i) % 256) end end
  local function add64(p)
    local c = ffi.cast("uint8_t*", ffi.new("uintptr_t[1]", ffi.cast("uintptr_t", p)))
    for i = 0, 7 do add(c[i]) end
  end
  local function call(p) add(0x48, 0xB8) add64(p) add(0xFF, 0xD0) end      -- mov rax, p / call rax
  local function jump(op) add(op, 0) local at = #b return function() b[at] = #b - at end end      -- to where the returned function is called, at most 127 bytes
  write(add, add32, add64, call, b, jump)
  local mem = ffi.C.VirtualAlloc(nil, 4096, 0x3000, 0x04)
  if mem == nil then error("no memory", 0) end
  local p = ffi.cast("uint8_t*", mem)
  for i, v in ipairs(b) do p[i - 1] = v end
  if ffi.C.VirtualProtect(mem, 4096, 0x20, ffi.new("uint32_t[1]")) == 0 then error("not executable", 0) end
  return mem
end

-- The panel's window sits on a sheet: a window as big as Resolve's, above the views, cut out to where the view that shows
-- is. It is never seen itself (it draws nothing, clicks go through it). When a splitter moves an edge of the view only the
-- cut changes: the panel's picture stands still, like the rest of Resolve. As a child of the view it would jump along with
-- the view's left and top edge until the page is drawn again. The view goes on drawing Fusion's own keyframes behind it,
-- so those are there at once when the panel isn't.
ffi.cdef [[ typedef struct { uint32_t style; void* proc; int a, b; void* instance; void* icon; void* cursor; void* brush; const char* menu; const char* name; } KF_CLASS; ]]
local SHEET = "KeyframesPlus.Sheet"      -- the class, and what a view calls its sheet
local instance = ffi.C.GetModuleHandleA(nil)
local GetWindow, ShowWindow, SetParent = address(USER, "GetWindow"), address(USER, "ShowWindow"), address(USER, "SetParent")
do
  local c = ffi.new("KF_CLASS")
  c.proc = code(function(add, add32, add64, call)
    add(0x81, 0xFA) add32(0x84) add(0x74, 0x16)             -- cmp edx, WM_NCHITTEST / je hit
    add(0x83, 0xFA, 0x14) add(0x74, 0x19)                   -- cmp edx, WM_ERASEBKGND / je erase
    add(0x83, 0xFA, 0x02) add(0x74, 0x1A)                   -- cmp edx, WM_DESTROY / je gone
    add(0x48, 0xB8) add64(address(USER, "DefWindowProcA")) add(0xFF, 0xE0)
    add(0x48, 0xC7, 0xC0, 0xFF, 0xFF, 0xFF, 0xFF, 0xC3)     -- hit: return HTTRANSPARENT
    add(0xB8) add32(1) add(0xC3)                            -- erase: return 1
    -- gone: Resolve closes. The panel's window is hidden and handed to the desktop
    add(0x48, 0x83, 0xEC, 0x28)                             -- sub rsp, 28h
    add(0xBA) add32(5) call(GetWindow)                      -- GetWindow(sheet, GW_CHILD)
    add(0x48, 0x89, 0x44, 0x24, 0x20)                       -- mov [rsp+20h], rax
    add(0x48, 0x85, 0xC0, 0x74, 0x24)                       -- test rax, rax / jz over
    add(0x48, 0x89, 0xC1, 0x31, 0xD2) call(ShowWindow)      -- ShowWindow(panel, SW_HIDE)
    add(0x48, 0x8B, 0x4C, 0x24, 0x20, 0x31, 0xD2) call(SetParent)      -- SetParent(panel, NULL)
    add(0x31, 0xC0, 0x48, 0x83, 0xC4, 0x28, 0xC3)           -- over: return 0
  end)
  c.instance, c.name = instance, SHEET
  fn(USER, "RegisterClassA", "unsigned short(*)(const KF_CLASS*)")(c)      -- fails if an earlier helper did it: the same one
end
local sheets = {}
local function sheetOf(h) return findWindow(ancestor(h, 1), 0, SHEET, nil) end
local function sheet(h)      -- gives a view its sheet
  local s = sheetOf(h)
  if s == 0 then s = createWindow(4, SHEET, "", 0x44000000, 0, 0, 32000, 32000, ancestor(h, 1), 0, instance, nil) end      -- NOPARENTNOTIFY; CHILD, CLIPSIBLINGS
  setProp(h, SHEET, ffi.cast("void*", s))
  sheets[tonumber(s)] = true
  local style = tonumber(getLong(h, -16))
  if childOf(s, 5) == 0 and bit.band(style, 0x04000000) ~= 0 then setLong(h, -16, bit.band(style, bit.bnot(0x04000000))) end      -- CLIPSIBLINGS: it draws under the sheet too
end
local corner, shows, strip = ffi.new("int[4]"), ffi.new("int[4]"), ffi.new("int[4]")
local extent = ffi.new("int[2]")
local bitmap, pixels = ffi.new("int[10]", { 40, 0, 0, 0x200001 }), ffi.new("void*[1]")      -- BITMAPINFOHEADER: one plane, 32 bits
-- Windows makes what lies under the sheet black when the sheet goes or gets another cut, and when Resolve's window gets
-- another size. Qt only draws it again some pictures of the screen later. This shows what Qt has drawn last, right now,
-- also behind the windows on top of it (x0 y0 x1 y1 in the main window of view h). Its picture has holes where the graphics
-- card draws (a timeline, a viewer): for a page that comes up (holes) those are filled with Resolve's grey
local function imageUnder(h)
  local w = widgetOf(h)
  local store = w ~= nil and storeOf(windowOf(w)) or nil
  if store == nil or storeSize(store, extent)[0] <= 0 then return end      -- nothing drawn yet: Qt mustn't be asked for the picture then
  local image = imageOf(store)
  if ffi.cast("uintptr_t", image) > 65536 and depthOf(image) == 32 then return image end
end
local function refill(h, x0, y0, x1, y1, holes)
  local image, root = imageUnder(h), ancestor(h, 1)
  if not image then return end
  local wide, high, line = wideOf(image), highOf(image), lineOf(image)
  local dc = getDC(root, nil, 2)                            -- DCX_CACHE, no CLIPCHILDREN
  -- more than Qt has drawn so far: to the right of it, below it
  if x1 > wide then strip[0], strip[1], strip[2], strip[3] = math.max(x0, wide), y0, x1, y1 fillRect(dc, strip, grey) end
  if y1 > high then strip[0], strip[1], strip[2], strip[3] = x0, math.max(y0, high), x1, y1 fillRect(dc, strip, grey) end
  x0, y0, x1, y1 = math.max(x0, 0), math.max(y0, 0), math.min(x1, wide), math.min(y1, high)
  if x0 < x1 and y0 < y1 and holes then
    local w, n, from = x1 - x0, y1 - y0, bitsOf(image) + y0 * line + x0 * 4
    bitmap[1], bitmap[2] = w, -n                            -- negative: the first line is the top one
    local mem, part = compatible(dc), section(dc, bitmap, 0, pixels, nil, 0)
    if part ~= nil then
      for y = 0, n - 1 do ffi.copy(ffi.cast(charp, pixels[0]) + y * w * 4, from + y * line, w * 4) end
      local was = selectObject(mem, part)
      strip[0], strip[1], strip[2], strip[3] = x0, y0, x1, y1 fillRect(dc, strip, grey)
      blend(dc, x0, y0, w, n, mem, 0, 0, w, n, 0x1FF0000)      -- AC_SRC_OVER, all of it, AC_SRC_ALPHA
      selectObject(mem, was)
      deleteObject(part)
    end
    deleteDC(mem)
  elseif x0 < x1 and y0 < y1 then
    bitmap[1], bitmap[2] = line / 4, y0 - y1
    putBits(dc, x0, y0, x1 - x0, y1 - y0, x0, 0, x1 - x0, y1 - y0, bitsOf(image) + y0 * line, bitmap, 0, 0xCC0020)      -- SRCCOPY
  end
  releaseDC(root, dc)
  flushDC()
end
local function cut(s, h)      -- the sheet shows where the view is
  if windowRect(h, corner) == 0 then return end
  local root = ancestor(h, 1)
  if minimized(root) ~= 0 then return end
  mapPoints(0, root, corner, 2)
  -- minimizing, restoring and maximizing Resolve pushes everything in its window a few pixels up and to the left; Qt puts
  -- its own windows back, the sheet has to be put back here
  if windowRect(s, shows) ~= 0 then
    mapPoints(0, root, shows, 2)
    if shows[0] ~= 0 or shows[1] ~= 0 then
      movePos(s, 0, 0, 0, 0, 0, 0x15)                          -- NOSIZE, NOZORDER, NOACTIVATE
      if childOf(s, 5) ~= 0 then tell(childOf(s, 5), message, 0, 0) end
    end
  end
  local whole = regionBox(s, shows) ~= 2                       -- 2: one rectangle; else a new sheet: hidden, nothing is black
  if whole then ffi.copy(shows, corner, 16) end
  if whole or shows[0] ~= corner[0] or shows[1] ~= corner[1] or shows[2] ~= corner[2] or shows[3] ~= corner[3] then
    setRegion(s, rectRegion(corner[0], corner[1], corner[2], corner[3]), 0)
    refill(h, math.min(shows[0], corner[0]), math.min(shows[1], corner[1]), math.max(shows[2], corner[2]), math.max(shows[3], corner[3]))
  end
  if childOf(s, 3) ~= 0 then movePos(s, 0, 0, 0, 0, 0, 0x13) end                      -- to the top: NOSIZE, NOMOVE, NOACTIVATE
  if bit.band(tonumber(getLong(s, -16)), 0x10000000) == 0 then showWindow(s, 8) end      -- SHOWNA
end

-- in front of a view's window procedure: when the view was moved, resized or shown, the panel's window gets our message to
-- look at the view, and so does the main window for a look at the view's place once Qt is done (see settle). On WM_DESTROY the main window gets it too (see follow). It doesn't
-- come up or go away yet when Qt says so, a moment before the page around it: another message does that (see paint).
-- The byte that lets it through is the same one for every helper of this Resolve session, or they would stop each other.
local SendMessage = address(USER, "SendMessageW")
local PostMessage, GetProp, Visible, SetRegion = address(USER, "PostMessageW"), address(USER, "GetPropA"), address(USER, "IsWindowVisible"), address(USER, "SetWindowRgn")
local prop = ffi.cast("char*", ffi.C.VirtualAlloc(nil, 4096, 0x3000, 0x04)) ffi.copy(prop, SHEET)
local open = ffi.cast("uint8_t*", getProp(hwnd, "KeyframesPlus.Open"))
if open == nil then
  open = ffi.cast("uint8_t*", ffi.C.VirtualAlloc(nil, 4096, 0x3000, 0x04))
  if open == nil then error("no memory", 0) end
  setProp(hwnd, "KeyframesPlus.Open", open)
end
local PLACE, PAINT, FOLLOW, BACK = 2 ^ 32, 2 ^ 33, 2 ^ 34, 2 ^ 35
-- When a view gets another place, that is only written down first (moves: the panel's window, x y, width height, the sheet,
-- since when, the view; the last one says if flushed() is there). The panel hears of it when Qt starts to draw the page
-- (began), so both draw at the same time. When Qt is about to show the page, flushed() waits until the panel has drawn too
-- (the panel sets an event then: inside.js, drawn), lets Qt show it, and cuts the sheet after that. In this order the page,
-- the cut and the panel's picture come to the screen together: what Qt shows needs about 11 ms to get there, and a cut made
-- before it was seen that much too early. During a drag (inStep) the cut also waits for the next picture of the screen:
-- both are seen in the same one then, 9 times out of 10 instead of 6. A few misses in a row (late) and nobody waits for the
-- panel any more, until settle() finds the mouse button up.
local ResetEvent, Wait = address("kernel32.dll", "ResetEvent"), address("kernel32.dll", "WaitForSingleObject")
local Ticks, KeyState = address("kernel32.dll", "GetTickCount"), address(USER, "GetKeyState")
local ticks = ffi.cast("uint32_t(*)(void)", Ticks)
local drawn = fn("kernel32.dll", "CreateEventA", "void*(*)(void*, int, int, const char*)")(nil, 0, 0, "Local\\KeyframesPlus.Drawn")
local moves = ffi.cast("uintptr_t*", prop + 128)
local late = ffi.cast("uint32_t*", prop + 64)
local home = ffi.cast("uintptr_t*", prop + 192)      -- the main window's sheet
local sized = ffi.cast("uint8_t*", prop + 72)       -- the main window has another size and Qt hasn't drawn since then
local platformStore = fn(GUI, "?handle@QBackingStore@@QEBAPEAVQPlatformBackingStore@@XZ", "void*(*)(const void*)")
local told = ffi.cast("uintptr_t*", prop + 208)      -- 1 when the panel already knows a place, x y, width height
local inStep = ffi.cast("uint8_t*", prop + 73)      -- an edge is being dragged (rest)
local hasFlush, DwmFlush = pcall(address, "dwmapi.dll", "DwmFlush")
local beginSlot
local flushSlot      -- where flush() is in the function table of a backing store: the one before composeAndFlush()
do
  local ok, f = pcall(address, GUI, "?composeAndFlush@QPlatformBackingStore@@UEAAXPEAVQWindow@@AEBVQRegion@@AEBVQPoint@@PEAVQPlatformTextureList@@_N@Z")
  local ok2, t = pcall(address, GUI, "??_7QPlatformBackingStore@@6B@")
  if ok and ok2 then for i = 1, 12 do if ffi.cast(voidpp, t)[i] == f then flushSlot = i - 1 end end end
  -- (the first one: endPaint() comes after it and can be the same empty function)
  local ok3, g = pcall(address, GUI, "?beginPaint@QPlatformBackingStore@@UEAAXAEBVQRegion@@@Z")
  if ok3 and ok2 then for i = 20, flushSlot and flushSlot + 2 or 21, -1 do if ffi.cast(voidpp, t)[i] == g then beginSlot = i end end end
end
-- the panel hears of the place that waits, unless it knows that one already
local function tellPanel(add, add32, add64, call, jump)
  add(0x48, 0xB8) add64(moves) add(0x4C, 0x8B, 0x40, 0x08, 0x4C, 0x8B, 0x48, 0x10)      -- mov rax, moves / mov r8, [rax+8] / mov r9, [rax+10h]
  add(0x48, 0xB9) add64(told)                               -- mov rcx, told
  add(0x48, 0x83, 0x39, 0x00) local first = jump(0x74)      -- cmp qword [rcx], 0 / je tell
  add(0x4C, 0x3B, 0x41, 0x08) local other = jump(0x75)      -- cmp r8, [rcx+8] / jne tell
  add(0x4C, 0x3B, 0x49, 0x10) local knows = jump(0x74)      -- cmp r9, [rcx+10h] / je knows
  first() other()                                           -- tell:
  add(0x48, 0xC7, 0x01) add32(1)                            -- mov qword [rcx], 1
  add(0x4C, 0x89, 0x41, 0x08, 0x4C, 0x89, 0x49, 0x10)       -- mov [rcx+8], r8 / mov [rcx+10h], r9
  add(0x48, 0xB9) add64(drawn) call(ResetEvent)
  add(0x48, 0xB8) add64(moves)
  add(0x48, 0x8B, 0x08, 0x4C, 0x8B, 0x40, 0x08, 0x4C, 0x8B, 0x48, 0x10)      -- mov rcx, [rax] / mov r8, [rax+8] / mov r9, [rax+10h]
  add(0xBA) add32(message) call(PostMessage)                -- PostMessage(panel, message, x y, width height)
  knows()
end
local function unlessMoved(add, add64, jump, old)           -- no place waits: only what was there before
  add(0x48, 0xB8) add64(moves) add(0x48, 0x83, 0x38, 0x00)      -- mov rax, moves / cmp qword [rax], 0
  local moved = jump(0x75)                                  -- jne moved
  add(0x48, 0xB8) add64(old) add(0xFF, 0xE0)                -- jmp old
  moved()
end
-- Qt starts to draw: the place is final then, and the panel draws for it at the same time instead of after Qt
local function began(old)
  return code(function(add, add32, add64, call, b, jump)
    unlessMoved(add, add64, jump, old)
    add(0x48, 0x83, 0xEC, 0x48)                             -- sub rsp, 48h
    add(0x48, 0x89, 0x4C, 0x24, 0x30, 0x48, 0x89, 0x54, 0x24, 0x38)      -- mov [rsp+30h], rcx / mov [rsp+38h], rdx
    tellPanel(add, add32, add64, call, jump)
    add(0x48, 0x8B, 0x4C, 0x24, 0x30, 0x48, 0x8B, 0x54, 0x24, 0x38, 0x48, 0x83, 0xC4, 0x48)
    add(0x48, 0xB8) add64(old) add(0xFF, 0xE0)              -- jmp old
  end)
end
local RegionBox, SameRect, RegionOf = address(USER, "GetWindowRgnBox"), address(USER, "EqualRect"), address(GDI, "CreateRectRgnIndirect")
local function flushed(old)
  return code(function(add, add32, add64, call, b, jump)
    unlessMoved(add, add64, jump, old)
    add(0x48, 0x81, 0xEC) add32(0x88)                       -- sub rsp, 88h
    add(0x48, 0x89, 0x4C, 0x24, 0x48, 0x48, 0x89, 0x54, 0x24, 0x50)      -- mov [rsp+48h], rcx / mov [rsp+50h], rdx
    add(0x4C, 0x89, 0x44, 0x24, 0x58, 0x4C, 0x89, 0x4C, 0x24, 0x60)      -- mov [rsp+58h], r8 / mov [rsp+60h], r9
    tellPanel(add, add32, add64, call, jump)                -- only what came after began()
    add(0x31, 0xD2, 0x48, 0xB8) add64(told) add(0x48, 0x89, 0x10)      -- xor edx, edx / mov [told], rdx
    add(0x48, 0xB8) add64(sized) add(0x88, 0x10)            -- mov [sized], dl
    add(0x48, 0xB8) add64(moves) add(0x48, 0x89, 0x10)      -- mov rax, moves / mov [rax], rdx     nothing waits any more
    -- [rsp+68h]: the cut as it is, [rsp+78h]: the new place
    add(0x48, 0x8B, 0x48, 0x08, 0x48, 0x89, 0x4C, 0x24, 0x78)      -- mov rcx, [rax+8] / mov [rsp+78h], rcx     x, y
    add(0x8B, 0x50, 0x10, 0x01, 0xCA, 0x89, 0x94, 0x24) add32(0x80)      -- mov edx, [rax+10h] / add edx, ecx / mov [rsp+80h], edx     right
    add(0x48, 0xC1, 0xE9, 0x20, 0x03, 0x48, 0x14, 0x89, 0x8C, 0x24) add32(0x84)      -- shr rcx, 20h / add ecx, [rax+14h] / mov [rsp+84h], ecx     bottom
    add(0x48, 0x8B, 0x48, 0x18, 0x48, 0x8D, 0x54, 0x24, 0x68) call(RegionBox)      -- GetWindowRgnBox(sheet, [rsp+68h])
    add(0x48, 0xB8) add64(late) add(0x83, 0x38, 0x03) local over = jump(0x73)      -- mov rax, late / cmp dword [rax], 3 / jae over
    add(0x48, 0xB9) add64(drawn) add(0xBA) add32(40) call(Wait)      -- WaitForSingleObject(drawn, 40 ms)
    add(0x48, 0xB9) add64(late)                             -- mov rcx, late
    add(0x31, 0xD2, 0x85, 0xC0, 0x74, 0x04, 0x8B, 0x11, 0xFF, 0xC2, 0x89, 0x11)      -- 0 when it came, else one more
    over()                                                  -- Qt shows the page
    add(0x48, 0x8B, 0x84, 0x24) add32(0xB0) add(0x48, 0x89, 0x44, 0x24, 0x20)      -- mov rax, [rsp+B0h] / mov [rsp+20h], rax     composeAndFlush()'s
    add(0x48, 0x8B, 0x84, 0x24) add32(0xB8) add(0x48, 0x89, 0x44, 0x24, 0x28)      -- mov rax, [rsp+B8h] / mov [rsp+28h], rax     5th and 6th argument
    add(0x48, 0x8B, 0x4C, 0x24, 0x48, 0x48, 0x8B, 0x54, 0x24, 0x50)
    add(0x4C, 0x8B, 0x44, 0x24, 0x58, 0x4C, 0x8B, 0x4C, 0x24, 0x60) call(old)
    add(0x48, 0x8D, 0x4C, 0x24, 0x78, 0x48, 0x8D, 0x54, 0x24, 0x68) call(SameRect)      -- EqualRect(new, cut)
    add(0x85, 0xC0) local same = jump(0x75)                 -- jne same
    if hasFlush then
      add(0x48, 0xB8) add64(inStep) add(0x80, 0x38, 0x00) local alone = jump(0x74)      -- cmp byte [inStep], 0 / je alone
      call(DwmFlush)                                        -- until the next picture of the screen
      alone()
    end
    add(0x48, 0x8D, 0x4C, 0x24, 0x78) call(RegionOf)        -- CreateRectRgnIndirect(new)
    add(0x48, 0x89, 0xC2, 0x48, 0xB9) add64(moves) add(0x48, 0x8B, 0x49, 0x18, 0x45, 0x31, 0xC0) call(SetRegion)      -- SetWindowRgn(sheet, region, FALSE)
    same()
    add(0x48, 0xB9) add64(moves) add(0x49, 0xB8) add32(0) add32(1) add(0x4C, 0x03, 0x41, 0x28)      -- mov r8, PLACE / add r8, [rcx+28h]
    add(0x48, 0xB9) add64(hwnd) add(0xBA) add32(message) add(0x45, 0x31, 0xC9) call(PostMessage)      -- PostMessage(main, message, PLACE + view, 0)
    add(0x48, 0x81, 0xC4) add32(0x88) add(0xC3)             -- add rsp, 88h / ret
  end)
end
-- a window's own backing store gets a copy of its function table with flushed() in it; the table itself stays as it is
local tables, prop0 = {}, open      -- the copy for each original; the same mark for every helper
local function watchFlush(w)
  if not flushSlot then return false end
  local store = storeOf(windowOf(w))
  local p = store ~= nil and platformStore(store) or nil
  if p == nil then return false end
  local at = ffi.cast(voidppp, p)
  local now = at[0]
  for _, t in pairs(tables) do if now == t then return true end end
  -- the original, also when an earlier helper of this Resolve session stands there (kept behind its copy)
  local own = now
  if now[41] == ffi.cast(voidp, prop0) then own = ffi.cast(voidpp, now[40]) end
  local k = tostring(own)
  if not tables[k] then
    local mem = ffi.C.VirtualAlloc(nil, 4096, 0x3000, 0x04)
    if mem == nil then return false end
    local t = ffi.cast(voidpp, mem) + 1
    for i = -1, 23 do t[i] = own[i] end                     -- -1: the type
    t[40], t[41] = own, ffi.cast(voidp, prop0)
    for i = flushSlot, flushSlot + 1 do t[i] = flushed(own[i]) end
    if beginSlot then t[beginSlot] = began(own[beginSlot]) end
    tables[k] = t
  end
  at[0] = tables[k]
  return true
end
local guards = {}      -- one per window procedure; all of Qt's windows share the same one
local function guard(old)
  local k = tostring(old)
  if not guards[k] then
    guards[k] = code(function(add, add32, add64, call, b, jump)
      local function save()
        add(0x48, 0x81, 0xEC) add32(0x88)                   -- sub rsp, 88h
        add(0x48, 0x89, 0x4C, 0x24, 0x48)                   -- mov [rsp+48h], rcx
        add(0x48, 0x89, 0x54, 0x24, 0x50)                   -- mov [rsp+50h], rdx
        add(0x4C, 0x89, 0x44, 0x24, 0x58)                   -- mov [rsp+58h], r8
        add(0x4C, 0x89, 0x4C, 0x24, 0x60)                   -- mov [rsp+60h], r9
      end
      local function restore()
        add(0x48, 0x8B, 0x4C, 0x24, 0x48)
        add(0x48, 0x8B, 0x54, 0x24, 0x50)
        add(0x4C, 0x8B, 0x44, 0x24, 0x58)
        add(0x4C, 0x8B, 0x4C, 0x24, 0x60)
        add(0x48, 0x81, 0xC4) add32(0x88)                   -- add rsp, 88h
      end
      local function goOn() restore() add(0x48, 0xB8) add64(old) add(0xFF, 0xE0) end      -- jmp old
      local function je()                                   -- je to where the returned function is called
        add(0x0F, 0x84) add32(0)
        local at = #b
        return function() local d = #b - at b[at - 3], b[at - 2] = d % 256, math.floor(d / 256) end
      end
      local function post(high)                             -- PostMessage(main, message, high * 2^32 + view, 0)
        add(0x49, 0xB8) add32(0) add32(high)                -- mov r8, high * 2^32
        add(0x4C, 0x03, 0x44, 0x24, 0x48)                   -- add r8, [rsp+48h]
        add(0x48, 0xB9) add64(hwnd)                         -- mov rcx, main window
        add(0xBA) add32(message)
        add(0x45, 0x31, 0xC9) call(PostMessage)
        goOn()
      end
      local function view() add(0x48, 0x8B, 0x4C, 0x24, 0x48) end      -- mov rcx, [rsp+48h]
      add(0x83, 0xFA, 0x02) local gone = je()               -- cmp edx, WM_DESTROY
      add(0x83, 0xFA, 0x47) local moved = je()              -- cmp edx, WM_WINDOWPOSCHANGED
      add(0x83, 0xFA, 0x46) local moving = je()             -- cmp edx, WM_WINDOWPOSCHANGING
      add(0x48, 0xB8) add64(old) add(0xFF, 0xE0)            -- jmp old
      gone() save() post(2)                                 -- PAINT
      local function sheetAndPanel()                        -- [rsp+68h], [rsp+70h]; the returned function: when there are none
        view() call(Visible)                                -- IsWindowVisible(view)
        add(0x85, 0xC0) local hidden = je()                 -- test eax, eax
        view() add(0x48, 0xBA) add64(prop) call(GetProp)    -- GetProp(view, SHEET)
        add(0x48, 0x89, 0x44, 0x24, 0x68)                   -- mov [rsp+68h], rax
        add(0x48, 0x85, 0xC0) local noSheet = je()          -- test rax, rax
        add(0x48, 0x89, 0xC1, 0xBA) add32(5) call(GetWindow)      -- GetWindow(sheet, GW_CHILD)
        add(0x48, 0x89, 0x44, 0x24, 0x70)                   -- mov [rsp+70h], rax
        add(0x48, 0x85, 0xC0) local noPanel = je()
        return function() hidden() noSheet() noPanel() end
      end
      moved()
      save()
      local none = sheetAndPanel()
      add(0x48, 0xB8) add64(sized) add(0x80, 0x38, 0x00, 0x75, 22)      -- cmp byte [sized], 0 / jne black
      add(0xB9) add32(1) call(KeyState) add(0xF6, 0xC4, 0x80) local drag = jump(0x75)      -- GetKeyState(VK_LBUTTON) / test ah, 80h / jnz drag
      -- black:
      add(0x49, 0xB8) add32(0) add32(8) add(0x4C, 0x03, 0x44, 0x24, 0x48)      -- mov r8, BACK / add r8, [rsp+48h]
      add(0x48, 0xB9) add64(hwnd) add(0xBA) add32(message)
      add(0x45, 0x31, 0xC9) call(SendMessage)               -- SendMessage(main, message, BACK + view, 0)
      drag()
      add(0x48, 0x8B, 0x44, 0x24, 0x70)                     -- mov rax, [rsp+70h]     the panel's window
      add(0x48, 0xB9) add64(moves) add(0x48, 0x83, 0x39, 0x00)      -- mov rcx, moves / cmp qword [rcx], 0
      add(0x75, 0x1A)                                       -- jne: it hears it from flushed()
      add(0x48, 0x89, 0xC1, 0xBA) add32(message)            -- mov rcx, rax / mov edx, message
      add(0x45, 0x31, 0xC0, 0x45, 0x31, 0xC9) call(PostMessage)      -- PostMessage(panel, message, 0, 0)
      none()
      post(1)                                               -- PLACE
      -- About to get another place or size: written down for flushed(). Until then the screen stays as it is.
      moving()
      add(0x41, 0xF6, 0x41, 0x20, 0x03)                     -- test byte [r9+20h], SWP_NOSIZE | SWP_NOMOVE
      add(0x0F, 0x85) add32(0)                              -- jnz staying
      local from = #b
      save()
      none = sheetAndPanel()
      add(0x48, 0xB9) add64(moves) add(0x48, 0x8B, 0x54, 0x24, 0x60)      -- mov rcx, moves / mov rdx, [rsp+60h]     (WINDOWPOS)
      add(0x4C, 0x8B, 0x42, 0x10, 0x4C, 0x89, 0x41, 0x08)   -- x, y
      add(0x4C, 0x8B, 0x42, 0x18, 0x4C, 0x89, 0x41, 0x10)   -- width, height
      add(0x4C, 0x8B, 0x44, 0x24, 0x68, 0x4C, 0x89, 0x41, 0x18)      -- the sheet
      add(0x4C, 0x8B, 0x01, 0x4C, 0x89, 0x44, 0x24, 0x78)   -- mov r8, [rcx] / mov [rsp+78h], r8     not 0: an earlier place still waits
      add(0x48, 0x89, 0x01)                                 -- mov [rcx], rax         the panel's window
      add(0x4C, 0x8B, 0x44, 0x24, 0x48, 0x4C, 0x89, 0x41, 0x28)      -- the view
      -- while the mouse drags an edge the screen stays as it is until Qt draws. Otherwise (Resolve's window changes between
      -- a part of the screen and all of it) that takes a while, and what isn't drawn yet would be black
      add(0xB9) add32(1) call(KeyState)                     -- GetKeyState(VK_LBUTTON)
      add(0xF6, 0xC4, 0x80, 0x74, 12)                       -- test ah, 80h / jz up
      add(0x48, 0x8B, 0x54, 0x24, 0x60)                     -- mov rdx, [rsp+60h]
      add(0x81, 0x4A, 0x20) add32(0x108)                    -- or dword [rdx+20h], SWP_NOREDRAW | SWP_NOCOPYBITS
      -- up:
      call(Ticks) add(0x48, 0xB9) add64(moves)              -- mov rcx, moves     GetTickCount()
      add(0x48, 0x83, 0x7C, 0x24, 0x78, 0x00, 0x75, 0x03)   -- cmp qword [rsp+78h], 0 / jne waits
      add(0x89, 0x41, 0x20)                                 -- mov [rcx+20h], eax     since when Qt has something to draw
      -- waits:
      add(0x48, 0x83, 0x79, 0x30, 0x00, 0x75, 0x23)         -- cmp qword [rcx+30h], 0 / jne on
      add(0x4C, 0x8B, 0x41, 0x08, 0x4C, 0x8B, 0x49, 0x10)   -- mov r8, [rcx+8] / mov r9, [rcx+10h]     no flushed(): right now
      add(0x48, 0x8B, 0x01, 0x48, 0x83, 0x21, 0x00, 0x48, 0x89, 0xC1)      -- mov rax, [rcx] / and qword [rcx], 0 / mov rcx, rax
      add(0xBA) add32(message) call(PostMessage)      -- PostMessage(panel, message, x y, width height)
      none()
      restore()
      -- staying:
      b[from - 3], b[from - 2] = (#b - from) % 256, math.floor((#b - from) / 256)
      add(0x41, 0xF6, 0x41, 0x20, 0xC0)                     -- test byte [r9+20h], SWP_SHOWWINDOW | SWP_HIDEWINDOW
      add(0x74, 0x0F)                                       -- jz on
      add(0x48, 0xB8) add64(open)                           -- mov rax, open
      add(0x80, 0x38, 0x00)                                 -- cmp byte [rax], 0
      add(0x74, 0x0C)                                       -- je not yet
      -- on:
      add(0x48, 0xB8) add64(old) add(0xFF, 0xE0)            -- jmp old
      -- not yet:
      add(0x41, 0x81, 0x61, 0x20, 0x3F, 0xFF, 0xFF, 0xFF)   -- and dword [r9+20h], ~(SWP_SHOWWINDOW | SWP_HIDEWINDOW)
      save()
      post(2)                                               -- PAINT
    end)
  end
  return guards[k]
end

local function meta(o) return ffi.cast(MetaFn, ffi.cast(voidppp, o)[0][0])(o) end
local function winidOf(w) return ffi.cast(uptrpp, ffi.cast(charp, w) + 40)[0][0] end
local keyframes      -- the class of the Keyframes view, once one was seen
local handles = {}   -- of all Keyframes views, from the last look
local function on(h) return bit.band(tonumber(getLong(h, -16)), 0x10000000) ~= 0 end      -- WS_VISIBLE
-- the sheet of a view that shows is cut out for it, one without such a view (or without the panel on it) is hidden
local function follow()
  local views = {}
  for _, x in ipairs(handles) do
    local s = on(x) and tonumber(sheetOf(x)) or 0
    if s ~= 0 and childOf(s, 5) ~= 0 then views[s] = views[s] or x end
  end
  for s in pairs(sheets) do
    if views[s] then cut(s, views[s])
    elseif on(s) then
      showWindow(s, 0)
      for _, x in ipairs(handles) do                        -- the panel left a view that stays
        if on(x) and tonumber(sheetOf(x)) == s and windowRect(x, corner) ~= 0 then
          mapPoints(0, ancestor(x, 1), corner, 2)
          refill(x, corner[0], corner[1], corner[2], corner[3])
        end
      end
    end
  end
end
local function each(l, f)      -- goes through a QList of pointers and lets it go
  local d, at = ffi.cast(intp, l[0]), ffi.cast(voidpp, ffi.cast(charp, l[0]) + 16)
  for i = d[2], d[3] - 1 do f(at[i]) end
  if l[0] ~= empty then dispose(l[0]) end
end
local function widgetCount()      -- how many widgets there are in Resolve, without going through them (QHashData::size)
  if widgetSet[0] == nil then return 0 end
  return ffi.cast(intp, ffi.cast(charp, ffi.cast(voidpp, widgetSet[0])[0]) + 20)[0]
end
local count, looked = -1, 0
local function find()
  -- the search takes 0.02 s of Resolve's time: with no widget more or less since the last one there is no new view
  local n, now = widgetCount(), ticks()
  if n == count and now >= looked and now - looked < 3000 then
    local same, answer = true, 0
    for _, x in ipairs(handles) do
      local w = widgetOf(x)
      if w == nil or tonumber(sheetOf(x)) == 0 then same = false elseif answer == 0 and isVisible(w) then answer = x end
    end
    if same then return answer end
  end
  looked = now
  local views = {}
  local function add(o)
    local p = parentOf(o)
    if p ~= nil and ffi.string(className(meta(p))) == "Fusion::MultiView" then views[#views + 1] = p end
  end
  if keyframes ~= nil then                                  -- Qt itself looks for more of this class
    topLevels(list)
    each(list, function(o)
      if parentOf(o) ~= nil then return end                 -- it is among the children of another one
      found[0] = empty
      findChildren(o, noName, keyframes, found, 1)          -- FindChildrenRecursively
      each(found, add)
    end)
  else                                                      -- once: all of Resolve's widgets by name (0.07 s)
    allWidgets(list)
    each(list, function(o)
      local m = meta(o)
      if m == keyframes or (keyframes == nil and ffi.string(className(m)) == "Fusion::KeyFrameWindow") then keyframes = m add(o) end
    end)
  end
  local answer = 0
  handles = {}
  for _, w in ipairs(views) do
    local h, seen = winidOf(w), isVisible(w)
    if h == 0 then
      -- measured before it has a handle: Qt places the new window wrong when the widgets around it have none
      toGlobal(w, spot, zero) toGlobal(windowOf(w), base, zero)
      local r = ffi.cast(intpp, ffi.cast(charp, w) + 40)[0]
      local wide, high = r[7] - r[5], r[8] - r[6]
      local before = appTest(4)
      if not before then appSet(4, true) end                -- AA_DontCreateNativeWidgetSiblings
      setAttribute(w, 101, true)                            -- WA_DontCreateNativeAncestors
      h = winId(w)
      if not before then appSet(4, false) end
      local win = handleOf(w)
      if seen and win ~= nil then
        box[0], box[1] = spot[0] - base[0], spot[1] - base[1]
        box[2], box[3] = box[0] + wide, box[1] + high
        setGeometry(win, box)
      end
    end
    local now = getLong(h, -4)
    local mine = false
    for _, g in pairs(guards) do if now == ffi.cast(intptr, g) then mine = true end end
    -- Windows' numbers for windows have 32 bits and are handed out with the sign: the messages have no room for that
    if tonumber(h) >= 2 ^ 31 or tonumber(sheetOf(h)) >= 2 ^ 31 then return -2 end
    if h ~= 0 and not mine then
      -- the view's own procedure, also when an earlier helper of this Resolve session stands in front of it
      local own = getProp(h, "KeyframesPlus.Proc")
      if own == nil then own = ffi.cast("void*", now) setProp(h, "KeyframesPlus.Proc", own) end
      setLong(h, -4, ffi.cast(intptr, guard(ffi.cast(intptr, own))))
    end
    if h ~= 0 then sheet(h) if tonumber(ancestor(h, 1)) == tonumber(hwnd) then home[0] = sheetOf(h) end end
    handles[#handles + 1] = tonumber(h)
    if seen and answer == 0 then answer = tonumber(h) end
  end
  follow()
  count = widgetCount()
  return answer
end

-- Qt works out a view's place from the widgets around it at that moment; when one of those moves afterwards, a view with
-- a handle of its own stays behind. Is it where its widget is? If not it is put there. A hidden one goes where Qt thinks
-- it is: minimizing and restoring Resolve shifts the hidden ones, and Qt doesn't notice.
local tried = {}
local DRAW = 40      -- ms that a new place waits for Qt
local sent = fn(USER, "InSendMessage", "int(*)(void)")

-- While an edge of the view is dragged, Fusion's own keyframes lie under the panel and nobody sees them, but drawing them
-- for every step was almost half of Qt's work. So what is in the view isn't drawn until the button is up, the view has
-- stood still for a second or the panel is gone (then Qt draws it once). Not the view itself: Qt would leave out the
-- place it moves away from. A timer looks after it, so it never depends on the panel.
local updates = fn(WIDGETS, "?setUpdatesEnabled@QWidget@@QEAAX_N@Z", "void(*)(void*, bool)")
local anyWidget = address(WIDGETS, "?staticMetaObject@QWidget@@2UQMetaObject@@B")
local setTimer = fn(USER, "SetTimer", "uintptr_t(*)(uintptr_t, uintptr_t, unsigned, void*)")
local killTimer = fn(USER, "KillTimer", "int(*)(uintptr_t, uintptr_t)")
local askAgain = code(function(add, add32, add64)           -- the timer's function: its number, PLACE + view, is the message
  add(0xBA) add32(message) add(0x45, 0x31, 0xC9) add(0x48, 0xB8) add64(PostMessage) add(0xFF, 0xE0)
end)
local resting = {}
local function rest(h, w)
  local s, age = sheetOf(h), ticks() - tonumber(moves[4])
  local dragged = w ~= nil and keyState(1) < 0 and tonumber(moves[5]) == h and age >= 0 and age < 1000
  local now = dragged and on(h) and s ~= 0 and on(s) and childOf(s, 5) ~= 0
  if now == (resting[h] or false) then return end
  resting[h] = now or nil
  inStep[0] = now and 1 or 0
  if now then setTimer(hwnd, PLACE + h, 100, askAgain) else killTimer(hwnd, PLACE + h) end
  if w == nil then return end
  found[0] = empty
  findChildren(w, noName, anyWidget, found, 0)              -- FindDirectChildrenOnly
  each(found, function(o) updates(o, not now) end)
end

local function settle(h)
  local w = widgetOf(h)
  rest(h, w)
  if w == nil then return 0 end
  local win = handleOf(w)
  if win == nil then return 0 end
  toGlobal(windowOf(w), base, zero)
  if not isVisible(w) then
    geometry(win, is)
    if windowRect(h, rc) == 0 or rc[2] - rc[0] ~= is[2] - is[0] + 1 then return 0 end
    if rc[0] == is[0] + base[0] and rc[1] == is[1] + base[1] then return 0 end
    movePos(h, 0, is[0], is[1], 0, 0, 0x15)                 -- NOSIZE, NOZORDER, NOACTIVATE
    return 5
  end
  if late[0] ~= 0 and keyState(1) >= 0 then late[0] = 0 end
  moves[6] = watchFlush(w) and 1 or 0
  if moves[0] ~= 0 then                                     -- not drawn yet: flushed() asks again
    local age = ticks() - tonumber(moves[4])
    if age >= 0 and age < DRAW then return 0 end
    -- Qt draws when it has nothing else to do, and a fast mouse can keep it from that for a second: it draws now. Not in
    -- the middle of a call from the panel, which can come while Qt is drawing
    if sent() ~= 0 then tell(hwnd, message, PLACE + tonumber(h), 0) return 0 end
    pcall(repaint, windowOf(w), 0, 0, 1, 1)                 -- one pixel: all that waits is drawn along with it
  end
  if moves[0] ~= 0 then
    tell(moves[0], message, moves[1], ffi.cast(intptr, moves[2]))      -- it doesn't draw now: the panel hears it from here
    moves[0], told[0] = 0, 0
  end
  sized[0] = 0
  toGlobal(w, spot, zero)
  local r = ffi.cast(intpp, ffi.cast(charp, w) + 40)[0]
  box[0], box[1] = spot[0] - base[0], spot[1] - base[1]
  box[2], box[3] = box[0] + r[7] - r[5], box[1] + r[8] - r[6]
  geometry(win, is)
  local known = is[0] == box[0] and is[1] == box[1] and is[2] == box[2] and is[3] == box[3]
  -- the real window: Qt can think it is right when it isn't. (Only compared when a Qt pixel is a screen pixel.)
  local real = windowRect(h, rc) == 0 or rc[2] - rc[0] ~= is[2] - is[0] + 1 or (rc[0] == spot[0] and rc[1] == spot[1])
  local place = box[0] .. " " .. box[1] .. " " .. box[2] .. " " .. box[3]
  local t = tried[h]
  if known and real then t = nil
  elseif not t or t.place ~= place then t = { place = place, n = 0 } end
  tried[h] = t
  if t then t.n = t.n + 1 end
  local again = t ~= nil and t.n <= 5                        -- when it doesn't take it: no endless tries
  if again and known then movePos(h, 0, box[0], box[1], 0, 0, 0x15) end      -- NOSIZE, NOZORDER, NOACTIVATE
  local s = sheetOf(h)
  if s ~= 0 and on(h) and childOf(s, 5) ~= 0 then
    cut(s, h)
  elseif s ~= 0 and on(s) then      -- the panel is gone without a word: nothing may lie over the view
    showWindow(s, 0)
    if windowRect(h, rc) ~= 0 then
      mapPoints(0, ancestor(h, 1), rc, 2)
      refill(h, rc[0], rc[1], rc[2], rc[3])
    end
  end
  if not t then return 1 end
  if not again then return 3 end
  if known then return 4 end
  setGeometry(win, box)
  return 2
end

-- A view that comes up or goes away: the page around it is drawn first, then the view follows, so both change together.
-- Drawn right now, because Qt would only do it after Fusion has rebuilt its menus (0.3 s): it draws at once when Windows
-- asks the view to draw itself, but the panel covers the view and Windows never asks.
local dwmFlush = hasFlush and ffi.cast("long(*)(void)", DwmFlush)
local function paint(h)
  local w = widgetOf(h)
  if w == nil then follow() return 0 end                    -- it is gone
  if on(h) == isVisible(w) then return 0 end
  pcall(repaint, windowOf(w), 0, 0, 1, 1)                   -- one pixel, now: all that waits is drawn along with it
  open[0] = 1
  local left
  for _, want in ipairs{ true, false } do                   -- another comp: its view first, then the old one goes
    for _, x in ipairs(handles) do
      w = widgetOf(x)
      if w ~= nil and isVisible(w) == want and on(x) ~= want then
        local s = want and sheetOf(x) or 0
        if s ~= 0 and childOf(s, 5) ~= 0 then cut(s, x) end      -- the panel first, or Fusion's own view flashes up
        if not want and windowRect(x, rc) ~= 0 then
          mapPoints(0, ancestor(x, 1), rc, 2)
          left = { x, rc[0], rc[1], rc[2], rc[3], true }
        end
        showWindow(x, want and 8 or 0)                           -- SHOWNA, HIDE
      end
    end
  end
  open[0] = 0
  if left then
    refill(unpack(left))                                    -- what comes to light when the sheet goes ...
    local s = sheetOf(left[1])
    if dwmFlush and s ~= 0 and on(s) then dwmFlush() end    -- right after a picture of the screen: the next one gets all of it
  end
  follow()
  if left then                                              -- ... and what the graphics card draws there
    w = widgetOf(left[1])
    if w ~= nil then pcall(repaint, windowOf(w), 0, 0, 1, 1) end
  end
  return 1
end

-- Resolve's window has another size (h = 0) or a view another place without a splitter: Qt takes its time to draw that
local function back(h)
  if h ~= 0 then
    if windowRect(h, rc) == 0 then return end
    mapPoints(0, ancestor(h, 1), rc, 2)
    return refill(h, rc[0], rc[1], rc[2], rc[3])
  end
  for _, x in ipairs(handles) do
    local s = on(x) and sheetOf(x) or 0
    if s ~= 0 and on(s) and tonumber(ancestor(x, 1)) == tonumber(hwnd) then return refill(x, 0, 0, 32000, 32000) end      -- no panel there: nothing is black
  end
end

local page = ffi.C.VirtualAlloc(nil, 4096, 0x3000, 0x04)      -- first byte: ask() is running; at 8: what was asked for
if page == nil then error("no memory", 0) end
local wanted = ffi.cast("int64_t*", page) + 1
local told = false
local function ask()
  local n = tonumber(wanted[0])
  local ok, r
  if n >= BACK then ok, r = pcall(back, n - BACK) if ok then r = 0 end
  elseif n >= FOLLOW then ok, r = pcall(follow) if ok then r = 0 end
  elseif n >= PAINT then ok, r = pcall(paint, n - PAINT)
  elseif n >= PLACE then ok, r = pcall(settle, n - PLACE)
  elseif n >= 2 then return handles[n - 1] or 0
  else ok, r = pcall(find) end
  if ok then return r end
  if not told then
    told = true
    local f = io.open((os.getenv("TEMP") or ".") .. "\\vizion1y_kf_inside_error.txt", "w")
    if f then f:write(tostring(r)) f:close() end
  end
  return -1
end

-- in front of the main window's procedure: our message with wParam 0 is answered with a number (is it here?), with 1
-- ask() looks for the views and answers with the visible one (-2 = can't be used), with 2, 3, ... it goes through all views of that look (0 =
-- no more), with PLACE + a view it checks that view's place (0 and 1 = right, 3 = can't, others = put right), with PAINT + a view that comes
-- up or goes away that happens, with FOLLOW the sheets are looked at again (the panel came or left), with BACK what Windows
-- made black is drawn again. Every other message goes on untouched.
local L = ffi.cast(voidp, ffi.cast("uintptr_t", state))
local settop, pushvalue = address(LUA, "lua_settop"), address(LUA, "lua_pushvalue")
local pcallAt, tointeger = address(LUA, "lua_pcall"), address(LUA, "lua_tointeger")
local old = getLong(hwnd, -4)
if old == 0 then error("no window procedure", 0) end
local proc = code(function(add, add32, add64, call, b, jump)
  -- Every new size of the main window makes Windows push all windows in it a few pixels aside. Qt puts its own back, the
  -- sheet goes back from here, before the screen is drawn again (cut() only gets to it later)
  add(0x83, 0xFA, 0x47, 0x0F, 0x85) add32(0)                -- cmp edx, WM_WINDOWPOSCHANGED / jne other
  local from = #b
  add(0x48, 0x83, 0xEC, 0x68)                               -- sub rsp, 68h
  add(0x48, 0x89, 0x4C, 0x24, 0x40, 0x48, 0x89, 0x54, 0x24, 0x48)      -- mov [rsp+40h], rcx / mov [rsp+48h], rdx
  add(0x4C, 0x89, 0x44, 0x24, 0x50, 0x4C, 0x89, 0x4C, 0x24, 0x58)      -- mov [rsp+50h], r8 / mov [rsp+58h], r9
  add(0x48, 0xB9) add64(home) add(0x48, 0x8B, 0x09)         -- mov rcx, home / mov rcx, [rcx]
  add(0x31, 0xD2, 0x45, 0x31, 0xC0, 0x45, 0x31, 0xC9)       -- xor edx, edx / xor r8d, r8d / xor r9d, r9d
  add(0xC7, 0x44, 0x24, 0x20) add32(0) add(0xC7, 0x44, 0x24, 0x28) add32(0)
  add(0xC7, 0x44, 0x24, 0x30) add32(0x51D)                  -- NOSIZE, NOZORDER, NOREDRAW, NOACTIVATE, NOCOPYBITS, NOSENDCHANGING
  call(address(USER, "SetWindowPos"))                       -- SetWindowPos(sheet, 0, 0, 0, 0, 0, flags); no sheet: it only fails
  add(0x48, 0x8B, 0x44, 0x24, 0x58, 0xF6, 0x40, 0x20, 0x01) local same = jump(0x75)      -- mov rax, [rsp+58h] / test byte [rax+20h], SWP_NOSIZE / jnz same
  add(0x48, 0xB8) add64(sized) add(0xC6, 0x00, 0x01)        -- mov byte [sized], 1
  add(0x49, 0xB8) add32(0) add32(8) add(0x48, 0xB9) add64(hwnd) add(0xBA) add32(message)
  add(0x45, 0x31, 0xC9) call(SendMessage)                   -- SendMessage(main, message, BACK, 0)
  same()
  add(0x48, 0x8B, 0x4C, 0x24, 0x40, 0x48, 0x8B, 0x54, 0x24, 0x48)
  add(0x4C, 0x8B, 0x44, 0x24, 0x50, 0x4C, 0x8B, 0x4C, 0x24, 0x58)
  add(0x48, 0x83, 0xC4, 0x68)                               -- add rsp, 68h
  b[from - 3] = #b - from
  -- other:
  add(0x81, 0xFA) add32(message)                            -- cmp edx, message
  add(0x74, 0x0C)                                           -- je ours
  add(0x48, 0xB8) add64(old) add(0xFF, 0xE0)                -- jmp old
  -- ours:
  add(0x4D, 0x85, 0xC0)                                     -- test r8, r8
  add(0x75, 0x06)                                           -- jnz work
  add(0xB8) add32(0x4B46) add(0xC3)                         -- return 4B46h
  -- work:
  add(0x48, 0x83, 0xEC, 0x28)                               -- sub rsp, 28h
  add(0x48, 0xB8) add64(page)                               -- mov rax, page
  add(0x80, 0x38, 0x00)                                     -- cmp byte [rax], 0
  add(0x74, 0x07)                                           -- je go
  add(0x31, 0xC0, 0x48, 0x83, 0xC4, 0x28, 0xC3)             -- return 0
  -- go:
  add(0xC6, 0x00, 0x01)                                     -- mov byte [rax], 1
  add(0x4C, 0x89, 0x40, 0x08)                               -- mov [rax+8], r8
  local function withL() add(0x48, 0xB9) add64(L) end       -- mov rcx, L
  withL() add(0xBA) add32(1) call(settop)                   -- keep only ask()
  withL() add(0xBA) add32(1) call(pushvalue)
  withL() add(0x31, 0xD2, 0x41, 0xB8) add32(1) add(0x45, 0x31, 0xC9) call(pcallAt)
  withL() add(0xBA, 0xFF, 0xFF, 0xFF, 0xFF) call(tointeger)
  add(0x48, 0xB9) add64(page) add(0xC6, 0x01, 0x00)         -- mov byte [page], 0
  add(0x48, 0x83, 0xC4, 0x28, 0xC3)                         -- return its result
end)
setLong(hwnd, -4, ffi.cast(intptr, proc))
return ask
"""
INSIDE_NAME = "KeyframesPlus.Inside.%08x" % (zlib.crc32(INSIDE_JOB.encode("utf-8")) & 0xffffffff)
INSIDE_MARK = os.path.join(DATA_DIR, "inside.txt")


_inside = {"check": None}      # when to look if Resolve is still fine and the mark can go; 0 = no mark, None = not looked yet


def inside_install(c, h):
    """puts the helper into Resolve; answers "ready" or why not"""
    v = resolve_version()
    if not v:
        return "no version"
    mark, me = v + " " + INSIDE_NAME, str(_win.get("pid"))
    try:
        with open(INSIDE_MARK, encoding="utf-8") as fh:
            was = fh.read().rsplit(" ", 1)
        if was[0] == mark and was[1] != me:      # the same process is still there: it survived
            return "Resolve %s did not survive it last time" % v
    except (FileNotFoundError, IndexError):
        pass
    if int(h) >> 31:              # Windows' numbers for windows are 32 bits with a sign: no room for that in Lua's
        return "the number of Resolve's window is too big"
    if not button_idle(h):
        return "busy"
    with open(INSIDE_MARK, "w", encoding="utf-8") as fh:
        fh.write(mark + " " + me)
    try:
        tok = inside_send(c, h)
    except Hold:                  # nothing was sent
        os.remove(INSIDE_MARK)
        raise
    except Exception:
        _inside["check"] = now() + 0.3
        raise
    t0, lines = now(), None
    while lines is None and now() - t0 < 6.0:
        time.sleep(0.01)
        lines = lua_collect("inside", tok)
    r = lines[0].split("\t")[-1] if lines else "no answer"
    log.info("inside Fusion: %s", r)
    _inside["check"] = now() + 0.3
    return r


def inside_tick(h):
    """called with every dock answer: the mark goes as soon as Resolve is seen to go on"""
    if _inside["check"] is None:      # one that an earlier worker left behind, with this same Resolve still there
        try:
            with open(INSIDE_MARK, encoding="utf-8") as fh:
                _inside["check"] = now() + 0.3 if fh.read().rsplit(" ", 1)[-1] == str(_win.get("pid")) else 0.0
        except OSError:
            _inside["check"] = 0.0
    if _inside["check"] and now() > _inside["check"] and button_idle(h or 0):
        _inside["check"] = 0.0
        try:
            os.remove(INSIDE_MARK)
        except FileNotFoundError:
            pass


def inside_send(c, h):
    return lua_inside(c, "inside", "local HWND = %d\nlocal NAME = %r\nlocal JOB = [==[%s]==]\n" % (int(h), INSIDE_NAME, INSIDE_JOB) + HAND_LUA)


# ---------------- the switch between Spline and Keyframes+ ----------------
# An icon in the Spline view's toolbar that puts the panel in its place, at the same spot as the panel's own icon for the
# other way. viewswitch.lua is a helper that stays in Resolve, like the one above; viewswitch.js talks to it. Here it is
# only put in: once per worker, when the Fusion page is showing and nobody is dragging anything. It ends by itself when the
# panel is gone for a while.
# - It compares everything it needs from Fusion first. If something differs, there is no icon, here and in the panel.
# - SWITCH_MARK exists while it is being put in. Found by another Resolve process, that one did not survive it: this Resolve
#   version is left alone until the panel's next version.
SWITCH_DIR = os.path.dirname(os.path.abspath(__file__))
SWITCH_MARK = os.path.join(DATA_DIR, "view-switch.txt")
SWITCH_CLASS = "KeyframesPlus.ViewSwitch"
# state: "new" (to be done), "ask" (waiting for the answer), "check" (answered, does Resolve go on?), "done"
_switch = {"state": "new", "since": None, "tok": 0, "t": 0.0, "old": 0}


def switch_job():
    with open(os.path.join(SWITCH_DIR, "viewswitch.lua"), encoding="utf-8") as fh:
        job = fh.read()
    name = "%08x" % (zlib.crc32(job.encode("utf-8")) & 0xffffffff)
    icons = os.path.join(SWITCH_DIR, "icons", "").replace("\\", "/")
    return name, "local NAME, ICONS = [=[%s]=], [=[%s]=]\n%s" % (name, icons, job)


def switch_window():
    """the helper that is in Resolve already: its window and its version"""
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    find = u.FindWindowExW
    find.restype = wintypes.HWND
    h = find(wintypes.HWND(-3), None, SWITCH_CLASS, None)      # -3: windows that are only there for messages
    if not h:
        return None, ""
    b = ctypes.create_unicode_buffer(64)
    u.InternalGetWindowText(wintypes.HWND(h), b, 64)
    return h, b.value


def switch_tick(c, r):
    """called with every dock answer, never waits for the helper"""
    b = _switch
    if b["state"] == "done":
        return
    import ctypes
    from ctypes import wintypes
    t = now()
    try:
        if b["state"] == "new":
            held = any(ctypes.windll.user32.GetAsyncKeyState(k) & 0x8000 for k in (1, 2, 4))      # a mouse button: something may be dragged
            if held or r.get("page") != "fusion" or r.get("minimized") or not r.get("rh") or _button["state"] in ("ask", "check") or _inside["check"]:
                b["since"] = None
                return
            if b["since"] is None:
                b["since"] = t
            if t - b["since"] < 2.0:
                return
            name, job = switch_job()
            h, was = switch_window()
            if h and was == name:
                b["state"] = "done"
                return
            if h:                         # one of another version (after an update): it goes first
                b["old"] += 1
                if b["old"] > 5:
                    b["state"] = "done"
                    log.info("view switch: an older one stays")
                    return
                ctypes.windll.user32.PostMessageW(wintypes.HWND(h), 0x8002, 0, 0)
                b["since"] = None
                return
            if not button_idle(r["rh"]):
                b["since"] = None
                return
            b["state"] = "done"           # whatever happens below: only this one try
            v = resolve_version()
            if not v or int(r["rh"]) >> 31:
                return
            mark, me = v + " " + name, str(_win.get("pid"))
            try:
                with open(SWITCH_MARK, encoding="utf-8") as fh:
                    old = fh.read().rsplit(" ", 1)
                if old[0] == mark and old[-1] != me:
                    log.info("view switch: left out, Resolve %s did not survive it last time", v)
                    return
            except FileNotFoundError:
                pass
            with open(SWITCH_MARK, "w", encoding="utf-8") as fh:
                fh.write(mark + " " + me)
            try:
                b["tok"] = lua_inside(c, "switch", "local HWND = %d\nlocal NAME = 'KeyframesPlus.Switch'\nlocal JOB = [==[%s]==]\n" % (int(r["rh"]), job) + HAND_LUA)
            except Hold:                  # Resolve is busy, nothing was sent: later
                os.remove(SWITCH_MARK)
                b.update(state="new", since=None)
                raise
            b.update(state="ask", t=t)
        elif b["state"] == "ask":
            lines = lua_collect("switch", b["tok"])
            if lines is None and t - b["t"] < 10.0:
                return
            log.info("view switch: %s", lines[0].split("\t")[-1] if lines else "no answer")
            b.update(state="check", t=t)
        elif t - b["t"] > 3.0 and button_idle(r.get("rh") or 0):      # the icons are in and Resolve is still fine: the mark can go
            b["state"] = "done"
            os.remove(SWITCH_MARK)
    except Hold:
        raise
    except Exception as e:
        b["state"] = "done"
        log.warning("view switch: %s", e)


# ---------------- commands ----------------
def marker_colors(ms):
    # Fusion's comp markers have no colour: it lives on the Resolve markers they come from (timeline markers, or
    # markers on the comp's clip). Those use another frame base, so the offset is found by matching name + duration.
    need = [m for m in ms if not m["color"]]
    if not need:
        return
    current_item_id()
    same_len = lambda a, b: a == b or (a <= 1 and b <= 1)   # a single marker is 0 frames in Fusion, 1 in Resolve
    for owner in (_item["tl"], _item["it"]):
        try:
            src = owner.GetMarkers() or {}
        except Exception:
            continue
        rm = {}
        for k, v in src.items():
            try:
                rm[int(round(float(k)))] = v
            except Exception:
                pass
        votes = {}
        for m in need:
            for f, v in rm.items():
                if v.get("name", "") == m["name"] and same_len(float(v.get("duration", 1) or 0), float(m["d"] or 0)):
                    o = f - int(round(float(m["t"])))
                    votes[o] = votes.get(o, 0) + 1
        if not votes:
            continue
        off = max(votes, key=votes.get)
        for m in need:
            v = rm.get(int(round(float(m["t"]))) + off)
            if v and not m["color"] and v.get("color"):
                m["color"] = v["color"]
        need = [m for m in need if not m["color"]]
        if not need:
            break
    for m in ms:
        if not m["color"]:
            m["color"] = "Blue"


_clip = {"key": None, "mine": False, "ratio": 1.0}


def clip_markers(c, rng, have):
    # The markers on the comp's clip: Fusion only hands over the timeline's. Their frames count from the start of the
    # clip's media, in frames of the timeline; the comp counts in frames of the media.
    iid, it = current_item_id(), _item["it"]
    if not it or not rng or None in rng[2:4]:
        return []
    src = it.GetMarkers()
    if not src:
        return []
    off, dur, first = float(it.GetLeftOffset() or 0), float(it.GetDuration() or 0), None
    try:
        first = it.GetSourceStartFrame()      # None: a Fusion composition, it has no media
    except Exception:
        pass
    key = (iid, comp_tag(c), first, off, dur, rng[2], rng[3])
    if key != _clip["key"]:
        mine = any(comp_tag(it.GetFusionCompByIndex(i + 1)) == key[1] for i in range(int(it.GetFusionCompCount() or 0)))
        ratio = 1.0
        if first is not None and dur > 1:
            try:
                ratio = float(it.GetMediaPoolItem().GetClipProperty("FPS")) / float(_item["tl"].GetSetting("timelineFrameRate"))
                real = (float(it.GetSourceEndFrame()) - first + 1) / dur
                if real > 0 and abs(real - ratio) * dur > 2:      # another speed
                    ratio = real
            except Exception:
                pass
        _clip.update(key=key, mine=mine, ratio=ratio)
    if not _clip["mine"]:
        return []
    r = _clip["ratio"]
    start = off if first is None else float(first)
    if abs((rng[3] - rng[2]) - (dur - 1) * r) <= 2 * r:      # the comp shows the whole clip: its range starts there
        start = rng[2]
    ms = []
    for k, v in src.items():
        f, d = float(k) - off, float(v.get("duration") or 1)
        if not 0 <= f < dur:       # in a part of the media that is cut off
            continue
        m = {"t": start + round(f * r), "d": round(d * r) if d > 1 else 0.0, "name": v.get("name") or "", "color": v.get("color") or "Blue"}
        if not any(x["name"] == m["name"] and x["t"] is not None and abs(x["t"] - m["t"]) < 1 for x in have):
            ms.append(m)
    return ms


SEL_LUA = r"""
for _, t in ipairs(sortedvals(comp:GetToolList(true))) do
  local n = t:GetAttrs().TOOLS_Name
  if n then out[#out + 1] = esc(n) end
end
"""


def apply_sel(sel, res):
    sel = sorted(sel)   # both ways of reading it give the same list, so switching between them is no change
    if sel != S.sel:
        S.sel = sel
        res["sel"] = sel
        known = set(x["name"] for x in S.tools)
        if any(n not in known for n in sel):   # a renamed or new tool the last scan missed: rescan
            S.count_sig = None
            S.t_struct = 0.0     # ...right away, in this tick


def meta_apply(c, lines, t, res):
    cs, rng, ms = None, None, []
    for ln in lines:
        p = ln.split("\t")
        if p[0] == "C" and len(p) >= 5:
            cs = (int(p[1]), int(p[2]), p[3], p[4])
        elif p[0] == "R" and len(p) >= 5:
            rng = [num(x) for x in p[1:5]]
        elif p[0] == "M" and len(p) >= 5:
            ms.append({"t": num(p[1]), "d": num(p[2]), "name": p[3], "color": p[4] or None})
    if cs is not None and S.scan_wait is None:
        if cs != S.count_sig:
            S.scan = None
            scan_start(c, t, S.count_sig is not None)
    if S.meta_send or t - S.t_marks > 1.0:
        quiet = S.playing and not S.meta_send      # while Fusion plays every question to Resolve takes long: the page keeps its markers
        S.t_marks = t
        if rng is not None:
            res["range"] = rng
        if quiet:
            return
        try:
            marker_colors(ms)
        except Exception:
            pass
        try:
            ms += clip_markers(c, rng, ms)
        except Exception:
            pass
        ms.sort(key=lambda x: x["t"] if x["t"] is not None else 0)
        res["markers"] = ms
        S.meta_send = False      # only now: a dialog can end this pass before (Hold)


def tick(m, res):
    t = now()
    # Nobody did anything in Resolve or the panel for a moment (main.js watches the mouse and keyboard), or the panel is
    # not on screen: nothing changes by itself, so only look now and then. News from Fusion (a script, a control
    # surface) ends that at once.
    idle = bool(m.get("idle") or m.get("hidden")) and not (S.force or S.playing or m.get("tlNow") or m.get("busy")) \
        and (m.get("hidden") or t - S.t_change > 1.0)
    res["idle"] = idle
    slow = idle and t - S.t_idle > 2.0      # the slow looks all happen in the same tick, once every two seconds
    if slow:
        S.t_idle = t
    # while Fusion plays every call into it waits for its busy thread (5-50 ms): the comp and its name can't change
    # without playback stopping, so check them once a second then, and keep the tick to the calls the playhead needs
    gate(resolve_window())
    if (S.playing or idle) and S.comp is not None and t - S.t_comp < 1.0:
        c = S.comp
    else:
        c = get_comp()
        S.t_comp = t
    if c is None:
        S.playing = False
        res["comp"] = None
        return
    if S.force:
        idle = slow = res["idle"] = False      # another comp
    res["time"] = c.CurrentTime
    if res["time"] is None:       # a comp that is gone answers nothing
        del res["time"]
        comp_gone("no time")
        raise Hold()
    res["comp"] = S.comp_name
    if res["time"] != S.time:
        S.time = res["time"]; S.t_change = t
    try:
        S.playing = bool(c.IsPlaying())
        res["playing"] = S.playing
    except Exception:
        pass
    # Fusion's selection, by one Lua pass inside Fusion that a later tick picks up. Read from here it cost a round trip
    # per selected tool (200 selected = 100-200 ms, longer while Fusion plays), which starved the playhead, and the
    # tool table GetToolList hands to Python is never freed (see KEYS_LUA).
    if S.sel_wait is not None:
        lines = lua_collect("sel", S.sel_wait[0])
        if lines is not None or t - S.sel_wait[1] > 1.0:   # a pass that never answers is asked again
            S.sel_wait = None
            if lines is not None:
                apply_sel([n for n in lines if n], res)
    if S.sel_wait is None and (slow if idle else S.force or t - S.t_sel > (0.25 if S.playing else 0.1)):
        S.t_sel = t
        try:
            S.sel_wait = (lua_request(c, "sel", SEL_LUA), t)
        except Exception:
            pass
    # undo / redo in Fusion itself (the panel's own is handled right away)
    if S.trims and not S.playing and t - S.t_trims > (1.0 if idle else 0.25):
        S.t_trims = t
        trim_sync(c)
    # structure: Lua passes, each requested now and picked up by a later tick (never blocks the tick)
    if S.force:
        S.meta_send = True
        S.scan = None
        scan_start(c, t)
    elif S.scan_wait is not None and scan_tick(c, t):
        S.kids_due = True
        par_apply()
        if S.par is not None or not group_names():      # a comp's first list waits for its groups, or it would jump
            res["struct"] = S.tools
        S.t_tl = 0.0             # the bars of new tools right away
        fresh = [n for n in S.splines if n not in S.sent]
        if fresh:
            refresh_keys(fresh, res)
    # tool counts (a change starts a rescan), frame range and markers: one Lua pass every half second
    if S.meta_wait is not None:
        lines = lua_collect("meta", S.meta_wait[0])
        if lines is not None or t - S.meta_wait[1] > 2.0:
            S.meta_wait = None
            if lines is not None:
                meta_apply(c, lines, t, res)
    if S.meta_wait is None and (slow if idle and S.count_sig is not None else S.force or t - S.t_struct > 0.5):
        S.t_struct = t
        try:
            S.meta_wait = (lua_request(c, "meta", LUA_G + META_LUA), t)
        except Exception:
            pass
    visible = [n for n in (m.get("visible") or []) if n in S.splines]
    if S.force:
        refresh_keys(list(S.splines), res, force=True)
    elif S.playing:
        # playing doesn't change keys, and each curve read waits for Fusion's busy thread: two curves per tick at most
        # (all of them in one tick held the playhead up to ~170 ms), the visible ones first
        if t - S.t_keys > 0.1:
            S.t_keys = t
            order = visible + [n for n in sorted(S.splines) if n not in visible]
            if order:
                k = S.rr_play % len(order)
                refresh_keys(order[k:k + 2], res)
                S.rr_play = k + 2
    elif slow if idle else t - S.t_keys > max(0.12, S.cost.get("keys", 0.0) * 0.008):
        # visible curves: ~8 reads a second, fewer when a read takes long (at most ~1/8 of Fusion's time)
        S.t_keys = t
        refresh_keys(visible, res)
    if not S.force and not S.playing:
        # the rest round-robin, a few per tick; when things go quiet one more full round, then only now and then
        seen = set(visible)
        others = [n for n in sorted(S.splines) if n not in seen]
        if not idle:
            S.rr_left = len(others)
        if others and (slow if idle and S.rr_left <= 0 else t - S.t_rr > 0.25):
            S.t_rr = t
            S.rr_left -= 8
            k = S.rr_index % len(others)
            refresh_keys(others[k:k + 8], res)
            S.rr_index = k + 8
    if S.force or t - S.t_slow > 1.0:
        lua_errors()
    if S.force or t - S.t_slow > (5.0 if idle else 1.0):
        S.t_slow = t
        try:
            fps = c.GetPrefs("Comp.FrameFormat.Rate")
            if fps:
                res["fps"] = float(fps)
        except Exception:
            pass
    keys_tick(c, t, res)
    kids_tick(c, t, res)
    tl_tick(c, m, t, res)
    spare_tick(c, m, t)
    warm_tick(c, m, t, res)
    collect_flags(res)
    request_flags(c)
    S.force = False
    if any(k in res for k in ("struct", "keys", "sel", "tl")):
        S.t_change = t
    # an answer from Fusion is still due: the panel looks again right away instead of at the next slow check
    res["due"] = any(x is not None for x in (S.sel_wait, S.scan_wait, S.keys_wait, S.meta_wait, S.tl_wait, S.flags_wait, S.warm_wait, S.spare_wait, S.kids_wait)) \
        or bool(S.keys_want or S.flags_pending)


def apply_trim(c, m):
    t = c.FindTool(m["tool"])
    if t is None:
        raise RuntimeError("tool not found")
    if m.get("gen"):
        t.SetInput("GlobalIn", float(m["s"]))
        t.SetInput("GlobalOut", float(m["e"]))
    else:
        s, e = float(m["s"]), float(m["e"])
        # untrimmed is stored as +-1e9, an end frame E as E + 0.9999
        t.SetAttrs({"TOOLNT_EnabledRegion_Start": {1: s}, "TOOLNT_EnabledRegion_End": {1: e if abs(e) >= 1e8 else e + 0.9999}})


def kids_of(c, name):
    # the tools inside a group or macro, those in nested groups included (modifiers and curves are left to the panel,
    # which only uses names it has a bar for)
    out, todo = [], [c.FindTool(name)]
    while todo:
        t = todo.pop()
        for k in ((t.GetChildrenList() or {}) if t is not None else {}).values():
            out.append(attr(k, "TOOLS_Name"))
            if attr(k, "TOOLS_RegID") in GROUPS:
                todo.append(k)
    return out


# Trims and Fusion's undo. Fusion records nothing for a trim: undo passes over it and takes back the edit before it, and
# Resolve does not store it when saving. So a commit also changes a marker, which Fusion does record: the number of
# spaces at the end of a tool's End Render Script (blank, so it does nothing). When undo or redo changes the marker,
# from the panel or from Fusion itself, trim_sync puts the trims of that step back.
MARK = "EndRenderScript"
MARK_MAX = 16


def region(t):
    return [float(t.GetAttrs(k)[1]) for k in ("TOOLNT_EnabledRegion_Start", "TOOLNT_EnabledRegion_End")]


def mark_of(t):
    v = t.GetInput(MARK) if t is not None else None
    return v if isinstance(v, str) else None


def step_tool(c, step, n):
    # by object, so a rename (or its undo) in between doesn't matter; by name when the tool was deleted and brought back
    t = step["tools"].get(n)
    return t if t is not None and attr(t, "TOOLS_Name") else c.FindTool(n)


def step_regions(c, step, which):
    for n, r in step[which].items():
        t = step_tool(c, step, n)
        if t is not None:
            t.SetAttrs({"TOOLNT_EnabledRegion_Start": {1: r[0]}, "TOOLNT_EnabledRegion_End": {1: r[1]}})


def trim_step(c, trims):
    # Changes the marker for a commit's trims; returns what trim_done needs. It has to come before the trims: an input
    # write right after a trim can be ignored by Resolve, which then stores nothing of that comp any more until the
    # project is opened again (random, seen in Resolve 21.1.1). Generator extents are inputs, Fusion records those.
    step = {"mark": None, "tools": {}, "old": {}, "new": {}}
    for tr in trims:
        t = None if tr.get("gen") else c.FindTool(tr["tool"])
        if t is not None:
            step["tools"][tr["tool"]] = t
            step["old"][tr["tool"]] = region(t)
    for n, t in step["tools"].items():
        v = mark_of(t)
        if v is None:
            continue
        base = v.rstrip(" ")
        new = base + " " * ((len(v) - len(base)) % MARK_MAX + 1)
        t.SetInput(MARK, new)
        if mark_of(t) == new:
            step.update(mark=n, before=v, after=new)
            break
    return step


def trim_done(c, step):
    if step["mark"] is None:
        return
    step["new"] = dict((n, region(t)) for n, t in step["tools"].items())
    h = S.trims.setdefault(S.comp_name, {"log": [], "pos": 0})
    del h["log"][h["pos"]:]
    h["log"].append(step)
    del h["log"][:-200]
    h["pos"] = len(h["log"])


def trim_sync(c):
    # Which logged steps did undo / redo pass? Steps are undone last first, so the marker of the next step each way
    # tells. If it moved on by several steps at once, the steps of other tools in between were passed too.
    h = S.trims.get(S.comp_name)
    if not h or not h["log"]:
        return
    log = h["log"]

    def look(step):
        t = step_tool(c, step, step["mark"])
        return mark_of(t), attr(t, "TOOLS_Name") if t is not None else None

    def same(step, name):
        return look(step)[1] == name
    changed = False
    while h["pos"] > 0:
        top = log[h["pos"] - 1]
        v, name = look(top)
        if v is None or v == top["after"]:
            break
        k = next((i for i in range(h["pos"] - 1, -1, -1) if log[i]["before"] == v and same(log[i], name)), None)
        if k is None:
            break
        for st in reversed(log[k:h["pos"]]):
            step_regions(c, st, "old")
        h["pos"] = k
        changed = True
    while not changed and h["pos"] < len(log):
        nxt = log[h["pos"]]
        v, name = look(nxt)
        if v is None or v == nxt["before"]:
            break
        k = next((i for i in range(len(log) - 1, h["pos"] - 1, -1) if log[i]["after"] == v and same(log[i], name)), None)
        if k is None:
            break
        for st in log[h["pos"]:k + 1]:
            step_regions(c, st, "new")
        h["pos"] = k + 1
        changed = True
    if changed:
        S.tl_sig = None


def set_trims(c, writes):
    # live preview while dragging: no undo entry (the commit on release records the step)
    c.StartUndo("Keyframes+ trim preview")
    try:
        for m in writes:
            apply_trim(c, m)
    finally:
        c.EndUndo(False)
    S.tl_sig = None


# Live preview while dragging (setkeys) and the silent restore before a commit. ACCEPTED EXCEPTION to the
# "no SetKeyFrames replace mode / DeleteKeyFrames" rule (2026-12-20): these writes run inside
# EndUndo(False) and leave no undo entry; on release commit() records the net change as one undo-safe step.
# Never use this path for a final edit.
def write_keys(c, m):
    sp = S.splines.get(m["s"])
    if sp is None:
        sp = c.FindTool(m["s"])
        if sp is None:
            raise RuntimeError("spline %s not found" % m["s"])
        S.splines[m["s"]] = sp
    d = {}
    fl_cache = {}
    for k in m["keys"]:
        t, v = float(k[0]), float(k[1])
        e = {1: v}
        if k[2] is not None:
            e["LH"] = {1: float(k[2]), 2: float(k[3])}
        if k[4] is not None:
            e["RH"] = {1: float(k[4]), 2: float(k[5])}
        if len(k) > 6 and k[6]:
            fl_cache[str(t)] = list(k[6])
        d[t] = e
    sp.SetKeyFrames(d, True)
    after = sorted((sp.GetKeyFrames() or {}).keys())
    sent = sorted(d.keys())
    # Fusion's replace mode keeps the spline's earliest key: delete any key that was not sent
    stray = [t for t in after if not any(abs(t - x) < 1e-6 for x in sent)]
    for t in stray:
        try:
            sp.DeleteKeyFrames(t)
        except Exception:
            pass
    if stray:
        sp.SetKeyFrames(d, True)      # deleting a key gave its neighbours other handles (an undo would bring those back)
    fd = dict((float(k[0]), {1: float(k[1]), "Flags": dict((f, True) for f in k[6] if not str(f).startswith("__"))})
              for k in m["keys"] if len(k) > 6 and k[6])
    if fd:
        sp.SetKeyFrames(fd, False)
    S.flags[m["s"]] = fl_cache


# ---------------- commit: one undoable Fusion step per panel action ----------------
# Fusion's undo restores adds, value/handle/flag writes (merge) and AdjustKeyFrames moves cleanly, but not deletes
# or replace writes. So: optionally restore the starting state silently, then express the net change as
# delete-via-neighbour (moving a key onto another key removes it, undoably), collision-safe moves, then merge writes.
EPS = 1e-3


def key_entry(k):
    # value + handles only: Fusion ignores Flags in a write that also carries handles
    e = {1: float(k[2])}
    if k[3] is not None:
        e["LH"] = {1: float(k[3]), 2: float(k[4])}
    if k[5] is not None:
        e["RH"] = {1: float(k[5]), 2: float(k[6])}
    return e


def flag_entries(final):
    d = {}
    for k in final:
        fl = [f for f in (k[7] or []) if not str(f).startswith("__")]
        if fl:
            d[float(k[1])] = {1: float(k[2]), "Flags": dict((f, True) for f in fl)}
    return d


def put(sp, d, before=None):
    # A merge write that is sure to arrive. Fusion drops the first one on a curve that a redo brought back (deleted and
    # made again in a step that was undone and redone, see rebuild_spline): no error, nothing changes, the next one
    # works (measured, Resolve 21.1.1). So look, and write again when nothing changed. Key types don't show here, see
    # flags_arrived. before: the keys as they are, when the caller has just read them.
    if before is None:
        before = sp.GetKeyFrames() or {}
    sp.SetKeyFrames(d, False)
    if (sp.GetKeyFrames() or {}) == before:
        sp.SetKeyFrames(d, False)


def flags_arrived(c, todo):
    # the same for writes that only change key types, all curves of an edit in one look. todo: [(name, sp, entries)]
    if not todo:
        return
    lines = lua_wait(c, "types", LOCK_LUA + TYPES_LUA % ",".join(json.dumps(n) for n in dict.fromkeys(x[0] for x in todo)))
    got = {}
    for ln in lines or []:
        p = ln.split("\t")
        if p[0] == "C":
            got[p[1]] = []
        elif p[0] == "F" and len(p) >= 4:
            got[p[1]].append((float(p[2]), _types(p[3].split(","))))
    for n, sp, d in todo:
        if n not in got:
            continue      # not read: leave it
        # a dropped write loses all of it; one that arrived is not repeated, it would disturb the keys next to it
        if not any(_types(e["Flags"]) == f for t, e in d.items() for x, f in got[n] if abs(x - t) < EPS):
            sp.SetKeyFrames(d, False)


TYPES_LUA = r"""
for _, n in ipairs({%s}) do
  local s = comp:FindTool(n)
  if s then out[#out + 1] = "C\t" .. n end
  for _, x in ipairs(s and keyflags(s, n) or {}) do
    local fl = {}
    for k, v in pairs(x[2]) do if v then fl[#fl + 1] = k end end
    out[#out + 1] = "F\t" .. n .. "\t" .. string.format("%%.17g", x[1]) .. "\t" .. table.concat(fl, ",")
  end
end
"""


def write_flags(sp, final, at=None):
    # at: frame -> the time Fusion actually holds for that key (moves can leave it a hair off)
    d = flag_entries(final)
    if at:
        d = dict((at.get(t, t), e) for t, e in d.items())
    if d:
        sp.SetKeyFrames(d, False)
    return d


def cur_times(sp):
    return sorted((sp.GetKeyFrames() or {}).keys())


def move_key(sp, a, b):
    if abs(a - b) > 1e-9:
        sp.AdjustKeyFrames(a - EPS, a + EPS, b - a, 0.0, "offset", 0.0, 0.0)


def rebuild_spline(c, sp, name, final):
    # deletes / flag removals: Fusion's undo cannot restore those on a curve, but it restores a deleted and
    # re-created curve. So replace the whole curve in this undo step: disconnect, delete, create, reconnect.
    targets = []
    ol = sp.GetOutputList() or {}
    for k in sorted(ol):
        for inp in (ol[k].GetConnectedInputs() or {}).values():
            try:
                targets.append((inp.GetTool(), inp.GetAttrs("INPS_ID")))
            except Exception:
                pass
    if not targets:
        raise RuntimeError("curve %s is not connected" % name)
    for tool_, iid in targets:
        tool_.ConnectInput(iid, None)
    sp.Delete()
    if not final:
        S.splines.pop(name, None)      # no keys left: the control is static now
        return None
    # AddModifier keys the current frame: put the playhead on a frame that gets a key anyway
    t_saved = c.CurrentTime
    first_t = float(sorted(k[1] for k in final)[0])
    if abs(t_saved - first_t) > 1e-9:
        c.CurrentTime = first_t
    try:
        tool0, id0 = targets[0]
        tool0.AddModifier(id0, "BezierSpline")
        nsp = getattr(tool0, id0).GetConnectedOutput().GetTool()
    finally:
        if abs(t_saved - first_t) > 1e-9:
            c.CurrentTime = t_saved
    nsp.SetAttrs({"TOOLS_Name": name})
    nsp.SetKeyFrames(dict((float(k[1]), key_entry(k)) for k in final), False)
    write_flags(nsp, final)
    for tool_, iid in targets[1:]:
        tool_.ConnectInput(iid, nsp)
    S.splines[attr(nsp, "TOOLS_Name") or name] = nsp
    S.count_sig = None
    return nsp


def commit_spline(c, it):
    # it: {s, orig: [[uid, t, v, lt, lv, rt, rv, flags]...], final: [[uid|None, t, ...]...]}
    # looked up again: an undo or redo just before can have replaced the curve by another one of the same name
    sp = c.FindTool(it["s"])
    if sp is None:
        raise RuntimeError("spline %s not found" % it["s"])
    S.splines[it["s"]] = sp
    orig = {k[0]: k for k in it["orig"] if k[0] is not None}
    final = it["final"]
    fmap = {k[0]: k for k in final if k[0] is not None}
    gone = [uid for uid in orig if uid not in fmap]
    lost_flags = [uid for uid, ok in orig.items() if uid in fmap and set(ok[7] or []) - set(fmap[uid][7] or [])]
    # Fusion cannot change the handles of a key that keeps a flag (a handle write drops the flag, writing the flag
    # again restores the old handles): such keys need a fresh curve too
    def hdiff(a, b):
        return any((x is None) != (y is None) or (x is not None and abs(float(x) - float(y)) > 1e-7) for x, y in zip(a[3:7], b[3:7]))
    flag_handles = [uid for uid, fk in fmap.items() if uid in orig and [f for f in (fk[7] or []) if not str(f).startswith("__")] and hdiff(orig[uid], fk)]
    if gone or lost_flags or flag_handles:
        nsp = rebuild_spline(c, sp, it["s"], final)
    else:
        # only moves / adds / value changes: fine-grained and undoable.
        # Moves go onto free frames only; swaps use a temporary frame.
        pend = [[orig[uid][1], fk[1]] for uid, fk in fmap.items() if uid in orig and abs(orig[uid][1] - fk[1]) > 1e-9]
        guard = 0
        while pend and guard < 1000:
            guard += 1
            occ = cur_times(sp)
            done = False
            for p in pend:
                if not any(abs(x - p[1]) < EPS for x in occ):
                    move_key(sp, p[0], p[1]); pend.remove(p); done = True
                    break
            if not done:
                p = pend[0]
                tmp = max(occ + [x[1] for x in pend]) + 1000.0 + guard
                move_key(sp, p[0], tmp); p[0] = tmp
        # Fusion quirk: writing a key that already exists makes Fusion recalculate the facing handles of its
        # neighbours from an internal direction, so handle writes on existing keys undo each other. Keys created
        # fresh (new keys, or a rebuilt curve) are fine. So: if an existing key needs other handles than Fusion
        # now has (after the moves, which keep the ease on their own), rebuild the curve; otherwise only write
        # what is new or changed in value.
        cur = sp.GetKeyFrames() or {}
        def hclose(e, x, y):
            if x is None:
                return not e
            return bool(e) and abs(e.get(1) - float(x)) <= 1e-4 + 1e-5 * abs(float(x)) and abs(e.get(2) - float(y)) <= 1e-6 + 1e-5 * abs(float(y))
        # look keys up by nearest time: after AdjustKeyFrames a + (b - a) need not be exactly b, and a write at the
        # exact frame would then add a near-duplicate key
        ckeys = sorted(cur.keys())
        at = {}
        def held(t):
            for x in ckeys:
                if abs(x - t) < 1e-6:
                    return x
            return None
        need_rebuild, d = False, {}
        for k in final:
            x = held(float(k[1]))
            if x is not None:
                at[float(k[1])] = x
            e = cur.get(x) if x is not None else None
            if e is None:
                d[float(k[1])] = key_entry(k)       # new key: a fresh write is safe
                continue
            if not (hclose(e.get("LH"), k[3], k[4]) and hclose(e.get("RH"), k[5], k[6])):
                need_rebuild = True
                break
            if abs((e.get(1) or 0.0) - float(k[2])) > 1e-9:
                d[x] = {1: float(k[2])}  # value only, handles stay
        if need_rebuild:
            nsp = rebuild_spline(c, sp, it["s"], final)
        else:
            if d:
                put(sp, d, cur)
            # key types: only where they change (every write to an existing key disturbs its neighbours)
            fd = write_flags(sp, [k for k in final if k[0] is None or k[0] not in orig
                                  or set(k[7] or []) != set(orig[k[0]][7] or [])], at)
            if fd and not d:
                S.flags_look.append((it["s"], sp, fd))
            nsp = sp
    S.flags[it["s"]] = dict((str(float(k[1])), list(k[7])) for k in final if k[7])
    S.sent.pop(it["s"], None)
    S.flags_pending.add(it["s"])


# ---------------- Path modifier curves (see add_mod_rows) ----------------
# Measured in Resolve 21.1.1 on a Path's Displacement curve: keys locked to the path's points (LockedY) are bound to
# those points, not to their order. Undo-safe there: AdjustKeyFrames moves (both kinds, past each other too), value
# writes of free keys, handle writes (they keep LockedY but drop Linear / Step), new free keys, and a new locked key
# by keying the driven control (Center) at a frame. NOT safe: SetKeyFrames replace mode or DeleteKeyFrames (undo
# collapses the path to one point), rebuilding the curve with AddModifier (disconnecting the Displacement unlocks every
# point) and any Flags write on a locked key (it drops LockedY; Fusion then re-pairs keys and points).
# Deleting keys and key types of locked keys go through path_swap instead: a copy of the curve (SaveSettings, edited)
# is pasted and connected in place of the old one in the same undo step, without disconnecting the path first. The
# copy keeps every flag (LockedY too), and Fusion's undo brings the old curve back exactly.

PKEYS_LUA = r"""
local n = %s
local s = comp:FindTool(n)
if s then
  local k = s:GetKeyFrames() or {}
  local fls = keyflags(s, n)
  for t, e in pairs(k) do
    if type(t) == "number" then
      local fl = ""
      for _, x in ipairs(fls) do
        if math.abs(x[1] - t) < 1e-6 then
          local a = {} for fk, fv in pairs(x[2]) do if fv and string.sub(fk, 1, 2) ~= "__" then a[#a + 1] = fk end end
          fl = table.concat(a, ",")
        end
      end
      local v, lh, rh = e, {}, {}
      if type(e) == "table" then v = e[1] lh = e.LH or {} rh = e.RH or {} end
      out[#out + 1] = table.concat({"K", g(t), g(v), g(lh[1]), g(lh[2]), g(rh[1]), g(rh[2]), fl}, "\t")
    end
  end
else
  out[#out + 1] = "X"
end
"""


PATH_POS_LAST = "A path keeps at least one point: remove the Path modifier to delete them all"
PATH_ONTO_POS = "A key can't replace a Position key: delete the Position key first"

PSWAP_LUA = r"""
local n = %s
local drop = {%s}
local types = {%s}
local points = {%s}
local ispath = {PolyPath = true, Path = true}   -- see PATH_IDS
local function near(a, b) return math.abs(a - b) < 1e-6 end
local d = comp:FindTool(n)
local st = d and d:SaveSettings()
local tl = st and st.Tools and st.Tools[n]
if not (tl and type(tl.KeyFrames) == "table") then
  out[#out + 1] = "X"
else
  -- a deleted Position key takes its point off the path: the locked keys in order of value are the path's points
  local idx, lk = {}, {}
  if #points > 0 then
    for t, e in pairs(tl.KeyFrames) do
      if type(t) == "number" and type(e) == "table" and type(e.Flags) == "table" and e.Flags.LockedY then lk[#lk + 1] = {t, e[1]} end
    end
    table.sort(lk, function(a, b) return a[2] < b[2] end)
    for _, pt in ipairs(points) do
      for i, x in ipairs(lk) do if near(x[1], pt) then idx[#idx + 1] = i end end
    end
    table.sort(idx, function(a, b) return a > b end)
  end
  local kf = {}
  for t, e in pairs(tl.KeyFrames) do
    local keep = true
    for _, x in ipairs(drop) do if type(t) == "number" and near(x, t) then keep = false end end
    if keep then
      for _, x in ipairs(types) do
        if type(t) == "number" and type(e) == "table" and near(x[1], t) then
          local fl = {}
          for a, b in pairs(type(e.Flags) == "table" and e.Flags or {}) do fl[a] = b end
          fl.Linear = nil fl.StepIn = nil fl.StepOut = nil
          for _, f in ipairs(x[2]) do fl[f] = true end
          e.Flags = fl
        end
      end
      kf[t] = e
    end
  end
  tl.KeyFrames = kf
  local targets, old, others = {}, {d}, {}
  local function inputs_of(tool, list)
    for _, o in pairs(tool:GetOutputList() or {}) do
      for _, inp in pairs(o:GetConnectedInputs() or {}) do list[#list + 1] = {inp:GetTool(), inp:GetAttrs().INPS_ID} end
    end
  end
  inputs_of(d, targets)
  local kind = "BezierSpline"
  if #points > 0 then
    -- the path is replaced too, by a copy without those points (its PolyLine can't be written as an input).
    -- Fusion's paste renames the copy's curve after the copy, and the copy's Displacement follows it.
    -- the path is the one Path the curve drives; other inputs the curve drives (a shared curve) follow the copy
    local p = nil
    for _, x in ipairs(targets) do
      if ispath[x[1]:GetAttrs().TOOLS_RegID] then
        if p then p = false end
        if p == nil then p = x[1] end
      else
        others[#others + 1] = x
      end
    end
    local pa = p and p:GetAttrs()
    local pn = pa and pa.TOOLS_Name
    local ps = p and p:SaveSettings()
    local pl = ps and ps.Tools[pn] and ps.Tools[pn].Inputs and ps.Tools[pn].Inputs.PolyLine
    local pts = pl and pl.Value and pl.Value.Points
    if not pts or #idx ~= #points or #pts - #idx < 1 then
      st = nil
    else
      for _, i in ipairs(idx) do table.remove(pts, i) end
      -- Fusion keeps the remaining Position keys' values (where along the path each point is) as they were: measure
      -- them again like Fusion does (length along the path's bezier segments, 0 at the first point, 1 at the end)
      local function bez(a, b, c2, d2, u) local v = 1 - u return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c2 + u * u * u * d2 end
      local function seglen(p0, p1)
        local ax, ay, dx, dy = p0.X or 0, p0.Y or 0, p1.X or 0, p1.Y or 0
        local bx, by = ax + (p0.RX or 0), ay + (p0.RY or 0)
        local cx, cy = dx + (p1.LX or 0), dy + (p1.LY or 0)
        local len, px, py = 0, ax, ay
        for k = 1, 64 do
          local u = k / 64
          local x, y = bez(ax, bx, cx, dx, u), bez(ay, by, cy, dy, u)
          len = len + math.sqrt((x - px) ^ 2 + (y - py) ^ 2)
          px, py = x, y
        end
        return len
      end
      local cum = {0}
      for i = 2, #pts do cum[i] = cum[i - 1] + seglen(pts[i - 1], pts[i]) end
      local total = cum[#pts]
      if pl.Value.Closed and #pts > 1 then total = total + seglen(pts[#pts], pts[1]) end
      local rest = {}
      for _, x in ipairs(lk) do
        local gone = false
        for _, pt in ipairs(points) do if near(x[1], pt) then gone = true end end
        if not gone then rest[#rest + 1] = x[1] end
      end
      if #rest == #pts and total > 0 then
        for i, t in ipairs(rest) do
          for kt, e in pairs(kf) do
            if type(kt) == "number" and near(kt, t) and type(e) == "table" then
              local dv = cum[i] / total - e[1]   -- the handles (absolute here) move with the key
              e[1] = e[1] + dv
              if type(e.LH) == "table" and e.LH[2] then e.LH[2] = e.LH[2] + dv end
              if type(e.RH) == "table" and e.RH[2] then e.RH[2] = e.RH[2] + dv end
            end
          end
        end
      end
      -- the curve first, then the path (so the path loads with its curve there)
      local ptab = ps.Tools[pn]
      ps.Tools[pn] = nil
      ps.Tools[n] = tl
      -- the path alternates between its name with and without "_<number>" (the old one must stay free for undo)
      local base = string.gsub(pn, "_%%d+$", "")
      if base ~= pn and base ~= "" and not comp:FindTool(base) then pn = base end
      ps.Tools[pn] = ptab
      st = ps
      targets = {}
      inputs_of(p, targets)
      old[#old + 1] = p
      kind = "Path"
    end
  else
    -- the copy can't take the old name: Fusion's undo brings the old curve back under its name only while that name
    -- is free. So the curve alternates between its name with and without a number at the end.
    local base = string.gsub(n, "%%d+$", "")
    if base ~= n and base ~= "" and not comp:FindTool(base) then
      st.Tools[base] = tl
      st.Tools[n] = nil
    end
  end
  if not st or #targets == 0 then
    out[#out + 1] = "X"
  else
    local had = {}
    for _, t in pairs(comp:GetToolList(false) or {}) do had[t:GetAttrs().TOOLS_Name] = true end
    comp:Paste(st)
    local nt, np
    for _, t in pairs(comp:GetToolList(false) or {}) do
      local a = t:GetAttrs()
      if not had[a.TOOLS_Name] then
        if a.TOOLS_RegID == "BezierSpline" then nt = t elseif ispath[a.TOOLS_RegID] then np = t end
      end
    end
    local into = kind == "Path" and np or nt
    if not nt or not into then
      if nt then nt:Delete() end
      if np then np:Delete() end
      out[#out + 1] = "X"
    else
      for _, x in ipairs(targets) do x[1]:ConnectInput(x[2], into) end
      for _, x in ipairs(others) do x[1]:ConnectInput(x[2], nt) end
      -- what the copy replaced goes in this undo step too (left to Fusion, undo / redo leave unused curves behind)
      for i = #old, 1, -1 do
        local ok, nm = pcall(function() return old[i]:GetAttrs().TOOLS_Name end)
        if ok and nm and comp:FindTool(nm) then old[i]:Delete() end
      end
      out[#out + 1] = "N\t" .. nt:GetAttrs().TOOLS_Name
    end
  end
end
"""


def path_swap(c, real, drop, types, points=()):
    # drop: key times to delete; types: [(time, ["Linear", ...])] key types to set; points: times of Position keys
    # whose points leave the path (also in drop). See the note above PSWAP_LUA.
    # Returns the new curve and its name (the panel follows the rename: commit answers "renamed").
    lit = lambda x: "%.17g" % float(x)
    body = PSWAP_LUA % (json.dumps(real), ", ".join(lit(t) for t in drop),
                        ", ".join("{%s, {%s}}" % (lit(t), ", ".join(json.dumps(f) for f in fl)) for t, fl in types),
                        ", ".join(lit(t) for t in points))
    lines = lua_wait(c, "pswap", LUA_G + body, timeout=10.0)
    if lines is None:
        raise RuntimeError("Fusion did not answer (changing %s)" % real)
    got = [ln.split("\t", 1)[1] for ln in lines if ln.startswith("N\t")]
    if not got:
        raise RuntimeError("could not change the path curve %s" % real)
    new = got[0]
    sp = c.FindTool(new)
    if sp is None:
        raise RuntimeError("the path curve %s went missing" % real)
    for a, b in ((real, new), (real + XY, new + XY)):
        S.splines.pop(a, None)
        S.splines[b] = sp
        S.sent.pop(a, None)
        S.renamed[a] = b
    S.paths[new] = S.paths.pop(real, True)
    S.count_sig = None
    S.force = True      # rescan: the panel's rows take the new name
    return sp, new


def path_read(c, real):
    # the path curve as Fusion holds it now, with which keys are locked to the path (read inside Fusion: no leak)
    lines = lua_wait(c, "pkeys", LUA_G + LOCK_LUA + PKEYS_LUA % json.dumps(real))
    if lines is None:
        raise RuntimeError("Fusion did not answer (reading %s)" % real)
    if "X" in lines:
        raise RuntimeError("curve %s not found" % real)
    keys = []
    for ln in lines:
        p = ln.split("\t")
        if p[0] != "K" or len(p) < 8:
            continue
        fl = [f for f in p[7].split(",") if f]
        keys.append({"t": float(p[1]), "v": num(p[2]), "lt": num(p[3]), "lv": num(p[4]), "rt": num(p[5]), "rv": num(p[6]),
                     "f": [f for f in fl if f != "LockedY"], "xy": "LockedY" in fl})
    keys.sort(key=lambda k: k["t"])
    return keys


def _near(keys, t, eps=EPS):
    best = None
    for k in keys:
        if abs(k["t"] - t) < eps and (best is None or abs(k["t"] - t) < abs(best["t"] - t)):
            best = k
    return best


def _types(fl):
    return set(f for f in (fl or []) if f in ("Linear", "StepIn", "StepOut"))


def path_moves(sp, moves, occ):
    # moves [[from, to]], occ: every key time on the curve now. Onto free frames only; keys that swap places go
    # through a temporary frame. The caller makes sure no target stays taken by a key that does not move.
    pend = [[float(a), float(b)] for a, b in moves if abs(a - b) > 1e-9]
    occ = [float(x) for x in occ]
    guard = 0
    while pend:
        guard += 1
        if guard > 4 * len(moves) + 20:
            raise RuntimeError("could not move the path keys")
        for p in pend:
            if not any(abs(x - p[1]) < EPS for x in occ):
                move_key(sp, p[0], p[1])
                occ = [p[1] if abs(x - p[0]) < EPS else x for x in occ]
                pend.remove(p)
                break
        else:
            p = pend[0]
            tmp = max(occ + [x[1] for x in pend]) + 1000.0 + guard
            move_key(sp, p[0], tmp)
            occ = [tmp if abs(x - p[0]) < EPS else x for x in occ]
            p[0] = tmp


def path_match(cur, want):
    # pairs Fusion's keys of one row with the keys the panel wants there, without ids: unchanged keys first, then
    # moved ones by value (a time move keeps the value; equal values go in time order), then value edits in place
    cu, wu, pairs = list(cur), sorted(want, key=lambda w: float(w[0])), []
    same = lambda a, b: a is not None and b is not None and abs(a - b) <= 1e-7 * max(1.0, abs(a), abs(b))
    for pred in (lambda c_, w: abs(c_["t"] - float(w[0])) < 1e-6 and same(c_["v"], w[1]),
                 lambda c_, w: same(c_["v"], w[1]),
                 lambda c_, w: abs(c_["t"] - float(w[0])) < 1e-6):
        for w in list(wu):
            for c_ in cu:
                if pred(c_, w):
                    pairs.append((c_, w)); cu.remove(c_); wu.remove(w)
                    break
    return pairs, cu, wu


def path_apply(c, real, want):
    # live preview / silent restore of a path curve. want: {"xy": keys or None, "d": keys or None} for the rows given,
    # keys as [t, v, ...]. Only moves and value writes of free keys; keys added or removed by the panel are left as
    # they are (the commit adds them or refuses), and so are moves onto a frame that stays taken.
    sp = S.splines.get(real) or c.FindTool(real)
    if sp is None:
        raise RuntimeError("spline %s not found" % real)
    cur = path_read(c, real)
    moves, vals, stay = [], [], []
    for part in ("xy", "d"):
        ck = [k for k in cur if k["xy"] == (part == "xy")]
        if want.get(part) is None:
            stay += [k["t"] for k in ck]
            continue
        pairs, left, _new = path_match(ck, want[part])
        stay += [k["t"] for k in left]
        for k, w in pairs:
            if abs(k["t"] - float(w[0])) > 1e-9:
                moves.append([k["t"], float(w[0])])
            else:
                stay.append(k["t"])
            if part == "d" and w[1] is not None and abs((k["v"] or 0.0) - float(w[1])) > 1e-12:
                vals.append((float(w[0]), float(w[1])))
    # a move onto a frame that stays taken (or that two keys want) is left out; the key it leaves then stays taken too
    ok = list(moves)
    while True:
        fixed = stay + [m[0] for m in moves if m not in ok]
        bad, seen = [], []
        for m in ok:
            if any(abs(x - m[1]) < EPS for x in fixed + seen):
                bad.append(m)
            else:
                seen.append(m[1])
        if not bad:
            break
        for m in bad:
            ok.remove(m)
    path_moves(sp, ok, [k["t"] for k in cur])
    if vals:
        now_ = path_read(c, real)
        d = {}
        for t, v in vals:
            k = _near(now_, t)
            if k is not None and not k["xy"]:
                d[k["t"]] = {1: v}
        if d:
            put(sp, d)


def path_driven(c, real):
    # the controls the Path drives (e.g. Transform1.Center): keying one of them adds a point and a locked key
    sp = S.splines.get(real) or c.FindTool(real)
    out_ = []
    for inp in connected_inputs(sp):
        try:
            path = inp.GetTool()
        except Exception:
            continue
        if attr(path, "TOOLS_RegID") not in PATH_IDS:
            continue
        for tinp in connected_inputs(path):
            try:
                out_.append((tinp.GetTool(), tinp.GetAttrs("INPS_ID")))
            except Exception:
                pass
    return out_


def path_commit(c, real, its):
    # one path curve, both of its rows (items "<curve>#xy" and "<curve>"), from orig to final by key ids. Fusion
    # holds orig now (restored). Everything is checked before the first change, so a refused edit changes nothing.
    sp = c.FindTool(real)      # looked up again, see commit_spline
    if sp is None:
        raise RuntimeError("spline %s not found" % real)
    cur = path_read(c, real)
    orig, final = {}, []
    for it in its:
        xy = it["s"].endswith(XY)
        for k in it["orig"]:
            if k[0] is not None:
                orig[k[0]] = (k, xy)
        final += [(k, xy) for k in it["final"]]
    fm = dict((k[0], (k, xy)) for k, xy in final if k[0] is not None)
    gone = [u for u in orig if u not in fm]
    at = {}
    for u, (k, xy) in orig.items():
        h = _near(cur, float(k[1]))
        if h is None or h["xy"] != xy:
            raise RuntimeError("the path changed meanwhile, try again")
        at[u] = h
    used = set(id(h) for h in at.values())
    rest = [k for k in cur if id(k) not in used]          # keys of a row this edit doesn't touch
    # a key moved (or added) onto a Displacement key that stays put replaces it, like in Fusion's own views; that key
    # can be on the other row (both rows are one curve). Position keys can't go: Fusion puts a key back for the point.
    def _still(k):
        return k[0] in orig and abs(float(orig[k[0]][0][1]) - float(k[1])) <= 1e-9
    drop_rest = []
    for k, xy in [x for x in final if not _still(x[0])]:
        t = float(k[1])
        for r in [r for r in rest if abs(r["t"] - t) < EPS]:
            if r["xy"]:
                raise RuntimeError(PATH_ONTO_POS)
            rest.remove(r)
            drop_rest.append(r["t"])
        for i in [i for i, (k2, xy2) in enumerate(final) if k2 is not k and _still(k2) and abs(float(k2[1]) - t) < EPS]:
            if final[i][1]:
                raise RuntimeError(PATH_ONTO_POS)
            gone.append(final[i][0][0])
            final[i] = None
        final = [x for x in final if x is not None]
    # a deleted Position key takes its point off the path (path_swap). Replacing one with another key is refused.
    pts = [u for u in gone if orig[u][1]]
    if pts and any(not _still(k) for k, xy in final):
        raise RuntimeError(PATH_ONTO_POS)
    if pts and len(pts) >= len([k for k in cur if k["xy"]]):
        raise RuntimeError(PATH_POS_LAST)
    # key types of locked keys can't be written to the curve (a Flags write unlocks the key): the swap sets them
    xyt = dict((k[0], sorted(_types(k[7]))) for k, xy in final
               if xy and k[0] in orig and _types(k[7]) != _types(orig[k[0]][0][7]))
    times = sorted([float(k[1]) for k, xy in final] + [k["t"] for k in rest])
    if any(b - a < EPS for a, b in zip(times, times[1:])):
        raise RuntimeError("Two keys of a path can't share a frame")
    driven = path_driven(c, real) if any(xy and (k[0] is None or k[0] not in orig) for k, xy in final) else []
    if any(xy and (k[0] is None or k[0] not in orig) for k, xy in final) and not driven:
        raise RuntimeError("the control this path drives was not found")
    # 0. deleted keys and key types of locked keys: a changed copy of the curve replaces it (one undo step with the rest)
    if gone or xyt or drop_rest:
        sp, real = path_swap(c, real, [at[u]["t"] for u in gone] + drop_rest, [(at[u]["t"], fl) for u, fl in xyt.items()],
                             [at[u]["t"] for u in pts])
        cur = path_read(c, real)
        for u in list(at):
            if u in gone:
                del at[u]
                continue
            h = _near(cur, at[u]["t"])
            if h is None:
                raise RuntimeError("a path key went missing")
            at[u] = h
    # 1. moves (Fusion keeps each key's ease and lock)
    path_moves(sp, [[at[k[0]]["t"], float(k[1])] for k, xy in final if k[0] in orig], [k["t"] for k in cur])
    # 2. existing keys: handles (keep the lock, drop Linear / Step), values of free keys, key types of free keys
    now_ = path_read(c, real)
    def hdiff(a, b):
        return any((x is None) != (y is None) or (x is not None and abs(float(x) - float(y)) > 1e-7) for x, y in zip(a[3:7], b[3:7]))
    hw = []   # handle writes: (frame, key)
    for k, xy in final:
        if k[0] not in orig:
            continue
        o = orig[k[0]][0]
        h = _near(now_, float(k[1]))
        if h is None:
            raise RuntimeError("a path key went missing")
        moved = abs(float(o[1]) - float(k[1])) > 1e-9
        lost, added = _types(o[7]) - _types(k[7]), _types(k[7]) - _types(o[7])
        v = h["v"] if xy else float(k[2])
        if xy and _types(k[7]):
            continue   # a Linear / Step locked key: its type came from the swap, a handle write would drop it again
        if (hdiff(o, k) and not moved) or (lost and not xy):
            e = key_entry(k)
            e[1] = v
            put(sp, {h["t"]: e})
            hw.append((h["t"], k))
        elif not xy and abs(float(o[2]) - float(k[2])) > 1e-12:
            put(sp, {h["t"]: {1: v}})
        if not xy and (added or (lost and _types(k[7]))):
            d = {h["t"]: {1: v, "Flags": dict((f, True) for f in k[7] if not str(f).startswith("__"))}}
            sp.SetKeyFrames(d, False)
            S.flags_look.append((attr(sp, "TOOLS_Name") or real, sp, d))
    # after a swap Fusion drops the first handle write on the pasted curve (measured, Resolve 21.1.1: flattening two
    # path keys left the first one unchanged). Read the handles back and write the ones that did not take again.
    if hw and (gone or xyt or drop_rest):
        back = path_read(c, real)
        for t, k in hw:
            h = _near(back, t)
            if h is None:
                continue
            want = [k[3], k[4], k[5], k[6]]
            got = [h["lt"], h["lv"], h["rt"], h["rv"]]
            if any((x is None) != (y is None) or (x is not None and abs(float(x) - float(y)) > 1e-6) for x, y in zip(want, got)):
                e = key_entry(k)
                e[1] = h["v"]
                sp.SetKeyFrames({h["t"]: e}, False)
    # 3. new keys: free ones written, locked ones by keying the driven control where it is at that frame
    for k, xy in final:
        if k[0] in orig:
            continue
        t = float(k[1])
        if xy:
            for tool_, iid in driven:
                tool_.SetInput(iid, tool_.GetInput(iid, t), t)
        else:
            put(sp, {t: key_entry(k)})
            fl = [f for f in (k[7] or []) if not str(f).startswith("__")]
            if fl:
                sp.SetKeyFrames({t: {1: float(k[2]), "Flags": dict((f, True) for f in fl)}}, False)
    for n in (real, real + XY):
        S.sent.pop(n, None)
        S.flags_pending.add(n)


def restore_silently(c, items, trims):
    # bring Fusion back to the state the commit starts from, without an undo entry
    c.StartUndo("Keyframes+ preview")
    try:
        pw = {}
        for it in items:
            keys = [[k[1], k[2], k[3], k[4], k[5], k[6], k[7]] for k in it["orig"]]
            if real_of(it["s"]) in S.paths:
                pw.setdefault(real_of(it["s"]), {})["xy" if it["s"].endswith(XY) else "d"] = keys
            else:
                write_keys(c, {"s": it["s"], "keys": keys})
        for r, want in pw.items():
            path_apply(c, r, want)
        for tr in trims or []:
            if tr.get("orig"):
                o = dict(tr["orig"]); o["tool"] = tr["tool"]
                apply_trim(c, o)
    finally:
        c.EndUndo(False)


def fingerprint(c, items, trims):
    # what a commit may change, read back from Fusion: the curves (keys, handles, where they are connected) and the
    # trims. Compared before and after a failed commit, it tells whether Fusion really changed (then the step is undone)
    fp = []
    for it in items:
        sp = c.FindTool(real_of(it["s"]))
        if sp is None:
            fp.append((it["s"], None))
            continue
        try:
            kf = sp.GetKeyFrames() or {}
            keys = sorted((float(t), repr(v)) for t, v in kf.items())
        except Exception:
            keys = None
        try:
            ol = sp.GetOutputList() or {}
            conn = sorted(str(i.GetAttrs("INPS_ID")) for k in ol for i in (ol[k].GetConnectedInputs() or {}).values())
        except Exception:
            conn = None
        fp.append((it["s"], keys, conn))
    for tr in trims:
        t = c.FindTool(tr["tool"])
        if t is None:
            fp.append((tr["tool"], None))
            continue
        try:
            fp.append((tr["tool"], repr(t.GetAttrs("TOOLNT_EnabledRegion_Start")), repr(t.GetAttrs("TOOLNT_EnabledRegion_End")),
                       repr(t.GetInput("GlobalIn")), repr(t.GetInput("GlobalOut"))))
        except Exception:
            fp.append((tr["tool"], "?"))
    return fp


def commit(c, m):
    items, trims = m.get("items") or [], m.get("trims") or []
    if m.get("restore"):
        restore_silently(c, items, trims)
    try:
        before = fingerprint(c, items, trims)
    except Exception:
        before = None
    c.StartUndo(m.get("name") or "Keyframes+")
    step = None
    S.flags_look = []
    try:
        step = trim_step(c, trims)
        for tr in trims:
            apply_trim(c, tr)
        done = set()
        paths = set(real_of(it["s"]) for it in items if real_of(it["s"]) in S.paths)   # before a commit renames one
        for it in items:
            r = real_of(it["s"])
            if r in paths:
                if r not in done:
                    done.add(r)
                    path_commit(c, r, [x for x in items if real_of(x["s"]) == r])
            else:
                commit_spline(c, it)
        flags_arrived(c, S.flags_look)
    except Exception as e:
        # a half-done step (e.g. a curve deleted but not re-created) must not stay: close it and undo it
        c.EndUndo(True)
        rolled = False
        # undo only what this step provably changed: if that can't be told, undoing could hit the user's previous step
        try:
            changed = before is not None and fingerprint(c, items, trims) != before
        except Exception:
            changed = False
        if changed:
            try:
                c.Undo(1)
                if step:
                    step_regions(c, step, "old")
                rolled = True
            except Exception:
                pass
        S.sent = {}; S.flags_pending |= set(S.splines); S.count_sig = None; S.tl_sig = None
        raise RuntimeError(str(e) + (" (undone)" if rolled else ""))
    c.EndUndo(True)
    trim_done(c, step)
    S.tl_sig = None


EDIT_CMDS = ("setkeys", "commit", "settrim", "animate", "setexpr", "rename")


def handle(m):
    cmd = m.get("cmd")
    res = {}
    if cmd == "tick":
        try:
            tick(m, res)
        except Hold:      # what was read so far still goes out; the panel keeps showing the rest as it is
            res["hold"] = True
            res["due"] = True
        return res
    if cmd in EDIT_CMDS or cmd in ("undo", "redo", "resync"):
        S.kgen += 1   # a keys pass already asked for may read the curves from before this
    if cmd == "resync":
        for n in m.get("names") or []:
            S.sent.pop(n, None)
            S.flags_pending.add(n)
        return res
    # window commands (pure Win32) work without a comp, e.g. on other pages
    if cmd == "plain":
        return plain_window(m["hwnd"])
    if cmd == "passkey":
        # a Resolve shortcut pressed while the panel has focus (Ctrl+S, Ctrl/Shift+Space Select Tool, Ctrl+Shift+Space
        # Select Action, Shift+1..9 page switches): give Resolve the
        # focus and type the same key there. Modifiers the user still holds stay as they are; missing ones are added.
        import ctypes
        u = ctypes.windll.user32
        vk = int(m["vk"])
        if not (0x30 <= vk <= 0x5A or vk == 0x20):
            raise RuntimeError("key not allowed")
        m2 = dict(m); m2["cmd"] = "focusResolve"
        r = handle(m2)
        time.sleep(0.03)
        pressed = []
        for mod, want in ((0x11, m.get("ctrl")), (0x10, m.get("shift"))):
            if want and not (u.GetAsyncKeyState(mod) & 0x8000):
                u.keybd_event(mod, 0, 0, 0); pressed.append(mod)
        u.keybd_event(vk, 0, 0, 0)
        u.keybd_event(vk, 0, 2, 0)
        for mod in reversed(pressed):
            u.keybd_event(mod, 0, 2, 0)
        return {"done": True, "focus": r}
    if cmd == "focusResolve":
        import ctypes
        u = ctypes.windll.user32
        k = ctypes.windll.kernel32
        h = resolve_window()
        if not h:
            return {"done": False}
        fg = u.GetForegroundWindow()
        fg_thread = u.GetWindowThreadProcessId(fg, None)
        me = k.GetCurrentThreadId()
        target = u.GetWindowThreadProcessId(h, None)
        u.AttachThreadInput(me, fg_thread, True)
        u.AttachThreadInput(target, fg_thread, True)
        ok = u.SetForegroundWindow(h)
        u.SetFocus(h)
        u.AttachThreadInput(target, fg_thread, False)
        u.AttachThreadInput(me, fg_thread, False)
        return {"done": bool(ok), "now": u.GetForegroundWindow() == h}
    if cmd == "winrect":
        # visible rectangle of our window as Windows draws it (without invisible borders), in DIPs
        import ctypes
        from ctypes import wintypes
        h = wintypes.HWND(int(m["hwnd"]))
        rc = wintypes.RECT()
        ok = ctypes.windll.dwmapi.DwmGetWindowAttribute(h, 9, ctypes.byref(rc), ctypes.sizeof(rc)) == 0   # EXTENDED_FRAME_BOUNDS
        if not ok:
            ctypes.windll.user32.GetWindowRect(h, ctypes.byref(rc))
        dpi = 96
        try:
            dpi = ctypes.windll.user32.GetDpiForWindow(h) or 96
        except Exception:
            pass
        sc = dpi / 96.0
        return {"x": rc.left / sc, "y": rc.top / sc, "w": (rc.right - rc.left) / sc, "h": (rc.bottom - rc.top) / sc}
    if cmd == "own":
        return set_owner(m["hwnd"])
    if cmd == "insidename":
        return {"name": INSIDE_NAME}
    if cmd == "redrawframe":
        # Windows paints a classic caption into the frameless panel window when it is activated or deactivated
        # (WM_NCACTIVATE). The docked window is transparent and covers the display, so that caption stayed visible
        # over Resolve's title bar. A full redraw of the window paints it away.
        import ctypes
        from ctypes import wintypes
        ctypes.windll.user32.RedrawWindow(wintypes.HWND(int(m["hwnd"])), None, None, 0x0001 | 0x0400 | 0x0080 | 0x0100)
        return {"done": True}
    if cmd == "zorder":
        # keep the panel directly above Resolve's main window: below the Console and Resolve's other floating
        # windows, like a real part of the main window
        import ctypes
        u = ctypes.windll.user32
        rh = resolve_window()
        me = int(m["hwnd"])
        if not rh:
            return {"done": False}
        above = u.GetWindow(rh, 3)          # GW_HWNDPREV: the window right above the main window
        if above and int(above) == me:
            return {"done": True, "moved": False}
        u.SetWindowPos(me, above or 0, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200)   # NOSIZE|NOMOVE|NOACTIVATE|NOOWNERZORDER
        return {"done": True, "moved": True}
    if cmd in EDIT_CMDS:
        _item["t"] = 0.0   # edits look at the current clip now, not at the 0.5 s cached one
    if cmd == "dockwatch":      # the watcher finds the comp itself
        set_dock_watch(bool(m.get("on")), bool(m.get("wait")))
        return {}
    if cmd == "dock":
        try:
            gate(resolve_window())
            c = get_comp()
            if c is None:
                raise RuntimeError("no current comp")
            r = dock_info(c, m.get("pids"), not m.get("light"))
            button_tick(c, r, m.get("accent"))
            inside_tick(r.get("rh"))
            switch_tick(c, r)
            return r
        except Hold:
            return dock_held(m.get("pids"))
    c = comp_now(edit=True)
    if c is None:
        raise RuntimeError("no current comp")
    if cmd == "inside":
        return {"state": inside_install(c, resolve_window())}
    _mode.edit = True      # from here on it waits for Resolve; the main loop ends it
    # edits carry the comp they were made in: curve names repeat across comps, so never write into another one
    if cmd in EDIT_CMDS and (not m.get("comp") or m.get("comp") != S.comp_name):
        raise RuntimeError("the comp changed, edit not applied")
    if cmd == "showview":
        # open / close one of Fusion's own views (Keyframes, Spline, ...)
        lua_send(c, 'comp:DoAction("Fusion_View_Show", {view = "%s", show = %s})' % (str(m["view"]).replace('"', ""), "true" if m.get("show") else "false"))
        return {"done": True}
    if cmd == "setkeys":
        # Fusion's undo does not restore scripted replace/delete cleanly, so the panel keeps its own
        # undo history; EndUndo(False) keeps the change but leaves no broken entry in Fusion's stack
        c.StartUndo("Keyframes+")
        try:
            pw = {}
            for w in m["writes"]:
                if real_of(w["s"]) in S.paths:
                    pw.setdefault(real_of(w["s"]), {})["xy" if w["s"].endswith(XY) else "d"] = w["keys"]
                else:
                    write_keys(c, w)
            for r, want in pw.items():
                path_apply(c, r, want)     # never the replace preview: it breaks the path
        finally:
            c.EndUndo(False)
        return res
    if cmd == "inputs":
        return {"tools": read_inputs(c, m.get("tools"), bool(m.get("all")))}
    if cmd == "typeinputs":
        return {"types": type_inputs(c, m.get("regids") or [])}
    if cmd == "animate":
        return animate(c, m["tool"], m["oid"], m["t"])
    if cmd == "setexpr":
        return set_expr(c, m["tool"], m["oid"], m.get("expr", ""))
    if cmd == "commit":
        S.renamed = {}
        commit(c, m)
        if S.renamed:
            res["renamed"] = dict(S.renamed)
        return res
    if cmd == "settrim":
        set_trims(c, m["writes"])
        return res
    if cmd == "kids":
        return {"kids": dict((g, kids_of(c, g)) for g in m["groups"])}
    if cmd == "values":
        t = float(m["t"])
        out_ = []
        for it in m.get("items") or []:
            try:
                tool = c.FindTool(it["own"])
                out_.append(tool.GetInput(it["oid"], t) if tool is not None else None)
            except Exception:
                out_.append(None)
        return {"values": out_}
    if cmd == "scales":
        # each control's own slider range (what Fusion's Inspector slider spans): the panel sizes number box
        # drags from it. One attribute per GetAttrs call: a full attribute table would not be freed (see view_attrs)
        out_ = []
        for it in m.get("items") or []:
            try:
                tool = c.FindTool(it["own"])
                inp = getattr(tool, it["oid"]) if tool is not None else None
                out_.append([inp.GetAttrs("INPN_MinScale"), inp.GetAttrs("INPN_MaxScale"), inp.GetAttrs("INPID_InputControl")]
                            if inp is not None else None)
            except Exception:
                out_.append(None)
        return {"scales": out_}
    if cmd == "value":
        tool = c.FindTool(m["own"])
        if tool is None:
            raise RuntimeError("tool not found")
        return {"v": tool.GetInput(m["oid"], float(m["t"]))}
    if cmd == "play":
        playing = bool(c.IsPlaying())
        if playing:
            c.Stop()
        else:
            c.Play(bool(m.get("reverse")))
            S.play_dir = -1 if m.get("reverse") else 1
        return {"playing": not playing}
    if cmd == "transport":   # J / K / L: dir -1 play reverse, 0 stop, 1 play forward
        d = int(m.get("dir") or 0)
        playing = bool(c.IsPlaying())
        if d == 0:
            if playing:
                c.Stop()
            return {"playing": False}
        if playing and getattr(S, "play_dir", 0) == d:
            return {"playing": True}
        if playing:
            c.Stop()
        c.Play(d < 0)
        S.play_dir = d
        return {"playing": True}
    if cmd == "settime":
        c.CurrentTime = float(m["t"])
        return res
    if cmd == "undo" or cmd == "redo":
        if cmd == "undo":
            c.Undo(1)
        else:
            c.Redo(1)
        trim_sync(c)
        S.sent = {}
        S.splines = dict.fromkeys(S.splines)     # the names stay, the objects are looked up again: they may be other curves now
        S.flags_pending |= set(S.splines)
        S.count_sig = None
        S.tl_sig = None
        return res
    if cmd == "selectmany":
        names = m.get("tools") or []
        tools = [c.FindTool(n) for n in names]
        tools = [t for t in tools if t is not None]
        ok = False
        try:
            fv = c.CurrentFrame.FlowView
            fv.Select()                      # clear
            for t in tools:
                fv.Select(t, True)
            ok = True
        except Exception:
            ok = False
        if tools:
            c.SetActiveTool(tools[-1])
        return {"flow": ok}
    if cmd == "rename":
        t = c.FindTool(m["old"])
        if t is None:
            raise RuntimeError("tool not found")
        c.StartUndo("Rename")
        try:
            t.SetAttrs({"TOOLS_Name": m["new"]})
        finally:
            c.EndUndo(True)
        new = attr(t, "TOOLS_Name")
        # names are cached in several places: rescan everything
        S.count_sig = None
        S.tl_sig = None
        S.conn.pop(m["old"], None)
        S.gen.pop(m["old"], None)
        return {"name": new}
    if cmd == "select":
        t = c.FindTool(m["tool"])
        if t is not None:
            c.SetActiveTool(t)
        return res
    raise RuntimeError("unknown cmd " + str(cmd))


_logged = {}
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        m = json.loads(line)
    except Exception:
        continue
    t0 = now()
    try:
        r = handle(m)
        if not isinstance(r, dict):
            r = {"value": r}
        r["ok"] = True
    except (Exception, Hold) as e:
        e = e if isinstance(e, Exception) else RuntimeError("Resolve is busy")
        r = {"ok": False, "err": str(e)}
        key = (m.get("cmd"), str(e))
        nlog = _logged.get(key)
        if nlog is None or now() - nlog[0] > 60.0:
            # the same failure is written at most once a minute (with how often it happened), a traceback only the first time
            cnt = nlog[1] if nlog else 0
            if nlog is None and m.get("cmd") not in ("tick", "dock"):
                log.exception("%s failed", m.get("cmd"))
            else:
                log.warning("%s failed: %s%s", m.get("cmd"), e, (" (%d more times)" % cnt) if cnt else "")
            _logged[key] = [now(), 0]
        else:
            nlog[1] += 1
    _mode.edit = _mode.gone = False
    r["id"] = m.get("id")
    r["pyms"] = (now() - t0) * 1000.0
    out(r)
