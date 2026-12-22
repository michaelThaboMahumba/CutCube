// CutCube hero logo, built with the anatomy-asset kit (iso camera, solids, four-tone shading).
//
// The flat mark in gen-logo.mjs is the icon/vector version. This is the crafted one for the
// landing page and splash: a solid cube on a soft ground halo, each block a prism standing
// off its face, with two blocks easing out and back (CSS only, runs inside <img>).
//
//   node scripts/logo/build-logo-asset.mjs
//   → public/logo/cutcube-hero-dark.svg, cutcube-hero-light.svg, hero-preview.html
//
// Needs the anatomy-asset skill kit. Override its location with ANATOMY_KIT=<path to kit dir>.

import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = process.env.ANATOMY_KIT ?? join(homedir(), ".config/opencode/skills/nestlyhost_domains/anatomy-asset/kit");
const k = await import(join(KIT, "iso-kit.mjs"));
const lathe = await import(join(KIT, "lathe.mjs"));
const asset = await import(join(KIT, "asset.mjs"));

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = (p) => resolve(root, p);

/* ---------- the world ---------- */
const W = 512, H = 512, PAD = 30;
const S = 100;                 // cube edge
const HALF = S / 2;
const G = 5;                   // grid: 5 x 5
const CELL = S / G;
const GAP = CELL * 0.075;      // inset each block
const BLOCK = CELL - GAP * 2;
const RADIUS = CELL * 0.11;    // corner radius on every block
const PROUD = 14;              // how far a block stands off its face

const C_MASK = [
  [0, 1, 1, 1, 0],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [0, 1, 1, 1, 0],
];

const CUBE = { x: -HALF, y: -HALF, w: S, d: S, r: 3 };

// Camera: true isometric. Fit the silhouette including the proud blocks.
const fitPts = k.boxCorners(k.insetPlan(CUBE, -PROUD), 0, S);
const P = k.fitProjection(fitPts, W, H, { pad: PAD, azimuth: 45, elevation: 30 });

const S_ = (paths, style) => k.solidSvg(paths, style);
const L_ = (d, style) => k.lineSvg(d, style);

// Two visible faces. Each frame's (u, v) is the face plane as the reader sees it:
// u runs left to right on that face, v is up. A prism extrudes along the outward normal.
const FACE_L = lathe.frameOf([0, HALF, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1]);   // +y, reads along +x
const FACE_R = lathe.frameOf([HALF, 0, 0], [1, 0, 0], [0, -1, 0], [0, 0, 1]);  // +x, reads along -y

function blockPoly(cu, cv) {
  return k.roundedPlan({ x: cu - BLOCK / 2, y: cv - BLOCK / 2, w: BLOCK, d: BLOCK, r: RADIUS }, 3);
}

