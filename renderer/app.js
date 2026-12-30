'use strict';
/* 今天能不能不下雨 - 渲染进程 */

const $ = (id) => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';

const state = {
  config: null,
  weather: null,
  error: null,
  loading: false,
  version: '',
};

/* ---------------------------- 基础工具 ---------------------------- */

const round = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));

function unitSymbol() {
  return state.config && state.config.units === 'f' ? '℉' : '℃';
}

function fmtTemp(c, withUnit = false) {
  const v = round(c);
  if (v === null) return '—';
  const n = state.config && state.config.units === 'f' ? Math.round((v * 9) / 5 + 32) : v;
  return `${n}${withUnit ? unitSymbol() : '°'}`;
}

function fmtTempNum(c) {
  const v = round(c);
  if (v === null) return '--';
  return String(state.config && state.config.units === 'f' ? Math.round((v * 9) / 5 + 32) : v);
}

function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 「更新」时间的完整写法：今天只显示 HH:mm；昨天/更早的数据带上日期，
// 和悬停卡片一致，避免把旧缓存的时间误看成今天的
function fmtStamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const hm = fmtTime(iso);
  const now = new Date();
  const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day0(now) - day0(d)) / 86400000);
  if (diff === 0) return hm;
  if (diff === 1) return `昨天 ${hm}`;
  const md = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return d.getFullYear() === now.getFullYear() ? `${md} ${hm}` : `${d.getFullYear()}-${md} ${hm}`;
}

