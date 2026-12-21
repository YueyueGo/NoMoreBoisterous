'use strict';
// 数据源调度 + 城市搜索 + IP 定位
const { fetchCaiyun } = require('./caiyun');
const { fetchOpenMeteo, fetchOpenMeteoDaily } = require('./openmeteo');
const { getJSON } = require('./util');

// 离线城市表（搜索接口不可用时的兜底）
const CITIES = [
  ['北京', 39.9042, 116.4074], ['上海', 31.2304, 121.4737], ['广州', 23.1291, 113.2644], ['深圳', 22.5431, 114.0579],
  ['天津', 39.3434, 117.3616], ['重庆', 29.5630, 106.5516], ['成都', 30.5728, 104.0668], ['杭州', 30.2741, 120.1551],
  ['南京', 32.0603, 118.7969], ['武汉', 30.5928, 114.3055], ['西安', 34.3416, 108.9398], ['苏州', 31.2989, 120.5853],
  ['长沙', 28.2282, 112.9388], ['郑州', 34.7466, 113.6254], ['沈阳', 41.8057, 123.4315], ['青岛', 36.0671, 120.3826],
  ['济南', 36.6512, 117.1201], ['大连', 38.9140, 121.6147], ['宁波', 29.8683, 121.5440], ['厦门', 24.4798, 118.0894],
  ['福州', 26.0745, 119.2965], ['昆明', 24.8801, 102.8329], ['合肥', 31.8206, 117.2272], ['哈尔滨', 45.8038, 126.5349],
  ['长春', 43.8171, 125.3235], ['石家庄', 38.0428, 114.5149], ['太原', 37.8706, 112.5489], ['南昌', 28.6820, 115.8579],
  ['贵阳', 26.6470, 106.6302], ['南宁', 22.8170, 108.3665], ['兰州', 36.0611, 103.8343], ['西宁', 36.6171, 101.7782],
  ['银川', 38.4872, 106.2309], ['乌鲁木齐', 43.8256, 87.6168], ['呼和浩特', 40.8414, 111.7519], ['拉萨', 29.6500, 91.1000],
  ['海口', 20.0444, 110.1999], ['三亚', 18.2528, 109.5119], ['无锡', 31.4912, 120.3119], ['温州', 27.9938, 120.6994],
  ['东莞', 23.0207, 113.7518], ['佛山', 23.0215, 113.1214], ['珠海', 22.2707, 113.5767], ['中山', 22.5176, 113.3926],
  ['惠州', 23.1115, 114.4161], ['汕头', 23.3540, 116.6822], ['湛江', 21.2707, 110.3594], ['桂林', 25.2736, 110.2900],
  ['香港', 22.3193, 114.1694], ['澳门', 22.1987, 113.5439], ['台北', 25.0330, 121.5654], ['常州', 31.8112, 119.9740],
  ['徐州', 34.2058, 117.2843], ['烟台', 37.4638, 121.4479], ['潍坊', 36.7069, 119.1618], ['洛阳', 34.6197, 112.4540],
  ['唐山', 39.6304, 118.1802], ['保定', 38.8740, 115.4646], ['嘉兴', 30.7461, 120.7555], ['绍兴', 30.0300, 120.5800],
  ['泉州', 24.8741, 118.6757], ['赣州', 25.8310, 114.9350], ['绵阳', 31.4675, 104.6796], ['大理', 25.6065, 100.2676],
  ['丽江', 26.8721, 100.2299], ['敦煌', 40.1421, 94.6618], ['张家界', 29.1170, 110.4788], ['秦皇岛', 39.9354, 119.6005],
];

const BUILTIN = CITIES.map(([name, lat, lon]) => ({ name, lat, lon, admin: '中国', country: '中国' }));

// 搜索结果里的地区表述统一成规范写法（港/澳/台均属中国）
function normalizeRegion(name, admin1, country) {
  const raw = `${name || ''} ${admin1 || ''} ${country || ''}`;
  if (/台湾|臺灣|taiwan/i.test(raw)) return { admin: '中国台湾', country: '中国' };
  if (/香港|hong\s*kong/i.test(raw)) return { admin: '中国香港', country: '中国' };
  if (/澳门|澳門|macao|macau/i.test(raw)) return { admin: '中国澳门', country: '中国' };
  return { admin: [admin1, country].filter(Boolean).join(' · '), country: country || '' };
}

function searchBuiltin(q) {
  const key = String(q).trim();
  if (!key) return [];
  return BUILTIN.filter((c) => c.name.includes(key) || key.includes(c.name)).slice(0, 8);
}

