// sofa-fluff-20261216 — editorial cartoon drawn entirely from code.
// A golden retriever sits bolt upright and proud in the middle of an
// exploded mustard sofa cushion, fluff still falling, wearing the calm
// of a dog who saw nothing. No external assets, no downloads: every
// shape is rasterised here and encoded as a PNG with Node's zlib.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor, box-downsampled for anti-aliasing
const SW = W * SS;
const SH = H * SS;

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

// Warm high-contrast palette: peach wall, burgundy sofa, mustard cushion,
// gold dog, teal rug. Reads at thumbnail size.
const C = {
  wall: hex("#f7d9b0"),
  wallShade: hex("#eec493"),
  floor: hex("#a06a3b"),
  floorDark: hex("#85552c"),
  rug: hex("#14666b"),
  rugRing: hex("#e9b44c"),
  sofa: hex("#7c2d3e"),
  sofaDark: hex("#5c1f2d"),
  sofaLight: hex("#96404f"),
  cushion: hex("#e0a51f"),
  cushionDark: hex("#b57f12"),
  hole: hex("#4d3608"),
  fluff: hex("#fffaf0"),
  fluffShade: hex("#eadfc9"),
  fluffLine: hex("#cbb489"),
  ink: hex("#38220f"),
  gold: hex("#eda83f"),
  goldDark: hex("#c9822a"),
  goldDeep: hex("#a5661c"),
  cream: hex("#fdf0d5"),
  nose: hex("#2e1c12"),
  tongue: hex("#e87a8a"),
  blush: hex("#f2a65a"),
  bubble: hex("#ffffff"),
};

// ---- tiny raster canvas -------------------------------------------------
const buf = new Uint8Array(SW * SH * 3);

function px(x: number, y: number, col: RGB, alpha = 1): void {
  if (x < 0 || y < 0 || x >= SW || y >= SH) return;
  const i = (y * SW + x) * 3;
  if (alpha >= 1) {
    buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2];
  } else {
    buf[i] = buf[i] * (1 - alpha) + col[0] * alpha;
    buf[i + 1] = buf[i + 1] * (1 - alpha) + col[1] * alpha;
    buf[i + 2] = buf[i + 2] * (1 - alpha) + col[2] * alpha;
  }
}

// Fill every supersampled pixel whose centre (output coordinates)
// satisfies `inside`, scanning only the given bounding box.
function fillBox(
  x0: number, y0: number, x1: number, y1: number,
  inside: (x: number, y: number) => boolean,
  col: RGB, alpha = 1,
): void {
  const sx0 = Math.max(0, Math.floor(x0 * SS));
  const sy0 = Math.max(0, Math.floor(y0 * SS));
  const sx1 = Math.min(SW - 1, Math.ceil(x1 * SS));
  const sy1 = Math.min(SH - 1, Math.ceil(y1 * SS));
  for (let sy = sy0; sy <= sy1; sy++) {
    const y = (sy + 0.5) / SS;
    for (let sx = sx0; sx <= sx1; sx++) {
      const x = (sx + 0.5) / SS;
      if (inside(x, y)) px(sx, sy, col, alpha);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, col: RGB, rot = 0, alpha = 1): void {
  const r = Math.max(rx, ry);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  fillBox(cx - r, cy - r, cx + r, cy + r, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  }, col, alpha);
}

function circle(cx: number, cy: number, r: number, col: RGB, alpha = 1): void {
  ellipse(cx, cy, r, r, col, 0, alpha);
}

function rrect(x: number, y: number, w: number, h: number, r: number, col: RGB, alpha = 1): void {
  fillBox(x, y, x + w, y + h, (pxx, pyy) => {
    const cx = Math.max(x + r, Math.min(pxx, x + w - r));
    const cy = Math.max(y + r, Math.min(pyy, y + h - r));
    const dx = pxx - cx, dy = pyy - cy;
    return dx * dx + dy * dy <= r * r;
  }, col, alpha);
}

function poly(points: Array<[number, number]>, col: RGB, alpha = 1): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  fillBox(x0, y0, x1, y1, (x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }, col, alpha);
}