// 主题名 = 天气类型 + 昼夜：如 clear-day / rain-night / cloudy-day
function condTheme(code, isDay) {
  const c = String(code || 'CLOUDY').toUpperCase();
  let kind;
  if (c.includes('THUNDER') || c.includes('STORM')) kind = 'thunder';
  else if (c.includes('SNOW')) kind = 'snow';
  else if (c.includes('RAIN')) kind = 'rain';
  else if (c.includes('HAZE') || c.includes('FOG') || c.includes('DUST') || c.includes('SAND')) kind = 'fog';
  else if (c.includes('PARTLY')) kind = 'partly';
  else if (c.includes('CLEAR')) kind = 'clear';
  else kind = 'cloudy';
  const night = c.endsWith('_NIGHT') || isDay === false;
  return `${kind}-${night ? 'night' : 'day'}`;
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------------------------- 渲染：头部 ---------------------------- */

function renderHeader() {
  const w = state.weather;
  const cfg = state.config || {};
  const loc = (w && w.location) || cfg.location || {};
  $('locName').textContent = loc.name || '未知位置';
  const parts = [];
  if (loc.admin && loc.admin !== loc.name) parts.push(loc.admin);
  if (w) parts.push(`${fmtStamp(w.updatedAt)} 更新`);
  $('locSub').textContent = parts.join(' · ') || '—';

  updateSiteLink();
}

// 状态栏「中国天气网」链接：跟随当前城市（主进程按城市名解析好返回）
function updateSiteLink() {
  cw.siteUrl()
    .then((url) => {
      if (url) $('siteLink').href = url;
    })
    .catch(() => {});
}

/* ---------------------------- 渲染：当前天气 ---------------------------- */

function renderHero() {
  const w = state.weather;
  const cur = w && w.current;
  const shell = $('shell');

  if (!cur) {
    $('condText').textContent = state.error ? '获取失败' : '加载中…';
    $('feelsText').textContent = state.error ? state.error.message : '正在获取天气数据';
    $('tempVal').textContent = '--';
    $('rangeText').textContent = '最高 —° · 最低 —°';
    $('heroIcon').innerHTML = WeatherIcons.build('CLOUDY', { size: 88 });
    $('chips').innerHTML = '';
    $('rainRibbon').classList.add('dry');
    $('rainText').textContent = state.error ? '降水数据不可用' : '正在获取降水信息…';
    return;
  }

  shell.dataset.cond = condTheme(cur.code, cur.isDay);
  $('condText').textContent = cur.text || '—';
  $('feelsText').textContent = `体感 ${fmtTemp(cur.feelsLike)}`;
  $('tempVal').textContent = fmtTempNum(cur.temp);
  $('heroIcon').innerHTML = WeatherIcons.build(cur.code, { size: 88 });

  const d0 = w.daily && w.daily[0];
  $('rangeText').textContent = d0
    ? `最高 ${fmtTemp(d0.max)} · 最低 ${fmtTemp(d0.min)}${cur.comfort ? ' · ' + cur.comfort : ''}`
    : '—';

  // 两行固定排版：第一行风向 + AQI，第二行日出 + 日落（以前自动折行，长城市名/长风力会把顺序打乱）
  const rowTop = [];
  const rowSun = [];
  if (cur.windSpeed !== null && cur.windSpeed !== undefined) {
    rowTop.push(`<span class="chip">${cur.windText || '风'} <b>${cur.windSpeed}</b> km/h</span>`);
  }
  if (cur.aqi !== null && cur.aqi !== undefined) {
    rowTop.push(`<span class="chip"><i class="qe lv${cur.aqiLevel || 1}"></i>AQI <b>${cur.aqi}</b> ${cur.aqiText || ''}</span>`);
  }
  if (w.astro && w.astro.sunrise) {
    rowSun.push(`<span class="chip">日出 <b>${fmtTime(w.astro.sunrise)}</b></span>`);
    rowSun.push(`<span class="chip">日落 <b>${fmtTime(w.astro.sunset)}</b></span>`);
  }
  $('chips').innerHTML =
    (rowTop.length ? `<div class="chip-row">${rowTop.join('')}</div>` : '') +
    (rowSun.length ? `<div class="chip-row">${rowSun.join('')}</div>` : '');
}

/* ---------------------------- 渲染：指标 ---------------------------- */

function renderStats() {
  const cur = state.weather && state.weather.current;
  const set = (id, val, sub, subId) => {
    $(id).innerHTML = val;
    if (subId) $(subId).textContent = sub === null || sub === undefined ? '—' : sub;
  };

  if (!cur) {
    ['stHum', 'stWind', 'stPres', 'stVis', 'stUv', 'stCloud'].forEach((id) => {
      $(id).textContent = '—';
    });
    ['stHumSub', 'stWindSub', 'stUvSub'].forEach((id) => ($(id).textContent = '—'));
    return;
  }

  set('stHum', cur.humidity !== null ? `${cur.humidity}<small>%</small>` : '—', cur.humidity >= 70 ? '偏潮湿' : cur.humidity <= 30 ? '偏干燥' : '舒适', 'stHumSub');
  set('stWind', cur.windSpeed !== null ? `${Math.round(cur.windSpeed)}<small>km/h</small>` : '—', cur.windText || '—', 'stWindSub');
  set('stPres', cur.pressure !== null ? `${cur.pressure}` : '—', null, null);
  set('stVis', cur.visibility !== null ? `${cur.visibility}` : '—', null, null);
  set('stUv', cur.uv !== null && cur.uv !== undefined ? `${cur.uv}` : '—', cur.uvText || '—', 'stUvSub');
  set('stCloud', cur.cloud !== null ? `${cur.cloud}` : '—', null, null);
}

/* ---------------------------- 渲染：24 小时曲线 ---------------------------- */

let chartHoverIndex = -1;

function renderChart() {
  const svg = $('chart');
  const wrap = $('chartWrap');
  const pan = $('chartPan');
  const h = wrap.clientHeight;
  const list = (state.weather && state.weather.hourly ? state.weather.hourly : []).slice(0, 24);

  // 24 小时直接铺满容器宽度，不横向滚动，一屏看全
  const w = Math.max(pan.clientWidth, 1);
  svg.style.width = `${w}px`;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = '';
  $('chartUnit').textContent = state.config && state.config.units === 'f' ? '℉' : '℃';

  if (!list.length) {
    const t = document.createElementNS(svgNS, 'text');
    t.setAttribute('x', w / 2);
    t.setAttribute('y', h / 2);
    t.setAttribute('fill', 'rgba(255,255,255,.5)');
    t.setAttribute('font-size', '12');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = '暂无逐小时数据';
    svg.appendChild(t);
    return;
  }

  const padX = 16;
  const padTop = 34;
  const padBottom = 30;
  const plotH = Math.max(40, h - padTop - padBottom);
  const n = list.length;
  const temps = list.map((x) => (x.temp === null ? 0 : x.temp));
  let tMin = Math.min(...temps);
  let tMax = Math.max(...temps);
  if (tMax - tMin < 4) {
    const mid = (tMax + tMin) / 2;
    tMin = mid - 2;
    tMax = mid + 2;
  }
  const xOf = (i) => padX + (i * (w - padX * 2)) / Math.max(1, n - 1);
  const yOf = (t) => padTop + ((tMax - t) / (tMax - tMin)) * (plotH - 8);

  const pts = list.map((item, i) => ({ x: xOf(i), y: yOf(item.temp === null ? 0 : item.temp), item }));

  const defs = document.createElementNS(svgNS, 'defs');
  defs.innerHTML = `
    <linearGradient id="lineG" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffffff"/><stop offset="55%" stop-color="#ffe6a6"/><stop offset="100%" stop-color="#ffc07a"/>
    </linearGradient>
    <linearGradient id="areaG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgba(255,255,255,.22)"/><stop offset="100%" stop-color="rgba(255,255,255,0)"/>
    </linearGradient>`;
  svg.appendChild(defs);

  // 网格线
  for (let i = 0; i < 3; i++) {
    const y = padTop + (plotH / 2.4) * i + 4;
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', padX - 6);
    line.setAttribute('x2', w - padX + 6);
    line.setAttribute('y1', y);
    line.setAttribute('y2', y);
    line.setAttribute('stroke', 'rgba(255,255,255,.12)');
    line.setAttribute('stroke-dasharray', '3 5');
    svg.appendChild(line);
  }

  const path = smoothPath(pts);
  const area = `${path} L ${pts[pts.length - 1].x} ${padTop + plotH} L ${pts[0].x} ${padTop + plotH} Z`;

  const areaEl = document.createElementNS(svgNS, 'path');
  areaEl.setAttribute('d', area);
  areaEl.setAttribute('fill', 'url(#areaG)');
  svg.appendChild(areaEl);

  const lineEl = document.createElementNS(svgNS, 'path');
  lineEl.setAttribute('d', path);
  lineEl.setAttribute('fill', 'none');
  lineEl.setAttribute('stroke', 'url(#lineG)');
  lineEl.setAttribute('stroke-width', '2.4');
  lineEl.setAttribute('stroke-linecap', 'round');
  lineEl.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(lineEl);

  // 降水柱已由下方「降水 · 未来 24 小时」卡片承载，此处只保留温度曲线

  // 温度标注与时间
  list.forEach((item, i) => {
    if (i % 3 !== 0) return;
    const t = document.createElementNS(svgNS, 'text');
    t.setAttribute('x', xOf(i));
    t.setAttribute('y', yOf(item.temp) - 11);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('font-size', '10.5');
    t.setAttribute('fill', 'rgba(255,255,255,.92)');
    t.textContent = `${fmtTempNum(item.temp)}°`;
    svg.appendChild(t);

    const label = document.createElementNS(svgNS, 'text');
    label.setAttribute('x', xOf(i));
    label.setAttribute('y', h - 9);
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('font-size', '10');
    label.setAttribute('fill', i === 0 ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.6)');
    label.textContent = i === 0 ? '现在' : `${String(new Date(item.time).getHours()).padStart(2, '0')}时`;
    svg.appendChild(label);
  });

  // 当前点
  const dot = document.createElementNS(svgNS, 'circle');
  dot.setAttribute('cx', pts[0].x);
  dot.setAttribute('cy', pts[0].y);
  dot.setAttribute('r', '3.6');
  dot.setAttribute('fill', '#fff');
  dot.setAttribute('stroke', 'rgba(255,209,102,.95)');
  dot.setAttribute('stroke-width', '2');
  svg.appendChild(dot);

  // hover 指示点
  const hoverDot = document.createElementNS(svgNS, 'circle');
  hoverDot.setAttribute('r', '4');
  hoverDot.setAttribute('fill', '#fff');
  hoverDot.setAttribute('opacity', '0');
  svg.appendChild(hoverDot);

  const overlay = document.createElementNS(svgNS, 'rect');
  overlay.setAttribute('x', 0);
  overlay.setAttribute('y', 0);
  overlay.setAttribute('width', w);
  overlay.setAttribute('height', h);
  overlay.setAttribute('fill', 'transparent');
  svg.appendChild(overlay);

  const tip = $('chartTip');
  overlay.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let idx = 0;
    let best = Infinity;
    pts.forEach((p, i) => {
      const d = Math.abs(p.x - mx);
      if (d < best) {
        best = d;
        idx = i;
      }
    });
    if (idx === chartHoverIndex && tip.classList.contains('show')) return;
    chartHoverIndex = idx;
    const p = pts[idx];
    hoverDot.setAttribute('cx', p.x);
    hoverDot.setAttribute('cy', p.y);
    hoverDot.setAttribute('opacity', '1');
    const it = p.item;
    tip.innerHTML = `<div class="t-time">${String(new Date(it.time).getHours()).padStart(2, '0')}:00 · ${it.text || ''}</div>
      <div class="t-main">${fmtTemp(it.temp)}　${Number(it.precip) > 0 ? '降水 ' + it.precip + 'mm' : (it.pop != null ? '降水概率 ' + it.pop + '%' : '无降水')}</div>`;
    // 气泡向上绘制（translate -50%, -100%）：用实际宽高做边界约束，
    // 否则贴近顶部/左右边缘时会被 .chart-wrap 的 overflow:hidden 裁掉
    const tw = tip.offsetWidth || 128;
    const th = tip.offsetHeight || 50;
    tip.style.left = `${Math.min(Math.max(p.x, tw / 2 + 4), wrap.clientWidth - tw / 2 - 4)}px`;
    tip.style.top = `${Math.max(p.y - 12, th + 2)}px`;
    tip.classList.add('show');
  });

  overlay.addEventListener('mouseleave', () => {
    chartHoverIndex = -1;
    hoverDot.setAttribute('opacity', '0');
    tip.classList.remove('show');
  });
}

