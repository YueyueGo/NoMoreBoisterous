'use strict';
/* 生成 electron/lib/wx-city-codes.json：中国天气网城市编码表（省 → 市 → 区县 → AREAID）
   数据来自天气网页面使用的 city.js，只在需要更新城市表时手动运行：
     node scripts/gen-wx-codes.js
   生成物已随仓库提交，运行时不再联网。 */

const fs = require('fs');
const path = require('path');

const SRC_URL = 'https://j.i8tq.com/weather2020/search/city.js';
const OUT = path.join(__dirname, '..', 'electron', 'lib', 'wx-city-codes.json');

async function main() {
  const res = await fetch(SRC_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
  const text = await res.text();
  const start = text.indexOf('{');
  const data = JSON.parse(text.slice(start));

  const out = {};
  let count = 0;
  for (const prov of Object.keys(data)) {
    const cities = {};
    for (const city of Object.keys(data[prov] || {})) {
      const areas = {};
      for (const area of Object.keys(data[prov][city] || {})) {
        const id = data[prov][city][area] && data[prov][city][area].AREAID;
        if (id) {
          areas[area] = String(id);
          count += 1;
        }
      }
      if (Object.keys(areas).length) cities[city] = areas;
    }
    if (Object.keys(cities).length) out[prov] = cities;
  }

  fs.writeFileSync(OUT, JSON.stringify(out));
  const size = fs.statSync(OUT).size;
  console.log(`已生成 ${path.relative(process.cwd(), OUT)}：${Object.keys(out).length} 个省，${count} 个站点，${(size / 1024).toFixed(1)} KB`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
