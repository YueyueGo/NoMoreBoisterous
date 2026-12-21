'use strict';
// Open-Meteo —— 免密钥数据源（作为开箱即用的默认源）
const { getJSON, codeText, windDirText, aqiLevel, uvText } = require('./util');

const WMO = {
  0: 'CLEAR_DAY', 1: 'PARTLY_CLOUDY_DAY', 2: 'PARTLY_CLOUDY_DAY', 3: 'CLOUDY',
  45: 'FOG', 48: 'FOG',
  51: 'LIGHT_RAIN', 53: 'LIGHT_RAIN', 55: 'MODERATE_RAIN', 56: 'LIGHT_RAIN', 57: 'MODERATE_RAIN',
  61: 'LIGHT_RAIN', 63: 'MODERATE_RAIN', 65: 'HEAVY_RAIN', 66: 'MODERATE_RAIN', 67: 'HEAVY_RAIN',
  71: 'LIGHT_SNOW', 73: 'MODERATE_SNOW', 75: 'HEAVY_SNOW', 77: 'LIGHT_SNOW',
  80: 'LIGHT_RAIN', 81: 'MODERATE_RAIN', 82: 'HEAVY_RAIN',
  85: 'LIGHT_SNOW', 86: 'MODERATE_SNOW',
  95: 'THUNDER', 96: 'THUNDER', 99: 'THUNDER',
};

function wmoCode(c, isDay = true) {
  const base = WMO[Number(c)] || 'CLOUDY';
  if (!isDay) {
    if (base === 'CLEAR_DAY') return 'CLEAR_NIGHT';
    if (base === 'PARTLY_CLOUDY_DAY') return 'PARTLY_CLOUDY_NIGHT';
  }
  return base;
}

const r1 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 10) / 10 : null);

const DAILY_FIELDS = 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,wind_speed_10m_max,uv_index_max';

// 把 Open-Meteo 的 daily 对象映射成统一的每日预报数组（和彩云的 daily 同一套字段）
function mapOpenMeteoDaily(daily) {
  const days = [];
  if (!daily || !Array.isArray(daily.time)) return days;
  for (let i = 0; i < daily.time.length && days.length < 7; i++) {
    const dCode = wmoCode(daily.weather_code ? daily.weather_code[i] : 3, true);
    days.push({
      date: daily.time[i],
      code: dCode,
      text: codeText(dCode),
      max: r1(daily.temperature_2m_max ? daily.temperature_2m_max[i] : null),
      min: r1(daily.temperature_2m_min ? daily.temperature_2m_min[i] : null),
      pop: daily.precipitation_probability_max ? Math.round(daily.precipitation_probability_max[i] || 0) : 0,
      precip: null,
      windMax: daily.wind_speed_10m_max ? r1(daily.wind_speed_10m_max[i]) : null,
      aqiMax: null,
      uvMax: daily.uv_index_max ? Number(daily.uv_index_max[i]) : null,
      sunrise: daily.sunrise ? daily.sunrise[i] : null,
      sunset: daily.sunset ? daily.sunset[i] : null,
    });
  }
  return days;
}

// 只取 7 天每日预报（给彩云融合补第 4–7 天用，不拉实时/小时/空气质量）
async function fetchOpenMeteoDaily({ location }) {
  const q = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    daily: DAILY_FIELDS,
    timezone: 'auto',
    forecast_days: '7',
    wind_speed_unit: 'kmh',
  });
  const data = await getJSON(`https://api.open-meteo.com/v1/forecast?${q.toString()}`, { timeout: 8000 });
  return mapOpenMeteoDaily(data && data.daily);
}