function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const t = 0.16;
    const c1x = p1.x + (p2.x - p0.x) * t;
    const c1y = p1.y + (p2.y - p0.y) * t;
    const c2x = p2.x - (p3.x - p1.x) * t;
    const c2y = p2.y - (p3.y - p1.y) * t;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/* ---------------------------- 渲染：7 天 ---------------------------- */

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function renderDays() {
  const box = $('days');
  const list = state.weather && state.weather.daily ? state.weather.daily.slice(0, 7) : [];
  // 彩云免费版只给 3 天，标题跟着实际天数走，别写着 7 天却只有 3 行
  const title = $('daysTitle');
  if (title) title.textContent = `${list.length || 7} 天预报`;
  if (!list.length) {
    box.innerHTML = '<div style="color:rgba(255,255,255,.55);font-size:12px;padding:10px 6px">暂无预报数据</div>';
    return;
  }
  const minAll = Math.min(...list.map((d) => d.min));
  const maxAll = Math.max(...list.map((d) => d.max));
  const span = Math.max(1, maxAll - minAll);
  const fallbackSrc = (state.weather && state.weather.providerName) || '';
  const daySrc = (d) => (d.source === 'caiyun' ? '彩云天气' : d.source === 'openmeteo' ? 'Open-Meteo' : fallbackSrc);

  box.innerHTML = list
    .map((d, i) => {
      // 按日期字符串拆年月日，避免 new Date('YYYY-MM-DD') 按 UTC 解析导致跨时区错一天
      const m = String(d.date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      const date = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(d.date);
      const name = i === 0 ? '今天' : i === 1 ? '明天' : WEEK[date.getDay()];
      const md = `${date.getMonth() + 1}月${date.getDate()}日`;
      const left = ((d.min - minAll) / span) * 100;
      const width = Math.max(8, ((d.max - d.min) / span) * 100);
      return `<div class="day-row ${i === 0 ? 'today' : ''}" title="数据来源：${daySrc(d)}">
        <div class="day-name"><span class="dn-main">${name}</span><span class="dn-date">${md}</span></div>
        <div class="day-ic">${WeatherIcons.build(d.code, { size: 26 })}</div>
        <div class="day-lo">${fmtTemp(d.min)}</div>
        <div class="day-bar"><div class="day-fill" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%"></div></div>
        <div class="day-hi">${fmtTemp(d.max)}</div>
      </div>`;
    })
    .join('');
}

/* ---------------------------- 渲染：降水 ---------------------------- */

const rainColor = (v) => (v >= 16 ? '#c4a2ff' : v >= 8 ? '#9a8dff' : v >= 2.5 ? '#7aa8ff' : '#9fd6ff');

function hourLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  return `${String(d.getHours()).padStart(2, '0')}时`;
}