// Thick line segment with round caps (distance to segment <= w/2).
function capsule(x0: number, y0: number, x1: number, y1: number, w: number, col: RGB, alpha = 1): void {
  const r = w / 2;
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  fillBox(Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r, Math.max(y0, y1) + r, (x, y) => {
    let t = ((x - x0) * dx + (y - y0) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const ex = x - (x0 + t * dx), ey = y - (y0 + t * dy);
    return ex * ex + ey * ey <= r * r;
  }, col, alpha);
}

// Deterministic RNG so every run is byte-identical.
let seed = 20261216;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// One puff of cushion stuffing: overlapping lobes, shaded underside,
// a few ink-ish contour arcs so it reads as fluff, not a snowball.
function puff(cx: number, cy: number, r: number): void {
  const lobes = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rnd() * 0.7;
    const d = r * (0.35 + rnd() * 0.3);
    circle(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, r * (0.45 + rnd() * 0.25), C.fluffShade);
  }
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rnd() * 0.7;
    const d = r * (0.3 + rnd() * 0.3);
    circle(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8 - r * 0.08, r * (0.42 + rnd() * 0.22), C.fluff);
  }
  circle(cx, cy - r * 0.1, r * 0.55, C.fluff);
  // contour squiggles
  for (let i = 0; i < 3; i++) {
    const a = rnd() * Math.PI * 2;
    const sx = cx + Math.cos(a) * r * 0.45;
    const sy = cy + Math.sin(a) * r * 0.35;
    capsule(sx, sy, sx + r * 0.35, sy + r * 0.12, Math.max(2, r * 0.07), C.fluffLine, 0.8);
  }
}

