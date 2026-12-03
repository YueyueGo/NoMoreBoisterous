'use strict';
// 天气符号（SDF 定义）+ 极简点阵数字字体，全部为归一化坐标（0..1）

const TAU = Math.PI * 2;

/* ---------------- SDF 基础图元 ---------------- */

const circle = (cx, cy, r) => (u, v) => Math.hypot(u - cx, v - cy) - r;

const box = (cx, cy, hw, hh, r = 0) => (u, v) => {
  const dx = Math.abs(u - cx) - hw + r;
  const dy = Math.abs(v - cy) - hh + r;
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(dx, dy), 0) - r;
};

const capsule = (ax, ay, bx, by, r) => (u, v) => {
  const pax = u - ax, pay = v - ay;
  const bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
};

const polygon = (pts) => (u, v) => {
  let d = Infinity;
  let sign = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const ex = xj - xi, ey = yj - yi;
    const wx = u - xi, wy = v - yi;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const dx = wx - ex * t, dy = wy - ey * t;
    d = Math.min(d, dx * dx + dy * dy);
    const c1 = v >= yi, c2 = v < yj, c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
  }
  return sign * Math.sqrt(d);
};

const uni = (...fns) => (u, v) => {
  let d = Infinity;
  for (let i = 0; i < fns.length; i++) {
    const t = fns[i](u, v);
    if (t < d) d = t;
  }
  return d;
};

const sub = (a, b) => (u, v) => Math.max(a(u, v), -b(u, v));

function transform(sdf, { scale = 1, dx = 0, dy = 0, ax = 0.5, ay = 0.5 } = {}) {
  return (u, v) => sdf(ax + (u - ax - dx) / scale, ay + (v - ay - dy) / scale) * scale;
}

/* ---------------- 天气符号 ---------------- */

function sunShape(cx = 0.5, cy = 0.5, r = 0.165, rayIn = 0.255, rayOut = 0.365, th = 0.032, rays = 8) {
  const parts = [circle(cx, cy, r)];
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU - Math.PI / 2 + (rays === 4 ? Math.PI / 4 : 0);
    parts.push(capsule(cx + Math.cos(a) * rayIn, cy + Math.sin(a) * rayIn, cx + Math.cos(a) * rayOut, cy + Math.sin(a) * rayOut, th));
  }
  return uni(...parts);
}

// 小尺寸专用太阳：实心盘 + 4 条粗射线（16px 下 8 条细射线会糊成雪花，斜向射线会读成 X）
function sunShapeCompact(cx = 0.5, cy = 0.5, s = 1) {
  const parts = [circle(cx, cy, 0.19 * s)];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    parts.push(capsule(
      cx + Math.cos(a) * 0.32 * s, cy + Math.sin(a) * 0.32 * s,
      cx + Math.cos(a) * 0.47 * s, cy + Math.sin(a) * 0.47 * s,
      0.075 * s,
    ));
  }
  return uni(...parts);
}

function moonShape(cx = 0.5, cy = 0.52, r = 0.26) {
  return sub(circle(cx, cy, r), circle(cx + r * 0.5, cy - r * 0.42, r * 0.86));
}

// 雪花：十字 + 斜线
function flake(cx, cy, r) {
  return uni(
    capsule(cx - r, cy, cx + r, cy, r * 0.26),
    capsule(cx, cy - r, cx, cy + r, r * 0.26),
    capsule(cx - r * 0.62, cy - r * 0.62, cx + r * 0.62, cy + r * 0.62, r * 0.2),
    capsule(cx + r * 0.62, cy - r * 0.62, cx - r * 0.62, cy + r * 0.62, r * 0.2),
  );
}

function drops(points, len = 0.16, r = 0.026) {
  return uni(...points.map(([x, y]) => capsule(x, y, x - 0.045, y + len, r)));
}

function cloudShape(s = 1, dx = 0, dy = 0) {
  const c1 = circle(0.33 + dx, 0.60 + dy, 0.145 * s);
  const c2 = circle(0.52 + dx, 0.475 + dy, 0.19 * s);
  const c3 = circle(0.715 + dx, 0.585 + dy, 0.135 * s);
  const base = box(0.515 + dx, 0.645 + dy, 0.255 * s, 0.078 * s, 0.078 * s);
  return uni(c1, c2, c3, base);
}