function renderPrecip() {
  const w = state.weather;
  const bars = $('precipBars');
  const axis = $('precipAxis');
  const list = w && w.hourly ? w.hourly.slice(0, 24) : [];

  const inner = $('precipInner');

  if (!list.length) {
    inner.style.width = '100%';
    bars.innerHTML = '<div class="pf-empty" style="color:rgba(255,255,255,.55);font-size:11.5px;margin:auto">暂无降水数据</div>';
    axis.innerHTML = '';
    $('precipTotal').textContent = '—';
    $('precipDesc').textContent = '—';
    $('precipPeak').textContent = '—';
    return;
  }

  const values = list.map((h) => Math.max(0, Number(h.precip) || 0));
  const maxVal = Math.max(...values);
  const ref = Math.max(maxVal, 2);
  const total = values.reduce((a, b) => a + b, 0);
  const isDry = total <= 0.05;

  // 24 小时降水柱也直接铺满容器宽度，不横向滚动
  inner.style.width = '100%';

  bars.classList.toggle('dry', isDry);
  bars.innerHTML =
    list
      .map((h, i) => {
        const v = values[i];
        const pct = v <= 0 ? 0 : Math.max(8, (v / ref) * 100);
        const style = v <= 0 ? '' : `height:${pct.toFixed(1)}%;background:linear-gradient(180deg, ${rainColor(v)}, ${rainColor(v)}bb)`;
        return `<div class="pbar ${v > 0 ? 'wet' : ''}" title="${hourLabel(h.time)} · ${v > 0 ? v.toFixed(1) + ' mm/h' : '无降水'}"><i style="${style}"></i></div>`;
      })
      .join('') +
    (isDry
      ? `<div class="pf-hint">
           <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 8.5h13.5a3.2 3.2 0 1 0-3.2-3.2"/><path d="M3 13.5h16"/><path d="M3 18.5h10"/></svg>
           未来 24 小时无降水
         </div>`
      : '');

  axis.innerHTML = list
    .map((h, i) => `<span class="${i === 0 ? 'now' : ''}">${i % 3 === 0 ? (i === 0 ? '现在' : hourLabel(h.time)) : ''}</span>`)
    .join('');

  $('precipTotal').textContent = isDry ? '无降水' : `累计 ${total.toFixed(1)} mm`;

  let peakIdx = 0;
  values.forEach((v, i) => {
    if (v > values[peakIdx]) peakIdx = i;
  });
  $('precipPeak').textContent = maxVal > 0.05 ? `峰值 ${maxVal.toFixed(1)} mm/h · ${hourLabel(list[peakIdx].time)}` : '';

  // 底部一句说明：优先用彩云的小时级描述/关键提示，避免与顶部「未来两小时」重复
  let desc = '';
  if (isDry) desc = w.keypoint && w.keypoint !== '暂无降水' ? w.keypoint : '全天无降水，出门不必带伞';
  else if (w.hourlyDescription) desc = w.hourlyDescription.replace(/^未来24小时/, '未来 24 小时');
  else if (w.keypoint) desc = w.keypoint;
  else desc = `未来 24 小时有降水，最大 ${maxVal.toFixed(1)} mm/h`;
  $('precipDesc').textContent = desc;
  $('precipDesc').title = desc;
}

