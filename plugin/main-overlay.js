// Keyframes panel - the panel as a window that lies on top of Fusion's Keyframes view (by vizion1y)
// main.js starts this when it can't put the panel inside the view.
// UI in Electron, all Fusion access through a Python worker (external scripting).
const { app, BrowserWindow, ipcMain, screen, net, shell } = require('electron');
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
if (!app.requestSingleInstanceLock()) { app.exit(0); }   // one panel only (menu + autostart)
// opening it from Resolve's menu while the panel already runs: that copy quits, this one comes back
app.on('second-instance', async (_e, argv) => {
    closedUntilHidden = false; lastB = '';
    if (argv.includes('--autostart')) return;   // Resolve was restarted before this copy noticed: it just carries on
    if (!win) return;
    // not connected (e.g. External scripting is off): there is no view to dock onto, so show it floating with its hint
    const scriptingOff = !workerReady && /returned nothing/.test(workerErr || '');
    if (!docked || scriptingOff) { if (scriptingOff) showHint(); showPanel(true); win.focus(); return; }
    // docked: make sure Fusion's Keyframes view is open, the panel then docks onto it
    const r = await askT('dock', { pids: [process.pid] }, 3000);
    if (r.ok && !r.visible) await ask('showview', { view: 'Keyframes', show: true });
});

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
                    if (m.ev === 'rect') { onViewRect(m.rect, !!m.down); continue; }
                    if (m.ev === 'open') { onViewOpen(m.rect); continue; }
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
}
let dockT = null, dockSlow = false;   // the dock loop's next run, and whether it is a slow one

// ---------------- window + docking ----------------
let win = null;
let docked = true, hinting = false, fgMiss = 0, lastB = '', undockedBounds = null;
let corr = { x: 0, y: 0, w: 0, h: 0 };   // measured offset between requested and visible window rectangle
const addCorr = (b) => ({ x: Math.round(b.x + corr.x), y: Math.round(b.y + corr.y), width: Math.round(b.width + corr.w), height: Math.round(b.height + corr.h) });
let ownedTo = null;           // Resolve hwnd we are owned by
const INSET = 0;              // cover the view exactly (Resolve's splitters sit outside the view's rectangle)

function myHwnd() {
    try { const b = win.getNativeWindowHandle(); return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString(); }
    catch (e) { return null; }
}
async function ensureOwned(rh) {
    if (!win || (rh && rh === ownedTo)) return;
    const h = myHwnd(); if (!h) return;
    const r = await askT('own', { hwnd: h }, 5000);
    if (r.ok && r.owned) { ownedTo = r.rh; win.setAlwaysOnTop(false); }
    else { ownedTo = null; win.setAlwaysOnTop(true, 'floating'); }
}
// Not connected to Resolve there is no view to dock onto: the docked panel then shows floating with the reason in the
// middle ('hinting'). It moves, resizes and closes like the undocked panel, but the Dock setting stays as it is and the
// panel docks as soon as Resolve answers.
const floating = () => !docked || hinting;
function applyMode() {
    if (!win) return;
    win.setResizable(floating());
    // docked it must follow the native view down to any size (the header then gets cut off on the right)
    win.setMinimumSize(floating() ? 300 : 1, floating() ? 120 : 1);
    if (ownedTo) win.setAlwaysOnTop(false);
}

function applyUndocked() {
    const wa = screen.getPrimaryDisplay().workArea;
    const b = undockedBounds || { width: 900, height: 420, x: Math.round(wa.x + (wa.width - 900) / 2), y: Math.round(wa.y + wa.height - 470) };
    winB = null; content = null; setIgnore(false);
    win.webContents.send('kf:place', null);
    win.setBounds(b);
    showPanel(true);
    lastB = '';
}
const sendHint = () => { if (win && !win.isDestroyed()) win.webContents.send('kf:hint', hinting); };
function showHint() {
    if (hinting && shown()) return;   // already there: it stays where the user dragged it
    if (docked && !hinting) { hinting = true; applyMode(); sendHint(); }
    applyUndocked();
}
function endHint() {
    if (!hinting) return;
    hinting = false; lastB = ''; applyMode(); sendHint();
}
// X on the hint: closed for this Resolve session, unless the panel is opened again from Resolve's menu
ipcMain.handle('kf:hintClose', () => { scriptHintShown = true; endHint(); hidePanel(true); });

