// CutCube logo generator — flat isometric mark, true vector.
//
// Isometric projection, three faces visible: top, front-left, front-right.
// The C is a 5x5 grid of blocks, the same letter on both visible faces.
//
// Run: node scripts/logo/gen-logo.mjs
// Writes: public/logo/cutcube-mark.svg, -mono.svg, cutcube-icon.svg

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = (p) => resolve(root, p);

/* ---------- projection (edge = 1 unit) ---------- */
const A = Math.cos(Math.PI / 6);   // 0.8660254
const B = 0.5;

// left/front face: u along +x, v along +y (v=0 bottom, v=1 top)
const pL = (u, v) => [-A + u * A, B + u * B - v];
// right face: w along +z from the far edge (w=0) to the shared edge (w=1)
const pR = (w, v) => [A - w * A, B + w * B - v];
// top face: x along +x, z along +z
const pT = (x, z) => [(x - z) * A, -1 + (x + z) * B];

/* ---------- the letter ---------- */
const C5 = [
  [0, 1, 1, 1, 0],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [0, 1, 1, 1, 0],
];
const C3 = [
  [1, 1, 1],
  [1, 0, 0],
  [1, 1, 1],
];

/* ---------- tones ---------- */
const PALETTES = {
  // dark green shell, mint blocks — the brand pairing
  brand: {
    top: '#22392c', left: '#16281e', right: '#0e1b14',
    blockLeft: '#a8ecc4', blockRight: '#83d3a8',
  },
  // lifted shell so the cube holds its edge on a near-black surface
  lift: {
    top: '#2d4a39', left: '#1d3528', right: '#14281d',
    blockLeft: '#a8ecc4', blockRight: '#83d3a8',
    edge: '#3d6b53',
  },
  // near-black shell, the look from the 3D lab
  ink: {
    top: '#262d26', left: '#181d18', right: '#101410',
    blockLeft: '#a8ecc4', blockRight: '#86d6aa',
  },
  // one colour, for stamps and favicons
  mono: {
    top: '#a8ecc4', left: '#a8ecc4', right: '#a8ecc4',
    blockLeft: '#0d2418', blockRight: '#0d2418',
  },
};

const f = (n) => Number(n.toFixed(4));

function blockPath(pts, fill, r) {
  const d = 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L') + ' Z';
  // a round-joined stroke of the same colour rounds the corners and grows the
  // block by r on every side, so the polygon underneath is inset by r
  return `<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="${f(r * 2)}" stroke-linejoin="round"/>`;
}

function mark({ mask = C5, tones = PALETTES.brand, gap = 0.13, radius = 0.06 }) {
  const N = mask.length;
  const cell = 1 / N;
  const g = gap * cell;
  const r = radius * cell;
  const parts = [];

  // top face first, then the two visible faces over its lower edges
  parts.push(`<path d="M${pT(0, 0).map(f).join(' ')} L${pT(1, 0).map(f).join(' ')} L${pT(1, 1).map(f).join(' ')} L${pT(0, 1).map(f).join(' ')} Z" fill="${tones.top}"/>`);
  parts.push(`<path d="M${pL(0, 0).map(f).join(' ')} L${pL(1, 0).map(f).join(' ')} L${pL(1, 1).map(f).join(' ')} L${pL(0, 1).map(f).join(' ')} Z" fill="${tones.left}"/>`);
  parts.push(`<path d="M${pR(0, 0).map(f).join(' ')} L${pR(1, 0).map(f).join(' ')} L${pR(1, 1).map(f).join(' ')} L${pR(0, 1).map(f).join(' ')} Z" fill="${tones.right}"/>`);

  // optional hairline round the silhouette: keeps the cube off a black surface
  if (tones.edge) {
    const sil = [pT(0, 0), pT(1, 0), pR(0, 0), pR(1, 0), pL(0, 0), pT(0, 1)];
    parts.push(`<path d="M${sil.map((p) => p.map(f).join(' ')).join(' L')} Z" fill="none" stroke="${tones.edge}" stroke-width="0.009" stroke-linejoin="round"/>`);
  }

  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      if (!mask[row][col]) continue;
      const v1 = 1 - row * cell - g;
      const v0 = 1 - (row + 1) * cell + g;
      const u0 = col * cell + g;
      const u1 = (col + 1) * cell - g;

      // front face: the letter reads left to right, so u = col
      parts.push(blockPath([pL(u0, v0), pL(u1, v0), pL(u1, v1), pL(u0, v1)], tones.blockLeft, r));

      // right face: readable from that side means u runs against +z
      const w0 = 1 - u1;
      const w1 = 1 - u0;
      parts.push(blockPath([pR(w0, v0), pR(w1, v0), pR(w1, v1), pR(w0, v1)], tones.blockRight, r));
    }
  }

  return `<g>${parts.join('')}</g>`;
}

