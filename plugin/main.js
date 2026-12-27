// Keyframes panel - Workflow Integration plugin (by vizion1y)
// UI in Electron, all Fusion access through a Python worker (external scripting).
// This version puts the panel's window inside Fusion's Keyframes view (inside.js). If that can't be done in this Resolve
// it starts main-overlay.js instead: the panel as it was before, a window that lies on top of the view.
const { app, BrowserWindow, Menu, ipcMain, screen, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');

// Standalone: started by autostart.scriptlib or the installer (electron.exe main.js --standalone) instead of from
// Resolve's menu. It stays hidden until Resolve answers and closes together with Resolve.
const STANDALONE = process.argv.includes('--standalone');
let resolveUp = !STANDALONE;
// one settings folder for both ways of starting: electron.exe main.js (standalone) ignores package.json and
// would use the generic "Electron" folder, so settings and the single-instance lock would be split. Settings stored
// there by older versions are copied over once.
try {
    const ud = path.join(app.getPath('appData'), 'vizion1y-keyframes');
    if (!fs.existsSync(ud)) {
        const old = path.join(app.getPath('appData'), 'Electron');
        fs.mkdirSync(ud, { recursive: true });
        if (fs.existsSync(path.join(old, 'kf-float.json'))) {
            for (const n of ['Local Storage', 'kf-float.json']) {
                try { fs.cpSync(path.join(old, n), path.join(ud, n), { recursive: true }); } catch (e) {}
            }
        }
    }
    app.setPath('userData', ud);
} catch (e) {}
let W = null, noInside = '';
if (+process.env.KF_HANGS >= 3) noInside = 'it hung or crashed three times';
else try { W = require('./inside.js'); } catch (e) { noInside = 'inside.js: ' + e.message; }
// A program that looks through Resolve's window with Windows' accessibility interface gets to the panel in it too. Chromium
// then describes the whole page for it on every change, and the panel stands still for seconds while it is resized
app.commandLine.appendSwitch('disable-renderer-accessibility');
if (!app.requestSingleInstanceLock()) { app.exit(0); }   // one panel only (menu + autostart)
// opening it from Resolve's menu while the panel already runs: that copy quits, this one comes back
app.on('second-instance', async (_e, argv) => {
    closedUntilHidden = false;
    if (argv.includes('--autostart')) { newResolve = true; return; }   // Resolve was restarted before this copy noticed: it just carries on
    if (!win) return;
    // not connected (e.g. External scripting is off): there is no view to go into, so show it floating with its hint
    const scriptingOff = !workerReady && /returned nothing/.test(workerErr || '');
    if (!docked || scriptingOff) { if (scriptingOff) showHint(); showFloating(true); win.focus(); return; }
    const r = await askT('dock', { pids: [process.pid], light: true }, 3000);
    if (r.ok && !r.visible) await ask('showview', { view: 'Keyframes', show: true });
});
// what went wrong, for bug reports
let notes = 0;
function note(t) { if (notes++ < 100) try { fs.appendFileSync(path.join(app.getPath('userData'), 'inside.log'), new Date().toISOString() + ' ' + t + '\n'); } catch (e) {} }
// the way without the panel inside the view: the same start options, the older main file
function fallBack(why) {
    note('on top of the view instead: ' + why);
    leaveView();
    const over = path.join(__dirname, 'main-overlay.js'), args = process.argv.slice(1);
    const i = args.findIndex((a) => !a.startsWith('--') && [__dirname, __filename].includes(path.resolve(a)));
    if (i < 0) args.unshift(over); else args[i] = over;
    app.relaunch({ args });
    app.quit();
}

// ---------------- Python worker ----------------
let worker = null, workerReady = false, workerErr = null, wid = 1, starting = null;
const waiting = new Map(), sentAt = new Map();
let lastReply = 0, answered = false, workerExe = null;
const HANG_MS = 15000;   // the worker counts as hung only after this long without answering anything

let retryAt = 0, backoff = 500;   // a worker that cannot start (scripting off) is retried slower and slower, up to 10 s
function startWorker() {
    if (starting) return starting;
    if (Date.now() < retryAt) return Promise.resolve(false);
    starting = new Promise((resolve) => {
        const tryExe = (exes) => {
            if (!exes.length) { workerErr = workerErr || 'Python not found (ResolvePython / python / py)'; starting = null; retryAt = Date.now() + backoff; backoff = Math.min(10000, backoff * 2); return resolve(false); }
            const exe = exes[0];
            let p;
            try { p = spawn(exe, ['-u', path.join(__dirname, 'kfworker.py')], { windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); }
            catch (e) { workerErr = exe + ': ' + e.message; return tryExe(exes.slice(1)); }
            let buf = '', settled = false, stderr = '';
            p.on('error', (e) => { workerErr = exe + ': ' + e.message; if (!settled) { settled = true; tryExe(exes.slice(1)); } });
            p.stdin.on('error', () => {});   // worker gone (crashed / killed): the exit handler cleans up
            p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
            p.on('exit', (code) => {
                const was = workerReady;
                if (worker && worker !== p) return;   // an old worker that was let go: a new one runs already
                workerReady = false; worker = null; watching = '';
                for (const [, w] of waiting) w({ ok: false, err: 'worker exited' });
                waiting.clear(); sentAt.clear();
                if (!settled) { settled = true; workerErr = `${exe} exited ${code}: ${stderr.slice(-300)}`; tryExe(exes.slice(1)); }
                else if (was) { workerErr = 'worker exited ' + code + ': ' + stderr.slice(-300); starting = null; }
            });
            p.stdout.on('data', (d) => {
                buf += d;
                let i;
                while ((i = buf.indexOf('\n')) >= 0) {
                    const line = buf.slice(0, i); buf = buf.slice(i + 1);
                    let m; try { m = JSON.parse(line); } catch (e) { continue; }
                    if (m.id === 0 && !settled) {
                        settled = true; starting = null;
                        if (m.ok) { worker = p; workerExe = exe; workerReady = true; workerErr = null; lastReply = Date.now(); answered = false; backoff = 500; retryAt = 0; resolve(true); }
                        else { workerErr = m.err; retryAt = Date.now() + backoff; backoff = Math.min(10000, backoff * 2); resolve(false); }
                        continue;
                    }
                    if (m.ev === 'open') { onViewOpen(); continue; }
                    const w = waiting.get(m.id); if (w) { waiting.delete(m.id); sentAt.delete(m.id); lastReply = Date.now(); answered = true; w(m); }
                }
            });
            setTimeout(() => { if (!settled) { settled = true; starting = null; workerErr = exe + ': no answer in 10 s'; try { p.kill(); } catch (e) {} resolve(false); } }, 10000);
        };
        // Resolve's own Python first (every Studio install has it), a system Python as fallback
        const rp = path.join(path.dirname(process.execPath), '..', 'ResolvePython', 'ResolvePython.exe');
        tryExe((fs.existsSync(rp) ? [rp] : []).concat(['python', 'py']));
    });
    return starting;
}

// ask with a time limit. A late answer only means the worker is busy (a scan or a commit can take seconds), so the
// caller just gets an error. The worker is killed and restarted only when it has answered nothing for HANG_MS while
// a request has been waiting that long (e.g. connected while Resolve was still starting), never for one slow reply.
function workerHung() {
    if (!worker) return false;
    const now = Date.now();
    let oldest = now; for (const [, t] of sentAt) if (t < oldest) oldest = t;
    // until the worker has answered a first request (e.g. connected while Resolve was still starting) 5 s is enough
    const lim = answered ? HANG_MS : 5000;
    return now - oldest > lim && now - lastReply > lim;
}
function askT(cmd, extra, ms) {
    return new Promise((res) => {
        let done = false;
        const t = setTimeout(() => { if (done) return; done = true; if (workerHung()) { try { worker.kill(); } catch (e) {} } res({ ok: false, err: cmd + ': no answer in ' + ms + ' ms' }); }, ms);
        ask(cmd, extra).then((r) => { if (done) return; done = true; clearTimeout(t); res(r); });
    });
}
async function ask(cmd, extra) {
    if (!resolveUp) return { ok: false, err: 'Resolve is not running' };
    if (!workerReady) { const ok = await startWorker(); if (!ok) return { ok: false, err: workerErr }; }
    return new Promise((resolve) => {
        const id = wid++;
        waiting.set(id, resolve); sentAt.set(id, Date.now());
        try { worker.stdin.write(JSON.stringify(Object.assign({ id, cmd }, extra || {})) + '\n'); }
        catch (e) { waiting.delete(id); sentAt.delete(id); resolve({ ok: false, err: String(e.message || e) }); }
    });
}

let accent;      // the panel's accent colour, for the "+" in Resolve's Keyframes button (kfworker.py, button_tick)
ipcMain.on('kf:accent', (_e, c) => { accent = String(c || ''); });
ipcMain.handle('kf:ask', (_e, cmd, extra) => {
    if (cmd === 'tick') return ask(cmd, Object.assign({}, extra, { idle: idleFor(1500) }));
    if (!/^(inputs|typeinputs|values|scales)$/.test(cmd)) noteActivity();   // the panel's own reads are no activity
    return ask(cmd, extra);
});

// Activity: winwatch.py reports clicks, keys and window changes in Resolve or the panel. In between nothing changes
// in Fusion, so the panel only looks a few times a second (page: kf:wake, dock loop: dockT). Without winwatch
// (not started yet, or it ended) nothing counts as idle.
let lastActivity = 0, activityKnown = false;
const idleFor = (ms) => activityKnown && Date.now() - lastActivity > ms;
function noteActivity() {
    const wasIdle = idleFor(1000);
    lastActivity = Date.now();
    if (!wasIdle) return;
    if (win && !win.isDestroyed()) win.webContents.send('kf:wake');
    if (dockT && dockSlow) { clearTimeout(dockT); dockT = null; dockLoop(); }
    if (watchT && watchSlow) { clearTimeout(watchT); watch(); }
}
let dockT = null, dockSlow = false;   // the dock loop's next run, and whether it is a slow one

// ---------------- windows ----------------
let win = null, hwnd = 0n;            // the panel
let pop = null, popH = 0n;            // its menus and popups (js/popup.js): transparent, covers the display, clicks pass through
let loaded = false, quitting = false;
let docked = true, hinting = false, undockedBounds = null;
let rmain = 0n;                       // Resolve's main window
let closedUntilHidden = false;        // closed with 'Close panel': until it is opened from Resolve's menu or Resolve starts again
const handleOf = (w) => { const b = w.getNativeWindowHandle(); return b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0)); };
// Not connected to Resolve there is no view to go into: the docked panel then shows floating with the reason in the
// middle ('hinting'). It moves, resizes and closes like the undocked panel, but the Dock setting stays as it is and the
// panel docks as soon as Resolve answers.
const floating = () => !docked || hinting;
const send = (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); };

