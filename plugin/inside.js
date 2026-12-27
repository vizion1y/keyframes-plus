// Keyframes panel (by vizion1y) - Windows calls that put the panel's window inside Fusion's Keyframes view.
// The view gets a window handle of its own from a small helper in Resolve (kfworker.py, INSIDE_JOB); the panel's window
// then sits on a sheet the helper laid over the views (see INSIDE_JOB): as big as Resolve's window, and cut out to where the
// view is. So moving a splitter never moves or resizes the window, only the cut and the page inside it.
'use strict';
const koffi = require('koffi');
const user = koffi.load('user32.dll');
const RECT = koffi.struct('KFI_RECT', { left: 'int', top: 'int', right: 'int', bottom: 'int' });
const POINT = koffi.struct('KFI_POINT', { x: 'int', y: 'int' });
const GTI = koffi.struct('KFI_GTI', { cbSize: 'uint32', flags: 'uint32', active: 'uintptr_t', focus: 'uintptr_t', capture: 'uintptr_t', menuOwner: 'uintptr_t', moveSize: 'uintptr_t', caret: 'uintptr_t', rcCaret: RECT });
const f = (name, ret, args) => user.func('__stdcall', name, ret, args);
const H = 'uintptr_t';
const kernel = koffi.load('kernel32.dll');
const setEvent = kernel.func('__stdcall', 'SetEvent', 'bool', [H]);
const drawnEvent = kernel.func('__stdcall', 'CreateEventA', H, ['intptr_t', 'bool', 'bool', 'str'])(0, false, false, 'Local\\KeyframesPlus.Drawn');
const u = {
    SetParent: f('SetParent', H, [H, H]), GetAncestor: f('GetAncestor', H, [H, 'uint32']), IsChild: f('IsChild', 'bool', [H, H]),
    GetLong: f('GetWindowLongPtrW', 'intptr_t', [H, 'int']), SetLong: f('SetWindowLongPtrW', 'intptr_t', [H, 'int', 'intptr_t']),
    SetPos: f('SetWindowPos', 'bool', [H, 'intptr_t', 'int', 'int', 'int', 'int', 'uint32']),
    IsWindow: f('IsWindow', 'bool', [H]), IsVisible: f('IsWindowVisible', 'bool', [H]), IsIconic: f('IsIconic', 'bool', [H]),
    GetClientRect: f('GetClientRect', 'bool', [H, koffi.out(koffi.pointer(RECT))]), GetWindowRect: f('GetWindowRect', 'bool', [H, koffi.out(koffi.pointer(RECT))]),
    GetRgnBox: f('GetWindowRgnBox', 'int', [H, koffi.out(koffi.pointer(RECT))]),
    ClientToScreen: f('ClientToScreen', 'bool', [H, koffi.inout(koffi.pointer(POINT))]),
    GetCursorPos: f('GetCursorPos', 'bool', [koffi.out(koffi.pointer(POINT))]), WindowFromPoint: f('WindowFromPoint', H, [POINT]),
    SetFocus: f('SetFocus', H, [H]), Foreground: f('GetForegroundWindow', H, []), SetForeground: f('SetForegroundWindow', 'bool', [H]),
    GetGUIThreadInfo: f('GetGUIThreadInfo', 'bool', ['uint32', koffi.inout(koffi.pointer(GTI))]), KeyState: f('GetAsyncKeyState', 'int16', ['int']),
    FindWindowEx: f('FindWindowExA', H, [H, H, 'str', 'str']),
    GetWindow: f('GetWindow', H, [H, 'uint32']), Register: f('RegisterWindowMessageA', 'uint32', ['str']),
    Post: f('PostMessageW', 'bool', [H, 'uint32', H, 'intptr_t']),
    Send: f('SendMessageTimeoutW', 'intptr_t', [H, 'uint32', H, 'intptr_t', 'uint32', 'uint32', koffi.out(koffi.pointer('uintptr_t'))]),
};
const setLook = koffi.load('dwmapi.dll').func('__stdcall', 'DwmSetWindowAttribute', 'int32', [H, 'uint32', koffi.pointer('uint32'), 'uint32']);
const GWL_STYLE = -16, GWL_EXSTYLE = -20, GWLP_OWNER = -8;
const big = (v) => BigInt(v || 0);
const style = (h, i) => big(u.GetLong(h, i)) & 0xffffffffn;
const rectOf = (get, h) => { const r = {}; return get(h, r) ? r : null; };
// the styles the window had before it became a child, to give them back
const before = new Map();

