// Keyframes panel (by vizion1y) - The panel as a part of Fusion's Keyframes view: this process' side of it.
// kfview.dll in Resolve (native/, put there by kfworker.py) draws what the page sends and tells what the mouse and the keys
// do. Lists and pictures go through memory that both processes share, everything else is a small window message.
// Besides that the few calls that only Windows has: where windows are, which one is in front.
'use strict';
const koffi = require('koffi');
const user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll'), dwm = koffi.load('dwmapi.dll');
const RECT = koffi.struct('KFN_RECT', { left: 'int', top: 'int', right: 'int', bottom: 'int' });
const POINT = koffi.struct('KFN_POINT', { x: 'int', y: 'int' });
const H = 'uintptr_t', f = (name, ret, args) => user.func('__stdcall', name, ret, args), k = (name, ret, args) => kernel.func('__stdcall', name, ret, args);
const u = {
    IsWindow: f('IsWindow', 'bool', [H]), Foreground: f('GetForegroundWindow', H, []), SetForeground: f('SetForegroundWindow', 'bool', [H]),
    GetClientRect: f('GetClientRect', 'bool', [H, koffi.out(koffi.pointer(RECT))]), GetWindowRect: f('GetWindowRect', 'bool', [H, koffi.out(koffi.pointer(RECT))]),
    ClientToScreen: f('ClientToScreen', 'bool', [H, koffi.inout(koffi.pointer(POINT))]), GetWindow: f('GetWindow', H, [H, 'uint32']),
    SetPos: f('SetWindowPos', 'bool', [H, 'intptr_t', 'int', 'int', 'int', 'int', 'uint32']), KeyState: f('GetAsyncKeyState', 'int16', ['int']),
    Find: f('FindWindowExA', H, ['intptr_t', H, 'str', 'str']), Post: f('PostMessageA', 'bool', [H, 'uint32', H, 'intptr_t']),
    Send: f('SendMessageTimeoutA', 'intptr_t', [H, 'uint32', H, 'intptr_t', 'uint32', 'uint32', koffi.out(koffi.pointer('intptr_t'))]),
    ThreadOf: f('GetWindowThreadProcessId', 'uint32', [H, 'void *']), Layout: f('GetKeyboardLayout', H, ['uint32']), Scan: f('MapVirtualKeyExW', 'uint32', ['uint32', 'uint32', H]),
    Types: f('ToUnicodeEx', 'int', ['uint32', 'uint32', 'void *', 'void *', 'int', 'uint32', H]),
    Setting: f('SystemParametersInfoA', 'bool', ['uint32', 'uint32', koffi.out(koffi.pointer('uint32')), 'uint32']),
    SystemDpi: f('GetDpiForSystem', 'uint32', []),
    OpenMap: k('OpenFileMappingA', H, ['uint32', 'bool', 'str']), View: k('MapViewOfFile', H, [H, 'uint32', 'uint32', 'uint32', 'size_t']),
    Get: k('RtlMoveMemory', 'void', ['void *', H, 'size_t']), Put: k('RtlMoveMemory', 'void', [H, 'void *', 'size_t']),
};
const setLook = dwm.func('__stdcall', 'DwmSetWindowAttribute', 'int32', [H, 'uint32', koffi.pointer('uint32'), 'uint32']);
const rectOf = (get, h) => { const r = {}; return get(h, r) ? r : null; };

// the shared memory, laid out as in native/view.c
const HEAD = ['magic', 'window', 'pid', 'bad', 'shown', 'top', 'x', 'y', 'w', 'h', 'focus', 'typing', 'paints', 'us', 'replays', 'replayUs', 'views', 'ratio', 'afloat', 'fx', 'fy', 'fw', 'fh'];
const TYPING = 11, FLOAT = 19, SLOT = 32, KEYS = 256, TIP = 768, SLOTS = 6, SLOT_SIZE = 4 << 20, FIRST = 4096, MAGIC = 0x3156464B;
const EVENTS = ['', 'move', 'down', 'up', 'double', 'wheel', 'enter', 'leave', 'key', 'keyup', 'char', 'focus', 'shown', 'size', 'taken', 'tip', 'stays'];
let at = 0n, dll = 0n;                   // the memory, and the DLL's window
const kinds = [];                        // what each slot carries now
const later = new Map();                 // what waits for a free slot: only the newest of each kind
const words = new Int32Array(64);
const post = (msg, a, b) => !!dll && u.Post(dll, msg, a || 0, b || 0);
const setWord = (i, v) => { if (at) u.Put(Number(at) + 4 * i, Int32Array.of(v), 4); };
function flush() {
    if (!later.size) return;
    u.Get(words, at, 256);
    for (const [kind, data] of later) {
        const i = [0, 1, 2, 3, 4, 5].find((s) => s < SLOTS && !words[SLOT + 2 * s] && kinds[s] === undefined); if (i === undefined) return;      // Resolve is busy, or its answer for a free one is still on its way
        later.delete(kind);
        if (data.byteLength > SLOT_SIZE) continue;
        u.Put(Number(at) + FIRST + i * SLOT_SIZE, data, data.byteLength);
        words[SLOT + 2 * i] = 1; kinds[i] = kind;
        u.Put(Number(at) + 4 * (SLOT + 2 * i), Int32Array.of(1, data.byteLength / 4), 8);
        post(0x8011, i);
    }
}