function renderRainRibbon() {
  const w = state.weather;
  const box = $('rainRibbon');
  const text = $('rainText');
  if (!w || !w.current) {
    box.classList.remove('dry');
    text.textContent = '正在获取降水信息…';
    return;
  }

  let msg = '';
  let wet = false;

  if (w.minutely && w.minutely.description) {
    msg = w.minutely.description;
    wet = w.minutely.series && w.minutely.series.some((v) => Number(v) > 0.03);
  } else {
    const next2 = (w.hourly || []).slice(0, 2).map((h) => Number(h.precip) || 0);
    const m = Math.max(...next2, 0);
    if (m > 0.05) {
      msg = `未来两小时有降水，强度约 ${m.toFixed(1)} mm/h`;
      wet = true;
    } else {
      msg = w.keypoint || '未来两小时无明显降水';
    }
  }

  box.classList.toggle('dry', !wet);
  text.textContent = msg;
  text.title = msg;
}

/* ---------------------------- 渲染：状态栏 ---------------------------- */

function renderStatus() {
  const err = $('errText');
  if (state.error) {
    err.textContent = `⚠ ${state.error.message}`;
    err.title = state.error.message;
  } else {
    err.textContent = '';
    err.title = '';
  }
}

function renderAll() {
  renderHeader();
  renderHero();
  renderStats();
  renderChart();
  renderPrecip();
  renderDays();
  renderRainRibbon();
  renderStatus();
}

/* ---------------------------- 设置面板 ---------------------------- */

function openDrawer(section) {
  $('drawer').classList.add('open');
  $('scrim').classList.add('open');
  if (section) {
    const el = $(section);
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}

function closeDrawer() {
  $('drawer').classList.remove('open');
  $('scrim').classList.remove('open');
}

function setSeg(id, value) {
  $(id)
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('active', b.dataset.v === value));
}

function setSwitch(id, on) {
  $(id).classList.toggle('on', !!on);
}

function syncSettings() {
  const cfg = state.config;
  if (!cfg) return;
  setSeg('segUnits', cfg.units || 'c');
  setSeg('segTray', cfg.tray.mode || 'both');
  setSeg('segTheme', cfg.tray.iconTheme || 'auto');
  setSwitch('swHover', cfg.tray.hoverPanel !== false);
  setSwitch('swLogin', !!cfg.launchAtLogin);
  setSeg('segRefresh', String(cfg.refreshMinutes || 15));
  $('verText').textContent = `v${state.version || '1.0.0'}`;
  renderCities();
  renderSources();
}

