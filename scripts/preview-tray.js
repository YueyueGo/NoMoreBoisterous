'use strict';
// 托盘图标可读性预览：按真实像素渲染后放大对比（深/浅任务栏 × 多尺寸 × 多模式）
const fs = require('fs');
const path = require('path');
const { encodePNG } = require('../electron/lib/png');
const { renderTrayRGBA } = require('../electron/lib/tray-icon');

const OUT = path.join(__dirname, '..', 'build');
const ZOOM = 8;

const COLS = [
  { size: 16, taskbarDark: true },
  { size: 16, taskbarDark: false },
  { size: 24, taskbarDark: true },
  { size: 32, taskbarDark: true },
];
const ROWS = [
  { mode: 'both', code: 'CLOUDY', temp: 24 },
  { mode: 'both', code: 'MODERATE_RAIN', temp: 11 },
  { mode: 'both', code: 'CLEAR_DAY', temp: 31 },
  { mode: 'icon', code: 'MODERATE_RAIN', temp: 11 },
  { mode: 'icon', code: 'CLEAR_DAY', temp: 31 },
  { mode: 'temp', code: 'CLOUDY', temp: -6 },
];

const CELL = 32 * ZOOM;
const PAD = 10;
const W = COLS.length * (CELL + PAD) + PAD;
const H = ROWS.length * (CELL + PAD) + PAD;
const canvas = Buffer.alloc(W * H * 4, 0);

function fillRect(x0, y0, w, h, [r, g, b]) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = (y * W + x) * 4;
      canvas[i] = r;
      canvas[i + 1] = g;
      canvas[i + 2] = b;
      canvas[i + 3] = 255;
    }
  }
}

function blit(src, sw, px, py, bgDark) {
  for (let y = 0; y < sw * ZOOM; y++) {
    for (let x = 0; x < sw * ZOOM; x++) {
      const sx = Math.floor(x / ZOOM);
      const sy = Math.floor(y / ZOOM);
      const si = (sy * sw + sx) * 4;
      const a = src[si + 3] / 255;
      const di = ((py + y) * W + (px + x)) * 4;
      canvas[di] = src[si] * a + canvas[di] * (1 - a);
      canvas[di + 1] = src[si + 1] * a + canvas[di + 1] * (1 - a);
      canvas[di + 2] = src[si + 2] * a + canvas[di + 2] * (1 - a);
      canvas[di + 3] = 255;
    }
  }
}

ROWS.forEach((row, ri) => {
  COLS.forEach((col, ci) => {
    const x = PAD + ci * (CELL + PAD);
    const y = PAD + ri * (CELL + PAD);
    // 每格底部画成任务栏颜色，图标居中贴入
    fillRect(x, y, CELL, CELL, col.taskbarDark ? [32, 32, 32] : [243, 243, 243]);
    const rgba = renderTrayRGBA({
      code: row.code, isDay: true, temp: row.temp, mode: row.mode,
      iconTheme: 'auto', taskbarDark: col.taskbarDark, size: col.size,
    });
    const off = Math.round((CELL - col.size * ZOOM) / 2);
    blit(rgba, col.size, x + off, y + off, col.taskbarDark);
  });
});

fs.writeFileSync(path.join(OUT, 'tray-compare.png'), encodePNG(W, H, canvas));
console.log('saved build/tray-compare.png', W, H);