module.exports = {
    EVENT: 0x8F01,
    // the DLL's window, if it is in Resolve already
    find: (name) => BigInt(u.Find(-3, 0, name, null)),
    // name: of that window and of the memory. True once this process can talk to it
    open(name) {
        const h = this.find(name); if (!h) return false;
        if (h !== dll) {
            const m = u.OpenMap(6, false, 'Local\\' + name), v = m ? BigInt(u.View(m, 6, 0, 0, FIRST + SLOTS * SLOT_SIZE)) : 0n; if (!v) return false;
            at = v; dll = h; if (this.state().magic !== MAGIC) { dll = 0n; return false; }
        }
        later.clear(); kinds.length = 0;
        return true;
    },
    there: () => !!dll && u.IsWindow(dll),
    state() { const o = {}; if (at) u.Get(words, at, 256); HEAD.forEach((n, i) => { o[n] = at ? words[i] : 0; }); o.top >>>= 0; return o; },
    // messages to it: 0x8001 look for views, 0x8002 take the panel off (as of which round),
    // 0x8010 here is the panel (its window, its process and round),
    // 0x8017 the mouse went down on an edge or the title of the floating panel,
    // 0x8013 mouse cursor, 0x8014 take the keyboard, 0x8015 let go of it
    post,
    ask: (msg, a, b, ms) => new Promise((res) => {      // null: no answer. Not on this thread, Resolve may be busy
        const out = [0]; if (!dll) { res(null); return; }
        u.Send.async(dll, msg, a || 0, b || 0, 2, ms || 1000, out, (err, ok) => res(err || !ok ? null : Number(out[0])));
    }),
    askNow(msg, ms, a) { const out = [0]; return !!dll && !!u.Send(dll, msg, a || 0, 0, 2, ms, out); },
    send(kind, data) { if (!at || !dll) return; later.delete(kind); later.set(kind, data); flush(); },
    // many of a kind wait for a free slot: they are dropped
    crowded(kind) { if (later.size < 10) return false; for (const n of [...later.keys()]) if (n.startsWith(kind)) later.delete(n); return true; },
    // slot is free again. Answers what it carried
    taken(slot) { const kind = kinds[slot]; kinds[slot] = undefined; flush(); return kind; },
    // 0 docked, 1 undocked, 2 closes the floating window. b: where that goes, in pixels of the screen. Without: where Fusion puts it
    float(how, b) { if (at && how === 1) u.Put(Number(at) + 4 * FLOAT, b ? Int32Array.of(b.x, b.y, b.width, b.height) : new Int32Array(4), 16); post(0x8012, how); },
    // Fusion's own tip for what lies at r, in the panel
    tip(text, r) { if (!at) return; const t = String(text).slice(0, 200), w = new Int32Array(5 + ((t.length + 1) >> 1)); w.set([r[0], r[1], r[2], r[3], t.length]); new Uint16Array(w.buffer, 20).set([...Array(t.length).keys()].map((i) => t.charCodeAt(i))); u.Put(Number(at) + 4 * TIP, w, w.byteLength); post(0x8018); },
    typing: (on) => setWord(TYPING, on ? 1 : 0),
    keys(table) { if (at) u.Put(Number(at) + 4 * KEYS, Uint8Array.from(table), 2048); },
    // what the DLL tells (its window message to the panel's window)
    event(a, b) {
        return { type: EVENTS[a[0]] || '', a: a.readUInt16LE(1), b: a[3], more: a.readUInt32LE(4), x: b.readInt32LE(0), y: b.readInt32LE(4) };
    },
    // what every key types alone, with Shift, and with AltGr: { number: [.., .. x8] by 1 Shift + 2 Ctrl + 4 Alt }
    keyNames(h) {
        const layout = u.Layout(u.ThreadOf(h, null)), names = {}, buf = new Uint16Array(8), down = new Uint8Array(256);
        for (let vk = 0x20; vk < 0xff; vk++) {
            const n = Array(8).fill(''); let any = false;
            for (const m of [0, 1, 6, 7]) {
                down.fill(0); if (m & 1) down[0x10] = 0x80; if (m & 2) down[0x11] = 0x80; if (m & 4) down[0x12] = 0x80;
                const c = u.Types(vk, u.Scan(vk, 0, layout), down, buf, 8, 4, layout);      // 4: changes nothing about a dead key being typed
                if (c === 1 && buf[0] >= 32 && buf[0] !== 127) { n[m] = String.fromCharCode(buf[0]); any = true; } else if (c < 0) { n[m] = 'Dead'; any = true; }
            }
            if (any) names[vk] = n;
        }
        return names;
    },
    layout: (h) => BigInt(u.Layout(u.ThreadOf(h, null))),

    // ---- windows ----
    alive: (h) => !!h && u.IsWindow(h),
    foreground: () => BigInt(u.Foreground()),
    activate: (h) => u.SetForeground(h),
    size: (h) => { const r = rectOf(u.GetClientRect, h); return r && { w: r.right, h: r.bottom }; },
    rect: (h) => rectOf(u.GetWindowRect, h),
    origin: (h) => { const p = { x: 0, y: 0 }; return u.ClientToScreen(h, p) ? p : null; },
    raise(h) { u.SetPos(h, 0, 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x200); },
    above(h, x) { if (x && x !== h) u.SetPos(h, Number(u.GetWindow(x, 3)), 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x200); },      // right above x (3: the window above that)
    // no round corners, no border, and no frame of Windows' own: that one fills a transparent window with its dark colour
    plain(h) { for (const [n, v] of [[33, 1], [34, 0xFFFFFFFE], [2, 1]]) setLook(h, n, [v], 4); },
    wheelLines() { const n = [3]; return u.Setting(0x68, 0, n, 0) && n[0] <= 100 ? n[0] : 3; },      // SPI_GETWHEELSCROLLLINES, more: a page at a time
    scaling: () => (u.SystemDpi() || 96) / 96,
    anyButton: () => [1, 2, 4].some((b) => u.KeyState(b) & 0x8000),
};