/* ---------------------------- 城市列表 ---------------------------- */

function renderCities() {
  const cfg = state.config;
  const box = $('cityList');
  if (!cfg || !box) return;
  const list = cfg.cities || [];
  const loc = cfg.location || {};
  const cur = list.find(
    (c) => Math.abs(Number(c.lat) - Number(loc.lat)) < 1e-6 && Math.abs(Number(c.lon) - Number(loc.lon)) < 1e-6,
  );
  const curId = cur ? cur.id : '';

  box.innerHTML = list
    .map((c) => {
      const isCur = c.id === curId;
      const isDef = c.id === cfg.defaultCityId;
      return `<div class="city-row ${isCur ? 'active' : ''}" data-id="${c.id}">
        <button class="city-star ${isDef ? 'on' : ''}" data-def="${c.id}" title="${isDef ? '默认城市（悬停卡片显示）' : '设为默认城市'}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="${isDef ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>
        </button>
        <div class="city-meta">
          <div class="city-title">${escapeHtml(c.name)}${isDef ? '<span class="city-badge">默认</span>' : ''}</div>
          <div class="city-sub">${escapeHtml(c.admin || '')}</div>
        </div>
        ${list.length > 1 ? `<button class="icon-btn city-del" data-del="${c.id}" title="删除城市">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
        </button>` : ''}
      </div>`;
    })
    .join('');

  box.querySelectorAll('.city-row').forEach((el) => {
    el.addEventListener('click', async (e) => {
      if (e.target.closest('[data-del]') || e.target.closest('[data-def]')) return;
      if (el.classList.contains('active')) return;
      const id = el.dataset.id;
      const res = await cw.selectCity(id);
      if (res && res.error) return toast(res.error);
      state.config = res.config;
      syncSettings();
      closeCityPop();
      const c = list.find((x) => x.id === id);
      toast(`已切换到 ${c ? c.name : ''}，正在刷新`);
    });
  });

  box.querySelectorAll('[data-def]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.def;
      if (id === state.config.defaultCityId) return;
      const res = await cw.setDefaultCity(id);
      if (res && res.error) return toast(res.error);
      state.config = res.config;
      syncSettings();
      const c = list.find((x) => x.id === id);
      toast(`已将 ${c ? c.name : ''} 设为默认城市`);
    });
  });

  box.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const res = await cw.removeCity(btn.dataset.del);
      if (res && res.error) return toast(res.error);
      state.config = res.config;
      syncSettings();
      toast('已删除城市');
    });
  });
}

function renderSources() {
  const cfg = state.config;
  if (!cfg) return;
  const list = cfg.sources || [];
  $('srcList').innerHTML = list
    .map((s) => {
      const typeName = s.type === 'openmeteo' ? 'Open-Meteo · 免密钥' : s.type === 'custom' ? '彩云兼容源' : '彩云天气';
      const detail = s.type === 'openmeteo' ? typeName : `${typeName} · ${s.token ? 'Token 已配置' : '未配置 Token'}`;
      return `<div class="src-item ${s.id === cfg.activeSourceId ? 'active' : ''}" data-id="${s.id}">
        <span class="src-radio"></span>
        <div class="src-meta">
          <div class="src-title">${escapeHtml(s.name)}</div>
          <div class="src-sub">${escapeHtml(detail)}</div>
        </div>
        ${list.length > 1 ? `<button class="icon-btn src-del" data-del="${s.id}" title="删除">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
        </button>` : ''}
      </div>`;
    })
    .join('');

  $('srcList').querySelectorAll('.src-item').forEach((el) => {
    el.addEventListener('click', async (e) => {
      if (e.target.closest('[data-del]')) return;
      const id = el.dataset.id;
      if (id === state.config.activeSourceId) return;
      state.config = await cw.activateSource(id);
      syncSettings();
      toast('已切换数据源');
    });
  });

  $('srcList').querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const res = await cw.removeSource(btn.dataset.del);
      if (res && res.error) return toast(res.error);
      state.config = res.config;
      syncSettings();
      toast('已删除数据源');
    });
  });
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 服务地址留空 = 官方彩云接口；填了 = 自建/代理（彩云兼容）
function currentSrcType() {
  return $('baseField').hidden ? 'caiyun' : 'custom';
}