// ---- stroke font (5x7 grid, only the glyphs the bubble needs) -----------
const GLYPHS: Record<string, string[]> = {
  I: ["111", "010", "010", "010", "010", "010", "111"],
  S: ["0111", "1000", "1000", "0110", "0001", "0001", "1110"],
  A: ["0110", "1001", "1001", "1111", "1001", "1001", "1001"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  N: ["1001", "1101", "1011", "1001", "1001", "1001", "1001"],
  O: ["0110", "1001", "1001", "1001", "1001", "1001", "0110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  H: ["1001", "1001", "1001", "1111", "1001", "1001", "1001"],
  G: ["0111", "1000", "1000", "1011", "1001", "1001", "0111"],
  ".": ["0", "0", "0", "0", "0", "0", "1"],
  " ": ["00", "00", "00", "00", "00", "00", "00"],
};

function textWidth(s: string, unit: number): number {
  let w = 0;
  for (const ch of s) w += (GLYPHS[ch]?.[0].length ?? 3) + 1;
  return (w - 1) * unit;
}

function drawText(s: string, cx: number, y: number, unit: number, col: RGB): void {
  let x = cx - textWidth(s, unit) / 2;
  for (const ch of s) {
    const g = GLYPHS[ch];
    if (g) {
      for (let row = 0; row < 7; row++) {
        for (let colI = 0; colI < g[row].length; colI++) {
          if (g[row][colI] === "1") {
            circle(x + colI * unit + unit / 2, y + row * unit + unit / 2, unit * 0.62, col);
          }
        }
      }
      x += (g[0].length + 1) * unit;
    }
  }
}

// ---- scene ---------------------------------------------------------------
function room(): void {
  rrect(-10, -10, W + 20, 712, 0, C.wall);
  // wallpaper dots, subtle
  for (let y = 60; y < 690; y += 92) {
    for (let x = 46; x < W; x += 92) {
      circle(x + ((y / 92) % 2) * 46, y, 7, C.wallShade, 0.55);
    }
  }
  rrect(-10, 700, W + 20, H - 700 + 10, 0, C.floor);
  for (let i = 0; i < 6; i++) {
    capsule(0, 742 + i * 52, W, 742 + i * 52, 5, C.floorDark, 0.7);
  }
  for (let i = 0; i < 9; i++) {
    capsule(80 + i * 120, 706, 40 + i * 120, H, 4, C.floorDark, 0.35);
  }
  // rug
  ellipse(512, 892, 452, 118, C.rug);
  ellipse(512, 892, 452, 118, C.rugRing, 0, 0); // keep order simple
  fillBox(60, 774, 964, 1010, (x, y) => {
    const u = (x - 512) / 452, v = (y - 892) / 118;
    const d = u * u + v * v;
    return d <= 1 && d >= 0.86;
  }, C.rugRing);
  ellipse(512, 892, 330, 80, C.rug);
  // crooked picture frame, knocked askew by the explosion
  poly([[742, 92], [946, 128], [922, 300], [718, 264]], C.ink);
  poly([[758, 112], [928, 142], [908, 282], [738, 252]], C.cream);
  circle(838, 176, 34, C.cushion); // little sun in the picture
  poly([[752, 250], [822, 186], [872, 232], [906, 200], [904, 276], [756, 248]], C.rug);
}

function sofa(): void {
  // shadow
  ellipse(512, 872, 470, 66, C.ink, 0, 0.22);
  // back
  rrect(96, 318, 832, 356, 64, C.sofa);
  rrect(96, 318, 832, 356, 64, C.sofaDark, 0);
  rrect(128, 346, 768, 300, 48, C.sofaLight, 0.35);
  // button tufts
  for (const bx of [220, 360, 664, 804]) {
    for (const by of [420, 540]) circle(bx, by, 10, C.sofaDark, 0.8);
  }
  // arms
  rrect(52, 478, 168, 322, 56, C.sofa);
  rrect(804, 478, 168, 322, 56, C.sofa);
  rrect(52, 478, 168, 84, 42, C.sofaLight, 0.5);
  rrect(804, 478, 168, 84, 42, C.sofaLight, 0.5);
  // seat base
  rrect(150, 656, 724, 150, 36, C.sofaDark);
  rrect(150, 656, 724, 44, 22, C.sofa, 0.8);
  // legs
  rrect(120, 796, 34, 66, 8, C.ink);
  rrect(870, 796, 34, 66, 8, C.ink);
}

// One torn half of the exploded mustard cushion, jagged ripped edge
// facing the dog, dark hollow inside, stuffing bursting out.
function cushionHalf(side: 1 | -1): void {
  const cx = 512 + side * 268;
  const cy = 618;
  // shell
  ellipse(cx, cy, 196, 118, C.cushion, side * -0.16);
  ellipse(cx - side * 14, cy - 16, 172, 96, C.cushion, side * -0.16);
  // hollow
  ellipse(cx + side * 46, cy - 6, 118, 76, C.hole, side * -0.16);
  // jagged ripped fabric teeth along the inner edge
  const teeth: Array<[number, number]> = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const yy = cy - 72 + t * 144;
    const inset = Math.sin(t * Math.PI) * 26;
    teeth.push([cx - side * (58 + inset) + (i % 2 === 0 ? 0 : side * 34), yy]);
  }
  teeth.push([cx - side * 130, cy + 84]);
  teeth.push([cx - side * 130, cy - 84]);
  poly(teeth, C.cushion);
  // piping seam
  capsule(cx - side * 150, cy + 66, cx + side * 120, cy + 92, 10, C.cushionDark, 0.85);
  // stuffing bursting from the hollow
  puff(cx + side * 18, cy - 30, 46);
  puff(cx - side * 52, cy + 14, 36);
}

function dog(): void {
  const cx = 512;
  // wagging tail, right side, with motion arcs
  capsule(cx + 140, 820, cx + 300, 730, 72, C.goldDark);
  capsule(cx + 284, 742, cx + 352, 656, 58, C.gold);
  circle(cx + 360, 640, 38, C.cream);
  capsule(cx + 392, 596, cx + 424, 640, 8, C.ink, 0.5);
  capsule(cx + 416, 664, cx + 446, 700, 8, C.ink, 0.5);
  // haunches + proud upright body
  ellipse(cx, 812, 196, 128, C.goldDark);
  ellipse(cx, 700, 168, 196, C.gold);
  ellipse(cx, 716, 96, 150, C.cream); // chest bib
  // chest fluff tufts
  for (let i = 0; i < 5; i++) {
    poly([
      [cx - 52 + i * 26, 806],
      [cx - 39 + i * 26, 852],
      [cx - 26 + i * 26, 806],
    ], C.cream);
  }
  // hind paws splayed
  ellipse(cx - 172, 906, 74, 40, C.gold, 0.25);
  ellipse(cx + 172, 906, 74, 40, C.gold, -0.25);
  for (const s of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      capsule(cx + s * 196 + i * 26, 884, cx + s * 200 + i * 26, 912, 6, C.goldDeep, 0.8);
    }
  }
  // front legs, straight and formal, paws together like a gentleman
  capsule(cx - 66, 742, cx - 62, 902, 80, C.goldDark);
  capsule(cx + 66, 742, cx + 62, 902, 80, C.goldDark);
  capsule(cx - 66, 742, cx - 62, 902, 66, C.gold);
  capsule(cx + 66, 742, cx + 62, 902, 66, C.gold);
  ellipse(cx - 62, 916, 56, 32, C.gold);
  ellipse(cx + 62, 916, 56, 32, C.gold);
  for (const s of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      capsule(cx + s * 62 + i * 24, 900, cx + s * 62 + i * 24, 928, 6, C.goldDeep, 0.8);
    }
  }
  // ---- head, chin up -----------------------------------------------------
  const hy = 438;
  // floppy ears
  ellipse(cx - 148, hy + 66, 62, 128, C.goldDark, 0.28);
  ellipse(cx + 148, hy + 66, 62, 128, C.goldDark, -0.28);
  ellipse(cx - 150, hy + 84, 40, 96, C.goldDeep, 0.28);
  ellipse(cx + 150, hy + 84, 40, 96, C.goldDeep, -0.28);
  // skull
  ellipse(cx, hy, 158, 146, C.gold);
  ellipse(cx, hy - 44, 128, 96, C.gold, 0, 0.6);
  // cheek ruff
  ellipse(cx - 118, hy + 84, 62, 72, C.gold);
  ellipse(cx + 118, hy + 84, 62, 72, C.gold);
  // muzzle
  ellipse(cx, hy + 82, 92, 68, C.cream);
  ellipse(cx, hy + 58, 66, 44, C.cream);
  // nose, glossy
  ellipse(cx, hy + 40, 40, 30, C.nose);
  ellipse(cx - 14, hy + 30, 13, 8, hex("#ffffff"), -0.4, 0.85);
  // smug closed mouth, one corner lifted
  capsule(cx, hy + 68, cx, hy + 92, 7, C.ink);
  capsule(cx, hy + 92, cx - 44, hy + 106, 7, C.ink);
  capsule(cx, hy + 92, cx + 52, hy + 98, 7, C.ink);
  // tongue peeking out the lifted corner, with a fluff bit stuck to it
  ellipse(cx + 66, hy + 116, 26, 34, C.tongue, 0.35);
  capsule(cx + 60, hy + 96, cx + 72, hy + 132, 5, hex("#c9556a"), 0.8);
  // eyes: wide, innocent, sliding hard to his left (our right is taken
  // by the tail; guilt looks away from the wreckage)
  for (const s of [-1, 1]) {
    ellipse(cx + s * 72, hy - 22, 34, 38, hex("#ffffff"));
    circle(cx + s * 72 - 19, hy - 14, 17, C.nose); // pupil pinned left
    circle(cx + s * 72 - 22, hy - 23, 6, hex("#ffffff"));
    // upper lid line
    capsule(cx + s * 72 - 30, hy - 52, cx + s * 72 + 30, hy - 56, 7, C.goldDeep);
  }
  // raised innocent brows, angled up in the middle
  capsule(cx - 112, hy - 88, cx - 76, hy - 110, 13, C.goldDeep);
  capsule(cx - 76, hy - 110, cx - 38, hy - 118, 13, C.goldDeep);
  capsule(cx + 112, hy - 88, cx + 76, hy - 110, 13, C.goldDeep);
  capsule(cx + 76, hy - 110, cx + 38, hy - 118, 13, C.goldDeep);
  // blush of pure innocence
  ellipse(cx - 122, hy + 44, 30, 18, C.blush, 0, 0.55);
  ellipse(cx + 122, hy + 44, 30, 18, C.blush, 0, 0.55);
  // a halo of fluff worn like a hat, plus bits stuck to ears and cheek
  puff(cx - 58, hy - 138, 54);
  puff(cx + 30, hy - 152, 62);
  puff(cx + 104, hy - 116, 44);
  puff(cx - 168, hy + 6, 36); // on left ear
  puff(cx + 172, hy + 96, 30); // on right ear tip
  puff(cx - 128, hy + 118, 28); // cheek
  puff(cx + 84, hy + 128, 22); // stuck by the tongue
}

