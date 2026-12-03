'use strict';
// 彩云天气 v2.6 —— realtime / hourly / daily
const { getJSON, codeText, windDirText, aqiLevel, uvText, isDaytime } = require('./util');

const SKYCONS = new Set([
  'CLEAR_DAY', 'CLEAR_NIGHT', 'PARTLY_CLOUDY_DAY', 'PARTLY_CLOUDY_NIGHT', 'CLOUDY',
  'LIGHT_HAZE', 'MODERATE_HAZE', 'HEAVY_HAZE', 'LIGHT_RAIN', 'MODERATE_RAIN', 'HEAVY_RAIN',
  'STORM_RAIN', 'FOG', 'LIGHT_SNOW', 'MODERATE_SNOW', 'HEAVY_SNOW', 'STORM_SNOW', 'DUST', 'SAND', 'WIND',
]);

function normSkycon(v, fallbackDay = true) {
  if (!v) return fallbackDay ? 'CLEAR_DAY' : 'CLEAR_NIGHT';
  if (v === 'CLEAR') return fallbackDay ? 'CLEAR_DAY' : 'CLEAR_NIGHT';
  if (v === 'PARTLY_CLOUDY') return fallbackDay ? 'PARTLY_CLOUDY_DAY' : 'PARTLY_CLOUDY_NIGHT';
  return SKYCONS.has(v) ? v : 'CLOUDY';
}

const r1 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 10) / 10 : null);

// 彩云的日出日落是「06:48」这种纯时间，补上当天日期与时区，才能参与比较与显示
function astroISO(dateStr, timeStr) {
  if (!timeStr) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(String(timeStr))) return String(timeStr);
  const m = /^(\d{1,2}):(\d{2})/.exec(String(timeStr));
  if (!m) return null;
  const tz = (/([+-]\d{2}:\d{2})$/.exec(String(dateStr || '')) || [])[0] || '+08:00';
  const day = String(dateStr || new Date().toISOString()).slice(0, 10);
  return `${day}T${m[1].padStart(2, '0')}:${m[2]}:00${tz}`;
}

/** 把彩云返回的 result 映射成统一模型（纯函数，便于测试） */
function mapCaiyun({ rt, hourly, daily, minutely, location, keypoint }) {
  // weather.json 用 daily.astro，daily.json 用 daily.astronomy，两者都兼容
  const astroList = daily && (daily.astro || daily.astronomy);
  const todayAstro = Array.isArray(astroList) ? astroList[0] : null;
  const sunrise = todayAstro && todayAstro.sunrise ? astroISO(todayAstro.date, todayAstro.sunrise.time) : null;
  const sunset = todayAstro && todayAstro.sunset ? astroISO(todayAstro.date, todayAstro.sunset.time) : null;

  const skycon = rt.skycon;
  const isDay = sunrise && sunset
    ? isDaytime(new Date().toISOString(), sunrise, sunset)
    : !String(skycon).endsWith('_NIGHT');
  const code = normSkycon(skycon, isDay);

  const aqi = rt.air_quality && rt.air_quality.aqi ? rt.air_quality.aqi.chn : null;
  const uvIndex = rt.life_index && rt.life_index.ultraviolet ? rt.life_index.ultraviolet.index : null;

  const current = {
    temp: r1(rt.temperature),
    feelsLike: r1(rt.apparent_temperature),
    code,
    isDay,
    text: codeText(code, isDay),
    humidity: rt.humidity != null ? Math.round(rt.humidity * 100) : null,
    windSpeed: rt.wind ? r1(rt.wind.speed) : null,
    windDir: rt.wind ? rt.wind.direction : null,
    windText: windDirText(rt.wind ? rt.wind.direction : null),
    pressure: rt.pressure != null ? Math.round(rt.pressure / 100) : null,
    visibility: rt.visibility != null ? r1(rt.visibility) : null,
    cloud: rt.cloudrate != null ? Math.round(rt.cloudrate * 100) : null,
    precip: rt.precipitation && rt.precipitation.local ? r1(rt.precipitation.local.intensity) : null,
    aqi: aqi != null ? Math.round(aqi) : null,
    aqiText: aqiLevel(aqi).text,
    aqiLevel: aqiLevel(aqi).level,
    pm25: rt.air_quality && rt.air_quality.pm25 != null ? Math.round(rt.air_quality.pm25) : null,
    uv: uvIndex != null ? Number(uvIndex) : null,
    uvText: rt.life_index && rt.life_index.ultraviolet ? rt.life_index.ultraviolet.desc : uvText(uvIndex),
    comfort: rt.life_index && rt.life_index.comfort ? rt.life_index.comfort.desc : null,
  };

  const now = Date.now();
  const hours = [];
  if (hourly && Array.isArray(hourly.temperature)) {
    const temps = hourly.temperature;
    const skies = hourly.skycon || [];
    const precip = hourly.precipitation || hourly.precipitation_2h || [];
    const winds = hourly.wind || [];
    const aqis = (hourly.air_quality && hourly.air_quality.aqi) || [];
    for (let i = 0; i < temps.length && hours.length < 24; i++) {
      const t = new Date(temps[i].datetime);
      if (Number.isNaN(t.getTime()) || t.getTime() + 3600 * 1000 < now) continue;
      const hSky = skies[i] ? skies[i].value : code;
      const pr = precip[i];
      const pv = pr == null ? 0 : Number(pr.value !== undefined ? pr.value : pr);
      const aq = aqis[i];
      const aqv = aq && aq.value && typeof aq.value === 'object' ? aq.value.chn : aq ? aq.value : null;
      hours.push({
        time: temps[i].datetime,
        temp: r1(temps[i].value),
        code: normSkycon(hSky, !String(hSky).endsWith('_NIGHT')),
        isDay: !String(hSky).endsWith('_NIGHT'),
        pop: pr && pr.probability != null ? Math.round(Number(pr.probability)) : null,
        precip: Number.isFinite(pv) ? r1(pv) : 0,
        wind: winds[i] ? r1(winds[i].speed) : null,
        aqi: aqv != null && Number.isFinite(Number(aqv)) ? Math.round(Number(aqv)) : null,
      });
    }
  }

  const days = [];
  if (daily && Array.isArray(daily.temperature)) {
    const skies = daily.skycon || [];
    const temps = daily.temperature;
    const precip = daily.precipitation_08h_20h || daily.precipitation || [];
    const winds = daily.wind || [];
    const aqis = (daily.air_quality && daily.air_quality.aqi) || [];
    const uvs = (daily.life_index && daily.life_index.ultraviolet) || [];
    const astro = (daily.astro || daily.astronomy) || [];
    for (let i = 0; i < temps.length && days.length < 7; i++) {
      const dSky = skies[i] ? normSkycon(skies[i].value, true) : code;
      const pv = precip[i] ? (precip[i].max !== undefined ? precip[i].max : precip[i].value) : 0;
      const aq = aqis[i];
      const aqv = aq && aq.avg ? aq.avg.chn : null;
      days.push({
        date: temps[i].date || temps[i].datetime,
        code: dSky,
        text: codeText(dSky),
        max: r1(temps[i].max),
        min: r1(temps[i].min),
        pop: precip[i] && precip[i].probability != null ? Math.round(Number(precip[i].probability)) : null,
        precip: Number.isFinite(Number(pv)) ? r1(Number(pv)) : 0,
        windMax: winds[i] ? r1((winds[i].max && winds[i].max.speed) || winds[i].speed) : null,
        aqiMax: aqv != null && Number.isFinite(Number(aqv)) ? Math.round(Number(aqv)) : null,
        uvMax: uvs[i] ? Number(uvs[i].index) : null,
        sunrise: astro[i] && astro[i].sunrise ? astroISO(astro[i].date, astro[i].sunrise.time) : null,
        sunset: astro[i] && astro[i].sunset ? astroISO(astro[i].date, astro[i].sunset.time) : null,
      });
    }
  }

  let minutelyOut = null;
  if (minutely && (Array.isArray(minutely.precipitation_2h) || minutely.description)) {
    const raw = Array.isArray(minutely.precipitation_2h) ? minutely.precipitation_2h : [];
    // 每分钟一个值，聚合成 12 个 10 分钟桶便于展示
    const buckets = [];
    for (let i = 0; i < 120; i += 10) {
      const slice = raw.slice(i, i + 10).map(Number).filter((n) => Number.isFinite(n));
      buckets.push(slice.length ? Math.max(...slice) : 0);
    }
    minutelyOut = {
      description: minutely.description || '',
      series: buckets,
      raw,
      probability: Array.isArray(minutely.probability) ? minutely.probability.map(Number) : [],
      datasource: minutely.datasource || '',
    };
  }

  return {
    provider: 'caiyun',
    providerName: '彩云天气',
    location,
    updatedAt: new Date().toISOString(),
    current,
    hourly: hours,
    daily: days,
    astro: { sunrise, sunset },
    minutely: minutelyOut,
    hourlyDescription: hourly && hourly.description ? hourly.description : '',
    keypoint: keypoint || (hourly && hourly.forecast_keypoint ? hourly.forecast_keypoint : ''),
  };
}

