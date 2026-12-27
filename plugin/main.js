// Keyframes panel for DaVinci Resolve (by vizion1y)
// UI in Electron, all Fusion access through a Python worker (external scripting).
// Docked, Fusion draws the panel itself: the page runs in a window nobody sees, what it draws goes to a widget in Fusion's
// Keyframes view, and mouse and keys come back from there (nativeview.js). Undocked it is the same: Fusion moves the view into a window of its own.
// Only when that isn't possible the page is in an ordinary window, and says why (giveUp, showHint).
const { app, BrowserWindow, Menu, ipcMain, screen, net, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');

// Standalone: started by autostart.scriptlib or the installer (electron.exe main.js --standalone). It stays hidden until
// Resolve answers and closes together with Resolve. Without it: a Workflow Integration, as versions up to 1.0.5 were (their
// menu entry works until Resolve is restarted).
const STANDALONE = process.argv.includes('--standalone');
// opened by hand (Workspace > Scripts > Keyframes+): the view opens too. Not when winwatch.py starts it again after a crash
let openNow = process.argv.includes('--open') && !process.env.KF_HANGS;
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
let W = null, noWindows = '';
try { W = require('./nativeview.js'); } catch (e) { noWindows = 'nativeview.js: ' + e.message; }
// Resolve draws its UI at the same pixel size whatever Windows' display scaling says. So does the panel: one CSS pixel is one
// pixel of the screen, in the page and in every place and size here
app.commandLine.appendSwitch('force-device-scale-factor', '1');
if (!app.requestSingleInstanceLock()) { app.exit(0); }   // one panel only (menu + autostart)
// opening it from Resolve's menu while the panel already runs: that copy quits, this one comes back
app.on('second-instance', async (_e, argv) => {
    closedUntilHidden = false;
    if (argv.includes('--autostart')) { newResolve = true; return; }   // Resolve was restarted before this copy noticed: it just carries on
    if (!win) return;
    // not connected (e.g. External scripting is off): there is no view to go into, so show it floating with its hint
    const scriptingOff = !workerReady && /returned nothing/.test(workerErr || '');
    if (cant || scriptingOff) { if (scriptingOff) await showHint(); showFloating(true); if (win && !native) win.focus(); return; }
    const r = await askT('dock', { pids: [process.pid] }, 3000);
    if (r.ok && !r.visible) await ask('showview', { view: 'Keyframes', show: true });
});
// what went wrong, for bug reports
let notes = 0;
function note(t) { if (notes++ < 100) try { fs.appendFileSync(path.join(app.getPath('userData'), 'inside.log'), new Date().toISOString() + ' ' + t + '\n'); } catch (e) {} }
// The panel can't be drawn in Fusion: for as long as this process runs it floats instead, and its status line says why (js/bars.js)
const CRASHED = 'it stopped working three times';
let cant = +process.env.KF_HANGS >= 3 ? CRASHED : '';
function giveUp(why) {      // why: for the log
    note('not in Fusion: ' + why);
    cant = /^kfview.*missing/.test(why) ? 'a file is missing, please install again' : /^kfview/.test(why) ? 'Windows doesn\u2019t let it read kfview.dll' : /^missing/.test(why) ? 'this version of Resolve isn\u2019t supported' : /did not survive/.test(why) ? 'Resolve crashed last time'
        : /no (answer|version)/.test(why) ? 'Resolve doesn\u2019t answer' : /^it failed/.test(why) ? 'there was an error in Resolve' : 'it couldn\u2019t be loaded';
    wasShown = false; sayHint();
    applyFloating();
}
// a Resolve that was started since: it may work there
function otherResolve() { if (!cant || cant === CRASHED) return; cant = ''; helperTries = 0; sayHint(); rightWindow(); }
// not even a window of its own: a message of Windows' and the end
function stop(why, text) { note(why); quitting = true; hidePanel(); dialog.showErrorBox('Keyframes+', text); app.quit(); }

// ---------------- Python worker ----------------
let worker = null, workerReady = false, workerErr = null, wid = 1, starting = null;
const waiting = new Map(), sentAt = new Map();
let lastReply = 0, answered = false, workerExe = null;
const HANG_MS = 15000;   // the worker counts as hung only after this long without answering anything

let retryAt = 0, backoff = 500;   // a worker that cannot start (scripting off) is retried slower and slower, up to 10 s
function startWorker() {
    if (workerReady) return Promise.resolve(true);
    if (starting) return starting;
    if (Date.now() < retryAt) return Promise.resolve(false);
    starting = new Promise((resolve) => {
        let why = '';      // of the first Python that is there but doesn't work
        const failed = (exes, err) => { if (!/ENOENT|exited 9009/.test(err)) why = why || err; tryExe(exes.slice(1)); };      // 9009: Windows' own stand-in for a Python that isn't installed
        const tryExe = (exes) => {
            if (!exes.length) { workerErr = why || 'Python not found. Install Python 3 (Resolve Studio 21.1 and later bring their own)'; starting = null; retryAt = Date.now() + backoff; backoff = Math.min(10000, backoff * 2); return resolve(false); }
            const exe = exes[0];
            let p;
            try { p = spawn(exe, ['-u', path.join(__dirname, 'kfworker.py')], { windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) }); }
            catch (e) { return failed(exes, exe + ': ' + e.message); }
            let buf = '', settled = false, stderr = '';
            p.on('error', (e) => { if (!settled) { settled = true; failed(exes, exe + ': ' + e.message); } else workerErr = exe + ': ' + e.message; });
            p.stdin.on('error', () => {});   // worker gone (crashed / killed): the exit handler cleans up
            p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
            p.on('exit', (code) => {
                const was = workerReady;
                if (worker && worker !== p) return;   // an old worker that was let go: a new one runs already
                workerReady = false; worker = null; watching = '';
                for (const [, w] of waiting) w({ ok: false, err: 'worker exited' });
                waiting.clear(); sentAt.clear();
                if (!settled) { settled = true; failed(exes, `${exe} exited ${code}: ${stderr.slice(-300)}`); }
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
        // Resolve's own Python first (Studio has it since 21.1), a system Python as fallback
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
const plain = () => hinting || !!cant;      // the page is an ordinary window
const home = () => { const s = W.state(); return s.afloat ? BigInt(s.top) : rmain; };      // the window the panel is in, when Fusion draws it
const sayHint = () => send('kf:hint', hinting || (docked && !!cant), docked ? cant : '');
let native = false;                   // the page's window is the one nobody sees; it goes with the page
const send = (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); };

// the panel's windows on the screen belong to Resolve's window: above it, minimized with it
const ownedBy = new Map();
async function own(h) {
    if (!h || !rmain || ownedBy.get(h) === rmain) return;
    ownedBy.set(h, rmain);
    const r = await askT('own', { hwnd: String(h) }, 5000);
    if (!r.ok || !r.owned) ownedBy.delete(h);
}

function createWindow() {
    loaded = false; native = !plain();
    win = new BrowserWindow({
        width: native ? size.w : 900, height: native ? size.h : 420, frame: false, show: false, title: 'Keyframes+',
        ...(native ? { transparent: true, backgroundColor: '#00000000' } : { backgroundColor: '#282828' }),
        minWidth: 1, minHeight: 1, maximizable: false, skipTaskbar: true, hasShadow: false, roundedCorners: false, thickFrame: false,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false, offscreen: native, additionalArguments: native ? ['--kf-native'] : [] },
    });
    const me = win;
    hwnd = handleOf(win);
    if (native) {
        win.webContents.setFrameRate(Math.min(240, hertz()));
        win.webContents.on('paint', (_e, dirty, image) => { if (win === me) painted(dirty, image); });
        win.webContents.on('cursor-changed', (_e, type) => { if (win === me) cursor(type); });
        // no window on the screen, so Chromium takes the page for one that never has the keyboard: then no field in it can
        // be typed into. Whether it really has it, 'kf:focused' says
        try { win.webContents.debugger.attach(); win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {}); } catch (e) {}
        win.hookWindowMessage(W.EVENT, (a, b) => { if (win === me) told(W.event(a, b)); });
    } else { noCaption(win); W.plain(hwnd); }
    win.loadFile('index.html');
    // the panel only ever shows its own page: no navigation (e.g. a file dropped onto it) and no new windows except the
    // one for its menus
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(({ url, frameName }) => url === 'about:blank' && frameName === 'kfpop' ? {
        action: 'allow',
        overrideBrowserWindowOptions: {
            width: 300, height: 200, frame: false, show: false, transparent: true, backgroundColor: '#00000000', title: 'Keyframes+', focusable: false,
            skipTaskbar: true, hasShadow: false, roundedCorners: false, thickFrame: false, resizable: false, webPreferences: { backgroundThrottling: false, offscreen: false },
        },
    } : { action: 'deny' });
    win.webContents.on('did-create-window', (w) => {
        pop = w; popH = handleOf(w); popWhere = popAt = ''; popIgnore = true;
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
        own(popH);
    });
    win.webContents.on('did-finish-load', () => { if (win !== me) return; loaded = true; hasFocus = false; sayHint(); if (native) send('kf:focused', false); begin(); });
    win.on('moved', () => setTimeout(saveFloat));
    win.on('close', closeAsked);
    // the page crashed: a new window, after the third time a floating one, and if that crashes too it is over
    win.webContents.on('render-process-gone', (_e, d) => {
        if (win !== me || quitting) return;
        note('the page is gone: ' + d.reason);
        if (Date.now() - crashAt > 600000) crashes = 0;
        crashAt = Date.now();
        if (++crashes > 3) {
            if (cant) { stop('it crashes floating too', 'Keyframes+ keeps crashing and was closed.'); return; }
            cant = CRASHED; note('not in Fusion: ' + cant);
        }
        me.destroy();
    });
    win.on('closed', () => {
        if (win !== me) return;
        win = null; letGo();
        capDrag = false; clearInterval(resizeT); resizeT = null;
        if (pop && !pop.isDestroyed()) pop.destroy();
        if (!quitting && resolveUp) setTimeout(() => { if (!win && !quitting) { createWindow(); win.webContents.once('did-finish-load', () => { if (plain()) applyFloating(); }); } }, 50);
    });
}
// The page changes between the two kinds of window by starting anew in the other one. True once it is there
async function rightWindow() {
    if (win && native !== plain()) return loaded || new Promise((r) => win.webContents.once('did-finish-load', () => r(true)));
    const old = win, oldPop = pop;
    const kept = old && loaded ? await Promise.race([old.webContents.executeJavaScript('kfKeep()').catch(() => null), new Promise((r) => setTimeout(r, 4000, null))]) : null;      // js/extras.js: once its last edit is in Fusion
    if (win !== old || (win && native !== plain())) return rightWindow();      // something else happened meanwhile
    letGo(); pop = null; popH = 0n; capRects = []; capDrag = false; clearInterval(resizeT); resizeT = null; popWhere = popAt = '';
    createWindow();
    for (const w of [oldPop, old]) if (w && !w.isDestroyed()) w.destroy();
    const me = win;
    if (kept) me.webContents.once('did-finish-load', () => { if (win === me) send('kf:kept', kept); });
    return new Promise((r) => { me.webContents.once('did-finish-load', () => setTimeout(() => r(win === me))); me.once('closed', () => r(false)); });
}
let crashes = 0, crashAt = 0;
// Alt+F4 on the panel or on a popup: the same as 'Close panel'. The windows themselves stay
function closeAsked(e) { if (!quitting) { e.preventDefault(); closePanel(); } }
function closePanel() { if (STANDALONE) { closedUntilHidden = true; endHint(); hidePanel(); } else app.quit(); }
// activation changes make Windows paint a white caption bar into a frameless window (see ncfix.js)
function noCaption(w) { try { require('./ncfix.js').install(w); } catch (e) {} }

const displayAt = (p) => { try { return screen.getDisplayNearestPoint(p); } catch (e) { return screen.getPrimaryDisplay(); } };
const hertz = () => { try { return Math.round(displayAt(corner()).displayFrequency) || 60; } catch (e) { return 60; } };
// the panel's corner on the screen
function corner() {
    if (!native) return W.origin(hwnd) || { x: 0, y: 0 };
    const s = W.state(), o = s.top ? W.origin(s.top) : null;
    return o ? { x: o.x + s.x, y: o.y + s.y } : { x: 0, y: 0 };
}

// ---------------- in the view ----------------
// Every comp has its own Keyframes view, and the DLL lays the panel over each. What it needs comes from the page: lists of
// drawing steps (js/native.js), and pictures of the page's bars and text fields (js/nativepage.js), cut out of the picture
// that Electron makes of the window nobody sees.
let name = '', helper = false, helperAt = 0, helperTries = 0, round = Date.now() % 1e6;      // helper: the DLL is there and knows this window. round: which time, not the same as an earlier process'
let size = { w: 900, h: 420 };        // the view's
const shown = () => !!win && !win.isDestroyed() && (plain() ? !native && win.isVisible() : native && helper && !!W.state().shown);
// is the DLL in Resolve? If not it is put there, but only once the Fusion page has settled
async function setUp(settled) {
    if (plain() || closedUntilHidden || !loaded || !native) return;
    if (helper) { if (W.there()) return; helper = false; }
    if (Date.now() < helperAt) return;
    const me = win, gone = () => win !== me || !loaded || !native || plain() || closedUntilHidden;      // another window, or none is wanted any more
    if (!name) { const n = await askT('insidename', {}, 3000); if (!n.ok) { const e = n.err || ''; if (/no such file|errno 2\b/i.test(e)) giveUp('kfview.dll is missing'); else if (/errno/i.test(e)) { helperAt = Date.now() + 1500; if (++helperTries >= 8) giveUp('kfview.dll: ' + e); } return; } name = n.name; if (gone()) return; }
    if (!W.open(name)) {
        if (!settled) return;
        const r = await askT('inside', {}, 12000);
        if (gone()) return;
        if (!W.open(name)) {
            helperAt = Date.now() + 1500;
            if (r.ok ? r.state === 'busy' : /busy/.test(r.err || '')) return;      // e.g. a dialog is open: as long as it takes
            if ((r.ok && !/^(no answer|no version)$/.test(r.state)) || ++helperTries >= 8) giveUp(r.state || r.err || 'no answer');
            return;
        }
    }
    if (W.state().bad) { giveUp('it failed in Resolve'); return; }
    // here I am. It lays the panel over the views when the first list is there, and the page needs their size for that
    if (await W.ask(0x8010, hwnd, process.pid + ++round * 2 ** 32) !== 1) return;
    const mine = round; place(); await W.ask(0x8001);
    if (gone()) { W.post(0x8002, mine); return; }
    helper = true; seen = null;
    const s = W.state(); if (s.w > 1 && s.h > 1) resized(s.w, s.h); else resized(size.w, size.h);
    send('kf:keyNames', W.keyNames(rmain)); layout = W.layout(rmain);
    send('kf:again');
}
// docked or undocked: the DLL sees to it, now and whenever another comp's view comes up
function place() { if (native) W.float(docked ? 0 : 1, docked ? null : undockedBounds); }
// off the view: Fusion's own keyframes show again
function letGo() { if (W && helper && !W.askNow(0x8002, 300, round)) W.post(0x8002, round); helper = false; }      // busy: it hears it later
// the view came up somewhere: another comp, or it was opened
let seekUntil = 0, seekNext = 0, seekStep = 0;
function seekFor(ms) { seekUntil = Date.now() + ms; seekNext = 0; seekStep = 20; }

// The page draws for the new size at once. The window with its bars follows a little slower: until then the bars are drawn out
let sizeT = null, sizeAt = 0;
function resized(w, h) {
    size = { w, h };
    const hz = hertz(); if (win && native && win.webContents.getFrameRate() !== Math.min(240, hz)) win.webContents.setFrameRate(Math.min(240, hz));      // where the view is was not known at the start
    send('kf:size', w, h, hz);
    if (sizeT) return;
    sizeT = setTimeout(() => { sizeT = null; sizeAt = Date.now(); if (win && native) win.setContentSize(Math.max(200, size.w), Math.max(80, size.h)); }, Math.max(0, sizeAt + 33 - Date.now()));
}
let listPort = null;
ipcMain.on('kf:listPort', (e) => {
    const port = e.ports[0], me = win; if (!me || e.sender !== me.webContents) { port.close(); return; }
    listPort = port;
    port.on('message', (m) => { if (port === listPort && win === me && helper) for (const l of m.data) W.send('list' + l[2], l); });
    port.start();
});

// ---- the parts of the page that go over as pictures ----
let cuts = null, cutsW = 0, cutsH = 0, page = null, seen = null;      // page: the last picture of the whole page; seen: what the DLL has
ipcMain.on('kf:pieces', (e, list, w, h) => { if (!win || e.sender !== win.webContents) return; cuts = list; cutsW = w; cutsH = h; pictures(null); });
function painted(dirty, image) {
    const s = image.getSize();
    page = { w: s.width, h: s.height, image };      // only what is needed of it is copied: all of it takes over a millisecond, and the mouse waits
    pictures(dirty);
}
function pictures(dirty) {      // dirty: only what lies there is new. null: what is where has changed
    if (!helper || !cuts || !page || page.w !== cutsW || page.h !== cutsH) return;
    if (W.crowded('pieces')) seen = null;      // Resolve hasn't taken any for a while: one with everything instead
    const now = new Map(cuts.map((c) => [c[0], c])), out = [];
    if (!seen) { seen = new Map(); dirty = null; }
    for (const [id, c] of now) {
        const [, , x, y, w, h] = c;
        if (x < 0 || y < 0 || x + w > page.w || y + h > page.h) { const l = Math.max(0, x), t = Math.max(0, y); c[4] = Math.min(x + w, page.w) - l; c[5] = Math.min(y + h, page.h) - t; c[2] = l; c[3] = t; if (c[4] <= 0 || c[5] <= 0) { now.delete(id); continue; } }
        const k = c.join(), same = seen.get(id) === k;
        if (same && dirty && (dirty.x >= x + w || dirty.x + dirty.width <= x || dirty.y >= y + h || dirty.y + dirty.height <= y)) continue;
        seen.set(id, k); out.push(c);
    }
    for (const id of [...seen.keys()]) if (!now.has(id)) { seen.delete(id); out.push([id, 0, 0, 0, 0, 0, 0, 0]); }
    if (!out.length) return;
    // [magic, words, how many, width and height of the page, 1], then [id, how, x, y, w, h, left, right] and the pixels of each
    const n = 8 + out.reduce((s, c) => s + 8 + c[4] * c[5], 0), buf = Buffer.alloc(n * 4), i32 = new Int32Array(buf.buffer, buf.byteOffset, n);
    i32.set([0x3156464C, n, out.length, page.w, page.h, 1]); let at = 8;
    for (const c of out) {
        const [, , x, y, width, height] = c; i32.set(c, at); at += 8;
        if (!width) continue;      // gone
        page.image.crop({ x, y, width, height }).toBitmap().copy(buf, at * 4);
        at += width * height;
    }
    W.send('pieces' + (partial++ & 1023), buf);      // each has only what is new: none may be left out
}
let partial = 0;

// ---- mouse and keys ----
const CURSORS = { crosshair: 2, text: 4, wait: 3, hand: 13, 'not-allowed': 14, grab: 17, grabbing: 18, move: 9, 'all-scroll': 9, 'e-resize': 6, 'w-resize': 6, 'ew-resize': 6, 'col-resize': 12, 'n-resize': 5, 's-resize': 5, 'ns-resize': 5, 'row-resize': 11,
    'nesw-resize': 7, 'ne-resize': 7, 'sw-resize': 7, 'nwse-resize': 8, 'nw-resize': 8, 'se-resize': 8 };      // Qt's numbers
function cursor(type) { if (helper) W.post(0x8013, CURSORS[type] || 0); }
const VK = { 8: 'Backspace', 9: 'Tab', 13: 'Return', 27: 'Escape', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 45: 'Insert', 46: 'Delete' };
const BUTTON = { 1: 'left', 2: 'right', 4: 'middle' };
ipcMain.on('kf:tip', (e, text, r) => { if (win && e.sender === win.webContents && helper) W.tip(text, r); });
let typing = false, layout = 0n, twice = { at: 0, x: 0, y: 0 };      // twice: the last double click
ipcMain.on('kf:typing', (e, on) => { if (win && e.sender === win.webContents) { typing = !!on; if (helper) W.typing(typing); } });
ipcMain.on('kf:keyTable', (e, t) => { if (win && e.sender === win.webContents && helper) W.keys(t); });
const modsOf = (m) => [m & 1 && 'shift', m & 2 && 'control', m & 4 && 'alt'].filter(Boolean);
const heldOf = (b) => [b & 1 && 'leftButtonDown', b & 2 && 'rightButtonDown', b & 4 && 'middleButtonDown'].filter(Boolean);
// While the page is busy, Chromium puts a new move in the place of one that still waits, and for the ones that count at once
// (js/input.js) even across a release and the next press: a drag would end where the next one goes. It only does that with
// moves that look the same, so each press marks its moves, with signs that mean nothing for a mouse
const MARKS = ['isKeypad', 'isAutoRepeat', 'left', 'right']; let presses = 0;
let wasAfloat = 0;
// word from the DLL
function told(e) {
    if (!win || win.isDestroyed()) return;
    if (e.type === 'stays') { note('Fusion did not undock the view'); docked = true; W.float(0); send('kf:docked'); return; }      // may come before it is all set up
    if (!helper) return;
    const c = win.webContents, mods = e.more >>> 24, input = (o) => { try { c.sendInputEvent(o); } catch (x) {} };
    const moved = () => input({ type: 'mouseMove', x: e.x, y: e.y, button: BUTTON[e.b & 1 || e.b & 2 || e.b & 4] || 'none', modifiers: [...modsOf(mods), ...heldOf(e.b), ...MARKS.filter((_m, i) => presses >> i & 1)] });
    switch (e.type) {
        case 'taken': { const kind = W.taken(e.a); if (/^list/.test(kind || '') && listPort) listPort.postMessage(0); break; }
        case 'size': resized(e.x, e.y); break;
        case 'shown': if (e.a) resized(e.x, e.y); if (e.a && e.b !== wasAfloat) { wasAfloat = e.b; setTimeout(() => { if (shown()) views.light(true); }, 100); } if (watchT) { clearTimeout(watchT); watchT = setTimeout(watch); } break;
        case 'focus': if (e.a && W.layout(rmain) !== layout) { layout = W.layout(rmain); send('kf:keyNames', W.keyNames(rmain)); } watchFocus(); break;
        case 'move': moved(); break;
        case 'tip': send('kf:tipAt', e.x, e.y); break;
        case 'leave': input({ type: 'mouseLeave', x: -1, y: -1 }); break;
        case 'down': case 'double':
            if (!BUTTON[e.a]) break;      // the ones at the side mean nothing to the panel
            downAt = Date.now(); presses++;
            if (e.type === 'double') twice = { at: Date.now(), x: e.x, y: e.y };
            input({ type: 'mouseDown', x: e.x, y: e.y, button: BUTTON[e.a], clickCount: e.type === 'double' ? 2 : Date.now() - twice.at < 500 && Math.abs(e.x - twice.x) < 5 && Math.abs(e.y - twice.y) < 5 ? 3 : 1, modifiers: [...modsOf(mods), ...heldOf(e.b)] });
            watchFocus(); break;
        case 'up': if (BUTTON[e.a]) input({ type: 'mouseUp', x: e.x, y: e.y, button: BUTTON[e.a], clickCount: 1, modifiers: [...modsOf(mods), ...heldOf(e.b)] });
            moved(); break;      // what lies under it now: a window on the screen is told that by itself
        case 'wheel': {      // one notch is 100 for a page with Windows' usual three lines. Qt turns the wheel sideways with Alt, Windows' browsers with Shift
            const by = (e.more << 16 >> 16) * 100 / 120 * W.wheelLines() / 3, side = (e.more >> 16 & 1 && !(mods & 4)) || mods & 1;
            input({ type: 'mouseWheel', x: e.x, y: e.y, deltaX: side ? by : 0, deltaY: side ? 0 : by, canScroll: true, modifiers: [...modsOf(mods), ...heldOf(e.b)] }); break;
        }
        case 'key': case 'keyup':
            if (!typing || (e.a >= 112 && e.a <= 135)) { send('kf:key', e.type === 'key', e.a, mods & 7, !!e.b); break; }
            { const key = VK[e.a] || (e.a >= 48 && e.a <= 90 ? String.fromCharCode(e.a) : e.a >= 96 && e.a <= 105 ? 'num' + (e.a - 96) : ''); if (!key) break;
              const alt = (mods & 6) === 6 ? [] : modsOf(mods);      // AltGr only types
              input({ type: e.type === 'key' ? 'keyDown' : 'keyUp', keyCode: key, modifiers: alt });
              if (e.a === 13 && e.type === 'key') input({ type: 'char', keyCode: '\r', modifiers: alt }); }
            break;
        case 'char': if (typing) input({ type: 'char', keyCode: String.fromCharCode(e.a) }); break;
    }
}

// ---------------- floating ----------------
// An ordinary window, when Fusion can't draw the panel
const floatBounds = () => {
    if (undockedBounds) return undockedBounds;
    const wa = screen.getPrimaryDisplay().workArea;
    return { width: 900, height: 420, x: Math.round(wa.x + (wa.width - 900) / 2), y: Math.round(wa.y + wa.height - 470) };
};
async function applyFloating() {
    if (!await rightWindow() || !plain() || !win) return;
    win.setResizable(true); win.setMinimumSize(300, 120);
    win.setBounds(floatBounds());
    if (!cant || hinting) showFloating(true); else if (!closedUntilHidden && fusionSince) showFloating();      // nobody asked for it: no keyboard, and only where it belongs
}
function showFloating(activate) {
    if (!win || native) return;
    if (rmain && !W.alive(rmain)) { if (workerReady) return; rmain = 0n; }      // Resolve closes: its window took this one along, the new one waits
    if (rmain) own(hwnd); else win.setAlwaysOnTop(true, 'pop-up-menu');      // 'floating' would put it right behind the taskbar, and with that behind Resolve when the taskbar isn't on top itself
    if (!win.isVisible()) { if (activate) win.show(); else win.showInactive(); }
}
function hidePanel() { letGo(); if (win && !native && win.isVisible()) win.hide(); }
function showHint() {
    if (hinting && shown()) return;   // already there: it stays where the user dragged it
    if (!hinting) { hinting = true; sayHint(); }
    return applyFloating();
}
function endHint() {
    if (!hinting) return;
    hinting = false; sayHint();
    rightWindow();
}
// X on the hint: closed for this Resolve session, unless the panel is opened again from Resolve's menu
ipcMain.handle('kf:hintClose', () => { scriptHintShown = true; if (cant) { closePanel(); return; } endHint(); hidePanel(); });
// floating window position survives restarts. It is in the screen's pixels; versions before counted in Windows' scaled ones
const floatFile = () => path.join(app.getPath('userData'), 'kf-float.json');
try { undockedBounds = JSON.parse(fs.readFileSync(floatFile(), 'utf8')); } catch (e) {}
let floatAt = '';
function saveFloat() {      // the window with its frame
    try {
        if (!win) return;
        const s = native ? W.state() : null; if (s ? !s.afloat || s.fw < 1 : docked && !cant || !win.isVisible()) return;
        const b = { ...(s ? { x: s.fx, y: s.fy, width: s.fw, height: s.fh } : win.getBounds()), px: true }, k = JSON.stringify(b);
        if (k === floatAt || (native && W.anyButton())) return;
        floatAt = k; undockedBounds = b; fs.writeFileSync(floatFile(), k);
    } catch (e) {}
}
// Undocked, the view stays on for Fusion: Resolve's button for it opens and closes its window. Only the dock icon puts it back
ipcMain.handle('kf:setDock', async (_e, on) => {
    const was = docked;
    docked = !!on;
    if (native) { if (helper) place(); }
    else if (docked !== was) { if (cant) hinting = false; sayHint(); await applyFloating(); }
    return docked;
});
// X on the floating window: closed, as with Resolve's button for the view
ipcMain.handle('kf:closeFloat', () => { if (!native) closePanel(); else if (helper) { W.float(2); views.light(false); } });
ipcMain.handle('kf:close', closePanel);
let resizeT = null;
ipcMain.handle('kf:resize', (_e, dir) => {
    clearInterval(resizeT); resizeT = null;
    if (!dir || !win || (!native && !plain())) { if (native && helper) W.post(0x8017, 0); saveFloat(); return; }
    if (native) { if (helper) W.post(0x8017, dir === 'move' ? 16 : (dir.includes('w') ? 1 : 0) | (dir.includes('e') ? 2 : 0) | (dir.includes('n') ? 4 : 0) | (dir.includes('s') ? 8 : 0)); return; }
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
    const r = W.rect(popH), s = native ? size : W.size(hwnd); if (!r || !s) return;
    const z = scale(), at = { x: p.x - r.left, y: p.y - r.top, w: Math.round(s.w * z), h: Math.round(s.h * z) }, ka = JSON.stringify(at);
    if (ka !== popAt) { popAt = ka; send('kf:pop', at); }
}
ipcMain.handle('kf:capture', (_e, rects, drag) => {
    const was = capRects.length;
    capRects = Array.isArray(rects) ? rects : []; capDrag = !!drag;
    if (capRects.length && (!was || popLow) && popH) { W.raise(popH); popLow = false; }
    popMouse();
});
let menuAt = 0, downAt = 0;      // the mouse was last over a menu, a button went down on the panel
function popMouse() {
    if (!pop || pop.isDestroyed()) return;
    let mine = capDrag;
    if (!mine && capRects.length) {
        const r = W.rect(popH), c = screen.getCursorScreenPoint();
        mine = !!r && capRects.some(([x, y, w, h]) => c.x >= r.left + x && c.x < r.left + x + w && c.y >= r.top + y && c.y < r.top + y + h);
    }
    if (mine) menuAt = Date.now();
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
        W.above(popH, native ? home() : hwnd); popLow = true;
    } else { focusHold = Date.now() + 500; pop.setFocusable(true); pop.focus(); pop.webContents.focus(); }
    pop.setSkipTaskbar(true);
});

// ---------------- keyboard ----------------
// In the view the keyboard is Resolve's: the DLL gives it to Fusion's own part of the view on a click, as Fusion would, and
// takes out the keys that are the panel's. 'kf:focused' tells the page whether it is there.
let hasFocus = false, focusHold = 0, leftAt = 0, busy = false, hoverFocus = false;
const inPanel = () => native ? helper && !!W.state().focus && W.foreground() === home() : !!win && win.isFocused();
function takeFocus(always) {
    if (!win) return;
    if (!native) { win.focus(); return; }
    if (!shown()) return;
    const h = home(), f = W.foreground();
    if (f !== h) { if (!always && f !== rmain) return; W.activate(h); }
    W.post(0x8014);
}
let releasing = false;
async function releaseFocus() {
    if (!inPanel() || releasing) return;
    if (native) { W.post(0x8015); return; }
    releasing = true;      // the worker can be busy: one request at a time
    try { await askT('focusResolve', {}, 3000); } finally { releasing = false; }
}
ipcMain.handle('kf:grab', () => { if (!native) takeFocus(false); });
ipcMain.handle('kf:busy', (_e, b) => { busy = !!b; });
ipcMain.handle('kf:hoverFocus', (_e, on) => { hoverFocus = !!on; });
ipcMain.handle('kf:focus', async (_e, on) => { if (on) takeFocus(false); else await releaseFocus(); });
const scale = () => native && W.state().ratio / 1000 || 1;      // how many pixels of the screen one of Qt's is
function over() {      // the mouse is over the panel
    const o = corner(), s = native ? size : W.size(hwnd), z = scale(), c = screen.getCursorScreenPoint();
    return !!s && c.x >= o.x && c.x < o.x + s.w * z && c.y >= o.y && c.y < o.y + s.h * z;
}
// A click elsewhere in Resolve is leaving the panel, also where Resolve's own part takes no keyboard (buttons, splitters):
// the panel lets go of it then, so an open menu closes and a text field is done
let leaving = null;
function pressedNow() {
    popMouse();
    if (leaving || !native || !inPanel() || over() || Date.now() - menuAt < 100 || Date.now() - downAt < 300) return;
    const look = () => {
        if (W.anyButton()) { leaving = setTimeout(look, 15); return; }
        leaving = null; releaseFocus();
    };
    leaving = setTimeout(look, 15);
}
function watchFocus() {
    const mine = inPanel(), p = pop && !pop.isDestroyed() && pop.isFocused();
    if (mine && native && hoverFocus && !busy && !capRects.length && !over() && !W.anyButton()) releaseFocus();
    let f = mine || !!p || Date.now() < focusHold;
    // a click on the panel while the settings have the keyboard: it goes from one window to the other by way of Resolve.
    // That is not leaving the panel, or a menu that the same click opened would close again
    if (f) leftAt = 0;
    else if (hasFocus && over()) { leftAt = leftAt || Date.now(); f = Date.now() - leftAt < 150; }
    if (p) focusHold = 0;
    if (f !== hasFocus) { hasFocus = f; send('kf:focused', f); }
}

// ---------------- what Windows says, a few dozen times a second ----------------
let watchT = null, watchSlow = false, wasShown = false, lost = false;      // lost: the view is gone since the last dock answer
function nowShown() {
    wasShown = true;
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
            if (!plain() && !closedUntilHidden && helper && W.state().bad) giveUp('it failed in Resolve');
            else if (!plain() && !closedUntilHidden) {
                const on = shown();
                if (on && !wasShown) nowShown();
                else if (!on && wasShown) {
                    wasShown = false; lost = true;
                    send('kf:dockState', { docked, visible: false, shown: false, err: null });
                    if (dockT) { clearTimeout(dockT); dockT = null; dockLoop(); }
                }
                if (!on && helper && now < seekUntil && now >= seekNext) { seekStep = Math.min(400, seekStep * 1.5); seekNext = now + seekStep; W.post(0x8001); }
            }
            placePop(); watchFocus(); popMouse(); if (native && helper) saveFloat();
            const on = shown();
            ms = capRects.length ? 8 : hasFocus || now < seekUntil ? 15 : 30;
            if (closedUntilHidden && !on) ms = 200;
            if (idleFor(3000) && !capRects.length) { ms = on ? 100 : 200; watchSlow = true; }
        }
    } catch (e) {}
    watchT = setTimeout(watch, ms);
}