// windows that stand on their own belong to Resolve's window: above it, minimized with it (the panel inside the view
// is a part of it anyway)
const ownedBy = new Map();
async function own(h) {
    if (!h || !rmain || ownedBy.get(h) === rmain) return;
    ownedBy.set(h, rmain);
    const r = await askT('own', { hwnd: String(h) }, 5000);
    if (!r.ok || !r.owned) ownedBy.delete(h);
}

function createWindow() {
    loaded = false;
    win = new BrowserWindow({
        width: 900, height: 420, frame: false, show: false, backgroundColor: '#282828', title: 'Keyframes+',
        minWidth: 1, minHeight: 1, maximizable: false, skipTaskbar: true, hasShadow: false, roundedCorners: false, thickFrame: false,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false, additionalArguments: ['--kf-inside'] },
    });
    const me = win;
    hwnd = handleOf(win);
    noCaption(win); W.plain(hwnd);
    win.loadFile('index.html');
    // the panel only ever shows its own page: no navigation (e.g. a file dropped onto it) and no new windows except the
    // one for its menus
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(({ url, frameName }) => url === 'about:blank' && frameName === 'kfpop' ? {
        action: 'allow',
        overrideBrowserWindowOptions: {
            width: 300, height: 200, frame: false, show: false, transparent: true, backgroundColor: '#00000000', title: 'Keyframes+', focusable: false,
            skipTaskbar: true, hasShadow: false, roundedCorners: false, thickFrame: false, resizable: false, webPreferences: { backgroundThrottling: false },
        },
    } : { action: 'deny' });
    win.webContents.on('did-create-window', (w) => {
        pop = w; popH = handleOf(w); popWhere = '';
        noCaption(w); W.plain(popH);
        w.setIgnoreMouseEvents(true);
        w.webContents.on('will-navigate', (e) => e.preventDefault());
        w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        w.on('close', closeAsked);
        w.on('closed', () => {
            if (pop !== w) return;
            pop = null; popH = 0n; capRects = [];
            if (win === me && !me.isDestroyed()) me.destroy();      // it went with Resolve's window, the menus in it too: both start again
        });
        scaleOf = 0; matchScale(); own(popH);
    });
    win.webContents.on('did-finish-load', () => { loaded = true; scaleOf = 0; matchScale(); send('kf:hint', hinting); });
    win.on('moved', () => setTimeout(saveFloat));
    win.on('close', closeAsked);
    // the page crashed: a new window (after the third time the other way, without the panel inside the view)
    win.webContents.on('render-process-gone', (_e, d) => {
        if (win !== me || quitting) return;
        note('the page is gone: ' + d.reason);
        if (Date.now() - crashAt > 600000) crashes = 0;
        crashAt = Date.now();
        if (++crashes > 3) fallBack('its page crashed three times'); else me.destroy();
    });
    // its window can be destroyed from outside: with Resolve's window, if the sheet could not let go of it first. The page
    // starts again then.
    win.on('closed', () => {
        if (win !== me) return;
        win = null; host = sheet = 0n;
        capDrag = false; clearInterval(resizeT); resizeT = null;
        if (pop && !pop.isDestroyed()) pop.destroy();
        if (!quitting && resolveUp) setTimeout(() => { if (!win && !quitting) { createWindow(); win.webContents.once('did-finish-load', () => { if (floating()) applyFloating(); else seekFor(1000); }); } }, 50);
    });
}
let crashes = 0, crashAt = 0;
// Alt+F4 on the panel or on a popup: the same as 'Close panel'. The windows themselves stay
function closeAsked(e) { if (!quitting) { e.preventDefault(); closePanel(); } }
function closePanel() { if (STANDALONE) { closedUntilHidden = true; endHint(); hidePanel(); } else app.quit(); }
// activation changes make Windows paint a white caption bar into a frameless window (see ncfix.js)
function noCaption(w) { try { require('./ncfix.js').install(w); } catch (e) {} }