function build({ paper, theme, motion = true, id }) {
  const scope = `#${id}`;
  const body = [];

  // ground halo
  body.push(`<path class="iso-halo" d="${k.haloOf(k.insetPlan(CUBE, 8), 0, 0.1, P)}" style="filter:blur(7px)"/>`);

  // the cube: dark green shell, bevel highlight on its visible top edges
  const cube = k.slabOf(CUBE, 0, S, P, 4, 1.8);
  body.push(`<g class="ac-shell">${S_(cube, { tone: "hi", crease: "faint" })}</g>`);

  // a machined inset on the top face + two pips, so 4x has something quiet to find
  body.push(L_(k.planOutline(k.insetPlan(CUBE, 11), S, P, 4), { tone: "faint" }));

  // the two C's, one block at a time
  const lift = [];
  for (const [face, faceName] of [[FACE_L, "y"], [FACE_R, "x"]]) {
    for (let row = 0; row < G; row++) {
      for (let col = 0; col < G; col++) {
        if (!C_MASK[row][col]) continue;
        const u = -HALF + (col + 0.5) * CELL;
        const v = S - (row + 0.5) * CELL;
        const prism = lathe.prismOf(face, blockPoly(u, v), -1.5, PROUD, P);
        const svg = `<g class="ac-mint">${S_(prism, { tone: "hi", crease: "faint" })}</g>`;

        // the block that closes the C on each face eases out along its face normal and back
        const closes = row === 4 && col === 3;
        if (motion && closes) {
          const offset = faceName === "y" ? [0, 5, 0] : [5, 0, 0];
          const delay = faceName === "y" ? 300 : 2900;
          body.push(asset.amSlide(svg, offset, P, { period: 5600, delay }));
          lift.push({ faceName, u, v });
        } else {
          body.push(svg);
        }
      }
    }
  }

  const svg = asset.assetSvg({
    width: W, height: H, label: "CutCube — isometric cube mark with a block-built C on two faces",
    body, paper, theme, id,
    weight: 0.9,
    motion,
    // Brand ramps as token sets, so parts keep the kit's four-tone shading but in CutCube's
    // mint and deep green instead of a desaturated derived ramp.
    css: `
.iso-halo{fill:var(--anatomy-halo);opacity:.55}
${scope}.iso .ac-shell{
  --anatomy-paper:#14281d;--anatomy-face:#1d3528;--anatomy-top:#2d4a39;
  --anatomy-shade-0:#0f2017;--anatomy-shade-1:#14281d;--anatomy-shade-2:#193023;--anatomy-shade-3:#213a2b;
  --anatomy-lit-top:#2d4a39;--anatomy-lit-shade:#223f2f;
  --anatomy-hi:#4f8c6d;--anatomy-mid:#6aa587;--anatomy-lo:#3d6b53;--anatomy-faint:#3d6b53;--anatomy-lit:#7fc4a0;
}
${scope}.iso .ac-mint{
  --anatomy-paper:#6fbf97;--anatomy-face:#8fdcb4;--anatomy-top:#c2f6d8;
  --anatomy-shade-0:#5fa886;--anatomy-shade-1:#6fb894;--anatomy-shade-2:#7cc7a2;--anatomy-shade-3:#8ad5b0;
  --anatomy-lit-top:#d2fce3;--anatomy-lit-shade:#9fe3c0;
  --anatomy-hi:#d9ffe9;--anatomy-mid:#a8ecc4;--anatomy-lo:#6fb894;--anatomy-faint:#4f8c6d;--anatomy-lit:#eafff3;
}
`,
  });
  return svg;
}

/* ---------- deliverables ---------- */
const dark = build({ paper: "#0f1210", theme: "dark", id: "cutcube-hero-dark" });
const light = build({ paper: "#eef2ee", theme: "light", id: "cutcube-hero-light" });
writeFileSync(out("public/logo/cutcube-hero-dark.svg"), dark);
writeFileSync(out("public/logo/cutcube-hero-light.svg"), light);
console.log("wrote public/logo/cutcube-hero-dark.svg", (dark.length / 1024).toFixed(1) + " KB");
console.log("wrote public/logo/cutcube-hero-light.svg", (light.length / 1024).toFixed(1) + " KB");

const preview = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CutCube — hero logo</title>
<style>
  *{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;background:#0f1210;color:#e8efe9}
  .grid{display:grid;grid-template-columns:1fr 1fr;min-height:100vh}
  .cell{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;padding:40px}
  .cell.dark{background:#0f1210}.cell.light{background:#eef2ee;color:#171917}
  .cell svg{width:min(440px,80%);height:auto;display:block}
  .row{display:flex;gap:18px;align-items:center}
  .lab{font-family:ui-monospace,monospace;font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.55}
  img.small{display:block}
  @media(max-width:760px){.grid{grid-template-columns:1fr}}
</style></head><body><div class="grid">
  <div class="cell dark"><span class="lab">dark · paper #0f1210</span>${dark}
    <div class="row"><span class="lab">128</span><img class="small" src="cutcube-hero-dark.svg" width="128" height="128" alt=""><span class="lab">64</span><img class="small" src="cutcube-hero-dark.svg" width="64" height="64" alt=""></div>
  </div>
  <div class="cell light"><span class="lab">light · paper #eef2ee</span>${light}
    <div class="row"><span class="lab">128</span><img class="small" src="cutcube-hero-light.svg" width="128" height="128" alt=""><span class="lab">64</span><img class="small" src="cutcube-hero-light.svg" width="64" height="64" alt=""></div>
  </div>
</div></body></html>`;
writeFileSync(out("public/logo/hero-preview.html"), preview);
console.log("wrote public/logo/hero-preview.html");