// floating window position survives restarts
const floatFile = () => path.join(app.getPath('userData'), 'kf-float.json');
try { undockedBounds = JSON.parse(fs.readFileSync(floatFile(), 'utf8')); } catch (e) {}
function saveFloat() { try { if (win && !docked) { undockedBounds = win.getBounds(); fs.writeFileSync(floatFile(), JSON.stringify(undockedBounds)); } } catch (e) {} }
// undock (like the native panel's float button): close Fusion's Keyframes view and float freely above Resolve.
// Opening the Keyframes view again snaps the panel back.
let sawViewHidden = false;
// docked: the Keyframes view was closed on the Fusion page and is open again -> the panel zooms to the render range
let viewWasOn = null, viewPage = '', viewOpened = false;
ipcMain.handle('kf:setDock', async (_e, on, openView) => {
    docked = !!on;
    if (!docked) endHint();
    applyMode();
    if (!docked) {
        sawViewHidden = false;
        applyUndocked();
        await ask('showview', { view: 'Keyframes', show: false });
    } else {
        saveFloat();
        lastB = ''; winB = null;
        if (openView) await ask('showview', { view: 'Keyframes', show: true });   // dock button: bring the view back
        else if (!hinting) hidePanel(true);   // X on the floating window: closed until the Keyframes view is opened again
    }
    return docked;
});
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
require('./viewswitch.js')({ ipcMain, folder: app.getPath('userData'), send: (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); },
    give: () => { releaseFocus(); }, take: () => { if (!shown() || floating()) return floating(); win.focus(); return true; } });
// opens a release page in the default browser; only pages of this repo
ipcMain.handle('kf:openRelease', (_e, url) => {
    if (typeof url === 'string' && url.startsWith(`https://github.com/${REPO}/releases/`)) shell.openExternal(url);
});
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
// standalone: 'Close panel' keeps the panel closed until it is opened from Workspace > Workflow Integrations
// (second-instance) or Resolve starts again; opening the Keyframes view does not bring it back
let closedUntilHidden = false;
ipcMain.handle('kf:close', () => { if (STANDALONE) { closedUntilHidden = true; endHint(); hidePanel(true); } else app.quit(); });
// focus follows the mouse: Resolve only shows its tooltips (and takes its shortcuts) while it is the active window
let busy = false, releasing = false, hoverFocus = false;
ipcMain.handle('kf:busy', (_e, b) => { busy = !!b; });
ipcMain.handle('kf:hoverFocus', (_e, on) => { hoverFocus = !!on; });
ipcMain.handle('kf:focus', async (_e, on) => {
    if (!win) return;
    if (on) { if (!win.isFocused()) win.focus(); return; }
    await releaseFocus();
});
async function releaseFocus() {
    if (!win || !win.isFocused() || releasing) return;
    releasing = true;
    try { await ask('focusResolve'); } finally { releasing = false; }
}
setInterval(() => {
    if (!hoverFocus || !shown() || !win.isFocused() || busy) return;
    const p = screen.getCursorScreenPoint(), b = docked && content ? content : win.getBounds();
    const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (!inside) releaseFocus();
}, 120);
// Resolve draws its UI at the same pixel size whatever Windows' display scaling says, Electron scales with it.
// Undo Windows' scaling inside the panel so it matches Resolve at 125 / 150 / 200 % too.
let zoomSf = 0;
function matchResolveScale() {
    if (!win) return;
    let sf = 1;
    try { sf = screen.getDisplayMatching(win.getBounds()).scaleFactor || 1; } catch (e) {}
    if (sf === zoomSf) return;
    zoomSf = sf;
    try { win.webContents.setZoomFactor(1 / sf); } catch (e) {}
    sendContent();
}

// Showing a hidden window takes ~200 ms: Windows (DWM) draws it once, drops it and then fades it in, and Resolve's own
// Keyframes view shows meanwhile (measured; turning its window transitions off did not change that). So while the
// view is closed the docked window stays open, fully transparent and click-through ("veiled"), and appears at once.
let veiled = false;
const shown = () => !!win && win.isVisible() && !veiled;
function showPanel(activate) {
    if (!win) return;
    if (veiled) { veiled = false; win.setOpacity(1); }
    if (!win.isVisible()) { if (activate) win.show(); else win.showInactive(); }
}
// full: really hidden (closed by the user, floating, Resolve minimized or not there)
function hidePanel(full) {
    if (!win) return;
    if (full || !docked || !ownedTo) {
        if (win.isVisible()) win.hide();
        if (veiled) { veiled = false; win.setOpacity(1); }
        return;
    }
    if (veiled && win.isVisible()) return;
    if (win.isFocused()) win.hide();   // gives the keyboard back to Resolve
    veiled = true;
    win.setOpacity(0);
    setIgnore(true);
    if (!win.isVisible()) win.showInactive();
}