function fluffStorm(): void {
  // airborne explosion ring around the dog
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 250 + rnd() * 300;
    const x = 512 + Math.cos(a) * d;
    const y = 560 + Math.sin(a) * d * 0.78;
    if (x < 40 || x > 984 || y < 46 || y > 800) continue;
    // keep the face clear
    const dx = x - 512, dy = y - 438;
    if (dx * dx + dy * dy < 210 * 210) continue;
    if (x > 780 && y > 560 && y < 800) continue; // keep the wagging tail clear
    puff(x, y, 16 + rnd() * 34);
  }
  // a few hero puffs mid-air with motion ticks
  for (const [x, y, r] of [[196, 300, 46], [836, 268, 52], [150, 560, 40], [892, 520, 44]] as const) {
    puff(x, y, r);
    capsule(x - r - 34, y + 10, x - r - 6, y + 4, 6, C.fluffLine, 0.9);
    capsule(x - r - 26, y + 30, x - r - 2, y + 26, 6, C.fluffLine, 0.9);
  }
  // drifts across the floor and rug
  for (let i = 0; i < 20; i++) {
    let x = 70 + rnd() * 884;
    const y = 836 + rnd() * 150;
    if (x > 380 && x < 644 && y < 950) x = x < 512 ? x - 190 : x + 190;
    puff(x, y, 18 + rnd() * 36);
  }
  puff(512, 962, 40); // proud pile between the paws
  puff(300, 920, 62);
  puff(724, 928, 58);
  // one incriminating piece pinned under the right front paw
  puff(578, 938, 30);
}

