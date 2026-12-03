'use strict';
// 通用工具：HTTP、风向、天气代码文案

const CODE_TEXT = {
  CLEAR_DAY: '晴',
  CLEAR_NIGHT: '晴',
  PARTLY_CLOUDY_DAY: '多云',
  PARTLY_CLOUDY_NIGHT: '多云',
  CLOUDY: '阴',
  LIGHT_RAIN: '小雨',
  MODERATE_RAIN: '中雨',
  HEAVY_RAIN: '大雨',
  STORM_RAIN: '暴雨',
  LIGHT_SNOW: '小雪',
  MODERATE_SNOW: '中雪',
  HEAVY_SNOW: '大雪',
  STORM_SNOW: '暴雪',
  THUNDER: '雷阵雨',
  FOG: '雾',
  LIGHT_HAZE: '轻度雾霾',
  MODERATE_HAZE: '中度雾霾',
  HEAVY_HAZE: '重度雾霾',
  DUST: '浮尘',
  SAND: '沙尘',
  WIND: '大风',
};

const WIND_DIRS = ['北', '东北偏北', '东北', '东北偏东', '东', '东南偏东', '东南', '东南偏南', '南', '西南偏南', '西南', '西南偏西', '西', '西北偏西', '西北', '西北偏北'];

function windDirText(deg) {
  if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return '—';
  const i = Math.round(((Number(deg) % 360) / 22.5)) % 16;
  return `${WIND_DIRS[i]}风`;
}

function codeText(code, isDay = true) {
  if (!code) return '—';
  if (CODE_TEXT[code]) return CODE_TEXT[code];
  if (code === 'CLEAR') return '晴';
  return '多云';
}

function aqiLevel(aqi) {
  const v = Number(aqi);
  if (!Number.isFinite(v)) return { text: '—', level: 0 };
  if (v <= 50) return { text: '优', level: 1 };
  if (v <= 100) return { text: '良', level: 2 };
  if (v <= 150) return { text: '轻度污染', level: 3 };
  if (v <= 200) return { text: '中度污染', level: 4 };
  if (v <= 300) return { text: '重度污染', level: 5 };
  return { text: '严重污染', level: 6 };
}

function uvText(uv) {
  const v = Number(uv);
  if (!Number.isFinite(v)) return '—';
  if (v < 1) return '最弱';
  if (v < 3) return '弱';
  if (v < 6) return '中等';
  if (v < 8) return '强';
  if (v < 11) return '很强';
  return '极强';
}

async function getJSON(url, { timeout = 8000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'ClearWinWeather/1.0', Accept: 'application/json', ...headers },
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// 根据日出日落判断白天（时间字符串为本地时间）
function isDaytime(nowISO, sunrise, sunset) {
  if (!sunrise || !sunset) return true;
  const t = new Date(nowISO).getTime();
  const sr = new Date(sunrise).getTime();
  const ss = new Date(sunset).getTime();
  if (!Number.isFinite(t) || !Number.isFinite(sr) || !Number.isFinite(ss)) return true;
  return t >= sr && t <= ss;
}

// 统一成 "yyyy-MM-dd HH:mm" 本地字符串
function localHourLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}

function dateLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function weekdayLabel(iso, index) {
  if (index === 0) return '今天';
  if (index === 1) return '明天';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return WEEK[d.getDay()];
}

module.exports = { CODE_TEXT, codeText, windDirText, aqiLevel, uvText, getJSON, isDaytime, localHourLabel, dateLabel, weekdayLabel };
