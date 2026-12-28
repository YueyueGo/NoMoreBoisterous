'use strict';
/* 托盘图标高清绘制（Canvas 矢量渲染，128px 源图交给系统缩放）
 * 不用点阵字体/像素块：温度用真实字体渲染，天气符号用平滑曲线绘制，
 * 在 100%/125%/150% 缩放和 Windhawk 大图标重绘下都能保持清晰。 */
(function () {
  const MONO_WHITE = '#FFFFFF';
  const MONO_DARK = '#101725';

  const VIVID_DARK = {
    sun: '#FFCF5C',
    moon: '#DCE8FA',
    cloud: '#F2F6FD',
    rain: '#6CC4FF',
    snow: '#B8E6FF',
    bolt: '#D7A6FF',
    fog: '#C9D6E8',
  };
  const VIVID_LIGHT = {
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
      return taskbarDark ? VIVID_DARK : VIVID_LIGHT;
    }
    const mono = taskbarDark ? MONO_WHITE : MONO_DARK;
    return { sun: mono, moon: mono, cloud: mono, rain: mono, snow: mono, bolt: mono, fog: mono };
  }

  function tempLabel(temp) {
    if (temp === null || temp === undefined || Number.isNaN(Number(temp))) return '--';
    return String(Math.round(Number(temp)));
  }

  function trayKind(code, isDay) {
    const c = String(code || 'CLOUDY').toUpperCase();
    const night = c.endsWith('_NIGHT') || isDay === false;
    if (c === 'THUNDER' || c === 'STORM') return 'thunder';
    if (c.includes('SNOW')) return c.includes('LIGHT') ? 'snow-light' : 'snow';
    if (c.includes('RAIN')) {
      if (c.includes('LIGHT')) return 'rain-light';
      if (c.includes('HEAVY') || c.includes('STORM')) return 'rain-heavy';
      return 'rain';
    }
    if (c === 'FOG') return 'fog';
    if (c.includes('HAZE') || c === 'DUST' || c === 'SAND') return 'haze';
    if (c === 'WIND') return 'wind';
    if (c.includes('PARTLY')) return night ? 'partly-night' : 'partly-day';
    if (c.includes('CLEAR')) return night ? 'moon' : 'sun';
    return 'cloud';
  }

  /* ---------------- 基础图形 ---------------- */

  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }

  function line(ctx, x1, y1, x2, y2, width) {
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  /* 以下坐标都在 100×100 的符号盒里，外层按 size 缩放 */

  function drawCloud(ctx, color, tx, ty, sc) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.translate(tx, ty);
    ctx.scale(sc, sc);
    ctx.translate(-50, -50);
    circle(ctx, 32, 59, 16);
    circle(ctx, 49, 45, 20);
    circle(ctx, 69, 55, 16);
    roundRect(ctx, 18, 54, 66, 22, 11);
    ctx.restore();
  }

  function drawSun(ctx, color, cx, cy, sc) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    circle(ctx, 0, 0, 17);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      line(ctx, Math.cos(a) * 26, Math.sin(a) * 26, Math.cos(a) * 36, Math.sin(a) * 36, 7.2);
    }
    ctx.restore();
  }

  function drawMoon(ctx, color, cx, cy, sc) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.fillStyle = color;
    circle(ctx, -2, 0, 27);
    // 用透明挖出弯月，边缘由画布抗锯齿生成，缩放后依然平滑
    ctx.globalCompositeOperation = 'destination-out';
    circle(ctx, 13, -10, 25);
    ctx.restore();
  }

  function drawPartly(ctx, night, pal) {
    if (night) drawMoon(ctx, pal.moon, 59, 33, 0.64);
    else drawSun(ctx, pal.sun, 63, 33, 0.58);
    drawCloud(ctx, pal.cloud, 46, 57, 0.84);
  }

  function drawRain(ctx, pal, count) {
    drawCloud(ctx, pal.cloud, 50, 37, 0.86);
    ctx.save();
    ctx.strokeStyle = pal.rain;
    const xs = count === 2 ? [40, 60] : count === 3 ? [31, 50, 69] : [25, 42, 59, 76];
    for (const x of xs) line(ctx, x + 3, 67, x - 2, 86, 8);
    ctx.restore();
  }

  function drawFlake(ctx, color, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      line(ctx, -Math.cos(a) * r, -Math.sin(a) * r, Math.cos(a) * r, Math.sin(a) * r, 4.6);
    }
    ctx.restore();
  }

  function drawSnow(ctx, pal, count) {
    drawCloud(ctx, pal.cloud, 50, 38, 0.86);
    const xs = count === 2 ? [38, 62] : [30, 50, 70];
    for (const x of xs) drawFlake(ctx, pal.snow, x, 79, count === 2 ? 7.5 : 6.5);
  }

  function drawThunder(ctx, pal) {
    drawCloud(ctx, pal.cloud, 50, 37, 0.86);
    ctx.save();
    ctx.fillStyle = pal.bolt;
    ctx.beginPath();
    const pts = [[57, 55], [38, 80], [52, 80], [45, 98], [71, 69], [56, 69], [64, 55]];
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFog(ctx, pal) {
    drawCloud(ctx, pal.cloud, 50, 31, 0.68);
    ctx.save();
    ctx.strokeStyle = pal.fog;
    line(ctx, 20, 64, 80, 64, 9);
    line(ctx, 28, 79, 72, 79, 9);
    line(ctx, 36, 93, 64, 93, 9);
    ctx.restore();
  }

  function drawHaze(ctx, pal) {
    drawSun(ctx, pal.sun, 50, 33, 0.56);
    ctx.save();
    ctx.strokeStyle = pal.fog;
    line(ctx, 18, 72, 82, 72, 9);
    line(ctx, 27, 88, 73, 88, 9);
    ctx.restore();
  }

  function drawWind(ctx, pal) {
    ctx.save();
    ctx.strokeStyle = pal.fog;
    line(ctx, 18, 34, 60, 34, 9);
    line(ctx, 18, 54, 80, 54, 9);
    line(ctx, 18, 74, 54, 74, 9);
    // 两个卷曲的小尾巴，让「风」更容易辨认
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(64, 27, 7, Math.PI * 0.5, Math.PI * 1.95);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(58, 67, 7, Math.PI * 0.5, Math.PI * 1.95);
    ctx.stroke();
    ctx.restore();
  }

  // 各种符号在 100×100 符号盒内的留白不同，这里统一归一化：s=放大倍数，dx/dy=中心校正（盒百分比）
  const FIT = {
    sun: { s: 1.12, dx: 0, dy: 0 },
    moon: { s: 1.35, dx: 6, dy: 0 },
    'partly-day': { s: 1.26, dx: -1, dy: 5 },
    'partly-night': { s: 1.26, dx: -1, dy: 5 },
    'rain-light': { s: 1.16, dx: 0, dy: 1 },
    rain: { s: 1.16, dx: 0, dy: 1 },
    'rain-heavy': { s: 1.16, dx: 0, dy: 1 },
    'snow-light': { s: 1.18, dx: 0, dy: 1 },
    snow: { s: 1.18, dx: 0, dy: 1 },
    thunder: { s: 1.06, dx: 0, dy: -5 },
    fog: { s: 1.05, dx: 0, dy: -5 },
    haze: { s: 1.08, dx: 0, dy: -1 },
    wind: { s: 1.38, dx: 0, dy: 4 },
    cloud: { s: 1.33, dx: -1, dy: 0 },
  };

  function drawWeather(ctx, kind, pal, cx, cy, size) {
    const fit = FIT[kind] || { s: 1, dx: 0, dy: 0 };
    const k = size / 100;
    ctx.save();
    ctx.translate(cx + fit.dx * k, cy + fit.dy * k);
    ctx.scale(k * fit.s, k * fit.s);
    ctx.translate(-50, -50);
    if (kind === 'sun') drawSun(ctx, pal.sun, 50, 50, 1);
    else if (kind === 'moon') drawMoon(ctx, pal.moon, 48, 50, 1);
    else if (kind === 'partly-day') drawPartly(ctx, false, pal);
    else if (kind === 'partly-night') drawPartly(ctx, true, pal);
    else if (kind === 'rain-light') drawRain(ctx, pal, 2);
    else if (kind === 'rain') drawRain(ctx, pal, 3);
    else if (kind === 'rain-heavy') drawRain(ctx, pal, 4);
    else if (kind === 'snow-light') drawSnow(ctx, pal, 2);
    else if (kind === 'snow') drawSnow(ctx, pal, 3);
    else if (kind === 'thunder') drawThunder(ctx, pal);
    else if (kind === 'fog') drawFog(ctx, pal);
    else if (kind === 'haze') drawHaze(ctx, pal);
    else if (kind === 'wind') drawWind(ctx, pal);
    else drawCloud(ctx, pal.cloud, 50, 50, 1.04);
    ctx.restore();
  }

  function drawTemp(ctx, label, color, cx, cy, fontSize, maxWidth) {
    const family = '"Segoe UI Variable Display", "Segoe UI", "Noto Sans SC", "Microsoft YaHei UI", sans-serif';
    ctx.save();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fs = fontSize;
    ctx.font = `700 ${fs}px ${family}`;
    const w = ctx.measureText(label).width;
    if (maxWidth && w > maxWidth) {
      fs = Math.floor(fs * (maxWidth / w));
      ctx.font = `700 ${fs}px ${family}`;
    }
    ctx.fillText(label, cx, cy + 1);
    ctx.restore();
  }

  /**
   * @param {object} o 与主进程 traySnapshot() 一致：{code,isDay,temp,mode,iconTheme,taskbarDark}
   * @param {number} [size=128] 输出像素边长（128 为高分辨率源图，由系统缩放到托盘槽位）
   * @returns {string} PNG dataURL
   */
  function buildTrayIconDataURL(o, size) {
    const opts = o || {};
    const out = size || 128;
    const S = 128;
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    ctx.scale(out / S, out / S);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const iconTheme = opts.iconTheme || 'auto';
    const taskbarDark = !!opts.taskbarDark;
    const pal = resolvePalette(iconTheme, taskbarDark);
    const kind = trayKind(opts.code, opts.isDay !== false);
    const mode = opts.mode || 'both';
    const label = tempLabel(opts.temp);
    const textColor = iconTheme === 'dark'
      ? MONO_DARK
      : (taskbarDark ? MONO_WHITE : (iconTheme === 'white' ? MONO_WHITE : MONO_DARK));

    if (mode === 'icon') {
      drawWeather(ctx, kind, pal, 64, 64, 112);
    } else if (mode === 'temp') {
      const fs = label.length > 2 ? 70 : 92;
      drawTemp(ctx, label, textColor, 64, 65, fs, 118);
    } else {
      // 图标在上、大号温度在下：尽量填满 128 画布，缩小到托盘槽位后仍清楚可读
      drawWeather(ctx, kind, pal, 64, 34, 72);
      drawTemp(ctx, label, textColor, 64, 103, 58, 120);
    }
    return canvas.toDataURL('image/png');
  }

  window.buildTrayIconDataURL = buildTrayIconDataURL;
})();