async function saveSource() {
  const baseUrl = $('baseField').hidden ? '' : $('srcBase').value.trim();
  const type = baseUrl ? 'custom' : 'caiyun';
  const name = $('srcName').value.trim() || (type === 'custom' ? '自建彩云源' : '彩云天气');
  const token = $('srcToken').value.trim();

  if (!token) return toast('请填写 API Token');

  try {
    state.config = await cw.addSource({ type, name, token, baseUrl });
  } catch (e) {
    return toast('保存失败：' + (e.message || '未知错误'));
  }
  if (!(state.config.sources || []).some((s) => s.id === state.config.activeSourceId)) {
    return toast('保存失败，请稍后重试');
  }
  syncSettings();
  $('srcName').value = '';
  $('srcToken').value = '';
  $('testResult').textContent = '';
  $('testResult').className = 'test-result';
  toast('数据源已保存并启用');
}

/* ---------------------------- 搜索弹层 ---------------------------- */

function openSearch() {
  closeCityPop();
  $('searchPop').classList.add('open');
  const inp = $('cityInput');
  inp.focus();
  inp.select();
}

function closeSearch() {
  $('searchPop').classList.remove('open');
}

function toggleSearch() {
  if ($('searchPop').classList.contains('open')) closeSearch();
  else openSearch();
}

/* ---------------------------- 左上角城市弹层 ---------------------------- */

function openCityPop() {
  closeSearch();
  renderCities();
  $('cityPop').classList.add('open');
  $('btnCitySwitch').classList.add('open');
}

function closeCityPop() {
  $('cityPop').classList.remove('open');
  $('btnCitySwitch').classList.remove('open');
}

function toggleCityPop() {
  if ($('cityPop').classList.contains('open')) closeCityPop();
  else openCityPop();
}

/* ---------------------------- 城市搜索 ---------------------------- */

let cityTimer = null;

async function doSearch(q) {
  const box = $('cityResults');
  if (!q.trim()) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = '<div style="font-size:11px;color:rgba(255,255,255,.6);padding:6px 10px">搜索中…</div>';
  try {
    const list = await cw.searchCity(q);
    if (!list.length) {
      box.innerHTML = '<div style="font-size:11px;color:rgba(255,255,255,.6);padding:6px 10px">没有找到匹配的城市</div>';
      return;
    }
    box.innerHTML = list
      .map((c, i) => {
        const known = (state.config.cities || []).some(
          (x) => Math.abs(Number(x.lat) - Number(c.lat)) < 1e-6 && Math.abs(Number(x.lon) - Number(c.lon)) < 1e-6,
        );
        return `<div class="city-item" data-i="${i}">
          <span>${escapeHtml(c.name)}</span>
          <span class="c-admin">${escapeHtml(c.admin || '')}${known ? ' · 已添加' : ''}</span>
        </div>`;
      })
      .join('');
    box.querySelectorAll('.city-item').forEach((el) => {
      el.addEventListener('click', async () => {
        const c = list[Number(el.dataset.i)];
        const known = (state.config.cities || []).some(
          (x) => Math.abs(Number(x.lat) - Number(c.lat)) < 1e-6 && Math.abs(Number(x.lon) - Number(c.lon)) < 1e-6,
        );
        state.config = await cw.patch({ location: { name: c.name, lat: c.lat, lon: c.lon, admin: c.admin || '' } });
        box.innerHTML = '';
        $('cityInput').value = '';
        closeSearch();
        syncSettings();
        toast(known ? `已切换到 ${c.name}` : `已添加并切换到 ${c.name}`);
      });
    });
  } catch (e) {
    box.innerHTML = '<div style="font-size:11px;color:#ff9d9d;padding:6px 10px">搜索失败，请检查网络</div>';
  }
}

/* ---------------------------- 事件绑定 ---------------------------- */

