// Keyframes panel (by vizion1y) - Skins: colour sets for the canvas (C), icon sets and CSS for the controls around it
// loaded last by index.html; all files share one scope
'use strict';

// A skin changes the shapes: icons, buttons, fields, rows, keys, playhead, background.
// The accent is a separate setting that works with every skin (Settings > Accent); "skin default" keeps the skin's own colour.

const C_DEFAULT = Object.assign({}, C);   // the built-in Resolve look

// ---------------- accent ----------------
// clear RGB-style presets; white for a neutral look. Resolve's own red stays the native colour (skin default)
const ACCENTS = { red: '#ff3b30', yellow: '#ffd60a', green: '#30d158', cyan: '#00c7ff', blue: '#2f7bff', magenta: '#ff2d95', white: '#f2f2f2' };
const hx3 = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixC = (a, b, t) => '#' + hx3(a).map((v, i) => Math.round(v + (hx3(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const lumC = (h) => { const v = hx3(h).map((x) => x / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
// the accent the user picked ('' = the skin's own); null means: leave the skin's colours alone
function accentOf(id) {
  const s = SKINS[id] || SKINS.resolve;
  return isHex(UI.accent) ? UI.accent.toLowerCase() : s.accent || null;
}
function accentColors(A, base) {
  base = base || '#282828';
  return { accent: A, keySel: A, keySelPart: mixC(A, base, 0.55), playHead: A, play: mixC(A, base, 0.35), boxLine: A,
    box: rgbaOf(A, 0.07), playText: lumC(A) > 0.6 ? '#141414' : '#ffffff' };
}
const accentCss = (A) => `
  input[type=text]:focus, select:focus { border-color: ${mixC(A, '#000000', 0.15)}; }
  input[type=range]::-webkit-slider-thumb { background: ${A} !important; }
  .bbtn.on { color: ${A}; }
  .chip.rec { border-color: ${A}; color: ${A}; }
  .slink.new { color: ${A}; }
  .mi.on::before, .srow input[type=checkbox]:checked::after { border-color: ${A}; }
  .searchbox:focus-within, .searchbox:has(input:not(:placeholder-shown)) { border-color: ${mixC(A, '#000000', 0.2)}; }`;

// a skin's own background: canvas colours come from c, this sets the DOM around it (header, bottom bar, fields, menus, settings)
const bgCss = (p) => `
  :root { --bg: ${p.bg}; --header: ${p.header}; }
  body, #app { background: ${p.bg}; }
  #header { background: ${p.header}; border-bottom-color: ${p.line}; } .hcell { border-left-color: ${p.line}; }
  #bottom { background: ${p.bottom}; border-top-color: ${p.line}; }
  select, input[type=text] { background: ${p.field}; border-color: ${p.line}; }
  .bbtn:hover { background: ${p.hover}; } .bbtn.on { background: ${p.hover}; }
  input[type=range]::-webkit-slider-runnable-track, .zoomgrp input[type=range]::-webkit-slider-runnable-track { background: ${p.track}; }
  .searchbox input { background: transparent; }
  #menu, #cmenu, #prompt, #kedit { background: ${p.menu}; border-color: ${p.line}; } .mi:hover { background: ${p.hover}; } .msep { background: ${p.line}; }
  #settings { background: ${p.panel}; border-color: ${p.line}; } .shead { background: ${p.header}; border-bottom-color: ${p.line}; }
  .ssec { border-top-color: ${p.line}; } .srow:hover { background: ${p.hover}; }
  .srow input[type=checkbox], .chip { background: ${p.field}; }
  .searchbox:focus-within, .searchbox:has(input:not(:placeholder-shown)) { background: ${p.field}; }`;

// ---------------- icon sets ----------------
// every icon keeps its size; colours come from currentColor (attributes sit on the shapes, so the
// native ".hcell.on svg { stroke }" rule does not repaint them)
const ICON_IDS = ['modeBtn', 'viewSwitch', 'fit', 'dockBtn', 'gear', 'more', 'floatX', 'bStretch', 'bEase'];
const svgI = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const lnI = (d, sw, cap) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="${cap || 'butt'}" stroke-linejoin="${cap === 'round' ? 'round' : 'miter'}"/>`;
const fiI = (d, op, rule) => `<path d="${d}" fill="currentColor" ${op != null ? `fill-opacity="${op}"` : ''} ${rule ? 'fill-rule="evenodd"' : ''}/>`;
const GEAR_D = 'M11.78 5.93 L13.25 6.18 L13.25 7.82 L11.78 8.07 L11.14 9.63 L11.99 10.84 L10.84 11.99 L9.63 11.14 L8.07 11.78 L7.82 13.25 L6.18 13.25 L5.93 11.78 L4.37 11.14 L3.16 11.99 L2.01 10.84 L2.86 9.63 L2.22 8.07 L0.75 7.82 L0.75 6.18 L2.22 5.93 L2.86 4.37 L2.01 3.16 L3.16 2.01 L4.37 2.86 L5.93 2.22 L6.18 0.75 L7.82 0.75 L8.07 2.22 L9.63 2.86 L10.84 2.01 L11.99 3.16 L11.14 4.37Z';
const ring = (cx, cy, r) => `M${cx + r} ${cy}a${r} ${r} 0 1 0 ${-2 * r} 0a${r} ${r} 0 1 0 ${2 * r} 0Z`;
const spokes = (cx, cy, r0, r1, n, a0) => Array.from({ length: n }, (_, i) => { const a = (a0 || 0) + (i * 2 * Math.PI) / n, c = Math.cos(a), s = Math.sin(a);
  return `M${(cx + c * r0).toFixed(2)} ${(cy + s * r0).toFixed(2)}L${(cx + c * r1).toFixed(2)} ${(cy + s * r1).toFixed(2)}`; }).join('');

const ICON_SETS = {
  // Studio: rounded strokes, softer geometry
  round: (sw) => ({
    modeBtn: svgI(15, 13, lnI('M2 1.5h6.5a1 1 0 0 1 1 1v1.5a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2.5a1 1 0 0 1 1-1ZM6.5 8.5H13a1 1 0 0 1 1 1V11a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1Z', sw, 'round')),
    viewSwitch: svgI(16, 14, lnI('M1.5 12.5C3 7 4.8 3.5 8 3.5s5 3.5 6.5 9M2.5 3.5h11', sw, 'round') + fiI(ring(2, 3.5, 1.2) + ring(14, 3.5, 1.2))),
    fit: svgI(13, 13, lnI('M1 4.5V1h3.5M8.5 1H12v3.5M12 8.5V12H8.5M4.5 12H1V8.5M4.5 8.5l4-4', sw, 'round')),
    dockBtn: svgI(13, 13, lnI('M5.5 4.5H3A1.5 1.5 0 0 0 1.5 6v4.5A1.5 1.5 0 0 0 3 12h4.5A1.5 1.5 0 0 0 9 10.5V8M6.5 6.5l5.5-5.5M8.5 1H12v3.5', sw, 'round')),
    dockIn: svgI(13, 13, lnI('M5.5 4.5H3A1.5 1.5 0 0 0 1.5 6v4.5A1.5 1.5 0 0 0 3 12h4.5A1.5 1.5 0 0 0 9 10.5V8M12 1L6.5 6.5M6.5 3v3.5H10', sw, 'round')),
    gear: svgI(14, 14, lnI(GEAR_D + ring(7, 7, 2), sw, 'round')),
    more: svgI(17, 5, fiI(ring(3, 2.5, 1.35) + ring(8.5, 2.5, 1.35) + ring(14, 2.5, 1.35))),
    floatX: svgI(11, 11, lnI('M1.5 1.5l8 8M9.5 1.5l-8 8', sw, 'round')),
    bStretch: svgI(16, 14, lnI('M1.5 2.5v9M14.5 2.5v9M4.5 7h7M6.5 5L4.5 7l2 2M9.5 5l2 2-2 2', sw, 'round')),
    bEase: svgI(16, 14, lnI('M2 12C7 12 9 2 14 2', sw, 'round') + fiI(ring(2, 12, 1.3) + ring(14, 2, 1.3))),
    search: svgI(12, 12, lnI(ring(5, 5, 3.6) + 'M7.8 7.8L10.8 10.8', sw, 'round')),
    zoom: svgI(16, 10, lnI('M4.5 1.5L1.5 5l3 3.5M11.5 1.5l3 3.5-3 3.5', sw, 'round') + fiI(ring(8, 5, 1))),
  }),
  // Deck: solid glyphs, like the legends on a control surface
  solid: () => ({
    modeBtn: svgI(15, 13, fiI('M1 1.5h8.5v3.5H1ZM5 8h9v3.5H5Z')),
    viewSwitch: svgI(16, 14, lnI('M1.5 12.5C3 7 4.8 3.5 8 3.5s5 3.5 6.5 9M3 3.5h10', 1.5) + fiI('M0.5 2h3v3h-3ZM12.5 2h3v3h-3Z')),
    fit: svgI(13, 13, fiI('M0.5 0.5h4.5L0.5 5ZM12.5 0.5V5L8 0.5ZM12.5 12.5H8l4.5-4.5ZM0.5 12.5V8l4.5 4.5ZM4.5 4.5h4v4h-4Z')),
    dockBtn: svgI(13, 13, fiI('M0.5 5h7.5v7.5H0.5Z') + lnI('M6 7l5.5-5.5M7.5 1h4.5v4.5', 1.6)),
    dockIn: svgI(13, 13, fiI('M0.5 5h7.5v7.5H0.5Z') + lnI('M12.5 0.5L8.5 4.5M8 1v4h4', 1.6)),
    gear: svgI(14, 14, fiI(GEAR_D + ring(7, 7, 2.1), null, true)),
    more: svgI(17, 5, fiI('M1 1h3v3H1ZM7 1h3v3H7ZM13 1h3v3h-3Z')),
    floatX: svgI(11, 11, lnI('M1.5 1.5l8 8M9.5 1.5l-8 8', 1.9)),
    bStretch: svgI(16, 14, fiI('M1 2h2v10H1ZM13 2h2v10h-2ZM4.5 7l3-3v6ZM11.5 7l-3-3v6Z')),
    bEase: svgI(16, 14, lnI('M3 11C7.5 11 8.5 3 13 3', 1.7) + fiI('M0.5 9.5h3v3h-3ZM12.5 1.5h3v3h-3Z')),
    search: svgI(12, 12, lnI(ring(4.8, 4.8, 3.4), 1.8) + lnI('M7.6 7.6L11 11', 2.2)),
    zoom: svgI(16, 10, fiI('M5 1L1 5l4 4ZM11 1l4 4-4 4ZM7 4h2v2H7Z')),
  }),
  // Tiles: duotone, a soft filled body under a line
  duo: () => ({
    modeBtn: svgI(15, 13, fiI('M1 1.5h8.5v3.5H1ZM5 8h9v3.5H5Z', 0.3) + lnI('M1.5 2h7.5v2.5H1.5ZM5.5 8.5h8v2.5h-8Z', 1, 'round')),
    viewSwitch: svgI(16, 14, fiI('M1.5 12.5C3 7 4.8 3.5 8 3.5s5 3.5 6.5 9Z', 0.22) + lnI('M1.5 12.5C3 7 4.8 3.5 8 3.5s5 3.5 6.5 9M2.5 3.5h11', 1, 'round') + fiI(ring(2, 3.5, 1.2) + ring(14, 3.5, 1.2))),
    fit: svgI(13, 13, fiI('M1 1h11v11H1Z', 0.22) + lnI('M2 1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1ZM4 9l5-5M6 4h3v3', 1.1, 'round')),
    dockBtn: svgI(13, 13, fiI('M1 5h7v7H1Z', 0.3) + lnI('M2 5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM6.5 6.5l5.5-5.5M8.5 1H12v3.5', 1.1, 'round')),
    dockIn: svgI(13, 13, fiI('M1 5h7v7H1Z', 0.3) + lnI('M2 5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM12 1L8 5M8 1.5V5h3.5', 1.1, 'round')),
    gear: svgI(14, 14, fiI(GEAR_D, 0.25) + lnI(GEAR_D + ring(7, 7, 2), 1, 'round')),
    more: svgI(17, 5, fiI(ring(2.5, 2.5, 1.7), 0.45) + fiI(ring(8.5, 2.5, 1.7)) + fiI(ring(14.5, 2.5, 1.7), 0.45)),
    floatX: svgI(11, 11, fiI(ring(5.5, 5.5, 5), 0.22) + lnI('M3.5 3.5l4 4M7.5 3.5l-4 4', 1.2, 'round')),
    bStretch: svgI(16, 14, fiI('M1 2h2v10H1ZM13 2h2v10h-2Z', 0.35) + lnI('M2 2.5v9M14 2.5v9M5 7h6M7 5L5 7l2 2M9 5l2 2-2 2', 1.1, 'round')),
    bEase: svgI(16, 14, fiI('M1.5 12C7 12 9 2 14.5 2V12Z', 0.25) + lnI('M1.5 12C7 12 9 2 14.5 2', 1.1, 'round')),
    search: svgI(12, 12, fiI(ring(5, 5, 3.6), 0.25) + lnI(ring(5, 5, 3.6) + 'M7.7 7.7L11 11', 1.1, 'round')),
    zoom: svgI(16, 10, lnI('M4.5 1.5L1.5 5l3 3.5M11.5 1.5l3 3.5-3 3.5', 1.2, 'round') + fiI(ring(8, 5, 1.6), 0.5)),
  }),
  // Graph: hairline drafting glyphs, square ends, tick details
  tech: () => ({
    modeBtn: svgI(15, 13, lnI('M0.5 1.5h9v3h-9ZM4.5 8.5h10v3h-10ZM3.5 1.5v3M7.5 8.5v3', 1, 'square')),
    viewSwitch: svgI(16, 14, lnI('M1.5 12.5C3 7 4.8 3.5 8 3.5s5 3.5 6.5 9M2.5 3.5h11M0.5 2.5h2v2h-2ZM13.5 2.5h2v2h-2Z', 1, 'square')),
    fit: svgI(13, 13, lnI('M0.5 3.5v-3h3M9.5 0.5h3v3M12.5 9.5v3h-3M3.5 12.5h-3v-3M6.5 4v5M4 6.5h5', 1)),
    dockBtn: svgI(13, 13, lnI('M0.5 4.5h8v8h-8ZM6.5 6.5l6-6M8.5 0.5h4v4', 1)),
    dockIn: svgI(13, 13, lnI('M0.5 4.5h8v8h-8ZM12.5 0.5l-6 6M6.5 2.5v4h4', 1)),
    gear: svgI(14, 14, lnI(ring(7, 7, 4.5) + ring(7, 7, 1.6) + spokes(7, 7, 4.5, 6.6, 8, 0), 1)),
    more: svgI(17, 5, lnI('M1.5 1h3v3h-3ZM7 1h3v3H7ZM12.5 1h3v3h-3Z', 1)),
    floatX: svgI(11, 11, lnI('M1 1l9 9M10 1l-9 9', 1)),
    bStretch: svgI(16, 14, lnI('M1.5 2v10M14.5 2v10M4 7h8M4 7l2-2M4 7l2 2M12 7l-2-2M12 7l-2 2M5.5 12v-1.5M8 12v-2.5M10.5 12v-1.5', 1)),
    bEase: svgI(16, 14, lnI('M1.5 12C8 12 8 2 14.5 2', 1) + lnI('M1.5 12h5.5M14.5 2H9', 0.8) + fiI('M6.3 11.3h1.4v1.4H6.3ZM8.3 1.3h1.4v1.4H8.3ZM0.5 11h2v2h-2ZM13.5 1h2v2h-2Z')),
    search: svgI(12, 12, lnI(ring(5, 5, 3.6) + 'M7.7 7.7L11 11M5 3.5v3M3.5 5h3', 1)),
    zoom: svgI(16, 10, lnI('M4 1.5H1.5v7H4M12 1.5h2.5v7H12M8 3v4', 1)),
  }),
};

// ---------------- skins ----------------
const SKINS = {
  resolve: { name: 'Native', c: {}, css: '' },   // id stays 'resolve' so saved choices keep working
  // a control surface: keycap buttons with solid legends, an LED readout ruler, bevelled keys
  deck: { name: 'Deck', accent: '#e5483b', icons: 'solid', c: { keyBevel: true, rulerFont: '10px Consolas, "Cascadia Mono", monospace', rulerLed: true, playStyle: 'flag',
    bg: '#2a2a2b', sideBg: '#232324', rulerTop: '#0d0e0d', rulerBot: '#121312', divider: '#0d0d0e', grid: '#323234', tick: '#2a2c2a', rowAlt: 'rgba(255,255,255,0.035)',
    rowSel: '#333335', rowHover: '#2f2f31', nameRowSel: '#3b3b3e', stepFill: '#2a2a2b', outside: 'rgba(0,0,0,0.2)', keyStroke: '#0e0e0f' },
    css: (A) => bgCss({ bg: '#2a2a2b', header: '#1c1c1d', bottom: '#222223', line: '#0d0d0e', field: '#141415', hover: '#3a3a3c', menu: '#2c2c2e', panel: '#262627', track: '#0c0c0d' }) + `
  .hcell { border-left: none; width: 33px; margin: 3px 2px; border-radius: 3px; color: #a8a8a8;
    background: linear-gradient(#3c3c3e, #303032); box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 1px 0 #070707; position: relative; }
  .hcell:hover { background: linear-gradient(#47474a, #39393b); } .hcell:hover svg { filter: none; }
  .hcell:active, .hcell.on { background: linear-gradient(#242426, #2b2b2d); box-shadow: inset 0 1px 2px rgba(0,0,0,0.7); color: #e6e6e6; }
  .hcell.on::after { content: ""; position: absolute; top: 2px; right: 3px; width: 3px; height: 3px; border-radius: 50%; background: ${A}; box-shadow: 0 0 3px ${A}; }
  .bbtn { margin: 0 1px; border-radius: 3px; color: #a8a8a8; background: linear-gradient(#3a3a3c, #2f2f31); box-shadow: inset 0 1px 0 rgba(255,255,255,0.07), 0 1px 0 #0a0a0a; }
  .bbtn:hover { background: linear-gradient(#454548, #37373a); color: #e6e6e6; }
  .bbtn.on { background: linear-gradient(#242426, #2b2b2d); box-shadow: inset 0 1px 2px rgba(0,0,0,0.7); }
  select, input[type=text] { border-radius: 2px; box-shadow: inset 0 1px 2px rgba(0,0,0,0.6); }
  #bottom input[type=text] { font-family: Consolas, "Cascadia Mono", monospace; color: ${mixC(A, '#d0d0d0', 0.55)}; }
  .searchbox { border-radius: 2px; } .zoomgrp svg { color: #8a8a8a; }
  #menu, #cmenu, #settings { border-radius: 3px; box-shadow: 0 4px 14px rgba(0,0,0,0.55); }` },
  // native structure, tightened: semibold tools, quiet arrows, frame chip on the playhead, minor ticks, round icons, borderless header
  studio: { name: 'Studio', accent: '#e5483b', followsResolve: true, icons: 'round', iconW: 1.3, c: { toolBold: true, name: '#cfcfcf', navSel: true, playStyle: 'flag', minorTicks: true, keyGlow: true, holdBars: true, holdBar: '#4a4a4a' },
    css: (A) => `
  .hcell { border-left: none; width: 32px; color: #8e8e8e; position: relative; }
  .hcell:hover { color: #e0e0e0; } .hcell:hover svg { filter: none; }
  .hcell.on { color: #ececec; } .hcell.on::after { content: ""; position: absolute; left: 9px; right: 9px; bottom: 1px; height: 2px; border-radius: 1px; background: ${A}; }
  .bbtn { border-radius: 4px; } .bbtn:hover { background: #333333; } .bbtn.on { background: ${rgbaOf(A, 0.16)}; }
  select, input[type=text], .searchbox { border-radius: 4px; }
  #menu, #cmenu, #prompt, #kedit, #settings { border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); } .mi { margin: 0 4px; border-radius: 4px; }
  ::-webkit-scrollbar { width: 8px; height: 8px; }` },
  // node-colour tile per tool, indent guides, timeline bars with coloured edges; header buttons as tiles, duotone icons
  tiles: { name: 'Tiles', accent: '#e5483b', followsResolve: true, icons: 'duo', c: { toolTile: true, indentGuides: true, guideByNode: true, sumByNode: true, barStyle: 'edge' },
    css: (A) => `
  .hcell { border-left: none; width: 31px; margin: 3px 1px; border-radius: 5px; background: #303030; color: #9c9c9c; }
  .hcell:hover { background: #3a3a3a; color: #e0e0e0; } .hcell:hover svg { filter: none; }
  .hcell.on { background: ${rgbaOf(A, 0.22)}; color: ${mixC(A, '#ffffff', 0.35)}; }
  .bbtn { margin: 0 2px; border-radius: 5px; background: #2f2f2f; } .bbtn:hover { background: #3a3a3a; } .bbtn.on { background: ${rgbaOf(A, 0.22)}; }
  select, input[type=text], .searchbox { border-radius: 5px; }
  #menu, #cmenu, #prompt, #kedit, #settings { border-radius: 8px; box-shadow: 0 6px 20px rgba(0,0,0,0.5); } .mi { margin: 0 4px; border-radius: 5px; }
  .sw { border-radius: 4px; }` },
  // rows become small graphs: filled curves, outlined keys, taller rows, slim timeline bars
  // background: cool slate graph paper, fine subdivisions and a line under every row; drafting icons, outlined active buttons
  graph: { name: 'Graph', accent: '#2ec4b6', icons: 'tech', c: { rowMin: 30, curveFill: true, hollowKeys: true, navSel: true, toolBold: true, playStyle: 'flag', barStyle: 'slim',
    rulerFont: '10px Consolas, "Cascadia Mono", monospace',
    bg: '#1f2225', sideBg: '#24272a', rulerTop: '#16181a', rulerBot: '#1f2225', divider: '#121416', grid: '#2c3034', gridMinor: 'rgba(255,255,255,0.035)',
    rowLine: 'rgba(0,0,0,0.28)', rowAlt: null, plotBg: 'rgba(0,0,0,0.13)', rowSel: '#2c3034', fusionSel: '#2c3034', rowHover: '#292d31', nameRowSel: '#343a3f', stepFill: '#1f2225', tick: '#3a4046',
    outside: 'rgba(0,0,0,0.2)', scroll: '#474d53', scrollActive: '#5d646b', keyStroke: '#121416' },
    css: (A) => bgCss({ bg: '#1f2225', header: '#1a1c1f', bottom: '#1f2225', line: '#111315', field: '#181a1d', hover: '#2c3034', menu: '#292d31', panel: '#24272a', track: '#0f1113' }) + `
  .hcell { color: #8a9299; border-left: 1px dashed #2c3034; }
  .hcell:hover { color: #dfe5ea; } .hcell:hover svg { filter: none; }
  .hcell.on { color: ${A}; box-shadow: inset 0 0 0 1px ${rgbaOf(A, 0.55)}; }
  .bbtn { color: #8a9299; } .bbtn.on { box-shadow: inset 0 0 0 1px ${rgbaOf(A, 0.55)}; }
  #bottom input[type=text], #settings .chip { font-family: Consolas, "Cascadia Mono", monospace; }
  #menu, #cmenu { box-shadow: inset 0 2px 0 ${A}; }` },
  // the tools selected in Fusion sit on a lifted band, the rest fades back
  // background: a dark stage, the track fades to black at the bottom, light falls on the band around the playhead; fine icons that light up
  spotlight: { name: 'Spotlight', accent: '#e8ecef', icons: 'round', iconW: 1, c: { spotlight: true, spotBg: '#2c2c2c', spotEdge: '#3e3e3e', selBar: true, navSel: true, playStyle: 'thin',
    key: '#a0a0a0', keySum: '#707070', rowAlt: 'rgba(255,255,255,0.014)', stageGlow: true, trackShade: true, dimAlpha: 0.55, bandShadow: true,
    bg: '#1b1b1b', sideBg: '#1e1e1e', rulerTop: '#111111', rulerBot: '#1b1b1b', divider: '#0c0c0c', grid: '#242424', rowSel: '#2c2c2c', rowHover: '#232323',
    nameRowSel: '#383838', stepFill: '#1b1b1b', tick: '#333333', outside: 'rgba(0,0,0,0.25)', keyStroke: '#0c0c0c' },
    css: (A) => bgCss({ bg: '#1b1b1b', header: '#151515', bottom: '#1b1b1b', line: '#0b0b0b', field: '#131313', hover: '#2a2a2a', menu: '#242424', panel: '#1e1e1e', track: '#060606' }) + `
  .hcell { border-left: none; width: 32px; color: #6c6c6c; transition: color 0.12s; }
  .hcell:hover { color: #d8d8d8; background: radial-gradient(circle at 50% 50%, ${rgbaOf(A, 0.12)}, transparent 70%); } .hcell:hover svg { filter: none; }
  .hcell.on { color: ${A}; } .hcell.on svg, .hcell:hover svg { filter: drop-shadow(0 0 3px ${rgbaOf(A, 0.6)}); }
  .bbtn { color: #7a7a7a; border-radius: 11px; } .bbtn:hover { color: #e0e0e0; } .bbtn.on { color: ${A}; background: ${rgbaOf(A, 0.1)}; }
  .bbtn.on svg { filter: drop-shadow(0 0 3px ${rgbaOf(A, 0.6)}); }
  select, input[type=text] { border-radius: 2px; }
  #menu, #cmenu, #prompt, #kedit, #settings { box-shadow: 0 10px 30px rgba(0,0,0,0.7); }` },
  // neon: dark ink, everything lit by the accent: glowing icons, keys, curves and playhead; timeline bars as lit outlines
  neon: { name: 'Neon', accent: '#ff3dc8', icons: 'round', iconW: 1.5, c: { keyGlow: true, playGlow: true, curveGlow: true, barStyle: 'neon',
    bg: '#111118', sideBg: '#14141c', rulerTop: '#0a0a10', rulerBot: '#111118', divider: '#07070b', grid: '#1c1c28', tick: '#2c2c3e', rowAlt: 'rgba(150,130,255,0.025)',
    rowSel: '#1d1d2a', rowHover: '#191923', nameRowSel: '#272738', fusionSel: '#1f1f2c', stepFill: '#111118', outside: 'rgba(0,0,0,0.3)', keyStroke: '#06060a',
    key: '#d8d8e8', keySum: '#8a8aa2', name: '#d2d2e0', nameDim: '#9090a6', rulerText: '#8282a0', scroll: '#3a3a50', scrollActive: '#585872', faintKey: '#55556a',
    barDefault: '#8080a0' },
    css: (A) => bgCss({ bg: '#111118', header: '#0c0c12', bottom: '#111118', line: '#06060a', field: '#0b0b10', hover: '#1f1f2c', menu: '#16161f', panel: '#13131a', track: '#05050a' }) + `
  #header { box-shadow: inset 0 -1px 0 ${rgbaOf(A, 0.55)}; }
  #bottom { box-shadow: inset 0 1px 0 ${rgbaOf(A, 0.3)}; }
  .hcell { border-left: none; width: 32px; color: ${mixC(A, '#8a8a9a', 0.6)}; }
  .hcell:hover, .hcell.on { color: ${mixC(A, '#ffffff', 0.25)}; } .hcell:hover svg, .hcell.on svg { filter: drop-shadow(0 0 3px ${A}); }
  .bbtn { color: ${mixC(A, '#8a8a9a', 0.6)}; border-radius: 4px; } .bbtn:hover { color: ${mixC(A, '#ffffff', 0.25)}; background: ${rgbaOf(A, 0.08)}; }
  .bbtn.on { color: ${mixC(A, '#ffffff', 0.25)}; background: ${rgbaOf(A, 0.14)}; } .bbtn:hover svg, .bbtn.on svg { filter: drop-shadow(0 0 3px ${A}); }
  .zoomgrp svg { color: ${mixC(A, '#8a8a9a', 0.6)}; }
  select, input[type=text] { border-radius: 3px; border-color: ${rgbaOf(A, 0.28)}; }
  input[type=text]:focus, select:focus { box-shadow: 0 0 6px ${rgbaOf(A, 0.45)}; }
  input[type=range]::-webkit-slider-thumb { box-shadow: 0 0 6px ${A}; }
  #menu, #cmenu, #prompt, #kedit, #settings { border-radius: 4px; border-color: ${rgbaOf(A, 0.45)}; box-shadow: 0 0 18px ${rgbaOf(A, 0.18)}, 0 8px 24px rgba(0,0,0,0.6); }` },
};
// order in the Skin menu
const SKIN_ORDER = ['resolve', 'deck', 'studio', 'tiles', 'graph', 'spotlight', 'neon'];

// ---------------- icons ----------------
// the native icons are read once; the dock button's two states are kept apart because bars.js swaps them
const NATIVE_ICONS = {};
for (const id of ICON_IDS) NATIVE_ICONS[id] = $(id).innerHTML;
NATIVE_ICONS.search = document.querySelector('#searchbox svg').outerHTML;
NATIVE_ICONS.zoom = document.querySelector('.zoomgrp svg').outerHTML;
let skinIcons = null;   // the current skin's icon set, null = native
function applyIcons() {
  for (const id of ICON_IDS) {
    if (id === 'dockBtn') continue;
    $(id).innerHTML = skinIcons ? skinIcons[id] : NATIVE_ICONS[id];
  }
  document.querySelector('#searchbox svg').outerHTML = skinIcons ? skinIcons.search : NATIVE_ICONS.search;
  document.querySelector('.zoomgrp svg').outerHTML = skinIcons ? skinIcons.zoom : NATIVE_ICONS.zoom;
  syncDockBtn();
}
// bars.js draws the dock button for the dock state; a skin swaps in its own glyph afterwards
const nativeSyncDockBtn = syncDockBtn;
syncDockBtn = function () {   // eslint-disable-line no-func-assign
  nativeSyncDockBtn();
  if (skinIcons) $('dockBtn').innerHTML = UI.dock ? skinIcons.dockBtn : skinIcons.dockIn;
};

// ---------------- Resolve's grey interface ----------------
// Resolve > Preferences > User > UI Settings > "Use gray background for user interface" (off by default).
// The built-in colours (core.js, index.html) are the grey interface. Resolve's default interface is the same set of
// greys with a slight blue in the dark backgrounds (measured in 21.1: #282828 -> #28282e, #212121 -> #212126,
// #1d1d1d -> #1d1d22); near-black lines, text, icons, scrollbars and combo fields stay neutral.
// The Resolve skin follows the preference: Settings > Resolve UI = Auto (read from Resolve), Default or Grey.
let resolveGreyPref = null;   // what Resolve's preferences say: true / false, null = unknown (keeps grey)
const resolveDefaultUi = () => UI.resolveUi === 'default' || (UI.resolveUi !== 'grey' && resolveGreyPref === false);
const blueOf = (v) => (v < 0x17 || v > 0x40 ? 0 : v < 0x1d ? 3 : v < 0x24 ? 5 : 6);
const tintRgb = (r, g, b) => (r === g && g === b && blueOf(b) ? [r, g, b + blueOf(b)] : null);
function tintHex(c) {
  if (!isHex(c)) return c;
  const t = tintRgb(...hx3(c));
  return t ? '#' + t.map((v) => v.toString(16).padStart(2, '0')).join('') : c;
}
function tintCssValue(v) {
  return v.replace(/#[0-9a-f]{6}\b/gi, tintHex).replace(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/g, (m, r, g, b) => {
    const t = tintRgb(+r, +g, +b); return t ? `rgb(${t.join(', ')})` : m; });
}
// the page's own backgrounds, borders and shadows, tinted (text colours and combo fields stay as they are)
let defaultUiCss = null;
function resolveDefaultCss() {
  if (defaultUiCss != null) return defaultUiCss;
  let out = '';
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === 'skinCss') continue;
    let rules; try { rules = sh.cssRules; } catch (e) { continue; }
    for (const r of rules) {
      if (!r.style || /\b(select|input\[type=text\])/.test(r.selectorText || '')) continue;
      let body = '';
      for (const prop of r.style) {
        if (!/^(background|border|box-shadow|outline|--)/.test(prop)) continue;
        const v = r.style.getPropertyValue(prop), t = tintCssValue(v);
        if (t !== v) body += `${prop}: ${t}; `;
      }
      if (body) out += `${r.selectorText} { ${body}}\n`;
    }
  }
  return (defaultUiCss = out);
}

// ---------------- apply ----------------
let skinStyle = null;
function applySkin(id) {
  const s = SKINS[id] || SKINS.resolve;
  for (const k of Object.keys(C)) delete C[k];
  Object.assign(C, C_DEFAULT, s.c);
  const alt = (id === 'resolve' || s.followsResolve) && resolveDefaultUi();   // Studio and Tiles use Resolve's greys, so they follow it too
  if (alt) for (const k of Object.keys(C)) if (typeof C[k] === 'string') C[k] = tintHex(C[k]);
  const A = accentOf(id);
  let css = alt ? resolveDefaultCss() : '';
  if (A) { Object.assign(C, accentColors(A, alt ? C.bg : null)); css += accentCss(A); }
  if (window.kf.accent) window.kf.accent(A || '');      // the "+" in Resolve's Keyframes button has it too
  const T = A || C.accent;
  // only with an accent: the Resolve skin without one stays native grey (its own red is the playhead / key colour, not a tint)
  if (UI.selTint && A) { C.selTint = true; C.nameRowSel = mixC(C.nameRowSel, T, 0.16); }   // the selected row carries the accent across the track and in its name cell
  if (C.rulerLed) C.rulerText = mixC(T, '#9a9a9a', 0.45);   // Deck: the ruler reads like a lit display
  const own = typeof s.css === 'function' ? s.css(T) : s.css || '';
  css += alt ? tintCssValue(own) : own;
  if (!skinStyle) { skinStyle = document.createElement('style'); skinStyle.id = 'skinCss'; document.head.appendChild(skinStyle); }
  skinStyle.textContent = css;
  skinIcons = s.icons ? ICON_SETS[s.icons](s.iconW) : null;
  applyIcons();
  applyKeySize(); buildRows(); redraw();
}
// older settings: the Accent skin became the global accent on the Resolve skin; Vivid is gone
if (UI.skin === 'accent') { const a = (UI.accents || {}).accent; UI.skin = 'resolve'; UI.accent = isHex(a) ? a : '#2ec4b6'; save('ui', UI); }
if (!SKINS[UI.skin]) UI.skin = 'resolve';
applySkin(UI.skin);
if (window.kf.greyUi) {
  const setGrey = (v) => { v = typeof v === 'boolean' ? v : null; if (v === resolveGreyPref) return; resolveGreyPref = v; if (UI.skin === 'resolve' || (SKINS[UI.skin] || {}).followsResolve) applySkin(UI.skin); };
  window.kf.greyUi().then(setGrey, () => {});
  window.kf.onGreyUi(setGrey);
}