const CLOUD_TOP = 0.475 - 0.19; // 0.285
const CLOUD_BOTTOM = 0.645 + 0.078; // 0.723

/**
 * 返回 [{role, sdf}]，role 决定颜色
 * opts.compact：为 16px 托盘图标准备的简化版（太阳少射线、更粗）
 */
function weatherShape(code, isDay = true, opts = {}) {
  const c = String(code || 'CLOUDY').toUpperCase();
  const night = c.endsWith('_NIGHT') || !isDay;
  const compact = !!opts.compact;
  // 小尺寸下 8 条细射线会糊成雪花，改用 4 条粗射线 + 更大的圆盘
  const S = (cx, cy, r, ri, ro, th) => (compact
    ? sunShapeCompact(cx, cy, r / 0.165)
    : sunShape(cx, cy, r, ri, ro, th));

  switch (c) {
    case 'CLEAR_DAY':
    case 'CLEAR':
    case 'SUNNY':
      return [{ role: 'sun', sdf: S(0.5, 0.5, 0.165, 0.255, 0.365, 0.032) }];

    case 'CLEAR_NIGHT':
      return [{ role: 'moon', sdf: moonShape() }];

    case 'PARTLY_CLOUDY_DAY':
    case 'PARTLY_CLOUDY':
      return [
        { role: 'sun', sdf: S(0.665, 0.305, 0.128, 0.192, 0.262, 0.027) },
        { role: 'cloud', sdf: sub(transform(cloudShape(0.9), { dx: -0.045, dy: 0.105 }), circle(0.665, 0.305, 0.205)) },
      ];

    case 'PARTLY_CLOUDY_NIGHT':
      return [
        { role: 'moon', sdf: transform(moonShape(0.66, 0.29, 0.185), {}) },
        { role: 'cloud', sdf: sub(transform(cloudShape(0.9), { dx: -0.045, dy: 0.105 }), circle(0.66, 0.29, 0.205)) },
      ];

    case 'CLOUDY':
    case 'OVERCAST':
      return [{ role: 'cloud', sdf: cloudShape(1) }];

    case 'PARTLY_CLOUDY_NIGHT_2':
      return [{ role: 'cloud', sdf: cloudShape(1) }];

    case 'LIGHT_RAIN':
    case 'RAIN':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.9), { dy: -0.12 }) },
        { role: 'rain', sdf: drops([[0.38, 0.71], [0.6, 0.71]], 0.15, 0.026) },
      ];

    case 'MODERATE_RAIN':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.9), { dy: -0.12 }) },
        { role: 'rain', sdf: drops([[0.30, 0.71], [0.5, 0.71], [0.7, 0.71]], 0.17, 0.026) },
      ];

    case 'HEAVY_RAIN':
    case 'STORM_RAIN':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.9), { dy: -0.13 }) },
        { role: 'rain', sdf: drops([[0.26, 0.69], [0.42, 0.72], [0.58, 0.69], [0.74, 0.72]], 0.22, 0.025) },
      ];

    case 'LIGHT_SNOW':
    case 'SNOW':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.9), { dy: -0.13 }) },
        { role: 'snow', sdf: uni(flake(0.37, 0.85, 0.058), flake(0.63, 0.85, 0.058)) },
      ];

    case 'MODERATE_SNOW':
    case 'HEAVY_SNOW':
    case 'STORM_SNOW':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.9), { dy: -0.13 }) },
        { role: 'snow', sdf: uni(flake(0.27, 0.83, 0.05), flake(0.5, 0.89, 0.055), flake(0.73, 0.83, 0.05)) },
      ];

    case 'THUNDER':
    case 'STORM':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.9), { dy: -0.14 }) },
        { role: 'bolt', sdf: polygon([[0.545, 0.55], [0.35, 0.815], [0.475, 0.815], [0.415, 0.985], [0.655, 0.7], [0.515, 0.7], [0.615, 0.55]]) },
      ];

    case 'FOG':
      return [
        { role: 'cloud', sdf: transform(cloudShape(0.86), { dy: -0.145 }) },
        { role: 'fog', sdf: uni(capsule(0.18, 0.79, 0.82, 0.79, 0.031), capsule(0.29, 0.93, 0.71, 0.93, 0.031)) },
      ];

    case 'LIGHT_HAZE':
    case 'MODERATE_HAZE':
    case 'HEAVY_HAZE':
    case 'HAZE':
      return [
        { role: 'sun', sdf: S(0.5, 0.34, 0.135, 0.215, 0.3, 0.025) },
        { role: 'fog', sdf: uni(
          capsule(0.15, 0.75, 0.85, 0.75, 0.033),
          capsule(0.24, 0.88, 0.76, 0.88, 0.033),
        ) },
      ];

    case 'DUST':
    case 'SAND':
      return [
        { role: 'sun', sdf: S(0.5, 0.4, 0.14, 0.215, 0.3, 0.025) },
        { role: 'fog', sdf: uni(
          capsule(0.15, 0.72, 0.85, 0.72, 0.031),
          capsule(0.23, 0.85, 0.77, 0.85, 0.031),
          circle(0.3, 0.95, 0.035),
          circle(0.52, 0.96, 0.035),
          circle(0.72, 0.94, 0.035),
        ) },
      ];

    case 'WIND':
      return [{ role: 'fog', sdf: uni(
        capsule(0.12, 0.32, 0.63, 0.32, 0.04),
        capsule(0.63, 0.32, 0.58, 0.2, 0.04),
        capsule(0.12, 0.545, 0.86, 0.545, 0.04),
        capsule(0.12, 0.77, 0.58, 0.77, 0.04),
        capsule(0.58, 0.77, 0.63, 0.89, 0.04),
      ) }];

    default:
      return [{ role: 'cloud', sdf: cloudShape(1) }];
  }
}