async function fetchOpenMeteo({ location }) {
  const q = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,visibility',
    hourly: 'temperature_2m,weather_code,precipitation_probability,precipitation,is_day,wind_speed_10m,relative_humidity_2m',
    daily: DAILY_FIELDS,
    timezone: 'auto',
    forecast_days: '7',
    wind_speed_unit: 'kmh',
  });

  const [wxRes, aqRes] = await Promise.allSettled([
    getJSON(`https://api.open-meteo.com/v1/forecast?${q.toString()}`, { timeout: 12000 }),
    getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${location.lat}&longitude=${location.lon}&current=us_aqi,pm2_5,pm10&timezone=auto`, { timeout: 12000 }),
  ]);

  if (wxRes.status === 'rejected') {
    const e = new Error(`Open-Meteo 请求失败：${wxRes.reason && wxRes.reason.message ? wxRes.reason.message : '网络错误'}`);
    e.code = 'NETWORK';
    throw e;
  }

  const data = wxRes.value;
  const cur = data.current || {};
  const isDay = cur.is_day === 1;
  const code = wmoCode(cur.weather_code, isDay);

  let aqi = null, pm25 = null;
  if (aqRes.status === 'fulfilled' && aqRes.value && aqRes.value.current) {
    const a = aqRes.value.current;
    aqi = a.us_aqi != null ? Math.round(a.us_aqi) : null;
    pm25 = a.pm2_5 != null ? Math.round(a.pm2_5) : null;
  }

  const daily = data.daily || {};
  const current = {
    temp: r1(cur.temperature_2m),
    feelsLike: r1(cur.apparent_temperature),
    code,
    isDay,
    text: codeText(code, isDay),
    humidity: cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) : null,
    windSpeed: r1(cur.wind_speed_10m),
    windDir: cur.wind_direction_10m,
    windText: windDirText(cur.wind_direction_10m),
    pressure: cur.pressure_msl != null ? Math.round(cur.pressure_msl) : null,
    visibility: cur.visibility != null ? r1(cur.visibility / 1000) : null,
    cloud: cur.cloud_cover != null ? Math.round(cur.cloud_cover) : null,
    precip: r1(cur.precipitation),
    aqi,
    aqiText: aqiLevel(aqi).text,
    aqiLevel: aqiLevel(aqi).level,
    pm25,
    uv: daily.uv_index_max && daily.uv_index_max[0] != null ? Number(daily.uv_index_max[0]) : null,
    uvText: uvText(daily.uv_index_max && daily.uv_index_max[0]),
    comfort: null,
  };

  const hourly = [];
  const h = data.hourly || {};
  if (Array.isArray(h.time)) {
    const now = Date.now();
    for (let i = 0; i < h.time.length && hourly.length < 24; i++) {
      const t = new Date(h.time[i]);
      if (Number.isNaN(t.getTime()) || t.getTime() + 3600 * 1000 < now) continue;
      const hDay = h.is_day ? h.is_day[i] === 1 : true;
      const hCode = wmoCode(h.weather_code ? h.weather_code[i] : 3, hDay);
      hourly.push({
        time: h.time[i],
        temp: r1(h.temperature_2m ? h.temperature_2m[i] : null),
        code: hCode,
        isDay: hDay,
        pop: h.precipitation_probability ? Math.round(h.precipitation_probability[i] || 0) : 0,
        precip: h.precipitation ? r1(h.precipitation[i] || 0) : 0,
        wind: h.wind_speed_10m ? r1(h.wind_speed_10m[i]) : null,
        aqi: null,
      });
    }
  }

  const days = mapOpenMeteoDaily(daily);

  return {
    provider: 'openmeteo',
    providerName: 'Open-Meteo',
    location,
    updatedAt: new Date().toISOString(),
    current,
    hourly,
    daily: days,
    astro: { sunrise: daily.sunrise ? daily.sunrise[0] : null, sunset: daily.sunset ? daily.sunset[0] : null },
    minutely: null,
    hourlyDescription: '',
    keypoint: '',
  };
}

module.exports = { fetchOpenMeteo, fetchOpenMeteoDaily, mapOpenMeteoDaily, wmoCode };
