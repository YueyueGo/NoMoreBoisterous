'use strict';
// 配置与缓存持久化（userData/config.json）
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  version: 1,
  units: 'c',
  refreshMinutes: 15,
  location: { name: '北京', lat: 39.9042, lon: 116.4074, admin: '中国' },
  cities: [],
  defaultCityId: '',
  sources: [
    { id: 'openmeteo', type: 'openmeteo', name: 'Open-Meteo（免密钥）', token: '', baseUrl: '' },
  ],
  activeSourceId: 'openmeteo',
  tray: { mode: 'both', iconTheme: 'auto', hoverPanel: true },
  launchAtLogin: true,
  panelBounds: null,
  firstRun: true,
};

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    if (isObject(v) && isObject(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = v;
  }
  return out;
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'config.json');
    this.cacheFile = path.join(dir, 'last-weather.json');
    this.data = { ...DEFAULTS };
    this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.data = deepMerge(DEFAULTS, JSON.parse(raw));
    } catch (e) {
      this.data = { ...DEFAULTS };
    }
    return this.data;
  }

  save() {
    const json = JSON.stringify(this.data, null, 2);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      try {
        fs.writeFileSync(tmp, json, 'utf8');
        fs.renameSync(tmp, this.file);
      } catch (e) {
        // 少数安全/透明加密驱动会拦截 rename，退化为直接覆盖原文件
        try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
        fs.writeFileSync(this.file, json, 'utf8');
      }
      this.lastError = null;
    } catch (e) {
      this.lastError = e.message;
      console.error('保存配置失败', e);
    }
  }

  patch(partial) {
    this.data = deepMerge(this.data, partial);
    this.save();
    return this.data;
  }

  get config() {
    return this.data;
  }

  activeSource() {
    const list = this.data.sources || [];
    return list.find((s) => s.id === this.data.activeSourceId) || list[0] || DEFAULTS.sources[0];
  }

  saveWeather(weather) {
    try {
      fs.writeFileSync(this.cacheFile, JSON.stringify(weather), 'utf8');
    } catch (e) {
      /* 忽略缓存错误 */
    }
  }

  loadWeather() {
    try {
      return JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
    } catch (e) {
      return null;
    }
  }

  // 默认城市的天气缓存：主面板可能正在看别的城市，悬停卡片用这份
  saveDefaultWeather(weather) {
    try {
      fs.writeFileSync(path.join(this.dir, 'default-weather.json'), JSON.stringify(weather), 'utf8');
    } catch (e) {
      /* 忽略缓存错误 */
    }
  }

  loadDefaultWeather() {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, 'default-weather.json'), 'utf8'));
    } catch (e) {
      return null;
    }
  }
}

module.exports = { Store, DEFAULTS };