// ---------------- what Fusion says ----------------
// winwatch.py: activity in Resolve, and a watch over this process: if it hangs or crashes the panel starts again by itself.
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
    const k = rh + ' ' + hwnd;
    if (rh && k !== wwHwnd) { wwHwnd = k; try { ww.stdin.write(JSON.stringify({ hwnd: rh, pids: [process.pid], guard: { hwnd: Number(hwnd), pid: process.pid, cmd: [process.execPath, ...process.argv.slice(1)] } }) + '\n'); } catch (e) {} }
}
let watching = '';   // 'wait': the worker tells the moment the Keyframes view opens
function setWatch(mode) {
    if (mode === watching || !workerReady) return;
    watching = mode; ask('dockwatch', { on: !!mode });
}
function onViewOpen() {
    if (!win || plain() || closedUntilHidden || shown()) return;
    seekFor(1000);
    if (watchT) { clearTimeout(watchT); watch(); }
}
// docked: the Keyframes view was closed on the Fusion page and is open again -> the panel zooms to the render range
let viewWasOn = null, viewPage = '', viewOpened = false, viewMissing = false, fusionSince = 0;
async function dockLoop() {
    dockT = null;
    let again = 0;
    try {
        const r = await askT('dock', { pids: [process.pid], accent }, 5000);
        again = r.ok && r.again || 0;
        if (!win) throw 0;
        if (r.ok && r.rpid) { if (resolvePid && resolvePid !== r.rpid) otherResolve(); resolvePid = r.rpid; }
        if (r.ok && r.rh) { if (rmain !== BigInt(r.rh)) { rmain = BigInt(r.rh); helper = false; } winWatch(r.rh); own(popH); if (!native) { own(hwnd); win.setAlwaysOnTop(false); } }
        const onFusion = !!r.ok && r.page === 'fusion' && !r.minimized;
        if (lost && r.ok) { lost = false; if (onFusion) seekFor(1000); }      // perhaps another comp: its view comes up now
        fusionSince = onFusion ? fusionSince || Date.now() : 0;
        if (fusionSince && !plain()) await setUp(Date.now() - fusionSince > 1500);
        if (!cant) {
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
            endHint();
            // only on the Fusion page and while Resolve is not minimized (and not closed by the user)
            const show = r.page === 'fusion' && !r.minimized && !closedUntilHidden;
            if (show && !shown()) showFloating(); else if (!show) hidePanel();
            setWatch('');
            send('kf:dockState', { docked, shown: shown() });
        }
    } catch (e) {}
    dockSlow = idleFor(3000);
    const settled = !plain() && !helper && fusionSince ? fusionSince + 1510 - Date.now() : 0;      // then the DLL can be put in, see setUp
    dockT = setTimeout(dockLoop, again || (settled > 0 && settled < 250 ? settled : dockSlow ? 1000 : !cant && shown() ? 500 : 250));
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
// Up to 1.0.5 the panel was a Workflow Integration. Now it is opened with a script, and a manifest left by an older copy (the
// zip extracted over it) would keep the second menu entry
try { if (fs.existsSync(path.join(path.dirname(autoFile), 'Utility', 'Keyframes+.lua'))) fs.rmSync(path.join(__dirname, 'manifest.xml'), { force: true }); } catch (e) {}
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
const views = require('./viewswitch.js')({ ipcMain, folder: app.getPath('userData'), send: (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); },
    give: () => { if (!native) releaseFocus(); }, take: () => { if (!native) return true; takeFocus(false); return inPanel(); }, drawn: () => (native && helper && shown() ? (typing ? 2 : 1) : 0) });
