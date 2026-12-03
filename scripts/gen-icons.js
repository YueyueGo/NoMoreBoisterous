'use strict';
// 生成应用图标与托盘图标预览图（用于人工校验）
const fs = require('fs');
const path = require('path');
const { renderTrayIcon, renderAppIcon } = require('../electron/lib/tray-icon');
const { encodePNG } = require('../electron/lib/png');

const buildDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(buildDir, { recursive: true });

// 1. 应用图标
fs.writeFileSync(path.join(buildDir, 'icon.png'), renderAppIcon(512));
console.log('build/icon.png 已生成');

// 2. 预览图
const CODES = [
  ['CLEAR_DAY', true], ['CLEAR_NIGHT', false], ['PARTLY_CLOUDY_DAY', true], ['PARTLY_CLOUDY_NIGHT', false],
  ['CLOUDY', true], ['LIGHT_RAIN', true], ['THUNDER', true], ['SNOW', true],
  ['FOG', true], ['LIGHT_HAZE', true], ['WIND', true], ['HEAVY_RAIN', true],
];

function decode(png) {
  // 只处理我们自产的 PNG：解析 IHDR + IDAT
  const zlib = require('zlib');
  let w = 0, h = 0, idat = [];
  let off = 8;
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); }
    if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h * 4);
  const stride = w * 4 + 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w * 4; x++) out[y * w * 4 + x] = raw[y * stride + 1 + x];
  }
  return { w, h, data: out };
}

function sheet() {
  const tiles = [];
  for (const [code, day] of CODES) {
    for (const mode of ['icon', 'both']) {
      for (const size of [16, 24, 32]) {
        tiles.push({ code, mode, size, img: decode(renderTrayIcon({ code, isDay: day, temp: -7, mode, iconTheme: 'auto', taskbarDark: true, size })) });
      }
    }
  }
  const zoom = 4;
  const pad = 12;
  const cols = 6;
  const rows = Math.ceil(tiles.length / cols);
  const cellW = Math.max(...tiles.map((t) => t.size)) * zoom + pad * 2;
  const cellH = Math.max(...tiles.map((t) => t.size)) * zoom + pad * 2;
  const W = cols * cellW;
  const H = rows * cellH;
  const data = new Uint8Array(W * H * 4);
  // 深色背景
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = 32; data[i * 4 + 1] = 36; data[i * 4 + 2] = 46; data[i * 4 + 3] = 255;
  }
  tiles.forEach((t, i) => {
    const cx = (i % cols) * cellW;
    const cy = Math.floor(i / cols) * cellH;
    const s = t.size * zoom;
    const ox = cx + (cellW - s) / 2;
    const oy = cy + (cellH - s) / 2;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const sx = Math.floor(x / zoom), sy = Math.floor(y / zoom);
        const si = (sy * t.size + sx) * 4;
        const a = t.img.data[si + 3] / 255;
        if (a === 0) continue;
        const di = ((oy + y) * W + (ox + x)) * 4;
        data[di] = t.img.data[si] * a + data[di] * (1 - a);
        data[di + 1] = t.img.data[si + 1] * a + data[di + 1] * (1 - a);
        data[di + 2] = t.img.data[si + 2] * a + data[di + 2] * (1 - a);
      }
    }
  });
  fs.writeFileSync(path.join(buildDir, 'tray-preview.png'), encodePNG(W, H, data));
  console.log('build/tray-preview.png 已生成', W, 'x', H);
}

sheet();