let lastMove = 0, watching = '';   // what the worker's watcher does: 'follow' the view, 'wait' for it to open, '' off
// the worker's watcher pushes the view rectangle the moment it changes: place the window right away
// not rounded: at 125 / 150 % the view's device pixels are fractional DIPs (709 px = 472.67), and rounding x and
// width on their own moved the panel's left edge right by a pixel and its right / bottom edges past the view.
// sendContent snaps each edge to a device pixel instead.
function viewBounds(rect) {
    return { x: rect.x + INSET, y: rect.y + INSET, width: rect.w - 2 * INSET, height: rect.h - 2 * INSET };
}
// Docked, the window covers the whole display the view is on (transparent, clicks pass through outside the panel)
// and the panel is positioned inside it. A view change then only moves the panel inside the page, which shows in
// one frame: moving a window's left or top edge makes Windows show the old picture at the new place for a frame,
// so the opposite side visibly shook. The window itself only moves when the view goes to another display.
let winB = null, content = null, ignoring = null;
function overlayBounds(b) {
    let d; try { d = screen.getDisplayMatching({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) }).workArea; } catch (e) { d = { x: b.x, y: b.y, width: b.width, height: b.height }; }
    return { x: d.x, y: d.y, width: d.width, height: d.height };
}
function sendContent() {
    if (!win || !content || !winB) return;
    const f = zoomSf || 1;
    // CSS pixels: the page is zoomed by 1/scaleFactor, so one CSS pixel is one device pixel
    // each edge rounded to a device pixel (rounding x and width separately could leave a 1 px gap or overlap)
    const l = Math.round((content.x - winB.x) * f), t = Math.round((content.y - winB.y) * f);
    const r = { x: l, y: t, w: Math.round((content.x + content.width - winB.x) * f) - l, h: Math.round((content.y + content.height - winB.y) * f) - t };
    win.webContents.send('kf:place', r);
}
function place(b) {
    if (!win || floating()) return;   // undocked meanwhile (a dock answer can arrive after the switch): never cover the display
    const k = JSON.stringify(b);
    if (k === lastB) return;
    lastB = k; lastMove = Date.now();
    content = b;
    const wb = overlayBounds(b);
    if (!winB || JSON.stringify(wb) !== JSON.stringify(winB)) { winB = wb; win.setBounds(addCorr(wb)); }
    sendContent();
    setIgnore(!cursorInPanel());
}
// open menus / popups (page CSS px, from the renderer) and a drag that started in the panel also keep the mouse
let capRects = [], capDrag = false;
ipcMain.handle('kf:capture', (_e, rects, drag) => { capRects = Array.isArray(rects) ? rects : []; capDrag = !!drag; });
function cursorInPanel() {
    if (floating()) return true;
    if (!content) return false;
    const p = screen.getCursorScreenPoint(), b = content;
    if (p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height) return true;
    if (!winB) return false;
    const f = zoomSf || 1;
    return capRects.some(([x, y, w, h]) => {
        const rx = winB.x + x / f, ry = winB.y + y / f;
        return p.x >= rx && p.x < rx + w / f && p.y >= ry && p.y < ry + h / f;
    });
}
function setIgnore(on) {
    if (!win || on === ignoring) return;
    ignoring = on;
    try { win.setIgnoreMouseEvents(on); } catch (e) {}
    // the page gets no mouseleave once the mouse belongs to Resolve: tell it, so hover highlights go away
    if (on) try { win.webContents.send('kf:mouseOut'); } catch (e) {}
}
// outside the panel the mouse belongs to Resolve; while a drag that started in the panel goes on, it stays ours.
// Checked every 15 ms while the mouse moves, less often once it has been still for a second or the panel is hidden.
let curKey = '', curMoved = 0;
function mouseLoop() {
    let ms = 100;
    try {
        if (shown()) {
            const p = screen.getCursorScreenPoint(), k = p.x + ',' + p.y, now = Date.now();
            if (k !== curKey) { curKey = k; curMoved = now; }
            setIgnore(!(cursorInPanel() || capDrag));
            ms = docked && now - curMoved > 1000 && !capDrag ? 50 : 15;
        }
    } catch (e) {}
    setTimeout(mouseLoop, ms);
}
app.whenReady().then(mouseLoop);
// Following a drag. Fusion reports the view rectangle late and unevenly while Resolve is busy re-laying out
// (measured: ~30 updates/s, stalls of 100-350 ms, 20-80 px behind). A splitter edge (or the whole view, when the
// Resolve window is dragged) moves 1:1 with the mouse, so while the button is held the panel takes the dragged
// edge from the cursor at ~120 Hz. Resolve itself draws a little behind the mouse, so the panel uses where the
// cursor was lagD ms ago (measured ~26 ms); lagD and the grab offset are fitted to Fusion's samples (stalled samples only add delay,
// so the fit uses the prompt ones). Fusion's samples also show the splitter stop at its limit, and give the exact
// place once the button is released.
let act = null, trk = null, trkT = null, lastSample = 0, lagD = 26;
const EDGE_NEAR = 24, hist = [];
function edgesOf(b) { return { l: b.x, r: b.x + b.width, t: b.y, b: b.y + b.height }; }
function noteCursor() {
    const c = screen.getCursorScreenPoint(), t = Date.now();
    hist.push({ t, x: c.x, y: c.y });
    while (hist.length > 2 && t - hist[0].t > 400) hist.shift();
    return c;
}
function cursorAt(t) {
    if (!hist.length) { const c = screen.getCursorScreenPoint(); return { x: c.x, y: c.y }; }
    if (t <= hist[0].t) return hist[0];
    for (let i = hist.length - 1; i > 0; i--) {
        const a = hist[i - 1], b = hist[i];
        if (t >= a.t) { const f = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 1; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; }
    }
    return hist[hist.length - 1];
}
const med = (v) => { const s = v.slice().sort((p, q) => p - q); return s[s.length >> 1]; };
function startTrack(prev, b, now) {
    const c = cursorAt(now - lagD), p = edgesOf(prev), n = edgesOf(b), cn = cursorAt(now);
    const d = { l: n.l - p.l, r: n.r - p.r, t: n.t - p.t, b: n.b - p.b };
    const ax = (e, k) => ({ e, k, off: n[e] - c[k], last: n[e], cur: c[k], still: 0, moved: 0, stuck: false, smp: [] });
    let x = null, y = null;
    if (d.l === d.r && d.t === d.b && (d.l || d.t)) {           // the whole view moves: Resolve's window is dragged
        x = ax('l', 'x'); x.move = true; y = ax('t', 'y'); y.move = true;
    } else {
        if (d.l && !d.r && Math.abs(n.l - cn.x) < EDGE_NEAR) x = ax('l', 'x');
        else if (d.r && !d.l && Math.abs(n.r - cn.x) < EDGE_NEAR) x = ax('r', 'x');
        if (d.t && !d.b && Math.abs(n.t - cn.y) < EDGE_NEAR) y = ax('t', 'y');
        else if (d.b && !d.t && Math.abs(n.b - cn.y) < EDGE_NEAR) y = ax('b', 'y');
    }
    if (!x && !y) return;
    trk = { x, y, lastT: now };
    clearInterval(trkT); trkT = setInterval(trackTick, 8);
}
function stopTrack() { trk = null; clearInterval(trkT); trkT = null; }
// a fresh sample from Fusion while tracking: an edge that stays put over 3 samples while the mouse goes on has
// reached the splitter's limit; show Fusion's position until it moves again
function trackSample(a, now, prompt) {
    if (!a) return;
    const n = edgesOf(act)[a.e], cv = cursorAt(now - lagD)[a.k];
    // a whole-window move has no limit to stop at: repeated samples there only mean Resolve reported late
    if (n === a.last) { a.still++; a.moved += Math.abs(cv - a.cur); if (!a.move && a.still >= 3 && a.moved >= 6) a.stuck = true; }
    else {
        a.still = 0; a.moved = 0; a.stuck = false;
        if (prompt) { a.smp.push({ t: now, e: n }); if (a.smp.length > 16) a.smp.shift(); fitLag(a); }
    }
    a.last = n; a.cur = cv;
}
function fitLag(a) {
    if (a.smp.length < 6) return;
    // only a stretch where the mouse really travelled says anything about the delay (standing still, any delay fits)
    const cs = a.smp.map((sm) => cursorAt(sm.t)[a.k]);
    if (Math.max(...cs) - Math.min(...cs) < 40) return;
    let best = null;
    for (let D = 8; D <= 56; D += 2) {
        const offs = a.smp.map((sm) => sm.e - cursorAt(sm.t - D)[a.k]), off = med(offs);
        const err = offs.reduce((q, o) => q + Math.abs(o - off), 0) / offs.length;
        if (!best || err < best.err) best = { D, off, err };
    }
    if (best.err > 4) return;   // no consistent fit (the splitter did not follow the mouse): keep what we have
    lagD = Math.round(lagD * 0.75 + best.D * 0.25);   // Resolve's delay is fairly steady (measured 24-28 ms): move slowly
    a.off = best.off;
}
function predicted() {
    const c = cursorAt(Date.now() - lagD), e = edgesOf(act);
    const axis = (a, lo, hi) => {
        if (!a || a.stuck) return;
        const v = Math.round(c[a.k] + a.off);
        if (a.move) { e[hi] += v - e[lo]; e[lo] = v; }
        else e[a.e] = v;
    };
    axis(trk.x, 'l', 'r'); axis(trk.y, 't', 'b');
    if (e.r - e.l < 1 || e.b - e.t < 1) return act;
    return { x: e.l, y: e.t, width: e.r - e.l, height: e.b - e.t };
}
function trackTick() {
    if (!trk || !win || !docked || closedUntilHidden || !shown() || !act || Date.now() - lastSample > 1500) { stopTrack(); if (act && win) place(act); return; }
    noteCursor();
    place(predicted());
}
// drag log: Fusion's samples while the mouse is held, written on release (last 3 drags), to measure drag following
let dragLog = [];
const DRAG_LOG = !!process.env.KF_DRAGLOG;   // set KF_DRAGLOG=1 to record Fusion's samples during drags
function logDrag(now, b, down) {
    if (!DRAG_LOG) return;
    if (down) {
        const c = screen.getCursorScreenPoint();
        if (dragLog.length < 3000) dragLog.push([now, b.x, b.y, b.width, b.height, c.x, c.y, trk ? (trk.x && trk.x.move ? 'move' : 'edge') : '-',
            trk ? +!!((trk.x && trk.x.stuck) || (trk.y && trk.y.stuck)) : 0, lagD]);
        return;
    }
    if (!dragLog.length) return;
    const lines = dragLog.map((r) => r.join('\t')).join('\n'); dragLog = [];
    fs.appendFile(path.join(app.getPath('userData'), 'dock-drag.log'), '#drag\n' + lines + '\n', () => {});
}
// Resolve's window being dragged: Windows' move loop keeps Fusion's view position where it was until the release,
// so the panel follows Resolve's window rectangle (from Windows, live) with the view's offset inside it
let winPos = null, viewOff = null, winMoveT = 0, winMoveEnd = null, winMoving = false;
let animT = null;
// Resolve's window rectangle comes from winwatch.py, its own process: the Fusion worker stalls in Resolve's
// scripting while the window is dragged, so a thread there could not report in time
let ww = null, wwHwnd = null;
function winWatch(rh) {
    if (!workerExe) return;
    if (!ww) {
        try {
            ww = spawn(workerExe, ['-u', path.join(__dirname, 'winwatch.py')], { windowsHide: true });
            let buf = '';
            ww.stdout.on('data', (d) => {
                buf += d; let i;
                while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.act) { activityKnown = true; noteActivity(); } else if (!m.press) onWinRect(m); } catch (e) {} }
            });
            ww.stdin.on('error', () => {});
            ww.on('exit', () => { ww = null; wwHwnd = null; winPos = null; activityKnown = false; });
        } catch (e) { ww = null; return; }
    }
    if (rh && rh !== wwHwnd) { wwHwnd = rh; try { ww.stdin.write(JSON.stringify({ hwnd: rh, pids: [process.pid] }) + '\n'); } catch (e) {} }
}
function onWinRect(r) {
    const prev = winPos, now = Date.now();
    winPos = { x: r.x, y: r.y, w: r.w, h: r.h };
    if (!prev || !win || !docked || closedUntilHidden || !shown() || !act) return;
    if (prev.w !== r.w || prev.h !== r.h) {
        // resized: Fusion's samples follow that. Maximize / restore jump to the final size at once while Windows
        // animates only a picture of the window, with no in-between sizes to follow; so the panel steps aside for
        // the animation (Resolve's own view underneath animates with the window) and comes back at the final place
        winMoving = false; winMoveT = 0;
        if (!r.down && Math.abs(prev.w - r.w) + Math.abs(prev.h - r.h) > 80) {
            try { win.setOpacity(0); } catch (e) {}
            clearTimeout(animT); animT = setTimeout(() => { try { if (win) win.setOpacity(veiled ? 0 : 1); } catch (e) {} }, 280);
        }
        return;
    }
    const moved = prev.x !== r.x || prev.y !== r.y;
    if (moved && viewOff) {
        winMoving = true; winMoveT = now;
        if (trk) stopTrack();
        place({ x: r.x + viewOff.x, y: r.y + viewOff.y, width: act.width, height: act.height });
    }
    // the move ends when the button is released (holding still mid-drag is not the end); Fusion's rectangle, which
    // only catches up after that, is the exact place again a moment later
    if (winMoving && !r.down) {
        winMoveT = now;
        clearTimeout(winMoveEnd);
        winMoveEnd = setTimeout(() => { winMoving = false; if (act) place(act); }, 350);
    }
}
function onViewRect(rect, down) {
    if (!win || !docked || closedUntilHidden || !shown()) { stopTrack(); act = null; return; }
    const now = Date.now(), b = viewBounds(rect), prev = act;
    logDrag(now, b, down);
    if (winMoving && now - winMoveT > 5000) winMoving = false;   // the release was never reported
    if (winMoving) { act = b; lastSample = now; return; }   // Resolve's window is moving: Fusion's position is the old one
    if (winPos) viewOff = { x: b.x - winPos.x, y: b.y - winPos.y };
    act = b; lastSample = now;
    if (down) noteCursor(); else hist.length = 0;
    if (!down) { if (trk) stopTrack(); place(b); return; }
    if (!trk && prev && JSON.stringify(prev) !== JSON.stringify(b)) startTrack(prev, b, now);
    if (trk) {
        const prompt = now - trk.lastT < 25;   // a sample right after the previous one was not held up by a stall
        trk.lastT = now;
        trackSample(trk.x, now, prompt); trackSample(trk.y, now, prompt);
        place(predicted());
    } else place(b);
}
function setWatch(mode) {
    if (mode === watching || !workerReady) return;
    watching = mode; ask('dockwatch', { on: !!mode, wait: mode === 'wait' });
}
let zBusy = false;   // one z-order request at a time, so a busy worker does not collect a queue of them
function askZorder() {
    const zh = ownedTo && !zBusy ? myHwnd() : null;
    if (zh) { zBusy = true; askT('zorder', { hwnd: zh }, 2000).then(() => { zBusy = false; }); }
}
// the worker's watcher saw the Keyframes view open: cover it right away instead of at the dock loop's next check.
// Only a window that is set up already (owned by Resolve); the dock loop does the first show.
let openedAt = 0;
function onViewOpen(rect) {
    if (!win || !docked || closedUntilHidden || !ownedTo || shown()) return;
    openedAt = Date.now();
    if (viewWasOn === false && viewPage === 'fusion') viewOpened = true;
    viewWasOn = true; viewPage = 'fusion';
    act = viewBounds(rect); lastSample = openedAt; winMoving = false;
    place(act);
    matchResolveScale();
    win.webContents.send('kf:dockState', { docked, visible: true, shown: true, err: null, opened: viewOpened });
    viewOpened = false;
    showPanel();
    setWatch('follow');
    askZorder();
}
async function dockLoop() {
    dockT = null;
    try {
        if (win && docked) {
            const asked = Date.now();
            const r = await askT('dock', { pids: [process.pid], accent }, 5000);
            if (!win || !docked) throw 0;
            if (hinting) { if (!r.ok) throw 0; endHint(); }   // the hint stays until Resolve answers, then the panel docks
            if (openedAt >= asked) throw 0;   // the view opened meanwhile: this answer can be from before that
            if (r.ok && r.rpid) resolvePid = r.rpid;
            if (r.ok && r.rh) winWatch(r.rh);
            if (r.ok) {
                const pg = r.page || 'fusion', on = !!r.visible && pg === 'fusion';
                if (on && viewWasOn === false && viewPage === 'fusion') viewOpened = true;
                viewWasOn = on; viewPage = pg;
            }
            // closed with X: stays closed until the Keyframes view itself is closed (a page switch does not count)
            if (closedUntilHidden) { setWatch(''); hidePanel(true); win.webContents.send('kf:dockState', { docked, shown: false }); throw 0; }
            if (r.ok && r.page && r.page !== 'fusion') r.visible = false;   // the view only counts on the Fusion page
            if (r.ok && r.rh && r.rh !== ownedTo) await ensureOwned(r.rh);
            if (!win || !docked) throw 0;
            setWatch(r.ok && r.visible && r.rect && !r.minimized ? 'follow' : 'wait');
            if (r.ok && r.visible && r.rect && !r.minimized) {
                fgMiss = (r.fg || ownedTo) ? 0 : fgMiss + 1;
                if (fgMiss < 3) {
                    const b = viewBounds(r.rect);
                    const k = JSON.stringify(b);
                    // the watcher's rectangle is newer while things move: an older one from here would pull the window back
                    if (k !== lastB && !trk && !(watching === 'follow' && Date.now() - lastMove < 300)) place(b);
                    // check the real window rectangle once things are still: Windows can place a frameless window off by
                    // its invisible borders (learn that offset), and a placement can get lost (place again)
                    const h = myHwnd();
                    if (h && Date.now() - lastMove > 250) {
                        const mark = lastMove;
                        const vr = await ask('winrect', { hwnd: h });
                        if (!win || !docked) throw 0;
                        // only trust the measurement if nothing moved the window meanwhile (the watcher can)
                        const wb = winB;
                        if (vr.ok && vr.w && wb && mark === lastMove && k === lastB && win) {
                            const d = { x: wb.x - vr.x, y: wb.y - vr.y, w: wb.width - vr.w, h: wb.height - vr.h };
                            if (Math.abs(d.x) >= 0.5 || Math.abs(d.y) >= 0.5 || Math.abs(d.w) >= 0.5 || Math.abs(d.h) >= 0.5) {
                                const nc = { x: corr.x + d.x, y: corr.y + d.y, w: corr.w + d.w, h: corr.h + d.h };
                                // a border offset is a few pixels; anything bigger is a lost placement, not an offset
                                const small = Math.abs(nc.x) <= 16 && Math.abs(nc.y) <= 16 && Math.abs(nc.w) <= 32 && Math.abs(nc.h) <= 32;
                                corr = small ? nc : { x: 0, y: 0, w: 0, h: 0 };
                                win.setBounds(addCorr(wb));
                            }
                        }
                    }
                    matchResolveScale();   // also when the window moves to a monitor with other scaling
                    showPanel();
                    askZorder();
                } else if (!shown() || !win.isFocused()) hidePanel();
            } else if (!shown() || !win.isFocused() || (r.ok && !r.visible)) {
                hidePanel(!!(r.ok && r.minimized));
            }
            if (win) win.webContents.send('kf:dockState', { docked, visible: !!(r.ok && r.visible), shown: shown(), err: r.ok ? null : r.err, opened: viewOpened && shown() });
            if (shown()) viewOpened = false;
        } else if (win) {
            const r = await askT('dock', { pids: [process.pid], accent }, 5000);
            if (r.ok) {
                if (r.rpid) resolvePid = r.rpid;
                if (r.rh && r.rh !== ownedTo) await ensureOwned(r.rh);
                if (!r.visible) sawViewHidden = true;
                else if (sawViewHidden && !closedUntilHidden) {
                    // the user opened Fusion's Keyframes view again: snap back
                    saveFloat(); docked = true; closedUntilHidden = false; applyMode(); lastB = ''; winB = null;
                    win.webContents.send('kf:docked', true);
                }
                if (!docked) {
                    // floating: only on the Fusion page and while Resolve is not minimized (and not closed by the user)
                    const show = r.page === 'fusion' && !r.minimized && !closedUntilHidden;
                    if (show && !shown()) { matchResolveScale(); showPanel(); }
                    else if (!show) hidePanel(true);
                }
            }
            win.webContents.send('kf:dockState', { docked, shown: shown() });
        }
    } catch (e) {}
    // fast while shown (follows Resolve's layout), slower while hidden (only waits for the view to open)
    // while Resolve's layout is changing (dragging a splitter) follow at ~60 fps, otherwise 10x a second
    // and once a second when nobody has touched Resolve or the panel for a few seconds (noteActivity ends that at once;
    // the watchers report a moved or opened view themselves)
    if (!docked) setWatch('');
    dockSlow = idleFor(3000);
    dockT = setTimeout(dockLoop, dockSlow ? 1000 : !docked ? 200 : !shown() ? 250 : 100);
}