async function fetchCaiyun({ token, baseUrl, location }) {
  if (!token) {
    const e = new Error('尚未填写彩云天气 Token');
    e.code = 'NO_TOKEN';
    throw e;
  }
  const base = String(baseUrl || 'https://api.caiyunapp.com').trim().replace(/\/+$/, '');
  const coord = `${Number(location.lon).toFixed(4)},${Number(location.lat).toFixed(4)}`;
  const url = (p, extra = '') =>
    `${base}/v2.6/${encodeURIComponent(token)}/${coord}/${p}?unit=metric:v2${extra}`;

  // weather.json 一次返回实时 + 小时 + 7 天，比分别请求 4 个端点更省额度，
  // 也避免并发触发彩云的 QPS 限制（之前切换数据源后拿不到数据就是这个原因）。
  let wx;
  try {
    wx = await getJSON(url('weather.json', '&alert=false'), { timeout: 12000 });
  } catch (err) {
    const status = err.status;
    if (status === 400 || status === 401 || status === 403) {
      const e = new Error('Token 无效或已过期，请检查彩云天气 API Token');
      e.code = 'BAD_TOKEN';
      throw e;
    }
    if (status === 429) {
      const e = new Error('请求过于频繁或调用额度已用完（免费版 QPS 为 1）');
      e.code = 'RATE_LIMIT';
      throw e;
    }
    const e = new Error(`彩云天气请求失败：${err.message || '网络错误'}`);
    e.code = 'NETWORK';
    throw e;
  }

  const result = (wx && wx.result) || {};
  const rt = result.realtime;
  if (!rt) throw new Error('彩云天气返回数据异常');

  // 分钟级降水是单独接口，失败不影响主数据。
  // 免费版 QPS 只有 1，两个请求必须错开，否则第二个会被 429 掉。
  await new Promise((r) => setTimeout(r, 500));
  let minutely = null;
  try {
    const mn = await getJSON(url('minutely.json'), { timeout: 8000 });
    minutely = mn && mn.result ? mn.result.minutely : null;
  } catch (e) {
    minutely = null;
  }

  return mapCaiyun({ rt, hourly: result.hourly, daily: result.daily, minutely, location, keypoint: result.forecast_keypoint || '' });
}

module.exports = { fetchCaiyun, mapCaiyun, normSkycon };
