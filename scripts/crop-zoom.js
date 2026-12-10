'use strict';
// 截图放大工具：解码 PNG → 按比例裁剪 → 最近邻放大 → 重新编码（本机没有 PIL / ImageMagick）
// 用法：node scripts/crop-zoom.js <src.png> <out.png> <x0> <y0> <w> <h> [scale]   // 比例都是 0~1
const fs = require('fs');
const zlib = require('zlib');
const { encodePNG } = require('../electron/lib/png');

function decode(file) {
  const buf = fs.readFileSync(file);
  let off = 8;
  let w = 0, h = 0, bitDepth = 8, colorType = 6;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8) throw new Error('only 8-bit supported, got ' + bitDepth);
  const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  if (!ch) throw new Error('unsupported colorType ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(w * h * 4);
  const prev = Buffer.alloc(stride);
  const cur = Buffer.alloc(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++];
    raw.copy(cur, 0, p, p + stride); p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0;
      const b = prev[x];
      const c = x >= ch ? prev[x - ch] : 0;
      let v = cur[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, s = x * ch;
      out[i] = cur[s];
      out[i + 1] = ch >= 3 ? cur[s + 1] : cur[s];
      out[i + 2] = ch >= 3 ? cur[s + 2] : cur[s];
      out[i + 3] = ch === 4 ? cur[s + 3] : 255;
    }
    cur.copy(prev);
  }
  return { w, h, rgba: out };
}

const [src, dst, sx, sy, sw, sh, scale] = process.argv.slice(2);
const img = decode(src);
const X = Math.round(+sx * img.w), Y = Math.round(+sy * img.h);
const W = Math.round(+sw * img.w), H = Math.round(+sh * img.h);
const S = +scale || 4;
const ow = W * S, oh = H * S;
const out = Buffer.alloc(ow * oh * 4);
for (let y = 0; y < oh; y++) {
  for (let x = 0; x < ow; x++) {
    const si = ((Y + Math.floor(y / S)) * img.w + (X + Math.floor(x / S))) * 4;
    const di = (y * ow + x) * 4;
    out[di] = img.rgba[si]; out[di + 1] = img.rgba[si + 1];
    out[di + 2] = img.rgba[si + 2]; out[di + 3] = img.rgba[si + 3];
  }
}
fs.writeFileSync(dst, encodePNG(ow, oh, out));
console.log('saved', dst, ow + 'x' + oh);