// Resolve draws its UI at the same pixel size whatever Windows' display scaling says, Electron scales with it.
// Undo Windows' scaling inside the panel so it matches Resolve at 125 / 150 / 200 % too: one CSS pixel is one device pixel.
let scaleOf = 0;
const displayAt = (p) => { try { return screen.getDisplayNearestPoint(screen.screenToDipPoint(p)); } catch (e) { return screen.getPrimaryDisplay(); } };
const corner = () => W.origin(!floating() && host ? host : hwnd) || { x: 0, y: 0 };      // the panel's corner on the screen
function matchScale() {
    if (!win || win.isDestroyed()) return;
    const sf = (floating() ? screen.getDisplayMatching(win.getBounds()) : displayAt(corner())).scaleFactor || 1;
    if (sf === scaleOf) return;
    scaleOf = sf;
    for (const w of [win, pop]) if (w && !w.isDestroyed()) try { w.webContents.setZoomFactor(1 / sf); } catch (e) {}
    placed = ''; popAt = '';
}

// ---------------- inside the view ----------------
// Every comp has its own Keyframes view. The panel shows for the one that is on screen; the helper in Resolve (kfworker.py,
// INSIDE_JOB) names it. The panel's window sits on the helper's sheet over the views and stays there while no view shows:
// the helper hides and shows the sheet together with the view.
let host = 0n, sheet = 0n;            // the view it shows for, and the sheet over it that holds its window (see inside.js)
const views = new Set();              // the views named so far
let msg = 0, helper = false, helperAt = 0, helperTries = 0;
let placed = '';
const shown = () => !!win && !win.isDestroyed() && (floating() ? win.isVisible()
    : !!host && W.visible(host) && W.visible(hwnd) && W.parent(hwnd) === sheet && !W.minimized(rmain));