async function searchCities(query) {
  const q = String(query || '').trim();
  if (!q) return [];

  // 直接输入 "31.2,121.5"
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) {
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return [{ name: `${lat.toFixed(2)}, ${lon.toFixed(2)}`, lat, lon, admin: '自定义坐标', country: '' }];
    }
  }

  let remote = [];
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=zh&format=json`;
    const data = await getJSON(url, { timeout: 6000 });
    if (data && Array.isArray(data.results)) {
      remote = data.results.map((r) => {
        const region = normalizeRegion(r.name, r.admin1, r.country);
        return { name: r.name, lat: r.latitude, lon: r.longitude, admin: region.admin, country: region.country };
      });
    }
  } catch (e) {
    // 忽略，回退到内置城市
  }

  const local = searchBuiltin(q);
  const merged = [...local];
  for (const r of remote) {
    if (!merged.some((x) => Math.abs(x.lat - r.lat) < 0.05 && Math.abs(x.lon - r.lon) < 0.05)) merged.push(r);
  }
  return merged.slice(0, 8);
}

async function detectLocationByIP() {
  const endpoints = [
    { url: 'https://ipapi.co/json/', parse: (d) => ({ city: d.city, region: d.region, country: d.country_name, lat: d.latitude, lon: d.longitude }) },
    { url: 'https://ipwho.is/', parse: (d) => ({ city: d.city, region: d.region, country: d.country, lat: d.latitude, lon: d.longitude }) },
    { url: 'http://ip-api.com/json/?lang=zh-CN', parse: (d) => ({ city: d.city, region: d.regionName, country: d.country, lat: d.lat, lon: d.lon }) },
  ];
  for (const ep of endpoints) {
    try {
      const data = await getJSON(ep.url, { timeout: 5000 });
      const parsed = ep.parse(data || {});
      if (parsed && Number.isFinite(Number(parsed.lat)) && Number.isFinite(Number(parsed.lon))) {
        const region = normalizeRegion(parsed.city, parsed.region, parsed.country);
        return {
          name: parsed.city || parsed.region || '当前位置',
          lat: Number(parsed.lat),
          lon: Number(parsed.lon),
          admin: region.admin,
        };
      }
    } catch (e) {
      // 继续尝试下一个
    }
  }
  return null;
}

// 彩云免费版每日预报只有 3 天：前 3 天用彩云，第 4–7 天用 Open-Meteo 补齐。
// 按日期对齐（彩云日期带时区，如 2026-12-03T00:00+08:00，统一取前 10 位比较），
// 只取比彩云最后一天更晚的日期，最多凑满 7 天。
function mergeDaily(caiyunDays, openMeteoDays) {
  const keyOf = (d) => String((d && d.date) || '').slice(0, 10);
  const head = (Array.isArray(caiyunDays) ? caiyunDays : []).slice(0, 3).map((d) => ({ ...d, source: 'caiyun' }));
  const seen = new Set(head.map(keyOf));
  const lastKey = head.length ? keyOf(head[head.length - 1]) : '';
  const tail = [];
  for (const d of Array.isArray(openMeteoDays) ? openMeteoDays : []) {
    const key = keyOf(d);
    if (!key || seen.has(key)) continue;
    if (lastKey && key <= lastKey) continue;
    tail.push({ ...d, source: 'openmeteo' });
    if (head.length + tail.length >= 7) break;
  }
  return [...head, ...tail];
}

async function fetchWeather(source, location) {
  const type = source && source.type ? source.type : 'openmeteo';
  if (type === 'openmeteo') return fetchOpenMeteo({ location });

  // 彩云 + Open-Meteo 融合：实时/小时/分钟级/前 3 天来自彩云，第 4–7 天来自 Open-Meteo。
  // 两边并行请求；Open-Meteo 失败不影响彩云主数据，只是 7 天预报退化为 3 天。
  const [cyRes, omRes] = await Promise.allSettled([
    fetchCaiyun({ token: source.token, baseUrl: source.baseUrl, location }),
    fetchOpenMeteoDaily({ location }),
  ]);
  if (cyRes.status === 'rejected') throw cyRes.reason;
  const weather = cyRes.value;
  if (omRes.status === 'fulfilled' && Array.isArray(omRes.value) && omRes.value.length) {
    const merged = mergeDaily(weather.daily, omRes.value);
    if (merged.some((d) => d.source === 'openmeteo')) {
      weather.daily = merged;
      weather.dailyProviderName = '彩云天气 + Open-Meteo';
    }
  }
  return weather;
}

module.exports = { fetchWeather, searchCities, detectLocationByIP, BUILTIN, mergeDaily };