/* ---------------- 点阵字体 ---------------- */

const FONT_5x7 = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const FONT_3x5 = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '-': ['000', '000', '111', '000', '000'],
  ' ': ['000', '000', '000', '000', '000'],
};

/**
 * 文字 -> SDF 列表
 * opts: {x, y, w, h, align:'center'|'right', font:'auto'|'5x7'|'3x5', dotW, dotR, fill}
 * dotW/dotR：单个点位方块相对字格宽度的尺寸与圆角（小尺寸下需要更小的值，否则点之间会粘连）
 */
function textOps(str, opts) {
  const text = String(str);
  const font = opts.font === 'auto' || !opts.font
    ? (opts.h <= 0.16 ? FONT_3x5 : FONT_5x7)
    : (opts.font === '3x5' ? FONT_3x5 : FONT_5x7);
  const cells = [...text].map((ch) => font[ch] || font[' ']);
  const gw = cells[0][0].length;
  const gh = cells[0].length;
  const gap = 1;
  const totalCells = cells.length * gw + (cells.length - 1) * gap;
  const fill = opts.fill === undefined ? 0.94 : opts.fill;
  const cell = Math.min(opts.w / totalCells, opts.h / gh) * fill;
  const dotW = opts.dotW === undefined ? 0.56 : opts.dotW;
  const dotR = opts.dotR === undefined ? 0.14 : opts.dotR;
  const textW = totalCells * cell;
  const textH = gh * cell;
  const ox = opts.align === 'right' ? opts.x + opts.w - textW : opts.x + (opts.w - textW) / 2;
  const oy = opts.y + (opts.h - textH) / 2;

  const box2 = [];
  cells.forEach((rows, gi) => {
    for (let ry = 0; ry < gh; ry++) {
      for (let rx = 0; rx < gw; rx++) {
        if (rows[ry][rx] !== '1') continue;
        const cx = ox + (gi * (gw + gap) + rx) * cell + cell / 2;
        const cy = oy + ry * cell + cell / 2;
        box2.push(box(cx, cy, cell * dotW, cell * dotW, cell * dotR));
      }
    }
  });
  // 合并成一个整体，避免笔画缝隙
  return box2.length ? [uni(...box2)] : [];
}

module.exports = {
  circle, box, capsule, polygon, uni, sub, transform,
  sunShape, moonShape, cloudShape, weatherShape, textOps,
  CLOUD_TOP, CLOUD_BOTTOM,
};