// Fusion's own icons, from the installed Resolve
require('./fusionicons.js')({ ipcMain, resolve: path.join(path.dirname(process.execPath), '..') });
// opens a release page in the default browser; only pages of this repo
ipcMain.handle('kf:openRelease', (_e, url) => {
    if (typeof url === 'string' && url.startsWith(`https://github.com/${REPO}/releases/`)) shell.openExternal(url);
});

app.whenReady().then(() => {
    Menu.setApplicationMenu(null);      // or its keys would work: Ctrl+R, Ctrl+W ...
    if (!W) { stop(noWindows, 'Keyframes+ can\u2019t start: a file is missing or damaged. Please install it again.'); return; }
    watchKeys();
    hinting = !STANDALONE;      // until the first answer from Resolve it shows floating, so an error is visible
    const by = W.scaling(); if (undockedBounds && !undockedBounds.px && by !== 1) for (const k of ['x', 'y', 'width', 'height']) undockedBounds[k] = Math.round(undockedBounds[k] * by);      // an older version's
    createWindow();
    const displaysChanged = () => { popWhere = ''; if (win && native) { win.webContents.setFrameRate(Math.min(240, hertz())); send('kf:size', size.w, size.h, hertz()); } };
    screen.on('display-metrics-changed', displaysChanged);
    screen.on('display-added', displaysChanged); screen.on('display-removed', displaysChanged);
});
// Once the first page is there. An undocked panel replaces its first window before that, so this hangs on whichever comes first
let begun = false;
function begin() {
    if (begun) return;
    begun = true;
    watch();
    if (cant) { note('not in Fusion: ' + cant); applyFloating(); }
    if (STANDALONE) { watchResolve(); return; }
    showHint();
    dockLoopOn = true;   // claimed now, so the Resolve watcher cannot start a second loop while the worker starts
    startWorker().then(() => { setupFor = worker; dockLoop(); });
    setTimeout(watchResolve, 3000);   // after a Resolve crash this copy must not keep running hidden
}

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
            otherResolve();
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
        const up = await (firstLook || resolveRunning());
        firstLook = null;
        if (up === null) { /* unknown this time: change nothing */ }
        else if (up && (!workerReady || setupFor !== worker)) {
            resolveUp = true;
            if (!resolveSince) resolveSince = Date.now();
            if (!workerReady) { greyUi = readGreyUi(); send('kf:greyUi', greyUi); }
            if (workerReady || await startWorker()) {
                setupFor = worker; connectedOnce = true; watching = '';
                if (!dockLoopOn) { dockLoopOn = true; dockLoop(); }
                if (openNow) { openNow = false; app.emit('second-instance', null, []); }      // the same as opening it while it runs
            } else if (!scriptHintShown && !connectedOnce && /returned nothing/.test(workerErr || '') && (openNow || Date.now() - resolveSince > SCRIPT_OFF_MS) && win && !shown()) {
                // started with Resolve and External scripting off: nothing could ever dock, so the user would never see
                // why. Show the panel floating once per Resolve session; it explains the setting in the middle.
                scriptHintShown = true; openNow = false; showHint();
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

// While the page is still loading: is Resolve there, and if so the worker starts, connects and has its first look at the comp
// (it leaves a comp alone for a moment before it reads it, see get_comp). watchResolve and the page go on with what is there
let firstLook = null;
if (W && app.hasSingleInstanceLock()) {
    firstLook = STANDALONE ? resolveRunning() : null;
    (firstLook || Promise.resolve(true)).then(async (up) => {
        if (!up || quitting) return;
        resolveUp = true;
        if (!await startWorker()) return;
        ask('dock', { pids: [process.pid] });
        const n = await ask('insidename'); if (n.ok) name = name || n.name;
    }).catch(() => {});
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
app.on('before-quit', () => { quitting = true; letGo(); endWorker(); try { if (ww) ww.stdin.end('{"quit":true}\n'); } catch (e) {} });
