'use strict';
// SDF 光栅器：把一组有符号距离函数（SDF）+ 颜色绘制成 RGBA 位图。
// 带超采样抗锯齿与标准 src-over 透明度合成，坐标归一化到 0..1，与输出尺寸无关。

function toRGBA(color) {
  if (typeof color === 'string') {
    const hex = color.replace('#', '');
    const v = hex.length === 3
      ? hex.split('').map((c) => parseInt(c + c, 16))
      : [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
    return [v[0], v[1], v[2], 1];
  }
  if (Array.isArray(color)) return [color[0], color[1], color[2], color[3] === undefined ? 1 : color[3]];
  return [255, 255, 255, 1];
}

/**
 * @param {number} size 边长（像素）
 * @param {Array<{sdf:(u:number,v:number)=>number, color:string|number[]|Function}>} ops 绘制顺序，后画的覆盖前面的
 * @param {{ss?:number}} opts
 */
function render(size, ops, opts = {}) {
  const ss = opts.ss || 4;
  const w = size;
  const h = size;
  const rgba = new Uint8Array(w * h * 4);
  const n = ss * ss;
  const prepared = ops.map((op) => ({
    sdf: op.sdf,
    color: typeof op.color === 'function' ? op.color : toRGBA(op.color),
  }));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
      for (let sy = 0; sy < ss; sy++) {
        const v = (y + (sy + 0.5) / ss) / h;
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / w;
          let pr = 0, pg = 0, pb = 0, pa = 0;
          for (let i = 0; i < prepared.length; i++) {
            if (prepared[i].sdf(u, v) > 0) continue;
            let col = prepared[i].color;
            if (typeof col === 'function') col = toRGBA(col(u, v));
            const a = col[3];
            if (a <= 0) continue;
            const inv = 1 - a;
            pr = col[0] * a + pr * inv;
            pg = col[1] * a + pg * inv;
            pb = col[2] * a + pb * inv;
            pa = a + pa * inv;
          }
          if (pa > 0) {
            sumR += pr;
            sumG += pg;
            sumB += pb;
            sumA += pa;
          }
        }
      }
      if (sumA > 0) {
        const idx = (y * w + x) * 4;
        const alpha = sumA / n;
        rgba[idx] = Math.round(sumR / sumA);
        rgba[idx + 1] = Math.round(sumG / sumA);
        rgba[idx + 2] = Math.round(sumB / sumA);
        rgba[idx + 3] = Math.round(alpha * 255);
      }
    }
  }
  return rgba;
}

module.exports = { render, toRGBA };
