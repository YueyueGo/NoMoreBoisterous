'use strict';
// 多城市列表：规范化、默认城市解析
// 每个城市用经纬度生成稳定 id，同一坐标只保留一条，便于去重与迁移旧配置

const DEFAULT_CITY = { name: '北京', lat: 39.9042, lon: 116.4074, admin: '中国' };

function cityIdOf(c) {
  const lat = Number(c && c.lat);
  const lon = Number(c && c.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  return `c_${lat.toFixed(4)}_${lon.toFixed(4)}`;
}

function locationOf(city) {
  return { name: city.name, lat: city.lat, lon: city.lon, admin: city.admin || '' };
}

// 原地规范化 config.cities / defaultCityId / location：
// - 当前 location 一定在列表里（旧配置升级时自动补成第一个城市）
// - 列表按已有顺序保留，新城市追加到末尾
// - defaultCityId 失效时回退到列表第一个城市
function normalizeCities(cfg) {
  const raw = Array.isArray(cfg.cities) ? cfg.cities : [];
  const out = [];
  const seen = new Set();
  const push = (c) => {
    const id = cityIdOf(c);
    if (!id) return null;
    if (seen.has(id)) return out.find((x) => x.id === id);
    const entry = {
      id,
      name: String(c.name || '未知位置'),
      lat: Number(c.lat),
      lon: Number(c.lon),
      admin: String(c.admin || ''),
    };
    seen.add(id);
    out.push(entry);
    return entry;
  };

  for (const c of raw) push(c);
  let cur = cfg.location ? push(cfg.location) : null;
  if (!out.length) cur = push(DEFAULT_CITY);
  if (!cur) cur = out[0];

  cfg.cities = out;
  if (!cfg.defaultCityId || !out.some((c) => c.id === cfg.defaultCityId)) {
    cfg.defaultCityId = out[0].id;
  }
  cfg.location = locationOf(cur);
  return cfg;
}

function defaultCityOf(cfg) {
  const list = (cfg && cfg.cities) || [];
  return list.find((c) => c.id === cfg.defaultCityId) || list[0] || cfg.location || DEFAULT_CITY;
}

function sameCity(a, b) {
  if (!a || !b) return false;
  return Math.abs(Number(a.lat) - Number(b.lat)) < 1e-6 && Math.abs(Number(a.lon) - Number(b.lon)) < 1e-6;
}

module.exports = { DEFAULT_CITY, cityIdOf, locationOf, normalizeCities, defaultCityOf, sameCity };