function bubble(): void {
  // speech bubble, top-left, tail down to the muzzle
  poly([[316, 244], [392, 528], [368, 256]], C.bubble);
  capsule(316, 244, 392, 528, 7, C.ink);
  capsule(368, 256, 392, 528, 7, C.ink);
  rrect(48, 52, 452, 214, 52, C.ink);
  rrect(58, 62, 432, 194, 44, C.bubble);
  drawText("I SAW", 274, 92, 11, C.ink);
  drawText("NOTHING.", 274, 176, 11, C.ink);
}

room();
sofa();
cushionHalf(-1);
cushionHalf(1);
dog();
fluffStorm();
bubble();
// one last puff drifting in front of the bubble corner
puff(492, 96, 30);

// ---- PNG encoder (own CRC table, zlib deflate) ---------------------------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

// box downsample SS x SS -> final RGB rows with filter byte 0
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  const rowOff = y * (1 + W * 3);
  raw[rowOff] = 0;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * SW + (x * SS + dx)) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    }
    const o = rowOff + 1 + x * 3;
    raw[o] = Math.round(r / (SS * SS));
    raw[o + 1] = Math.round(g / (SS * SS));
    raw[o + 2] = Math.round(b / (SS * SS));
  }
}
const ihdr = new Uint8Array(13);
{
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, W);
  v.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

const outDir = process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
writeFileSync(outPath, png);
console.log(`wrote ${outPath} ${W}x${H} ${png.length} bytes`);

