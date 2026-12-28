'use strict';
// 托盘图标 / 应用图标生成：天气符号 + 温度数字，输出多尺寸 PNG
const { render } = require('./raster');
const { encodePNG } = require('./png');
const G = require('./glyphs');

const MONO_WHITE = '#FFFFFF';
const MONO_DARK = '#101725';

const VIVID_DARK_TASKBAR = {
  sun: '#FFCF5C',
  moon: '#DCE8FA',
  cloud: '#F2F6FD',
  rain: '#6CC4FF',
  snow: '#B8E6FF',
  bolt: '#D7A6FF',
  fog: '#C9D6E8',
};
const VIVID_LIGHT_TASKBAR = {
  sun: '#D98900',
  moon: '#55698C',
  cloud: '#46566E',
  rain: '#1C6FC4',
  snow: '#2E86C8',
  bolt: '#8A4FD0',
  fog: '#5C6D86',
};

function resolvePalette(iconTheme, taskbarDark) {
  if (iconTheme === 'white') {
    return { sun: MONO_WHITE, moon: MONO_WHITE, cloud: MONO_WHITE, rain: MONO_WHITE, snow: MONO_WHITE, bolt: MONO_WHITE, fog: MONO_WHITE };
  }
  if (iconTheme === 'dark') {
    return { sun: MONO_DARK, moon: MONO_DARK, cloud: MONO_DARK, rain: MONO_DARK, snow: MONO_DARK, bolt: MONO_DARK, fog: MONO_DARK };
  }
  if (iconTheme === 'color') {
    return taskbarDark ? VIVID_DARK_TASKBAR : VIVID_LIGHT_TASKBAR;
  }
  // auto：跟随任务栏明暗
  const mono = taskbarDark ? MONO_WHITE : MONO_DARK;
  return { sun: mono, moon: mono, cloud: mono, rain: mono, snow: mono, bolt: mono, fog: mono };
}

/** 小尺寸下用天气主色给温度数字上色，让图标不靠细节也能传达天气 */
function accentColor(shape, iconTheme, taskbarDark) {
  if (iconTheme === 'white') return MONO_WHITE;
  if (iconTheme === 'dark') return MONO_DARK;
  const vivid = taskbarDark ? VIVID_DARK_TASKBAR : VIVID_LIGHT_TASKBAR;
  const roles = shape.map((s) => s.role);
  const order = ['rain', 'bolt', 'snow', 'sun', 'moon', 'fog', 'cloud'];
  const hit = order.find((r) => roles.includes(r)) || 'cloud';
  return vivid[hit];
}

function tempLabel(temp) {
  if (temp === null || temp === undefined || Number.isNaN(Number(temp))) return '--';
  return String(Math.round(Number(temp)));
}

/** 把整组 SDF 向外膨胀 px 像素（小尺寸下加粗笔画，避免糊成一团） */
function dilate(ops, px, size) {
  if (!px) return ops;
  const t = px / size;
  return ops.map((o) => ({ color: o.color, sdf: (u, v) => o.sdf(u, v) - t }));
}

/**
 * 计算托盘图标的绘制指令
 * @param {object} o
 * @param {string} o.code 天气代码
 * @param {boolean} o.isDay 白天/夜间
 * @param {number} o.temp 温度
 * @param {'icon'|'temp'|'both'} o.mode 托盘显示模式
 * @param {'auto'|'white'|'dark'|'color'} o.iconTheme
 * @param {boolean} o.taskbarDark 任务栏是否为深色
 * @param {number} o.size 边长像素
 */