let cover = { w: 0, h: 0 };           // the window's size: at least as far as the view reaches
function biggest() {
    let { w = 1920, h = 1080 } = W.size(rmain) || {};
    for (const d of screen.getAllDisplays()) { w = Math.max(w, Math.ceil(d.size.width * d.scaleFactor)); h = Math.max(h, Math.ceil(d.size.height * d.scaleFactor)); }
    return { w, h };
}
let entering = false;
async function enterView(v) {
    if (entering || !win || !loaded || floating() || closedUntilHidden || !W.alive(v)) return;
    const was = shown(), at = W.sheet(v);
    if (!at) return;
    if (!W.inView(hwnd) && win.isVisible()) win.hide();
    if (!W.inView(hwnd)) { win.setMinimumSize(1, 1); win.setAlwaysOnTop(false); }
    cover = biggest();
    if (!onCard()) W.behind(v, false);
    const fresh = !W.inView(hwnd);
    if (W.parent(hwnd) !== at) { if (!W.attach(hwnd, at, cover.w, cover.h)) return; } else W.grow(hwnd, cover.w, cover.h);
    ownedBy.delete(hwnd);
    if (hooked !== win) { hooked = win; win.hookWindowMessage(msg, told); }
    host = v; sheet = at; views.add(v); placed = '';
    if (fresh) {
        // the sheet has to show first: Windows says nothing when a window in a hidden one is shown, and without its word
        // Electron doesn't draw the page (it doesn't either when something else made the window visible)
        entering = true;
        try { await follow(); } finally { entering = false; }
        if (sheet !== at || !win || win.isDestroyed()) return;       // closed or undocked meanwhile
        if (!W.visible(at)) { leaveView(); return; }                 // the view went away again, or Resolve is busy: next time
    }
    win.showInactive();
    matchScale(); place();
    follow();
    if (!was && shown()) nowShown();
}
function leaveView() {
    if (host && inPanel()) W.focus(rmain);      // the keyboard goes back to Resolve
    if (host && !onCard()) W.behind(host, true);
    host = sheet = 0n; placed = '';
    if (win && !win.isDestroyed() && W && W.inView(hwnd)) { win.hide(); W.detach(hwnd); follow(); }
}
const follow = async () => { if (helper && rmain) await W.call(rmain, msg, 0x400000000n, 1000); };   // the panel came or left: the sheet shows or goes
const onCard = () => { try { return !/disabled|unavailable/.test(app.getGPUFeatureStatus().gpu_compositing); } catch (e) { return true; } };
// the view got another place or size (a splitter, Resolve's window): only the page inside the window follows. The view
// itself sends word the moment it happens (kfworker.py, guard); watch() looks too. The page gets the next place once it
// has drawn the last one, so it is never behind by more than one
let hooked = null, placing = 0, placeNext = null, toldAt = 0;
function place(onlyCut) {      // onlyCut: not before the sheet is cut out for the new place
    if (W.minimized(rmain)) return;
    const s = W.size(host), v = W.origin(host), o = W.origin(hwnd);
    if (!s || !v || !o || !s.w || !s.h) return;
    const r = { x: v.x - o.x, y: v.y - o.y, w: s.w, h: s.h }, c = onlyCut ? W.cut(sheet) : null;
    if (!onlyCut || (c && c.left === r.x && c.top === r.y && c.right === r.x + r.w && c.bottom === r.y + r.h)) put(r);
}
function put(r) {
    const k = [r.x, r.y, r.w, r.h].join();
    if (k === placed) { placeNext = null; if (!placing) W.drawn(); return; }
    if (placing && Date.now() - placing < 250) { placeNext = r; return; }
    if (r.x + r.w > cover.w || r.y + r.h > cover.h) {   // Resolve's window can have become bigger than any display
        const c = biggest();
        if (r.x + r.w > c.w || r.y + r.h > c.h) { W.drawn(); return; }   // while Windows minimizes or restores Resolve: not a real place
        cover = c; W.grow(hwnd, c.w, c.h);
    }
    placed = k; placing = Date.now(); placeNext = null;
    send('kf:place', r);
}
ipcMain.on('kf:placed', () => {
    placing = 0;
    if (placeNext && host && !floating()) put(placeNext); else if (W) W.drawn();
});
// word from the view: with a place it is about to go there, without one it is there
function told(a, b) {
    if (!host || floating()) return;
    const r = { x: a.readInt32LE(0), y: a.readInt32LE(4), w: b.readInt32LE(0), h: b.readInt32LE(4) };
    if (r.w > 0 && r.h > 0) { toldAt = Date.now(); put(r); } else { toldAt = 0; place(); }
}
// Qt can leave the view behind when only something around it moved (kfworker.py, settle): the helper puts it right. Asked
// often while the view has just come up, a few times a second after that
let settling = false, settleAt = 0, shownAt = 0;
// While a mouse button is held (and a moment longer) the view may be dragged: the helper is asked more often, and the page
// goes to a new place only once the sheet is cut out for it. Otherwise it would slide around in the old cut
let heldAt = 0;
const held = (now) => helper && now - heldAt < 500;
function settleView(now) {
    if (!helper || settling || now < settleAt) return;
    settling = true;
    settleAt = now + (now - shownAt < 1500 ? 0 : held(now) ? 50 : idleFor(3000) ? 1000 : 200);
    W.call(rmain, msg, 0x100000000n + host, 1000).then((r) => { if (r === 3n) note('the view does not go where it belongs'); }).finally(() => { settling = false; });
}
// the hidden views, after Resolve's window was minimized or got another place or size: so they come up in the right place
let frame = '', frameAt = 0;
function settleHidden(now) {
    if (!helper) return;
    const r = W.minimized(rmain) ? null : W.rect(rmain), k = r ? [r.left, r.top, r.right, r.bottom].join() : 'minimized';
    if (k !== frame) { if (frame) frameAt = now + 150; frame = k; }
    if (!frameAt || !r || now < frameAt) return;
    frameAt = 0;
    for (const v of views) if (!W.visible(v)) W.call(rmain, msg, 0x100000000n + v, 1000);
}
let seeking = false, seekUntil = 0, seekNext = 0, seekStep = 0;
async function seek() {
    if (seeking || !helper || !rmain) return;
    seeking = true;
    try {
        const v = await W.call(rmain, msg, 1, 1000);
        if (v === -2n) { fallBack("Windows' numbers for its windows are too big"); return; }
        if (v !== null && v > 0n) enterView(v);
        if (v !== null && v >= 0n) for (let i = 2, x; i < 200 && (x = await W.call(rmain, msg, i, 1000)); i++) views.add(x);   // the hidden ones too: watch() sees them come up
    } finally { seeking = false; }
}
function seekFor(ms) { seekUntil = Date.now() + ms; seekNext = 0; seekStep = 20; }
// is the helper in Resolve? If not it is put there, but only once the Fusion page has settled
async function setUp(settled) {
    if (helper || Date.now() < helperAt) return;
    if (!msg) { const n = await askT('insidename', {}, 3000); if (!n.ok) return; msg = W.message(n.name); }
    const there = async () => { const n = await W.call(rmain, msg, 0, 1000); return n === null ? null : n === 0x4B46n; };      // null: no answer, Resolve is busy
    const is = await there();
    if (is === null) return;
    if (!(helper = is)) {
        if (!settled) return;
        const r = await askT('inside', {}, 12000);
        helper = !!await there();
        if (!helper) {
            helperAt = Date.now() + 1500;
            if (r.ok ? r.state === 'busy' : /busy/.test(r.err || '')) return;      // e.g. a dialog is open: as long as it takes
            if ((r.ok && !/^(no answer|no version)$/.test(r.state)) || ++helperTries >= 8) fallBack(r.state || r.err || 'no answer');
            return;
        }
    }
    seekFor(2000);
}

// ---------------- floating ----------------
function applyFloating() {
    if (!win) return;
    leaveView();
    win.setResizable(true); win.setMinimumSize(300, 120);
    const wa = screen.getPrimaryDisplay().workArea;
    send('kf:place', null);
    win.setBounds(undockedBounds || { width: 900, height: 420, x: Math.round(wa.x + (wa.width - 900) / 2), y: Math.round(wa.y + wa.height - 470) });
    showFloating(true);
}
function showFloating(activate) {
    if (!win) return;
    if (rmain && !W.alive(rmain)) { if (workerReady) return; rmain = 0n; }      // Resolve closes: its window took this one along, the new one waits
    if (rmain) own(hwnd); else win.setAlwaysOnTop(true, 'pop-up-menu');      // 'floating' would put it right behind the taskbar, and with that behind Resolve when the taskbar isn't on top itself
    matchScale();
    if (!win.isVisible()) { if (activate) win.show(); else win.showInactive(); }
}
function hidePanel() { if (!win) return; leaveView(); if (win.isVisible()) win.hide(); }
function showHint() {
    if (hinting && shown()) return;   // already there: it stays where the user dragged it
    if (docked && !hinting) { hinting = true; send('kf:hint', true); }
    applyFloating();
}
function endHint() {
    if (!hinting) return;
    hinting = false; send('kf:hint', false);
    if (win && win.isVisible() && !W.inView(hwnd)) win.hide();
}
// X on the hint: closed for this Resolve session, unless the panel is opened again from Resolve's menu
ipcMain.handle('kf:hintClose', () => { scriptHintShown = true; endHint(); hidePanel(); });
// floating window position survives restarts
const floatFile = () => path.join(app.getPath('userData'), 'kf-float.json');
try { undockedBounds = JSON.parse(fs.readFileSync(floatFile(), 'utf8')); } catch (e) {}
function saveFloat() { try { if (win && !docked && !W.inView(hwnd)) { undockedBounds = win.getBounds(); fs.writeFileSync(floatFile(), JSON.stringify(undockedBounds)); } } catch (e) {} }
// undock (like the native panel's float button): close Fusion's Keyframes view and float freely above Resolve.
// Opening the Keyframes view again snaps the panel back.
let sawViewHidden = false;
ipcMain.handle('kf:setDock', async (_e, on, openView) => {
    if (on) saveFloat();
    docked = !!on;
    if (!docked) {
        endHint();
        sawViewHidden = false;
        applyFloating();
        await ask('showview', { view: 'Keyframes', show: false });
    } else {
        if (!hinting && win && !W.inView(hwnd) && win.isVisible()) win.hide();   // X on the floating window: closed until the Keyframes view is opened again
        if (openView) { await ask('showview', { view: 'Keyframes', show: true }); seekFor(2000); }   // dock button: bring the view back
    }
    return docked;
});
ipcMain.handle('kf:close', closePanel);
let resizeT = null;
ipcMain.handle('kf:resize', (_e, dir) => {
    clearInterval(resizeT); resizeT = null;
    if (!dir || !win || !floating()) { saveFloat(); return; }
    const b0 = win.getBounds(), p0 = screen.getCursorScreenPoint();
    resizeT = setInterval(() => {
        if (!win) return;
        const p = screen.getCursorScreenPoint(), dx = p.x - p0.x, dy = p.y - p0.y, b = { ...b0 };
        if (dir.includes('e')) b.width = Math.max(300, b0.width + dx);
        if (dir.includes('s')) b.height = Math.max(120, b0.height + dy);
        if (dir.includes('w')) { b.width = Math.max(300, b0.width - dx); b.x = b0.x + b0.width - b.width; }
        if (dir.includes('n')) { b.height = Math.max(120, b0.height - dy); b.y = b0.y + b0.height - b.height; }
        win.setBounds(b);
    }, 16);
});