function bindEvents() {
  $('btnMin').addEventListener('click', () => cw.minimizeWindow());
  $('btnClose').addEventListener('click', () => cw.hideWindow());
  $('btnRefresh').addEventListener('click', () => cw.refresh());
  $('btnSettings').addEventListener('click', () => openDrawer());
  $('btnSearch').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSearch();
  });
  $('btnCitySwitch').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleCityPop();
  });

  // 点面板空白处收起搜索弹层 / 城市弹层
  document.addEventListener('click', (e) => {
    if ($('searchPop').classList.contains('open')) {
      if (!e.target.closest('#searchPop') && !e.target.closest('#btnSearch') && !e.target.closest('#btnAddCity')) closeSearch();
    }
    if ($('cityPop').classList.contains('open')) {
      if (!e.target.closest('#cityPop') && !e.target.closest('#btnCitySwitch')) closeCityPop();
    }
  });
  $('btnDrawerClose').addEventListener('click', closeDrawer);
  $('scrim').addEventListener('click', closeDrawer);

  $('btnAddCity').addEventListener('click', (e) => {
    // 必须阻止冒泡：否则同一次点击会冒到 document，看到 searchPop 刚打开、
    // 而 target 不在 searchPop 里，立刻又把它关掉（表现为点了没反应）
    e.stopPropagation();
    closeCityPop();
    openSearch();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSearch(); closeCityPop(); closeDrawer(); }
    if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      cw.refresh();
    }
  });

  // 分段控件
  const segHandler = (id, apply) => {
    $(id).querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.config = await cw.patch(apply(btn.dataset.v));
        syncSettings();
      });
    });
  };
  segHandler('segUnits', (v) => ({ units: v }));
  segHandler('segTray', (v) => ({ tray: { mode: v } }));
  segHandler('segTheme', (v) => ({ tray: { iconTheme: v } }));

  $('swHover').addEventListener('click', async () => {
    const next = !$('swHover').classList.contains('on');
    state.config = await cw.patch({ tray: { hoverPanel: next } });
    syncSettings();
  });

  $('swLogin').addEventListener('click', async () => {
    const next = !$('swLogin').classList.contains('on');
    state.config = await cw.patch({ launchAtLogin: next });
    syncSettings();
  });

  segHandler('segRefresh', (v) => ({ refreshMinutes: Number(v) }));
  $('segRefresh').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) toast(`刷新间隔已设为 ${btn.dataset.v} 分钟`);
  });

  $('btnToggleBase').addEventListener('click', () => {
    const field = $('baseField');
    field.hidden = !field.hidden;
    if (!field.hidden && !$('srcBase').value) {
      $('srcBase').value = 'https://api.caiyunapp.com';
      $('srcBase').focus();
    }
    $('btnToggleBase').textContent = field.hidden ? '使用自建 / 代理服务地址' : '使用官方彩云地址';
  });

  $('btnSaveSrc').addEventListener('click', saveSource);

  $('btnTestSrc').addEventListener('click', async () => {
    const out = $('testResult');
    out.className = 'test-result';
    out.textContent = '正在测试…';
    const baseUrl = $('baseField').hidden ? '' : $('srcBase').value.trim();
    const res = await cw.testSource({
      type: baseUrl ? 'custom' : 'caiyun',
      token: $('srcToken').value.trim(),
      baseUrl,
    });
    out.className = `test-result ${res.ok ? 'ok' : 'bad'}`;
    out.textContent = res.message;
  });

  $('cityInput').addEventListener('input', (e) => {
    clearTimeout(cityTimer);
    const q = e.target.value;
    cityTimer = setTimeout(() => doSearch(q), 380);
  });

  $('btnLocate').addEventListener('click', async () => {
    const btn = $('btnLocate');
    btn.textContent = '定位中…';
    try {
      const loc = await cw.locate();
      if (!loc) throw new Error('定位失败');
      state.config = await cw.patch({ location: loc });
      syncSettings();
      closeSearch();
      toast(`已定位到 ${loc.name}`);
    } catch (e) {
      toast('IP 定位失败，请手动搜索城市');
    } finally {
      btn.textContent = 'IP 定位';
    }
  });

  document.querySelectorAll('[data-ext]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      cw.openExternal(a.href);
    });
  });
}

/* ---------------------------- 启动 ---------------------------- */

async function boot() {
  const st = await cw.getState();
  state.config = st.config;
  state.weather = st.weather;
  state.error = st.error;
  state.version = st.version;

  bindEvents();
  syncSettings();
  renderAll();

  cw.on('weather:updated', (w) => {
    state.weather = w;
    state.error = null;
    renderAll();
  });
  cw.on('weather:error', (err) => {
    state.error = err;
    renderStatus();
    if (!state.weather) renderHero();
  });
  cw.on('weather:loading', (loading) => {
    state.loading = loading;
    $('btnRefresh').classList.toggle('spinning', !!loading);
  });
  cw.on('config:updated', (cfg) => {
    state.config = cfg;
    syncSettings();
    renderAll();
  });
  cw.on('ui:open-settings', () => openDrawer());

  window.addEventListener('resize', () => {
    renderChart();
    renderPrecip();
  });

  if (new URLSearchParams(location.search).get('settings') === '1') {
    openDrawer();
  }

  cw.uiReady();
}

boot();
