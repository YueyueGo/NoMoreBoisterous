'use strict';
// 中国天气网 40 天预报页面地址解析
// 页面形如 https://www.weather.com.cn/weather40d/{AREAID}.shtml
// 按当前城市名 + 省份在本地编码表里找 AREAID；找不到（如街道级地名、自定义坐标）时
// 退回默认页（深圳南山，桃源所在区）。
const fs = require('fs');
const path = require('path');

const DEFAULT_CODE = '101280604';
const PAGE_BASE = 'https://www.weather.com.cn/weather40d/';

let table = null;
function loadTable() {
  if (table) return table;
  try {
    table = JSON.parse(fs.readFileSync(path.join(__dirname, 'wx-city-codes.json'), 'utf8'));
  } catch (e) {
    table = {};
  }
  return table;
}

const SUFFIX = /(特别行政区|自治州|自治县|地区|盟|市|区|县|旗)$/;
function baseName(v) {
  let t = String(v || '').trim();
  for (let i = 0; i < 2; i++) {
    const n = t.replace(SUFFIX, '');
    if (n === t || n.length < 2) break;
    t = n;
  }
  return t;
}

function codeOf(location) {
  const loc = location || {};
  const name = baseName(loc.name);
  const admin = String(loc.admin || '');
  if (!name || /^[\d.,\s]+$/.test(name)) return DEFAULT_CODE;

  const map = loadTable();
  const provs = Object.keys(map);
  const inAdmin = provs.filter((p) => admin.includes(p.replace(/(省|市|自治区)$/, '')) || admin.includes(p));

  const findIn = (prov) => {
    const cities = map[prov] || {};
    // 先找区县（同名时以区县为准，比如「南山」）
    for (const c of Object.keys(cities)) {
      const areas = cities[c] || {};
      for (const a of Object.keys(areas)) {
        if (baseName(a) === name) return areas[a];
      }
    }
    // 再找地级市本身
    for (const c of Object.keys(cities)) {
      if (baseName(c) === name) {
        const areas = cities[c] || {};
        if (areas[c]) return areas[c];
      }
    }
    return null;
  };

  if (inAdmin.length) {
    for (const p of inAdmin) {
      const code = findIn(p);
      if (code) return code;
    }
    return DEFAULT_CODE;
  }

  // admin 没写省份（如只写了「中国」）时，只有全国唯一匹配才敢用
  const hits = new Set();
  for (const p of provs) {
    const code = findIn(p);
    if (code) hits.add(code);
  }
  return hits.size === 1 ? [...hits][0] : DEFAULT_CODE;
}

function pageUrl(location) {
  return `${PAGE_BASE}${codeOf(location)}.shtml`;
}

module.exports = { pageUrl, codeOf, DEFAULT_CODE };