const W = {
    alive: (h) => !!h && u.IsWindow(h),
    // no round corners, no border, and no frame of Windows' own: that one fills a transparent window with its dark colour
    plain(h) { for (const [k, v] of [[33, 1], [34, 0xFFFFFFFE], [2, 1]]) setLook(h, k, [v], 4); },
    visible: (h) => !!h && u.IsVisible(h),            // it and everything it sits in
    minimized: (h) => !!h && u.IsIconic(h),
    parent: (h) => big(u.GetAncestor(h, 1)),
    root: (h) => big(u.GetAncestor(h, 2)),
    size: (h) => { const r = rectOf(u.GetClientRect, h); return r && { w: r.right, h: r.bottom }; },
    rect: (h) => rectOf(u.GetWindowRect, h),
    origin: (h) => { const p = { x: 0, y: 0 }; return u.ClientToScreen(h, p) ? p : null; },
    sheet: (v) => big(u.FindWindowEx(big(u.GetAncestor(v, 1)), 0, 'KeyframesPlus.Sheet', null)),
    // where the sheet is cut out for the view, in the sheet
    cut: (h) => rectOf(u.GetRgnBox, h),
    // the view draws Fusion's own keyframes behind the panel, or it leaves the panel's place out (needed only when the
    // panel is drawn without the graphics card: then both would draw on the same surface)
    behind(v, on) { u.SetLong(v, GWL_STYLE, Number(on ? style(v, GWL_STYLE) & ~0x04000000n : style(v, GWL_STYLE) | 0x04000000n)); },
    grow(h, w, hh) { u.SetPos(h, 0, 0, 0, w, hh, 0x2 | 0x4 | 0x10); },
    // into the view: child window styles, no messages to the parents about clicks (they would wait for each other)
    attach(h, host, w, hh) {
        if (W.parent(h) !== host) {
            if (!before.has(h)) { before.set(h, [style(h, GWL_STYLE), style(h, GWL_EXSTYLE)]); u.SetLong(h, GWLP_OWNER, 0); }
            u.SetLong(h, GWL_STYLE, Number((style(h, GWL_STYLE) & ~0x80CF0000n) | 0x46000000n));   // WS_CHILD, WS_CLIPSIBLINGS, WS_CLIPCHILDREN
            u.SetLong(h, GWL_EXSTYLE, Number((style(h, GWL_EXSTYLE) & ~0x00040188n) | 0x4n));      // WS_EX_NOPARENTNOTIFY; no APPWINDOW, TOPMOST, TOOLWINDOW
            u.SetParent(h, host);
        }
        u.SetPos(h, 0, 0, 0, w, hh, 0x20 | 0x10);   // FRAMECHANGED, NOACTIVATE
        return W.parent(h) === host;
    },
    // out of the view (hidden before), a window of its own again
    detach(h) {
        const was = before.get(h);
        if (was === undefined) return;
        before.delete(h);
        u.SetParent(h, 0);
        u.SetLong(h, GWL_STYLE, Number((was[0] & ~0x50000000n) | 0x80000000n));   // WS_POPUP, not WS_CHILD, not visible yet
        u.SetLong(h, GWL_EXSTYLE, Number(was[1]));
        u.SetPos(h, 0, 0, 0, 0, 0, 0x20 | 0x10 | 0x1 | 0x2 | 0x4);
    },
    inView: (h) => before.has(h),
    // the view moved on the screen and the window with it. Windows doesn't tell a child window that; without it Chromium
    // opens dropdown lists where the window was before
    moved(h) { u.Post(h, 0x3, 0, 0); },   // WM_MOVE: Chromium only takes it as a sign to look where the window is
    // the panel has drawn for its new place: Resolve waits for that (kfworker.py, flushed)
    drawn: () => { if (drawnEvent) setEvent(drawnEvent); },
    above(h, x) { if (x && x !== h) u.SetPos(h, Number(big(u.GetWindow(x, 3))), 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x200); },   // right above x (3: the window above that)
    raise(h) { u.SetPos(h, 0, 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x200); },
    // keyboard
    foreground: () => big(u.Foreground()),
    focused() { const g = { cbSize: koffi.sizeof(GTI), flags: 0, active: 0, focus: 0, capture: 0, menuOwner: 0, moveSize: 0, caret: 0, rcCaret: { left: 0, top: 0, right: 0, bottom: 0 } }; return u.GetGUIThreadInfo(0, g) ? big(g.focus) : 0n; },
    has: (h, x) => !!x && (x === h || u.IsChild(h, x)),
    focus(h) { return big(u.SetFocus(h)); },
    activate(h) { return u.SetForeground(h); },
    // mouse: the window under the cursor; the left button, any button, and one that was pressed since the last look (asked
    // together: asking clears what was pressed)
    under() { const p = {}; return u.GetCursorPos(p) ? big(u.WindowFromPoint(p)) : 0n; },
    buttons() {
        const [l, r, m] = [1, 2, 4].map((k) => u.KeyState(k)), all = l | r | m;
        return { left: (l & 0x8000) !== 0, any: (all & 0x8000) !== 0, hit: (all & 0x8001) !== 0 };
    },
    // the helper in Resolve: 0 = is it there, 1 = the handle of the visible Keyframes view (0 = none), 2, 3, ... = the
    // views it found then (0 = no more). Not on this thread, which has to stay free to answer Resolve meanwhile
    message: (name) => u.Register(name),
    call(main, msg, what, ms) {
        return new Promise((res) => {
            const out = [0];
            u.Send.async(main, msg, what, 0, 0x2, ms || 1000, out, (err, ok) => res(err || !ok ? null : BigInt.asIntN(64, big(out[0]))));
        });
    },
};
module.exports = W;
