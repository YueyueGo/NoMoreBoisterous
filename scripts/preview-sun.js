'use strict';
// 16px 太阳字形试验：几种候选并排放大
const fs = require('fs');
const path = require('path');
const { render } = require('../electron/lib/raster');
const { encodePNG } = require('../electron/lib/png');
const G = require('../electron/lib/glyphs');

const OUT = path.join(__dirname, '..', 'build');
const ZOOM = 10;

const TAU = Math.PI * 2;

function sunVariant({ r, ri, ro, th, rays, rot, dilate }) {
  const parts = [G.circle(0.5, 0.5, r)];
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU + rot;
    parts.push(G.capsule(0.5 + Math.cos(a) * ri, 0.5 + Math.sin(a) * ri, 0.5 + Math.cos(a) * ro, 0.5 + Math.sin(a) * ro, th));
  }
  const sdf = G.uni(...parts);
  return (u, v) => sdf(u, v) - dilate;
}

const variants = [
  { label: 'cardinal', r: 0.19, ri: 0.32, ro: 0.47, th: 0.075, rays: 4, rot: 0, dilate: 0.02 },
  { label: 'diagonal', r: 0.19, ri: 0.33, ro: 0.47, th: 0.07, rays: 4, rot: Math.PI / 4, dilate: 0.02 },
  { label: '8 short', r: 0.2, ri: 0.29, ro: 0.45, th: 0.062, rays: 8, rot: 0, dilate: 0.0 },
  { label: 'ring+core', r: 0.34, ri: 0, ro: 0, th: 0, rays: 0, rot: 0, dilate: 0 }, // 占位，下面单独画
];

const SIZES = [16, 20, 24];
const CELL = 32 * ZOOM;
const PAD = 10;
const W = variants.length * (CELL + PAD) + PAD;
const H = SIZES.length * (CELL + PAD) + PAD;
const canvas = Buffer.alloc(W * H * 4, 0);

function fill(x0, y0, w, h, c) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const i = (y * W + x) * 4; canvas[i] = c[0]; canvas[i + 1] = c[1]; canvas[i + 2] = c[2]; canvas[i + 3] = 255;
  }
}
function blit(src, sw, px, py) {
  for (let y = 0; y < sw * ZOOM; y++) for (let x = 0; x < sw * ZOOM; x++) {
    const si = (Math.floor(y / ZOOM) * sw + Math.floor(x / ZOOM)) * 4;
    const a = src[si + 3] / 255;
    const di = ((py + y) * W + (px + x)) * 4;
    canvas[di] = src[si] * a + canvas[di] * (1 - a);
    canvas[di + 1] = src[si + 1] * a + canvas[di + 1] * (1 - a);
    canvas[di + 2] = src[si + 2] * a + canvas[di + 2] * (1 - a);
    canvas[di + 3] = 255;
  }
}

SIZES.forEach((size, ri2) => {
  variants.forEach((v, ci) => {
    const x = PAD + ci * (CELL + PAD);
    const y = PAD + ri2 * (CELL + PAD);
    fill(x, y, CELL, CELL, [32, 32, 32]);
    const sdf = v.label === 'ring+core'
      ? G.uni(G.sub(G.circle(0.5, 0.5, 0.33), G.circle(0.5, 0.5, 0.2)), G.circle(0.5, 0.5, 0.12))
      : sunVariant(v);
    const rgba = render(size, [{ sdf, color: '#FFFFFF' }], { ss: size <= 24 ? 6 : 4 });
    blit(rgba, size, x + Math.round((CELL - size * ZOOM) / 2), y + Math.round((CELL - size * ZOOM) / 2));
  });
});

fs.writeFileSync(path.join(OUT, 'tray-sun.png'), encodePNG(W, H, canvas));
console.log('saved build/tray-sun.png');
