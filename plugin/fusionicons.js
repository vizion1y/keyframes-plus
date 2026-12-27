// Keyframes panel (by vizion1y) - Fusion's own icons
// They are read from the skin file of the Resolve that is installed (Skins\Fusion.fuskin, a zip); no copy of them is part of
// this plugin. What can't be read is left out, and the page then keeps its own drawings.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');

// the pictures of a zip whose name starts with one of the given ones: { 'Spline/fit_hover@2x': 'data:image/png;base64,...' }
async function read(file, starts) {
    const out = {}, f = await fs.promises.open(file, 'r');
    try {
        const at = async (pos, len) => { const b = Buffer.alloc(len), r = await f.read(b, 0, len, pos); return b.subarray(0, r.bytesRead); };
        const size = (await f.stat()).size, tail = await at(Math.max(0, size - 65557), Math.min(size, 65557));
        const end = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1'); if (end < 0) return out;
        const dir = await at(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12)), want = [];
        for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50;) {
            const n = dir.readUInt16LE(p + 28), name = dir.toString('utf8', p + 46, p + 46 + n);
            if (name.endsWith('.png') && starts.some((s) => name.startsWith(s))) want.push({ name: name.slice(0, -4), how: dir.readUInt16LE(p + 10), len: dir.readUInt32LE(p + 20), full: dir.readUInt32LE(p + 24), pos: dir.readUInt32LE(p + 42) });
            p += 46 + n + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
        }
        for (const w of want) {
            if (w.full > 262144 || (w.how !== 0 && w.how !== 8)) continue;
            const h = await at(w.pos, 30), b = await at(w.pos + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), w.len);
            out[w.name] = 'data:image/png;base64,' + (w.how ? zlib.inflateRawSync(b) : b).toString('base64');
        }
    } finally { await f.close(); }
    return out;
}

module.exports = ({ ipcMain, resolve }) => {
    ipcMain.handle('kf:fusionIcons', async (_e, starts) => {
        try { return await read(path.join(resolve, 'Skins', 'Fusion.fuskin'), starts.map(String)); } catch (e) { return {}; }
    });
};
module.exports.read = read;