/* ---------- fitting ---------- */
const NAT_W = 2 * A;   // 1.732
const NAT_H = 2;       // -1 .. 1

function place(inner, { cx, cy, size }) {
  const k = Math.min(size / NAT_W, size / NAT_H);
  return `<g transform="translate(${f(cx)} ${f(cy)}) scale(${f(k)})">${inner}</g>`;
}

function file(name, svg) {
  mkdirSync(dirname(out(name)), { recursive: true });
  writeFileSync(out(name), svg);
  console.log('wrote', name);
}

/* ---------- deliverables ---------- */
const pad = 0.06;
const SHELL_ACTIVE = 'lift';

function markSvg({ tones, mask = C5, size = 512 }) {
  const S = size;
  const inner = mark({ tones, mask });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">
${place(inner, { cx: S / 2, cy: S / 2, size: S * (1 - pad * 2) })}
</svg>
`;
}

// 1. transparent mark, 512 square
file('public/logo/cutcube-mark.svg', markSvg({ tones: PALETTES[SHELL_ACTIVE] }));

// 2. one-colour mark
file('public/logo/cutcube-mark-mono.svg', markSvg({ tones: PALETTES.mono }));

// 3. app icon: rounded square, cube inset, source for `tauri icon`
function iconBody(S = 1024, tones = PALETTES[SHELL_ACTIVE]) {
  const R2 = 224;
  const inner = mark({ tones });
  return `<defs>
    <radialGradient id="glow" cx="0.62" cy="0.26" r="0.72">
      <stop offset="0" stop-color="#a8ecc4" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#a8ecc4" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${S}" height="${S}" rx="${R2}" fill="#0f1210"/>
  <rect width="${S}" height="${S}" rx="${R2}" fill="url(#glow)"/>
${place(inner, { cx: S / 2, cy: S / 2 + 16, size: S * 0.66 })}`;
}
file('public/logo/cutcube-icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
${iconBody(1024)}
</svg>
`);

/* ---------- contact sheet, for eyeballing variants ---------- */
{
  const S = 1024, cols = 3, rows = 2;
  const tw = S / cols, th = S / rows;
  const tiles = [
    { bg: '#0f1210', tones: PALETTES.brand, label: 'brand (was)' },
    { bg: '#0f1210', tones: PALETTES.lift, label: 'lift + edge' },
    { bg: '#171917', tones: PALETTES.lift, label: 'lift / app card' },
    { bg: '#eef2ee', tones: PALETTES.lift, label: 'lift / light' },
    { bg: '#0f1210', tones: PALETTES.mono, label: 'mono' },
    { bg: 'icon', tones: PALETTES.lift, label: 'icon tile' },
  ];
  const body = tiles.map((t, i) => {
    const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
    const size = Math.min(tw * 0.8, th * 0.72);
    const art = t.bg === 'icon'
      ? `<g transform="translate(${f(x + (tw - th * 0.86) / 2)} ${f(y + th * 0.07)}) scale(${f(th * 0.86 / 1024)})">${iconBody(1024, t.tones)}</g>`
      : `<rect x="${x}" y="${y}" width="${tw}" height="${th}" fill="${t.bg}"/>` +
        place(mark({ tones: t.tones }), { cx: x + tw / 2, cy: y + th / 2, size });
    return art +
      `<text x="${x + 22}" y="${y + 36}" font-family="monospace" font-size="18" fill="${t.bg === '#eef2ee' ? '#5f6a61' : '#8c968e'}">${t.label}</text>`;
  }).join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">
${body}
</svg>
`;
  file('/tmp/opencode/logo-sheet.svg', svg);
}
