// Keyframes panel (by vizion1y) - stops Windows painting a classic title bar into the frameless panel window.
// Cause (measured with a test window in Resolve's Electron 36): when the app is activated or deactivated, Chromium's
// WM_ACTIVATEAPP handler redraws the "frame" by calling DefWindowProc(WM_NCACTIVATE) itself. For this frameless,
// transparent window that paints a classic caption (icon, title, light bar) into the window, which showed as a white
// bar over Resolve. The window procedure is subclassed in this process with koffi (a prebuilt Node-API FFI module,
// MIT, node_modules/koffi): WM_ACTIVATEAPP is answered here without that redraw, and WM_NCACTIVATE reaches Chromium
// with lParam -1 (Windows' "don't repaint the non-client area"). Focus and blur events are unaffected.
'use strict';
let proc = null, SetWindowSubclass = null;
const WM_ACTIVATEAPP = 0x1C, WM_NCACTIVATE = 0x86;
// made once and kept in `proc`, so it is never collected while a window lives; every window uses the same one
function prepare() {
    const koffi = require('koffi');
    const comctl = koffi.load('comctl32.dll');
    const SUBCLASSPROC = koffi.proto('__stdcall', 'KfSubclassProc', 'intptr_t', ['uintptr_t', 'uint32_t', 'uintptr_t', 'intptr_t', 'uintptr_t', 'uintptr_t']);
    SetWindowSubclass = comctl.func('__stdcall', 'SetWindowSubclass', 'bool', ['uintptr_t', koffi.pointer(SUBCLASSPROC), 'uintptr_t', 'uintptr_t']);
    const DefSubclassProc = comctl.func('__stdcall', 'DefSubclassProc', 'intptr_t', ['uintptr_t', 'uint32_t', 'uintptr_t', 'intptr_t']);
    proc = koffi.register((h, msg, wp, lp) => {
        if (msg === WM_ACTIVATEAPP) return 0;
        if (msg === WM_NCACTIVATE) { DefSubclassProc(h, msg, wp, -1); return 1; }
        return DefSubclassProc(h, msg, wp, lp);
    }, koffi.pointer(SUBCLASSPROC));
}
function install(win) {
    if (!proc) prepare();
    const buf = win.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
    return !!SetWindowSubclass(hwnd, proc, 0x4b46, 0);
}
module.exports = { install };