app.whenReady().then(() => {
    watchKeys();
    win = new BrowserWindow({
        width: 900, height: 420, frame: false, show: false, transparent: true, backgroundColor: '#00000000', title: 'Keyframes+',
        minWidth: 300, minHeight: 120, skipTaskbar: true, hasShadow: false, roundedCorners: false, thickFrame: false,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false },
    });
    win.setAlwaysOnTop(true, 'floating');
    win.loadFile('index.html');
    // the panel only ever shows its own page: no navigation (e.g. a file dropped onto it) and no new windows
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('did-finish-load', () => { zoomSf = 0; matchResolveScale(); sendHint(); });
    // a display change (resolution, scaling, taskbar, monitor added / removed) changes the overlay's area: place again
    const displaysChanged = () => { zoomSf = 0; lastB = ''; winB = null; matchResolveScale(); if (act) place(act); };
    screen.on('display-metrics-changed', displaysChanged);
    screen.on('display-added', displaysChanged); screen.on('display-removed', displaysChanged);
    win.once('ready-to-show', () => {
        if (STANDALONE) { watchResolve(); return; }
        // until the first dock answer arrives show it floating, so an error is visible
        showHint();
        dockLoopOn = true;   // claimed now, so the Resolve watcher cannot start a second loop while the worker starts
        startWorker().then(async () => {
            setupFor = worker;
            const h = myHwnd(); if (h) await ask('plain', { hwnd: h });
            await ensureOwned(); applyMode(); dockLoop();
        });
        setTimeout(watchResolve, 3000);   // after a Resolve crash this copy must not keep running hidden
    });
    win.on('moved', () => saveFloat());
    // activation changes make Windows paint a white caption bar into this frameless window (stale, over Resolve's
    // title bar while docked): redraw the window right after each one, and once more a moment later
    let frameFixT = null;
    // one activation change fires several of these: coalesce them into one redraw now and one a moment later
    let frameNow = false;
    const fixFrame = () => {
        const h = myHwnd(); if (!h || !workerReady) return;
        if (!frameNow) { frameNow = true; setTimeout(() => { frameNow = false; if (workerReady) ask('redrawframe', { hwnd: h }); }, 0); }
        clearTimeout(frameFixT); frameFixT = setTimeout(() => { if (workerReady) ask('redrawframe', { hwnd: h }); }, 150);
    };
    // the real fix (ncfix.js): the window procedure answers the message that paints the caption. Only if that
    // can't load (koffi missing) the old repaint after each activation change stays as a fallback
    let ncFixed = false;
    if (process.platform === 'win32') { try { ncFixed = require('./ncfix.js').install(win); } catch (e) { ncFixed = false; } }
    if (!ncFixed) {
        try { win.hookWindowMessage(0x0086, fixFrame); } catch (e) {}   // WM_NCACTIVATE
        win.on('blur', fixFrame); win.on('focus', fixFrame); win.on('show', fixFrame);
    }
    win.on('closed', () => { win = null; });
});