// ---------------- menus and popups ----------------
// The view would cut them off, so the page draws them in a window of their own. It covers the display the panel is on;
// 'kf:pop' tells the page where the panel sits in it. Clicks pass through wherever no menu is.
let popWhere = '', popAt = '', capRects = [], capDrag = false, popIgnore = true, popLow = false;
function placePop() {
    if (!pop || pop.isDestroyed()) return;
    const on = shown();
    if (!on) { if (pop.isVisible()) pop.hide(); return; }
    const p = corner(), a = displayAt(p).workArea, k = JSON.stringify(a);
    if (k !== popWhere) { popWhere = k; popAt = ''; pop.setBounds(a); }
    if (pop.isAlwaysOnTop() !== win.isAlwaysOnTop()) pop.setAlwaysOnTop(win.isAlwaysOnTop(), 'pop-up-menu');      // not connected: nothing owns the two
    if (!pop.isVisible() && (!rmain || ownedBy.has(popH))) pop.showInactive();
    const r = W.rect(popH), s = floating() ? W.size(hwnd) : W.size(host); if (!r || !s) return;
    const at = { x: p.x - r.left, y: p.y - r.top, w: s.w, h: s.h }, ka = JSON.stringify(at);
    if (ka !== popAt) { popAt = ka; send('kf:pop', at); if (!floating()) W.moved(hwnd); }
}
ipcMain.handle('kf:capture', (_e, rects, drag) => {
    const was = capRects.length;
    capRects = Array.isArray(rects) ? rects : []; capDrag = !!drag;
    if (capRects.length && (!was || popLow) && popH) { W.raise(popH); popLow = false; }
    popMouse();
});
function popMouse() {
    if (!pop || pop.isDestroyed()) return;
    let mine = capDrag;
    if (!mine && capRects.length) {
        const r = W.rect(popH), c = screen.dipToScreenPoint(screen.getCursorScreenPoint());
        mine = !!r && capRects.some(([x, y, w, h]) => c.x >= r.left + x && c.x < r.left + x + w && c.y >= r.top + y && c.y < r.top + y + h);
    }
    if (popIgnore === !mine) return;
    popIgnore = !mine;
    try { pop.setIgnoreMouseEvents(popIgnore); } catch (e) {}
}
// menus are clicked without taking the keyboard; the settings, the key box and the number box need it
ipcMain.handle('kf:popFocus', (_e, on) => {
    if (!pop || pop.isDestroyed()) return;
    if (!on) {
        if (pop.isFocused()) takeFocus(true);
        // setFocusable(false) activates whatever window lies below this one. That has to be the active one already: another
        // one would come up in the middle of the click that closed the settings, and Resolve would drop that click
        W.above(popH, W.foreground());
        pop.setFocusable(false);
        W.above(popH, floating() ? hwnd : rmain); popLow = true;
    } else { focusHold = Date.now() + 500; pop.setFocusable(true); pop.focus(); pop.webContents.focus(); }
    pop.setSkipTaskbar(true);
});

// ---------------- keyboard ----------------
// Inside the view the panel is a part of Resolve's window, so Windows never tells it that it was activated or left. It
// takes the keyboard on a click, and gives it back on a click anywhere else in Resolve. 'kf:focused' tells the page.
let viewSwitch = null, hasFocus = false, wasMine = false, focusHold = 0, leftAt = 0, busy = false, hoverFocus = false, down = false, anyDown = false;
const inPanel = () => floating() ? !!win && win.isFocused() : !!host && W.foreground() === rmain && W.has(hwnd, W.focused());
function takeFocus(always) {
    if (!win) return;
    if (floating()) { win.focus(); return; }
    if (!host || !shown()) return;
    if (W.foreground() !== rmain) { if (!always) return; W.activate(rmain); }
    if (!W.has(hwnd, W.focused())) W.focus(hwnd);
    if (!win.webContents.isFocused()) win.webContents.focus();
}
let releasing = false;
async function releaseFocus() {
    if (!inPanel() || releasing) return;
    if (!floating()) { W.focus(rmain); return; }
    releasing = true;      // the worker can be busy: one request at a time
    try { await askT('focusResolve', {}, 3000); } finally { releasing = false; }
}
ipcMain.handle('kf:grab', () => takeFocus(false));
ipcMain.handle('kf:busy', (_e, b) => { busy = !!b; });
ipcMain.handle('kf:hoverFocus', (_e, on) => { hoverFocus = !!on; });
ipcMain.handle('kf:focus', async (_e, on) => { if (on) takeFocus(false); else await releaseFocus(); });
// a mouse button went down (seen here or by winwatch.py: only one of the two notices a very short click): anywhere else
// in Resolve it takes the keyboard from the panel. Not before the button is up again: Resolve's window coming alive in the
// middle of a press ends the press, and the click would do nothing
let leaving = false, upAt = 0;
function pressedNow() {
    if (floating() || !inPanel()) return;
    const x = W.under();
    leaving = !!x && !W.has(hwnd, x) && !(popH && W.has(popH, x)) && W.root(x) === rmain;
    upAt = 0;
}
function leaveNow() {
    if (!leaving) return;
    if (anyDown) { upAt = 0; return; }
    upAt = upAt || Date.now();
    if (Date.now() - upAt < 20) return;      // Resolve gets the button's end first
    leaving = false;
    if (!floating() && inPanel()) W.focus(rmain);
}
function watchFocus() {
    const mine = inPanel(), p = pop && !pop.isDestroyed() && pop.isFocused();
    const b = W.buttons(), pressed = b.hit && !anyDown;
    down = b.left; anyDown = b.any;
    if (mine && pressed) pressedNow();
    leaveNow();
    if (mine && !pressed && !leaving && hoverFocus && !busy && !anyDown) {
        const x = W.under();
        if (x && !W.has(hwnd, x) && !(popH && W.has(popH, x))) releaseFocus();
    }
    let f = mine || !!p || Date.now() < focusHold;
    // a click on the panel while the settings have the keyboard: it goes from one window to the other by way of Resolve.
    // That is not leaving the panel, or a menu that the same click opened would close again
    if (f) leftAt = 0;
    else if (hasFocus) {
        const r = W.rect(floating() ? hwnd : host), c = screen.dipToScreenPoint(screen.getCursorScreenPoint());
        if (r && c.x >= r.left && c.x < r.right && c.y >= r.top && c.y < r.bottom) { leftAt = leftAt || Date.now(); f = Date.now() - leftAt < 150; }
    }
    if (p) focusHold = 0;
    if (mine && !wasMine && !floating() && viewSwitch) viewSwitch.took();
    wasMine = mine;
    if (f !== hasFocus) { hasFocus = f; send('kf:focused', f); }
}

