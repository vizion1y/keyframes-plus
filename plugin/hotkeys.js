// Which keys mean something in Fusion's own Keyframes view. The panel passes every key it doesn't use itself on to Resolve
// (js/nativepage.js, js/input.js), and the view behind the panel gets it first: a key bound there would change something nobody sees.
// Resolve's Keyboard Customization saves Fusion's whole hotkey list in keyboard.preset.xml, but only once somebody has made a
// preset of their own; the .fu files are what Fusion's list is made from. Both are read, and what is found adds up.
// Keys fixed in the view's program code are in no such file: js/input.js has those.
const fs = require('fs');
const path = require('path');

const VIEW = 'TimelineView';      // Fusion's name for the Keyframes view
// "1 Shift + 2 Ctrl + 4 Alt | name", the names as in a browser's key events. The view's own keys, as Fusion comes:
const BUILT_IN = ['0|+', '0|-', '0|=', '2|F', '2|R', '4|[', '4|]'];
const QT = { 0x01000000: 'Escape', 0x01000001: 'Tab', 0x01000002: 'Tab', 0x01000003: 'Backspace', 0x01000004: 'Enter', 0x01000005: 'Enter', 0x01000006: 'Insert',
    0x01000007: 'Delete', 0x01000010: 'Home', 0x01000011: 'End', 0x01000012: 'ArrowLeft', 0x01000013: 'ArrowUp', 0x01000014: 'ArrowRight', 0x01000015: 'ArrowDown',
    0x01000016: 'PageUp', 0x01000017: 'PageDown' };

// one key of a Qt shortcut; null: no key of a keyboard (or with the Windows key, which the panel never passes on)
function qtKey(n) {
    if (n & 0x10000000) return null;
    const mods = (n & 0x02000000 ? 1 : 0) | (n & 0x04000000 ? 2 : 0) | (n & 0x08000000 ? 4 : 0), k = n & 0x01ffffff;
    const name = k > 0x20 && k < 0x7f ? String.fromCharCode(k).toUpperCase() : k === 0x20 ? 'Space' : k >= 0x01000030 && k <= 0x01000052 ? 'F' + (k - 0x0100002f) : QT[k];
    return name ? mods + '|' + name : null;
}

// Resolve's presets, as Qt writes them down: 1, how many, then for each its name, a size, and in it 1, how many, and for each
// entry its name, how many shortcuts, and for each of those how many keys and the keys. Returns [{ target, keys }] of
// Fusion's entries ("FusionWidget..fuHotkey_<target>_<action>"); throws when it doesn't add up.
function readPresets(buf) {
    let p = 0;
    const num = (max) => { const n = buf.readUInt32BE(p); p += 4; if (n > max) throw new Error('number'); return n; };
    const str = () => { const n = num(0xffffffff); if (n === 0xffffffff) return ''; if (n % 2 || p + n > buf.length) throw new Error('name'); p += n; return Buffer.from(buf.subarray(p - n, p)).swap16().toString('utf16le'); };
    const out = [];
    num(1);
    for (let i = num(1000); i > 0; i--) {
        str();
        const end = num(buf.length) + p;
        num(1);
        for (let j = num(100000); j > 0; j--) {
            const m = /fuHotkey_([^_]+)_/.exec(str()), keys = [];
            for (let k = num(1000); k > 0; k--) for (let n = num(4), first = true; n > 0; n--, first = false) { const q = qtKey(num(0xffffffff)); if (first && q) keys.push(q); }
            if (m) out.push({ target: m[1], keys });
        }
        if (p !== end) throw new Error('size');
    }
    return out;
}

const FU = { SPACE: 'Space', TAB: 'Tab', ESC: 'Escape', ESCAPE: 'Escape', BACK: 'Backspace', BACKSPACE: 'Backspace', BKSP: 'Backspace', RETURN: 'Enter', ENTER: 'Enter',
    INS: 'Insert', INSERT: 'Insert', DEL: 'Delete', DELETE: 'Delete', HOME: 'Home', END: 'End', LEFT: 'ArrowLeft', UP: 'ArrowUp', RIGHT: 'ArrowRight', DOWN: 'ArrowDown',
    PRIOR: 'PageUp', PGUP: 'PageUp', PAGEUP: 'PageUp', NEXT: 'PageDown', PGDN: 'PageDown', PAGEDOWN: 'PageDown',
    BRACKETLEFT: '[', BRACKETRIGHT: ']', LEFTBRACKET: '[', RIGHTBRACKET: ']', PLUS: '+', ADD: '+', MINUS: '-', SUBTRACT: '-', EQUAL: '=', EQUALS: '=', COMMA: ',', PERIOD: '.', DECIMAL: '.',
    SLASH: '/', DIVIDE: '/', MULTIPLY: '*', ASTERISK: '*', BACKSLASH: '\\', SEMICOLON: ';', COLON: ':', APOSTROPHE: "'", QUOTE: "'", QUOTELEFT: '`', TILDE: '`', GRAVE: '`', LESS: '<', GREATER: '>', UNDERSCORE: '_' };