// every 3 s check whether Resolve runs: connect once it does, quit when it closes
let dockLoopOn = false;
// true / false, or null when it cannot be told (then nothing changes). Once the worker has named Resolve's process,
// that process id is checked directly; tasklist is only the way to find a Resolve that is starting.
let resolvePid = 0;
function resolveRunning() {
    if (resolvePid) {
        try { process.kill(resolvePid, 0); return Promise.resolve(true); }
        catch (e) {
            if (e.code === 'ESRCH') { resolvePid = 0; return Promise.resolve(false); }   // that process is gone
            return Promise.resolve(e.code === 'EPERM' ? true : null);                    // exists / can't tell
        }
    }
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
// the worker the window setup (plain style, owner, dock loop) was done for. The renderer's requests can start the
// worker too (ask() starts it on demand), so 'worker ready' alone does not mean the setup ran.
let setupFor = null;
let notSeen = 0;   // checks that found no Resolve since the start
async function watchResolve() {
    try {
        const up = await resolveRunning();
        if (up === null) { /* unknown this time: change nothing */ }
        else if (up && (!workerReady || setupFor !== worker)) {
            resolveUp = true;
            if (!resolveSince) resolveSince = Date.now();
            if (!workerReady) { greyUi = readGreyUi(); if (win && !win.isDestroyed()) win.webContents.send('kf:greyUi', greyUi); }
            if (workerReady || await startWorker()) {
                setupFor = worker; connectedOnce = true;
                // a hint shown for a Resolve that was still starting: hidden again, the dock loop shows the panel
                // where it belongs (on the Keyframes view)
                if (hinting) { endHint(); hidePanel(true); }
                const h = myHwnd(); if (h) await askT('plain', { hwnd: h }, 5000);
                ownedTo = null; await ensureOwned(); applyMode();
                if (!dockLoopOn) { dockLoopOn = true; dockLoop(); }
            } else if (!scriptHintShown && !connectedOnce && /returned nothing/.test(workerErr || '') && Date.now() - resolveSince > SCRIPT_OFF_MS && win && !shown()) {
                // started with Resolve and External scripting off: nothing could ever dock, so the user would never see
                // why. Show the panel floating once per Resolve session; it explains the setting in the middle.
                scriptHintShown = true; showHint();
            }
        } else if (up === false && (resolveUp || ++notSeen > 1)) {
            // Resolve was closed, or never ran (e.g. started by the installer): nothing stays behind
            if (win && !win.isDestroyed()) win.hide();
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
app.on('window-all-closed', () => { endWorker(); app.quit(); });
app.on('before-quit', () => { endWorker(); try { if (ww) ww.stdin.end(); } catch (e) {} });
