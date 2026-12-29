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

  function drawCloud(ctx, color, tx, ty, sc, grow) {
    const g = grow || 0;
    ctx.save();
    ctx.fillStyle = color;
    ctx.translate(tx, ty);
    ctx.scale(sc, sc);
    ctx.translate(-50, -50);
    circle(ctx, 32, 59, 16 + g);
    circle(ctx, 49, 45, 20 + g);
    circle(ctx, 69, 55, 16 + g);
    roundRect(ctx, 18 - g, 54 - g, 66 + 2 * g, 22 + 2 * g, 11 + g);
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
    if (night) drawMoon(ctx, pal.moon, 60, 32, 0.66);
    else drawSun(ctx, pal.sun, 64, 32, 0.60);
    // 在云朵外扩一圈用 destination-out 挖出透明间隙，让太阳/月亮与云不粘成一团
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    drawCloud(ctx, '#000000', 45, 58, 0.82, 4.6);
    ctx.restore();
    drawCloud(ctx, pal.cloud, 45, 58, 0.82);
  }

  function drawRain(ctx, pal, count) {
    drawCloud(ctx, pal.cloud, 50, 35, 0.86);
    ctx.save();
    ctx.strokeStyle = pal.rain;
    const xs = count === 2 ? [40, 60] : count === 3 ? [31, 50, 69] : [25, 42, 59, 76];
    for (const x of xs) line(ctx, x + 3, 66, x - 3, 89, 9.5);
    ctx.restore();
  }

  function drawFlake(ctx, color, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      line(ctx, -Math.cos(a) * r, -Math.sin(a) * r, Math.cos(a) * r, Math.sin(a) * r, 5.4);
    }
    ctx.restore();
  }

  function drawSnow(ctx, pal, count) {
    drawCloud(ctx, pal.cloud, 50, 35, 0.82);
    const xs = count === 2 ? [37, 63] : [30, 50, 70];
    for (const x of xs) drawFlake(ctx, pal.snow, x, 81, count === 2 ? 9.5 : 8.2);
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

  function drawKind(ctx, kind, pal) {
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
  }

  /* 仅图标模式：先把符号画到离屏画布，再按「墨迹包围盒」等比放大并居中，
   * 这样每种天气都能铺满整个托盘槽位，又不会被画布边缘裁掉（多云/月牙这类偏心构图尤其明显）。 */
  function drawWeatherFit(ctx, kind, pal, cx, cy, size) {
    const T = 200; // 离屏画布 200px = 100×100 符号盒放大 2 倍，扫描包围盒更精确
    const tmp = document.createElement('canvas');
    tmp.width = T;
    tmp.height = T;
    const t = tmp.getContext('2d');
    t.scale(2, 2);
    drawKind(t, kind, pal);
    const data = t.getImageData(0, 0, T, T).data;
    let x0 = T, y0 = T, x1 = -1, y1 = -1;
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        if (data[(y * T + x) * 4 + 3] > 24) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return;
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const k = size / Math.max(bw, bh);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tmp, x0, y0, bw, bh, cx - (bw * k) / 2, cy - (bh * k) / 2, bw * k, bh * k);
    ctx.restore();
  }

  /* 温度牌底色：按天气类型 + 昼夜区分的两段渐变（上浅下深，白字在下半区保持足够对比度） */
  const TILE_GRAD = {
    sun: ['#FF9517', '#CE5400'],
    'partly-day': ['#FF9317', '#C75000'],
    moon: ['#4C69CA', '#1A2868'],
    'partly-night': ['#4F6AC0', '#1F2C6E'],
    cloud: ['#829ABD', '#445A7C'],
    'rain-light': ['#4BA3EE', '#1B60C0'],
    rain: ['#3E9BF0', '#1758BA'],
    'rain-heavy': ['#3485D8', '#0F4496'],
    'snow-light': ['#5DAEE8', '#2A6CB4'],
    snow: ['#56A8E6', '#2565AE'],
    thunder: ['#9277F2', '#4529B4'],
    fog: ['#8A9DB4', '#4A5C74'],
    haze: ['#C2914A', '#7E5214'],
    wind: ['#6FA9CC', '#2E668C'],
  };
  const TILE_NIGHT = {
    cloud: ['#56678A', '#232D46'],
    'rain-light': ['#3F84D0', '#123069'],
    rain: ['#3478CA', '#0F2E66'],
    'rain-heavy': ['#2863AE', '#0B2554'],
    'snow-light': ['#5C9CD6', '#234A88'],
    snow: ['#5494CF', '#1F4583'],
    thunder: ['#755DD4', '#2D1C74'],
    fog: ['#697A92', '#2E394B'],
    haze: ['#856E50', '#3E301B'],
    wind: ['#5587A8', '#23445F'],
  };
  const TILE_MONO = {
    white: { grad: ['#FFFFFF', '#E6EBF3'], text: '#0E1524' },
    dark: { grad: ['#2B3445', '#0C1018'], text: '#FFFFFF' },
  };
  const TILE_WHITE_TEXT = '#FFFFFF';

  /**
   * 把温度数字按可用盒子的宽高「墨迹填充」居中绘制：数字尽量大，负号用短横条单独画（比字体自带负号更紧凑）。
   * 逐字排版：每个数字的墨迹高度统一拉到最高数字的高度、顶底对齐——字体里 1 比 5 高 2px、5 又略低于基线，
   * 整串一次 fillText 时在 20px 槽位里会看起来像「1 高 5 低」的歪斜，逐字对齐后整排数字是平的。
   * @returns {number} 实际使用的字号
   */
  function drawTempFit(ctx, label, color, cx, cy, maxW, maxH, shade) {
    const neg = label.charAt(0) === '-';
    const digits = (neg ? label.slice(1) : label).split('');
    const family = '"Segoe UI Variable Display", "Segoe UI", "Noto Sans SC", "Microsoft YaHei UI", sans-serif';
    const barW = 30, barT = 13, gap = 11; // 100px 字号下的负号尺寸
    const track = 11; // 100px 字号下相邻数字墨迹之间的间隙
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    if (shade) {
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 3.2;
      ctx.shadowOffsetY = 1.6;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `900 100px ${family}`;
    const glyphs = digits.map((ch) => {
      const m = ctx.measureText(ch);
      const l = m.actualBoundingBoxLeft;
      const r = m.actualBoundingBoxRight;
      const a = m.actualBoundingBoxAscent;
      const d = m.actualBoundingBoxDescent;
      return { ch, l, r, a, d, w: l + r, h: a + d };
    });
    const H100 = Math.max.apply(null, glyphs.map((g) => g.h).concat([1]));
    const W100 = glyphs.reduce((s, g) => s + g.w, 0)
      + track * (glyphs.length - 1)
      + (neg ? barW + gap : 0);
    const k = Math.min(maxW / W100, maxH / H100);
    const w = W100 * k;
    const h = H100 * k;
    const x0 = cx - w / 2;
    const top = cy - h / 2;
    if (neg) {
      const bh = barT * k;
      roundRect(ctx, x0, cy - bh / 2, barW * k, bh, bh / 2);
    }
    let x = x0 + (neg ? (barW + gap) * k : 0);
    for (const g of glyphs) {
      // 横向按统一比例 k 缩放；纵向把每个字的墨迹高度拉到 H100*k，使顶边、底边都齐平
      const sy = g.h > 0 ? (H100 * k) / g.h : k;
      ctx.save();
      ctx.translate(x, top);
      ctx.scale(k, sy);
      ctx.fillText(g.ch, g.l, g.a);
      ctx.restore();
      x += g.w * k + track * k;
    }
    ctx.restore();
    return 100 * k;
  }

  /** 画圆角温度牌底：纵向渐变 + 顶部一层很淡的高光；mono 牌加一圈细内描边，浅色任务栏上边界更清楚 */
  function drawTile(ctx, colors, x, y, sz, r, mono) {
    ctx.save();
    const g = ctx.createLinearGradient(0, y, 0, y + sz);
    g.addColorStop(0, colors[0]);
    g.addColorStop(1, colors[1]);
    ctx.fillStyle = g;
    roundRect(ctx, x, y, sz, sz, r);
    ctx.clip();
    const hi = ctx.createLinearGradient(0, y, 0, y + sz * 0.55);
    hi.addColorStop(0, 'rgba(255,255,255,0.20)');
    hi.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hi;
    ctx.fillRect(x, y, sz, sz * 0.55);
    ctx.restore();
    if (mono) {
      const light = colors[0] === '#FFFFFF';
      ctx.save();
      ctx.strokeStyle = light ? 'rgba(15,22,36,0.16)' : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + r, y + 1.25);
      ctx.arcTo(x + sz - 1.25, y + 1.25, x + sz - 1.25, y + sz - 1.25, r);
      ctx.arcTo(x + sz - 1.25, y + sz - 1.25, x + 1.25, y + sz - 1.25, r);
      ctx.arcTo(x + 1.25, y + sz - 1.25, x + 1.25, y + 1.25, r);
      ctx.arcTo(x + 1.25, y + 1.25, x + sz - 1.25, y + 1.25, r);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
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
    // 「仅温度」彩色模式：数字用天气主色（深/浅任务栏各一套）
    const vividTemp = {
      sun: pal.sun, moon: pal.moon, cloud: pal.cloud,
      'partly-day': pal.sun, 'partly-night': pal.moon,
      'rain-light': pal.rain, rain: pal.rain, 'rain-heavy': pal.rain,
      'snow-light': pal.snow, snow: pal.snow, thunder: pal.bolt,
      fog: pal.fog, haze: pal.fog, wind: pal.fog,
    };

    if (mode === 'icon') {
      // 仅图标：符号按墨迹包围盒铺满整块画布，小尺寸下轮廓仍然清楚
      drawWeatherFit(ctx, kind, pal, 64, 64, 124);
    } else if (mode === 'temp') {
      // 仅温度：纯数字铺满画布（无底色块）
      let color = textColor;
      if (iconTheme === 'color') color = vividTemp[kind] || textColor;
      drawTempFit(ctx, label, color, 64, 64, 116, 102);
    } else {
      // 图标+温度：圆角温度牌 + 铺满的大号数字。20px 槽位里放不下「符号 + 数字」两样细节，
      // 所以只保留最容易读的温度数字，天气类型交给底色区分（彩色/跟随系统时）。
      let grad, color, mono = false;
      if (iconTheme === 'white' || iconTheme === 'dark') {
        const m = TILE_MONO[iconTheme];
        grad = m.grad;
        color = m.text;
        mono = true;
      } else {
        const night = opts.isDay === false || String(opts.code || '').toUpperCase().endsWith('_NIGHT');
        const table = night && TILE_NIGHT[kind] ? TILE_NIGHT : TILE_GRAD;
        grad = table[kind] || TILE_GRAD.cloud;
        color = TILE_WHITE_TEXT;
      }
      drawTile(ctx, grad, 2, 2, 124, 30, mono);
      drawTempFit(ctx, label, color, 64, 64, 96, 76, !mono);
    }
    return canvas.toDataURL('image/png');
  }

  window.buildTrayIconDataURL = buildTrayIconDataURL;
})();