// ---------------- what Windows says, a few dozen times a second ----------------
let watchT = null, watchSlow = false, wasShown = false, lost = false;      // lost: the view is gone since the last dock answer
function nowShown() {
    wasShown = true; shownAt = Date.now(); settleAt = 0;
    if (viewWasOn === false && viewPage === 'fusion') viewOpened = true;
    viewWasOn = true; viewPage = 'fusion';
    send('kf:dockState', { docked, visible: true, shown: true, err: null, opened: viewOpened });
    viewOpened = false;
}
function watch() {
    watchT = null; watchSlow = false;
    let ms = 100;
    try {
        if (win && !win.isDestroyed() && loaded) {
            const now = Date.now();
            settleHidden(now);
            if (!floating() && !closedUntilHidden) {
                let on = shown();
                if (!on) {
                    // closed, another page, or another comp: that one has a view of its own
                    for (const v of [...views]) {
                        if (!W.alive(v)) { views.delete(v); if (v === host) host = 0n; } else if (v !== host && W.visible(v)) { enterView(v); break; }
                    }
                    on = shown();
                }
                if (on && !wasShown) nowShown();
                else if (!on && wasShown) {
                    wasShown = false; lost = true;
                    if (W.foreground() === rmain && W.has(hwnd, W.focused())) W.focus(rmain);      // the keyboard doesn't stay in a panel that is gone
                    send('kf:dockState', { docked, visible: false, shown: false, err: null });
                    if (dockT) { clearTimeout(dockT); dockT = null; dockLoop(); }
                }
                if (down) { if (!held(now)) settleAt = Math.min(settleAt, now + 50); heldAt = now; }
                if (on) { if (now - toldAt > 60) place(held(now)); settleView(now); } else if (now < seekUntil && now >= seekNext) { seekStep = Math.min(400, seekStep * 1.5); seekNext = now + seekStep; seek(); }
            }
            if (shown()) matchScale();
            placePop(); watchFocus(); popMouse();
            const on = shown();
            ms = capRects.length || (on && down) ? 8 : hasFocus || now < seekUntil ? 15 : 30;
            if (closedUntilHidden && !on) ms = 200;
            if (idleFor(3000) && !capRects.length) { ms = on ? 100 : 200; watchSlow = true; }
        }
    } catch (e) {}
    watchT = setTimeout(watch, ms);
}

// ---------------- what Fusion says ----------------
// winwatch.py: activity in Resolve, and a watch over this process. Resolve's window waits for the panel's window in some
// situations, so if this process hangs it is ended (the panel starts again by itself).
let ww = null, wwHwnd = null;
function winWatch(rh) {
    if (!workerExe) return;
    if (!ww) {
        try {
            ww = spawn(workerExe, ['-u', path.join(__dirname, 'winwatch.py')], { windowsHide: true, detached: true });   // detached: it outlives a killed panel to start it again
            let buf = '';
            ww.stdout.on('data', (d) => {
                buf += d; let i;
                while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.press) pressedNow(); if (m.act) { activityKnown = true; noteActivity(); } } catch (e) {} }
            });
            ww.stdin.on('error', () => {});
            ww.on('exit', () => { ww = null; wwHwnd = null; activityKnown = false; });
        } catch (e) { ww = null; return; }
    }
    const k = rh + ' ' + hwnd + ' ' + msg;
    if (rh && k !== wwHwnd) { wwHwnd = k; try { ww.stdin.write(JSON.stringify({ hwnd: rh, pids: [process.pid], guard: { hwnd: Number(hwnd), pid: process.pid, msg, cmd: [process.execPath, ...process.argv.slice(1)] } }) + '\n'); } catch (e) {} }
}
let watching = '';   // 'wait': the worker tells the moment the Keyframes view opens
function setWatch(mode) {
    if (mode === watching || !workerReady) return;
    watching = mode; ask('dockwatch', { on: !!mode, wait: mode === 'wait' });
}
function onViewOpen() {
    if (!win || floating() || closedUntilHidden || shown()) return;
    seekFor(1000);
    if (watchT) { clearTimeout(watchT); watch(); }
}
// docked: the Keyframes view was closed on the Fusion page and is open again -> the panel zooms to the render range
let viewWasOn = null, viewPage = '', viewOpened = false, viewMissing = false, fusionSince = 0;
async function dockLoop() {
    dockT = null;
    try {
        const r = await askT('dock', { pids: [process.pid], light: true, accent }, 5000);
        if (!win) throw 0;
        if (r.ok && r.rpid) resolvePid = r.rpid;
        if (r.ok && r.rh) { if (rmain !== BigInt(r.rh)) { rmain = BigInt(r.rh); helper = false; views.clear(); } winWatch(r.rh); own(popH); if (floating()) { own(hwnd); win.setAlwaysOnTop(false); } }
        const onFusion = !!r.ok && r.page === 'fusion' && !r.minimized;
        if (lost && r.ok) { lost = false; if (onFusion) seekFor(1000); }      // perhaps another comp: its view comes up now
        fusionSince = onFusion ? fusionSince || Date.now() : 0;
        if (fusionSince && !helper) await setUp(Date.now() - fusionSince > 1500);
        if (docked) {
            if (hinting) { if (!r.ok) throw 0; endHint(); }   // the hint stays until Resolve answers, then the panel docks
            const on = !!(r.ok && r.visible && (r.page || 'fusion') === 'fusion' && !r.minimized);
            if (r.ok && !shown()) { viewWasOn = on ? viewWasOn : false; if (r.page) viewPage = r.page; }
            if (closedUntilHidden) { setWatch(''); hidePanel(); wasShown = false; send('kf:dockState', { docked, shown: false }); throw 0; }
            const missing = on && helper && !shown();
            if (missing && !viewMissing) seekFor(500); else if (missing && Date.now() >= seekUntil) seekUntil = Date.now() + 500;      // it goes on, but not more often again
            viewMissing = missing;
            setWatch(shown() ? '' : 'wait');
            send('kf:dockState', { docked, visible: on, shown: shown(), err: r.ok ? null : r.err });
        } else if (r.ok) {
            if (!r.visible) sawViewHidden = true;
            else if (sawViewHidden && !closedUntilHidden) {
                // the user opened Fusion's Keyframes view again: snap back
                saveFloat(); docked = true; win.hide(); seekFor(2000);
                send('kf:docked', true);
            }
            if (!docked) {
                // floating: only on the Fusion page and while Resolve is not minimized (and not closed by the user)
                const show = r.page === 'fusion' && !r.minimized && !closedUntilHidden;
                if (show && !shown()) showFloating(); else if (!show) hidePanel();
            }
            setWatch('');
            send('kf:dockState', { docked, shown: shown() });
        }
    } catch (e) {}
    dockSlow = idleFor(3000);
    dockT = setTimeout(dockLoop, dockSlow ? 1000 : docked && shown() ? 500 : 250);
}