function layoutTray(o) {
  const size = o.size || 32;
  const compact = size <= 22;
  const pal = resolvePalette(o.iconTheme || 'auto', !!o.taskbarDark);
  const shape = G.weatherShape(o.code, o.isDay !== false, { compact });
  const textColor = o.iconTheme === 'dark' ? MONO_DARK : (o.taskbarDark ? MONO_WHITE : (o.iconTheme === 'white' ? MONO_WHITE : MONO_DARK));
  const label = tempLabel(o.temp);
  const mode = o.mode || 'both';
  let ops = [];

  if (mode === 'icon') {
    // 仅图标：小尺寸放大到尽量填满（云形本身偏宽，横向先吃满）
    const scale = compact ? 1.12 : 0.96;
    for (const item of shape) {
      ops.push({ sdf: G.transform(item.sdf, { scale, ay: 0.5 }), color: pal[item.role] || pal.cloud });
    }
    ops = dilate(ops, compact ? 0.2 : 0, size);
  } else if (mode === 'temp') {
    const font = label.length > 2 || compact ? '3x5' : 'auto';
    const box = compact ? { x: 0.02, y: 0.08, w: 0.96, h: 0.84 } : { x: 0.02, y: 0.16, w: 0.96, h: 0.68 };
    const tiny = compact ? { dotW: 0.42, dotR: 0.05, fill: 1 } : {};
    for (const t of G.textOps(label, { ...box, font, ...tiny })) ops.push({ sdf: t, color: textColor });
  } else if (compact) {
    // 图标+温度 在 16-22px 下塞不下两行：整块留给温度，用颜色表达天气类别
    const color = accentColor(shape, o.iconTheme || 'auto', !!o.taskbarDark);
    for (const t of G.textOps(label, { x: 0.02, y: 0.08, w: 0.96, h: 0.84, font: '3x5', dotW: 0.42, dotR: 0.05, fill: 1 })) {
      ops.push({ sdf: t, color });
    }
  } else {
    // 大尺寸（托盘实际使用的 32px 源图）：天气图标在上、温度在下。
    // 温度字用实心粗笔画（dotW 0.92），系统把 32px 缩到 16-20px 的托盘槽位后才清楚，不会糊成点阵。
    for (const item of shape) {
      ops.push({ sdf: G.transform(item.sdf, { scale: 0.6, dy: -0.27, ay: 0.5 }), color: pal[item.role] || pal.cloud });
    }
    const font = label.length > 2 ? '3x5' : '5x7';
    for (const t of G.textOps(label, { x: 0.03, y: 0.5, w: 0.94, h: 0.46, font, dotW: 0.92, dotR: 0.06, fill: 1 })) {
      ops.push({ sdf: t, color: textColor });
    }
  }

  return { ops, ss: size <= 24 ? 6 : 4 };
}

function renderTrayRGBA(o) {
  const size = o.size || 32;
  const { ops, ss } = layoutTray(o);
  return render(size, ops, { ss });
}

/** @returns {Buffer} PNG */
function renderTrayIcon(o) {
  const size = o.size || 32;
  return encodePNG(size, size, renderTrayRGBA({ ...o, size }));
}

/** 应用图标：圆角渐变底 + 太阳/云 */
function renderAppIcon(size = 512) {
  const ops = [];
  const bg = G.box(0.5, 0.5, 0.5, 0.5, 0.22);
  ops.push({
    sdf: bg,
    color: (u, v) => {
      const t = Math.min(1, Math.max(0, (u * 0.55 + v * 0.75)));
      const c1 = [38, 110, 246];
      const c2 = [86, 196, 255];
      return [
        Math.round(c1[0] + (c2[0] - c1[0]) * t),
        Math.round(c1[1] + (c2[1] - c1[1]) * t),
        Math.round(c1[2] + (c2[2] - c1[2]) * t),
        1,
      ];
    },
  });
  // 光晕
  ops.push({ sdf: G.circle(0.28, 0.24, 0.34), color: [255, 255, 255, 0.14] });
  ops.push({ sdf: G.transform(G.sunShape(0.66, 0.34, 0.115, 0.175, 0.245, 0.026), {}), color: [255, 232, 160, 1] });
  ops.push({ sdf: G.transform(G.cloudShape(0.82), { dx: 0.0, dy: 0.16 }), color: [255, 255, 255, 1] });
  const rgba = render(size, ops, { ss: 3 });
  return encodePNG(size, size, rgba);
}

module.exports = { renderTrayIcon, renderTrayRGBA, renderAppIcon, resolvePalette, layoutTray };
