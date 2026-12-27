// Keyframes panel (by vizion1y) - The switch between Fusion's Spline view and the panel: this side of it.
// viewswitch.lua is a helper inside Resolve (put there by kfworker.py) that does the switch and has the icon in Spline's
// toolbar. This file finds its window, passes on the panel's own icon and shortcut, and tells the page if there is a
// switch at all (not in every version of Resolve) and if both views are open: then there is nothing to switch to.
'use strict';
const fs = require('fs');
const path = require('path');
const NAMED = { Space: 0x20, Enter: 0x0D, Tab: 0x09, Backspace: 0x08, Escape: 0x1B, Delete: 0x2E, Insert: 0x2D, Home: 0x24, End: 0x23,
    PageUp: 0x21, PageDown: 0x22, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28 };

// folder: the settings folder; send: a message to the page; give and take: the keyboard, to Resolve and to the panel (true once
// the panel has it); pass: true if a key can be passed on now. Returns took(): to be called when the panel got the keyboard
module.exports = ({ ipcMain, folder, send, give, take, pass }) => {
    let win = null, state = { on: false, both: false };
    try {
        const user = require('koffi').load('user32.dll'), H = 'uintptr_t', f = (name, ret, args) => user.func('__stdcall', name, ret, args);
        win = { find: f('FindWindowExA', H, ['intptr_t', H, 'str', 'str']), prop: f('GetPropA', H, [H, 'str']), post: f('PostMessageA', 'bool', [H, 'uint32', H, 'intptr_t']), scan: f('VkKeyScanW', 'int16', ['uint16']) };
    } catch (e) {}      // no switch, then
    ipcMain.handle('kf:switchState', () => state);
    // Which keys must not be passed on to Resolve. Read again when the panel gets the keyboard, at most every 5 s
    let keys = null, keysAt = 0;
    ipcMain.handle('kf:hotkeys', () => { if (!keys || Date.now() - keysAt > 5000) { keys = require('./hotkeys.js').read(process.env); keysAt = Date.now(); } return keys; });
    // Resolve's "Show focus indicators in the User Interface" (Preferences > User > UI Settings), asked each time the panel gets the keyboard
    ipcMain.handle('kf:focusBar', () => {
        try { return /<ShowFocusIndicators>true</.test(fs.readFileSync(path.join(process.env.APPDATA || '', 'Blackmagic Design', 'DaVinci Resolve', 'Preferences', 'config.user.xml'), 'utf8')); } catch (e) { return false; }
    });
    if (!win) { ipcMain.handle('kf:passKey', () => false); return { took() {} }; }

    // the helper: looked for once a second, asked ten times a second once it is there
    let h = 0, wait = 0, arrived = 0, taking = 0;
    const post = (msg, w) => { if (h) win.post(h, msg, w || 0, 0); };
    setInterval(() => {
        let both = h ? Number(win.prop(h, 'Both')) : 0;      // 0: it has ended
        if (!both) {
            h = 0;
            if (wait-- <= 0) {
                wait = 10;
                h = win.find(-3, 0, 'KeyframesPlus.ViewSwitch', null);
                both = h ? Number(win.prop(h, 'Both')) : 0;
                if (both) { post(0x8005, process.pid); arrived = Number(win.prop(h, 'Arrived')); }      // it stays as long as this process
                else h = 0;
            }
        }
        const a = h ? Number(win.prop(h, 'Arrived')) : arrived;
        if (a !== arrived) { arrived = a; taking = 10; }      // switched to the panel: the keyboard goes along, once it is there
        if (taking && (take() || !--taking)) taking = 0;
        if (!!both === state.on && (both === 2) === state.both) return;
        state = { on: !!both, both: both === 2 };
        send('kf:switchState', state);
    }, 100).unref();
    // curves: what the page has selected. Only these are ticked in the Spline view, or with none the ticks stay as they are
    ipcMain.handle('kf:switchView', (_e, curves) => {
        try { fs.writeFileSync(path.join(folder, 'view-switch-curves.txt'), (Array.isArray(curves) ? curves : []).map(String).join('\n')); } catch (e) { return; }
        give();
        post(0x8001);
    });

    // A key for Resolve while the panel has the keyboard, which stays here unless the key opened something that needs it. The
    // helper says in "Passed" when it is through: 4 * our number + 1 or 2. false: there is no helper that can
    let number = 0, passing = Promise.resolve();
    ipcMain.handle('kf:passKey', (_e, vk, mods) => passing = passing.then(async () => {
        if (!h || !Number(win.prop(h, 'Passed')) || !pass || !pass()) return false;
        const mine = number = number % 1000000 + 1;
        if (!win.post(h, 0x8006, (vk & 0xff) | (mods & 7) << 8, mine)) return false;
        for (const end = Date.now() + 1000; Date.now() < end;) {
            await new Promise((r) => setTimeout(r, 8));
            const p = Number(win.prop(h, 'Passed'));
            if (!p || p >> 2 === mine) break;
        }
        return true;
    }).catch(() => false));

    // The shortcut works in the Spline view too, so the helper needs it as Windows knows it. One line per shortcut:
    // key number, 1 Shift + 2 Ctrl + 4 Alt, name
    const file = path.join(folder, 'view-switch-keys.txt');
    function keyLine(combo) {
        const m = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(.+)$/.exec(combo); if (!m) return null;
        const fn = /^F(\d+)$/.exec(m[4]);
        let mods = (m[3] ? 1 : 0) | (m[1] ? 2 : 0) | (m[2] ? 4 : 0), vk = fn ? 0x6F + Number(fn[1]) : NAMED[m[4]];
        if (!vk) {
            if (m[4].length !== 1) return null;
            const r = win.scan(m[4].toLowerCase().charCodeAt(0)); if (r < 0) return null;      // not on this keyboard
            vk = r & 0xff; mods |= (r >> 8) & 7;
        }
        return `${vk} ${mods} ${combo}`;
    }
    ipcMain.handle('kf:switchKeys', (_e, list) => {
        const text = (Array.isArray(list) ? list : []).map((c) => keyLine(String(c))).filter(Boolean).join('\n');
        let was = ''; try { was = fs.readFileSync(file, 'utf8'); } catch (e) {}
        if (text === was) return;
        try { fs.writeFileSync(file, text); } catch (e) { return; }
        post(0x8004);
    });
    return { took: () => { if (h) post(0x8007); } };
};
