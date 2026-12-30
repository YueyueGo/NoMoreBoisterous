'use strict';
/* 托盘悬停详情卡片 */

const $ = (id) => document.getElementById(id);

let cfg = { units: 'c' };

const unitSym = () => (cfg.units === 'f' ? '℉' : '℃');
const conv = (c) => (c === null || c === undefined || Number.isNaN(Number(c))
  ? null
  : cfg.units === 'f' ? Math.round((Number(c) * 9) / 5 + 32) : Math.round(Number(c)));
const t = (c) => (conv(c) === null ? '—' : `${conv(c)}°`);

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

function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 「更新」时间的完整写法：今天只显示 HH:mm；昨天/更早的数据必须带上日期，
// 免得休眠一整晚后残留的「18:22 更新」被当成今天傍晚刚刷新的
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

function render(payload) {
  cfg = (payload && payload.config) || cfg;
  const w = payload && payload.weather;
  const err = payload && payload.error;
  const hv = $('hv');

  // 天气网链接跟随当前城市（主进程按城市名解析好传过来）
  if (payload && payload.siteUrl) $('hvLink').href = payload.siteUrl;

  if (!w) {
    $('hvLoc').textContent = '今天能不能不下雨';
    $('hvIcon').innerHTML = WeatherIcons.build('CLOUDY', { size: 56 });
    $('hvTemp').textContent = '--';
    $('hvCond').textContent = err ? '获取失败' : '加载中…';
    $('hvFeels').textContent = err ? err.message : '正在获取天气数据';
    $('hvStats').innerHTML = '';
    $('hvRange').textContent = '';
    $('hvTime').textContent = '';
    $('hvRain').style.display = 'none';
    return;
  }

  const cur = w.current;
  hv.dataset.cond = condTheme(cur.code, cur.isDay);
  $('hvRain').style.display = '';
  $('hvLoc').textContent = `${w.location.name} · ${cur.text}`;
  $('hvIcon').innerHTML = WeatherIcons.build(cur.code, { size: 56 });
  $('hvTemp').textContent = conv(cur.temp) === null ? '--' : String(conv(cur.temp));
  $('hvCond').textContent = cur.text;
  $('hvFeels').textContent = `体感 ${t(cur.feelsLike)}`;

  const stats = [];
  if (cur.humidity !== null && cur.humidity !== undefined) stats.push(['湿度', `${cur.humidity}%`, '']);
  if (cur.windSpeed !== null && cur.windSpeed !== undefined) stats.push(['风速', `${Math.round(cur.windSpeed)} km/h`, '']);
  if (cur.aqi !== null && cur.aqi !== undefined) stats.push(['AQI', `${cur.aqi}`, `lv${cur.aqiLevel || ''}`]);
  $('hvStats').innerHTML = stats
    .slice(0, 3)
    .map(([k, v, cls]) => `<div class="hv-stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div></div>`)
    .join('');

  const d0 = w.daily && w.daily[0];
  $('hvRange').textContent = d0 ? `最高 ${t(d0.max)} / 最低 ${t(d0.min)}` : '';
  $('hvTime').textContent = `${err ? '⚠ 离线 · ' : ''}${fmtStamp(w.updatedAt)} 更新`;

  // 未来两小时降水提示
  const rainBox = $('hvRain');
  let rainMsg = '';
  let wet = false;
  if (w.minutely && w.minutely.description) {
    rainMsg = w.minutely.description;
    wet = Array.isArray(w.minutely.series) && w.minutely.series.some((v) => Number(v) > 0.03);
  } else {
    const next2 = (w.hourly || []).slice(0, 2).map((h) => Number(h.precip) || 0);
    const m = Math.max(...next2, 0);
    if (m > 0.05) {
      rainMsg = `未来两小时有降水 ${m.toFixed(1)} mm/h`;
      wet = true;
    } else {
      rainMsg = '未来两小时无降水';
    }
  }
  rainBox.classList.toggle('dry', !wet);
  $('hvRainText').textContent = rainMsg;
  $('hvRainText').title = rainMsg;
}

cw.on('hover:data', render);

// 卡片平时鼠标穿透，只有鼠标移到链接上时才让主进程把窗口临时切成可点击
const hvLink = $('hvLink');
hvLink.addEventListener('mouseenter', () => cw.hoverInteractive(true));
hvLink.addEventListener('mouseleave', () => cw.hoverInteractive(false));
hvLink.addEventListener('click', (e) => {
  e.preventDefault();
  cw.hoverInteractive(false);
  cw.openExternal(hvLink.href);
});
document.addEventListener('mouseleave', () => cw.hoverInteractive(false));
