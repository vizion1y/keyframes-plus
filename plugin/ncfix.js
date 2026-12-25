// Keyframes panel (by vizion1y) - stops Windows painting a classic title bar into the frameless panel window.
// Cause (measured with a test window in Resolve's Electron 36): when the app is activated or deactivated, Chromium's
// WM_ACTIVATEAPP handler redraws the "frame" by calling DefWindowProc(WM_NCACTIVATE) itself. For this frameless,
// transparent window that paints a classic caption (icon, title, light bar) into the window, which showed as a white
// bar over Resolve. A few bytes of native code in front of the window procedure (put there with koffi, a prebuilt
// Node-API FFI module, MIT, node_modules/koffi) answer WM_ACTIVATEAPP without that redraw and pass WM_NCACTIVATE on with
// lParam -1 (Windows' "don't repaint the non-client area"). Focus and blur events are unaffected.
// Native code, not a JavaScript callback: every message of the window would go through it, also those that arrive while
// JavaScript is inside another Windows call, and koffi 3.5.1 crashed there (access violation when it switched stacks).
'use strict';
let k = null;
const procs = new Map();   // the code for each window procedure; stays as long as the process
function prepare() {
    const koffi = require('koffi'), user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll');
    k = {
        get: user.func('__stdcall', 'GetWindowLongPtrW', 'intptr_t', ['uintptr_t', 'int']),
        set: user.func('__stdcall', 'SetWindowLongPtrW', 'intptr_t', ['uintptr_t', 'int', 'intptr_t']),
        alloc: kernel.func('__stdcall', 'VirtualAlloc', 'uintptr_t', ['uintptr_t', 'size_t', 'uint32', 'uint32']),
        protect: kernel.func('__stdcall', 'VirtualProtect', 'bool', ['uintptr_t', 'size_t', 'uint32', koffi.out(koffi.pointer('uint32'))]),
        copy: kernel.func('__stdcall', 'RtlMoveMemory', 'void', ['uintptr_t', koffi.pointer('uint8_t'), 'size_t']),
    };
}
function code(old) {
    const p = Buffer.alloc(8); p.writeBigInt64LE(old);
    return Buffer.from([
        0x83, 0xFA, 0x1C, 0x74, 0x14,                   // WM_ACTIVATEAPP -> zero
        0x81, 0xFA, 0x86, 0, 0, 0, 0x74, 0x0F,          // WM_NCACTIVATE -> frame
        0x48, 0xB8, ...p, 0xFF, 0xE0,                   // everything else: on to the window procedure
        0x31, 0xC0, 0xC3,                               // zero: return 0
        0x48, 0x83, 0xEC, 0x28,                         // frame: call it with lParam -1, return 1
        0x49, 0xC7, 0xC1, 0xFF, 0xFF, 0xFF, 0xFF,
        0x48, 0xB8, ...p, 0xFF, 0xD0,
        0xB8, 1, 0, 0, 0,
        0x48, 0x83, 0xC4, 0x28, 0xC3,
    ]);
}
function install(win) {
    if (!k) prepare();
    const buf = win.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
    const old = BigInt(k.get(hwnd, -4));   // GWLP_WNDPROC
    if (!old) return false;
    let at = procs.get(old);
    if (!at) {
        const b = code(old);
        at = BigInt(k.alloc(0, 4096, 0x3000, 0x04));             // read / write ...
        if (!at) return false;
        k.copy(at, b, b.length);
        if (!k.protect(at, 4096, 0x20, [0])) return false;       // ... then read / execute
        procs.set(old, at);
    }
    return !!k.set(hwnd, -4, at);
}
module.exports = { install };