const FU_MODS = { SHIFT: 1, CTRL: 2, CONTROL: 2, ALT: 4 };
// "CONTROL_ALT_BRACKET_LEFT" of a .fu file, also "..._RELEASED"; null: with the Windows key; undefined: not known
function fuKey(text) {
    let mods = 0, t = text.toUpperCase(), m;
    while ((m = /^(SHIFT|CTRL|CONTROL|ALT|WIN|WINDOWS|META|COMMAND|CMD)_(.+)$/.exec(t))) { if (!FU_MODS[m[1]]) return null; mods |= FU_MODS[m[1]]; t = m[2]; }
    t = t.replace(/_(RELEASED|PRESSED)$/, '').replace(/^(NUMPAD|NUM|KP|OEM|VK)_?(?=.)/, '').replace(/_/g, '');
    const name = t.length === 1 || /^F\d{1,2}$/.test(t) ? t : FU[t];
    return name ? mods + '|' + name : undefined;
}
// The keys of every "Hotkeys { Target = ..., }" in a .fu file. Throws when one for the Keyframes view can't be read.
function readFu(text) {
    const out = [], put = (e) => { if (e) out.push(e); };
    // strings and comments are single pieces, so brackets in them don't count
    const piece = /--\[\[[\s\S]*?\]\]|--[^\n]*|\[\[[\s\S]*?\]\]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[A-Za-z_]\w*|[{}=\[\]]/g;
    const word = (t) => /^["']/.test(t) ? t.slice(1, -1) : t;
    let depth = 0, cur = null, last = [], m;
    while ((m = piece.exec(text))) {
        const t = m[0];
        if (t.startsWith('--')) continue;
        if (t === '{') { depth++; if (!cur && last[last.length - 1] === 'Hotkeys') cur = { depth, target: null, names: [] }; }
        else if (t === '}') { if (cur && cur.depth === depth) { put(cur); cur = null; } depth--; }
        else if (t === '=' && cur && cur.depth === depth) {      // name = or ["name"] =
            const n = last[last.length - 1] === ']' ? last[last.length - 2] : last[last.length - 1];
            if (n === 'Target') cur.waits = true; else if (n) cur.names.push(word(n));
        } else if (cur && cur.waits) { cur.target = word(t); cur.waits = false; }
        last = last.slice(-3).concat(t);
    }
    return out.map((h) => {
        const keys = h.names.map(fuKey);
        if (h.target === VIEW && keys.includes(undefined)) throw new Error('key');
        return { target: h.target, keys: keys.filter(Boolean) };
    });
}

function fuFiles(dir, deep) {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; }
    return list.flatMap((f) => f.isDirectory() ? (deep ? fuFiles(path.join(dir, f.name), deep - 1) : []) : /\.fu$/i.test(f.name) ? [path.join(dir, f.name)] : []);
}

// { ok, view: [keys bound in the Keyframes view] }; ok false: something couldn't be read
function read(env) {
    const res = path.join('Blackmagic Design', 'DaVinci Resolve'), user = path.join(env.APPDATA || '', res), view = new Set(BUILT_IN);
    const take = (list) => { for (const e of list) if (e.target === VIEW) e.keys.forEach((k) => view.add(k)); };
    try {
        for (const d of [path.join(user, 'Support', 'Fusion'), path.join(env.ProgramData || '', res, 'Fusion')]) {
            for (const f of [...fuFiles(path.join(d, 'Config'), 3), ...fuFiles(path.join(d, 'Profiles'), 2), ...fuFiles(path.join(d, 'Reactor', 'Deploy', 'Config'), 3)]) {
                const t = fs.readFileSync(f); take(readFu(t[0] === 0xff && t[1] === 0xfe ? t.toString('utf16le') : t.toString('utf8')));
            }
        }
        let xml = ''; try { xml = fs.readFileSync(path.join(user, 'Preferences', 'keyboard.preset.xml'), 'latin1'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        const hex = /<PresetListBA>([^<]*)<\/PresetListBA>/.exec(xml);
        if (xml && !hex && !/<PresetListBA\/>/.test(xml)) throw new Error('presets');
        // every preset, not only the one in use: a change of preset would be seen too late
        if (hex && hex[1].trim()) take(readPresets(Buffer.from(hex[1].replace(/\s+/g, ''), 'hex')));
    } catch (e) { return { ok: false, view: [] }; }
    return { ok: true, view: [...view] };
}

module.exports = { read };