// start with Resolve = a copy of autostart.scriptlib in Fusion's Scripts folder: Resolve runs it when it starts and it
// opens the panel. Either way the panel closes together with Resolve.
const autoSrc = path.join(__dirname, 'autostart.scriptlib');
const autoFile = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Blackmagic Design', 'DaVinci Resolve', 'Fusion', 'Scripts', 'keyframes-plus.scriptlib');
// versions up to 1.0.2 used a shortcut in the Windows Startup folder and kept running between Resolve sessions
const startupLnk = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Keyframes.lnk');
const autoOn = () => { try { return fs.existsSync(autoFile); } catch (e) { return false; } };
function setAuto(on) {
    try {
        if (on) { fs.mkdirSync(path.dirname(autoFile), { recursive: true }); fs.copyFileSync(autoSrc, autoFile); }
        else fs.rmSync(autoFile, { force: true });
        fs.rmSync(startupLnk, { force: true });
    } catch (e) {}
    return autoOn();
}
// the old shortcut becomes the new file (removed only once that is written); a copy from another version is refreshed
try {
    if (fs.existsSync(startupLnk) || (autoOn() && !fs.readFileSync(autoFile).equals(fs.readFileSync(autoSrc)))) setAuto(true);
} catch (e) {}
ipcMain.handle('kf:autoGet', () => autoOn());
ipcMain.handle('kf:autoSet', (_e, on) => setAuto(!!on));
// Resolve's "Use gray background for user interface" (Preferences > User > UI Settings), stored in config.user.xml.
// The Resolve skin follows it; true / false, null = not found. Resolve writes the file at once but applies the
// setting only after a restart, so it is read when the panel starts and again whenever Resolve starts.
const resolvePrefs = () => path.join(process.env.APPDATA || '', 'Blackmagic Design', 'DaVinci Resolve', 'Preferences', 'config.user.xml');
const readGreyUi = () => { try { const m = /<IsGrayUserInterfaceEnabled>(true|false)</.exec(fs.readFileSync(resolvePrefs(), 'utf8')); return m ? m[1] === 'true' : null; } catch (e) { return null; } };
let greyUi = readGreyUi();
ipcMain.handle('kf:greyUi', () => greyUi);
// version and update check. The version comes from package.json (the build stamps it): app.getVersion() would give
// Electron's own version when started as electron.exe main.js. Releases are read from GitHub's public API.
const REPO = 'vizion1y/keyframes-plus';
const appVersion = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || ''; } catch (e) { return ''; } })();
const verParts = (v) => (/(\d+)\.(\d+)\.(\d+)/.exec(String(v)) || [0, 0, 0, 0]).slice(1).map(Number);
const isNewer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
ipcMain.handle('kf:version', () => appVersion);
ipcMain.handle('kf:checkUpdate', async () => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);
    try {
        const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Keyframes-plus' }, signal: ac.signal, cache: 'no-store' });
        if (!r.ok) return { ok: false };
        const j = await r.json(), latest = String(j.tag_name || '').replace(/^v/i, '');
        if (!/^\d+\.\d+\.\d+/.test(latest)) return { ok: false };
        return { ok: true, current: appVersion, latest, newer: isNewer(latest, appVersion), url: j.html_url };
    } catch (e) { return { ok: false }; } finally { clearTimeout(t); }
});
// Shortcuts have their own file, shortcuts.json in the settings folder (%APPDATA%\vizion1y-keyframes), so they can be
// edited, backed up or swapped for someone else's. The page reads it once at start (sync, before its key handling
// is built), writes it when a binding changes in Settings, and gets any outside change while it runs.
const keysFile = () => path.join(app.getPath('userData'), 'shortcuts.json');
let keysText = null;   // what the file holds as far as the panel knows (its own writes are not news)
ipcMain.on('kf:keysRead', (e) => { try { keysText = fs.readFileSync(keysFile(), 'utf8'); } catch (err) { keysText = null; } e.returnValue = keysText; });
ipcMain.handle('kf:keysWrite', (_e, text) => {
    if (typeof text !== 'string' || text.length > 200000) return false;
    try { fs.writeFileSync(keysFile(), text); keysText = text; return true; } catch (e) { return false; }
});
let keysWatchT = null;
function watchKeys() {
    try {
        // the folder, not the file: a file copied over it, or deleted and put back, is still seen
        fs.watch(app.getPath('userData'), (_ev, name) => {
            if (name && String(name).toLowerCase() !== 'shortcuts.json') return;
            clearTimeout(keysWatchT);
            keysWatchT = setTimeout(() => {
                let t = null; try { t = fs.readFileSync(keysFile(), 'utf8'); } catch (e) {}
                if (t === null || t === keysText) return;   // gone (the panel keeps its keys) or the panel's own write
                keysText = t;
                if (win && !win.isDestroyed()) win.webContents.send('kf:keysChanged', t);
            }, 300);
        });
    } catch (e) {}
}
// The panel's key selection for other tools on this PC (js/fusion.js shareSel): selection.json in the settings folder.
// It exists only while the panel runs: removed on start and on quit. After a crash 'pid' is no longer running.
const selFile = () => path.join(app.getPath('userData'), 'selection.json');
const dropSel = () => { try { fs.rmSync(selFile(), { force: true }); } catch (e) {} };
let selText = null, selBusy = false, selEnd = false;
if (app.hasSingleInstanceLock()) dropSel();   // not a second copy that is about to quit
ipcMain.handle('kf:shareSelection', (_e, o) => { selText = JSON.stringify(Object.assign({ format: 1, pid: process.pid, written: Date.now() }, o)); writeSel(); });
async function writeSel() {
    if (selBusy) return;
    selBusy = true;
    // written next to it and moved over, so a reader never sees half a file; while a reader has it open the move can fail
    for (let tries = 0; selText !== null && !selEnd && tries < 40;) {
        const text = selText, tmp = selFile() + '.tmp';
        try {
            await fs.promises.writeFile(tmp, text);
            if (selEnd) break;
            fs.renameSync(tmp, selFile());
            if (selText === text) selText = null;
            tries = 0;
        } catch (e) { tries++; await new Promise((r) => setTimeout(r, 50)); }
    }
    selBusy = false;
}
app.on('will-quit', () => { selEnd = true; dropSel(); try { fs.rmSync(selFile() + '.tmp', { force: true }); } catch (e) {} });
// the switch between Fusion's Spline view and the panel
viewSwitch = require('./viewswitch.js')({ ipcMain, folder: app.getPath('userData'), send: (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); },
    give: () => { releaseFocus(); }, take: () => { if (floating()) return true; takeFocus(false); return inPanel(); },
    pass: () => !floating() && shown() && inPanel() });
// opens a release page in the default browser; only pages of this repo
ipcMain.handle('kf:openRelease', (_e, url) => {
    if (typeof url === 'string' && url.startsWith(`https://github.com/${REPO}/releases/`)) shell.openExternal(url);
});

app.whenReady().then(() => {
    Menu.setApplicationMenu(null);      // or its keys would work: Ctrl+R, Ctrl+W ...
    if (!W) { fallBack(noInside); return; }
    watchKeys();
    createWindow();
    const displaysChanged = () => { scaleOf = 0; placed = ''; popWhere = ''; if (host) enterView(host); };
    screen.on('display-metrics-changed', displaysChanged);
    screen.on('display-added', displaysChanged); screen.on('display-removed', displaysChanged);
    win.webContents.once('did-finish-load', () => {
        watch();
        if (STANDALONE) { watchResolve(); return; }
        // until the first dock answer arrives show it floating, so an error is visible
        showHint();
        dockLoopOn = true;   // claimed now, so the Resolve watcher cannot start a second loop while the worker starts
        startWorker().then(() => { setupFor = worker; dockLoop(); });
        setTimeout(watchResolve, 3000);   // after a Resolve crash this copy must not keep running hidden
    });
});

// every 3 s check whether Resolve runs: connect once it does, quit when it closes
let dockLoopOn = false;
// true / false, or null when it cannot be told (then nothing changes). Once the worker has named Resolve's process,
// that process id is checked directly; tasklist is only the way to find a Resolve that is starting.
let resolvePid = 0, newResolve = false;   // newResolve: another Resolve has started since
function resolveRunning() {
    if (resolvePid) {
        try { process.kill(resolvePid, 0); return Promise.resolve(true); }
        catch (e) {
            if (e.code !== 'ESRCH') return Promise.resolve(e.code === 'EPERM' ? true : null);   // exists / can't tell
            resolvePid = 0;                                                                     // that process is gone
            if (!newResolve) return Promise.resolve(false);
        }
    }
    newResolve = false;
    return new Promise((res) => execFile('tasklist', ['/FI', 'IMAGENAME eq Resolve.exe', '/NH', '/FO', 'CSV'], { windowsHide: true },
        (err, out) => res(err ? null : /"Resolve\.exe"/i.test(out || ''))));
}
let scriptHintShown = false;   // the floating 'External scripting' hint was shown in this Resolve session
// the worker reached this Resolve session: a later 'returned nothing' means Resolve is closing, not scripting off
let connectedOnce = false;
// While Resolve starts (splash, Project Manager) its scripting answers nothing for a while (measured ~20 s), exactly
// like with External scripting off. Only a Resolve that has run this long without answering counts as scripting off.
const SCRIPT_OFF_MS = 60000;
let resolveSince = 0;   // when this Resolve session was first seen
let setupFor = null;    // the worker the dock loop was started for (the page's requests can start the worker too)
let notSeen = 0;        // checks that found no Resolve since the start
async function watchResolve() {
    try {
        const up = await resolveRunning();
        if (up === null) { /* unknown this time: change nothing */ }
        else if (up && (!workerReady || setupFor !== worker)) {
            resolveUp = true;
            if (!resolveSince) resolveSince = Date.now();
            if (!workerReady) { greyUi = readGreyUi(); send('kf:greyUi', greyUi); }
            if (workerReady || await startWorker()) {
                setupFor = worker; connectedOnce = true; watching = '';
                if (!dockLoopOn) { dockLoopOn = true; dockLoop(); }
            } else if (!scriptHintShown && !connectedOnce && /returned nothing/.test(workerErr || '') && Date.now() - resolveSince > SCRIPT_OFF_MS && win && !shown()) {
                // started with Resolve and External scripting off: nothing could ever dock, so the user would never see
                // why. Show the panel floating once per Resolve session; it explains the setting in the middle.
                scriptHintShown = true; showHint();
            }
        } else if (up === false && (resolveUp || ++notSeen > 1)) {
            // Resolve was closed, or never ran (e.g. started by the installer): nothing stays behind
            quitting = true;
            hidePanel();
            const p = worker;
            endWorker();   // lets it clean up its temp files; stopped after 2 s if it hangs
            if (p && p.exitCode === null) await new Promise((r) => { p.once('exit', r); setTimeout(r, 2500); });
            app.quit();
            return;
        }
    } catch (e) {}
    setTimeout(watchResolve, 3000);
}

// on quit the worker gets end-of-input and finishes by itself (its exit cleanup removes its temp files); a worker
// that does not end within 2 s is stopped
function endWorker() {
    const p = worker; if (!p) return;
    try { p.stdin.end(); } catch (e) {}
    setTimeout(() => { try { if (p.exitCode === null) p.kill(); } catch (e) {} }, 2000).unref();
}
// the window closes by itself when it is recreated: only a quit ends the panel
app.on('window-all-closed', () => { if (quitting) app.quit(); });
app.on('before-quit', () => { quitting = true; leaveView(); endWorker(); try { if (ww) ww.stdin.end('{"quit":true}\n'); } catch (e) {} });
