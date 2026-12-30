'use strict';
const {
  app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, nativeTheme, screen, shell, dialog, desktopCapturer, powerMonitor,
} = require('electron');
const path = require('path');
const fs = require('fs');

const { Store } = require('./store');
const { renderTrayIcon } = require('./lib/tray-icon');
const { pageUrl: weatherPageUrl } = require('./lib/weather-site');
const { normalizeCities, defaultCityOf, locationOf, sameCity } = require('./lib/cities');
const { fetchWeather, searchCities, detectLocationByIP } = require('./providers');

const APP_NAME = '今天能不能不下雨';

// 部分虚拟化/远程桌面环境缺少可用 GPU，允许显式关闭硬件加速
if (process.argv.includes('--disable-gpu')) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
}
const ROOT = path.join(__dirname, '..');

// 配置目录：从旧名 clearwin-weather 一次性迁移到 NoMoreBoisterous，之后固定使用新目录
// 截图/自测（--screenshot）用独立的配置目录，否则会和正在运行的正式实例抢单实例锁，直接静默退出
const SHOT_PROFILE = process.argv.some((a) => a.startsWith('--screenshot'));
try {
  const legacyDir = path.join(app.getPath('appData'), 'clearwin-weather');
  const dataDir = path.join(app.getPath('appData'), SHOT_PROFILE ? 'NoMoreBoisterous-shot' : 'NoMoreBoisterous');
  if (!SHOT_PROFILE && !fs.existsSync(dataDir) && fs.existsSync(legacyDir)) {
    fs.cpSync(legacyDir, dataDir, { recursive: true });
  }
  app.setPath('userData', dataDir);
} catch (e) {
  console.error('设置配置目录失败', e);
}

const shotArg = process.argv.find((a) => a.startsWith('--screenshot'));
const SHOT_MODE = !!shotArg;
const SHOT_PATH = shotArg && shotArg.includes('=') ? shotArg.split('=')[1] : path.join(ROOT, 'build', 'shot.png');
const SHOT_SETTINGS = process.argv.includes('--shot-settings');
const SHOT_SEARCH = process.argv.includes('--shot-search');
const SHOT_SCROLL = process.argv.includes('--shot-scroll');
const SHOT_EVAL = (process.argv.find((a) => a.startsWith('--eval=')) || '').slice(7);
const HIDDEN_START = process.argv.includes('--hidden');
// 开发用：--mock=path 用本地 JSON 夹具代替真实请求，便于离线校验界面
const MOCK_ARG = process.argv.find((a) => a.startsWith('--mock='));
const MOCK_PATH = MOCK_ARG ? MOCK_ARG.split('=')[1] : '';

let store;
let tray = null;
let panel = null;
let hoverWin = null;
let trayMenu = null;
let quitting = false;
let refreshing = false;
let queuedTask = null;
let refreshSeq = 0;
let refreshTimer = null;
let lastAttemptAt = 0; // 最近一次真正发出刷新请求的时间（休眠唤醒后据此判断数据是否已经过旧）
let lastWeather = null; // 主面板当前查看城市的天气
let lastError = null;
let defaultWeather = null; // 默认城市的天气（托盘悬停卡片显示）
let defaultError = null;
let trayIconKey = '';
let trayImage = null;
let trayImageIsFallback = false; // 当前托盘图是兜底点阵图；下次 refreshTray 时要再试一次高清重绘
let trayRenderKey = ''; // 最近一次请求渲染的图标状态
let trayRenderSeq = 0; // 渲染序号：快速连续变更时只应用最后一次结果
let hoverHideTimer = null;
let hoverOnScreen = false; // 悬停卡片逻辑上是否在屏幕上（窗口本身始终是 shown，平时停在屏幕外）
let hoverPrimed = false; // 是否已完成「停放」：显示过一次，之后只挪位置、不再 hide/show
let hoverInteractive = false; // 鼠标是否正停在卡片的链接上（此时窗口不再穿透，可以点击）
let trayHasTip = false; // 托盘图标当前是否带着 tooltip（Win11 上无法清空，只能重建）
let hoverShowTimer = null;
let hoverShowSeq = 0; // 每次悬停显隐/销毁递增，作废还没执行的旧 reveal 回调
let hoverPending = null;
let appIcon = null;

/* ------------------------------ 工具 ------------------------------ */

const toDisplayTemp = (c, units) => {
  if (c === null || c === undefined || Number.isNaN(Number(c))) return null;
  return units === 'f' ? Math.round((Number(c) * 9) / 5 + 32) : Math.round(Number(c));
};

function broadcast(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

function traySnapshot() {
  const cfg = store.config;
  // 托盘图标跟随默认城市（自动刷新只更新默认城市）
  const w = defaultWeather || lastWeather;
  const cur = w ? w.current : null;
  return {
    code: cur ? cur.code : 'CLOUDY',
    isDay: cur ? cur.isDay : true,
    temp: cur ? toDisplayTemp(cur.temp, cfg.units) : null,
    mode: cfg.tray.mode,
    iconTheme: cfg.tray.iconTheme,
    taskbarDark: nativeTheme.shouldUseDarkColors,
  };
}

// 托盘图标：由渲染进程用 Canvas 矢量绘制 128px 高清源图（真实字体数字 + 平滑天气符号），
// 再交给 Windows 缩放到托盘槽位（100%→16px、125%→20px、150%→24px…）。
// Electron 在 Windows 上直接用 nativeImage 的 1x 位图生成托盘 HICON，addRepresentation 不生效；
// 高分辨率源图在系统缩放和 Windhawk 的 macOS Dock 等放大重绘场景下都能保持清晰。
// 注意旧版点阵 32px 渲染只保留作为渲染进程异常时的兜底。
const TRAY_SOURCE_SIZE = 128;

function trayKeyOf(opts) {
  return JSON.stringify(opts) + (lastError ? '|err' : '');
}

function fallbackTrayImage(opts) {
  try {
    return nativeImage.createFromBuffer(renderTrayIcon({ ...opts, size: 32 }));
  } catch (e) {
    console.error('生成兜底托盘图标失败', e);
    return appIcon || nativeImage.createEmpty();
  }
}

function buildTrayImage() {
  return trayImage || appIcon || nativeImage.createEmpty();
}

// 在面板渲染进程里执行脚本并加超时保护：机器休眠/唤醒后渲染进程偶尔会卡住，
// executeJavaScript 的 Promise 可能一直不结算；没有超时的话托盘图标会永久停在旧数据上
// （温度、昼夜底色都不再变），所以超时后当作失败处理，改用兜底图并稍后重试。
function evalInPanel(code, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!panel || panel.isDestroyed() || panel.webContents.isDestroyed()) {
      reject(new Error('面板不可用'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('面板渲染进程响应超时'));
    }, timeoutMs || 1500);
    panel.webContents.executeJavaScript(code).then(
      (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function waitForPanelReady() {
  return new Promise((resolve) => {
    if (!panel || panel.isDestroyed() || !panel.webContents.isLoading()) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 2000);
    panel.webContents.once('did-finish-load', finish);
  });
}

async function buildInitialTrayImage() {
  await waitForPanelReady();
  const opts = traySnapshot();
  const key = trayKeyOf(opts);
  trayRenderKey = key;
  const seq = ++trayRenderSeq;
  try {
    const dataUrl = await evalInPanel(
      `window.buildTrayIconDataURL ? window.buildTrayIconDataURL(${JSON.stringify(opts)}, ${TRAY_SOURCE_SIZE}) : ''`,
    );
    if (seq === trayRenderSeq && trayRenderKey === key && dataUrl) {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (!img.isEmpty()) {
        trayImage = img;
        trayIconKey = key;
        trayImageIsFallback = false;
        return trayImage;
      }
    }
  } catch (e) {
    console.error('生成高清托盘图标失败，改用兜底图标', e);
  }
  if (seq === trayRenderSeq) {
    trayImage = fallbackTrayImage(opts);
    trayIconKey = key;
    trayImageIsFallback = true;
  }
  return trayImage;
}

// 后台重绘托盘图标；连续变化时只采用最后一次的结果
function renderTrayAsync() {
  if (!tray) return Promise.resolve(false);
  const opts = traySnapshot();
  const key = trayKeyOf(opts);
  if (key === trayIconKey && trayImage && !trayImageIsFallback) return Promise.resolve(true);
  if (!panel || panel.isDestroyed() || panel.webContents.isLoading()) {
    trayImage = fallbackTrayImage(opts);
    trayIconKey = key;
    trayImageIsFallback = true;
    tray.setImage(trayImage);
    return Promise.resolve(true);
  }
  trayRenderKey = key;
  const seq = ++trayRenderSeq;
  return evalInPanel(`window.buildTrayIconDataURL ? window.buildTrayIconDataURL(${JSON.stringify(opts)}, ${TRAY_SOURCE_SIZE}) : ''`)
    .then((dataUrl) => {
      if (seq !== trayRenderSeq || trayRenderKey !== key) return false;
      const img = dataUrl ? nativeImage.createFromDataURL(dataUrl) : nativeImage.createEmpty();
      if (!dataUrl || img.isEmpty()) throw new Error('托盘图标数据为空');
      trayImage = img;
      trayIconKey = key;
      trayImageIsFallback = false;
      if (tray) tray.setImage(img);
      return true;
    })
    .catch((e) => {
      console.error('生成高清托盘图标失败，改用兜底图标', e);
      if (seq !== trayRenderSeq || trayRenderKey !== key) return false;
      trayImage = fallbackTrayImage(opts);
      trayIconKey = key;
      trayImageIsFallback = true;
      if (tray) tray.setImage(trayImage);
      return false;
    });
}

function tooltipText() {
  const cfg = store.config;
  const unit = cfg.units === 'f' ? '℉' : '℃';
  const w = defaultWeather || lastWeather;
  if (!w) {
    return defaultError ? `${APP_NAME}\n数据获取失败：${defaultError.message}` : `${APP_NAME}\n正在获取天气…`;
  }
  const c = w.current;
  const name = w.location && w.location.name ? w.location.name : defaultCityOf(cfg).name;
  const t = toDisplayTemp(c.temp, cfg.units);
  const feels = toDisplayTemp(c.feelsLike, cfg.units);
  const d0 = w.daily && w.daily[0];
  const time = new Date(w.updatedAt);
  const hhmm = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
  const lines = [
    `${name}  ${c.text}  ${t}${unit}`,
    `体感 ${feels}${unit} · 湿度 ${c.humidity != null ? c.humidity + '%' : '—'}`,
    `${c.windText || '风'} ${c.windSpeed != null ? c.windSpeed + ' km/h' : '—'} · AQI ${c.aqi != null ? c.aqi : '—'} ${c.aqiText || ''}`,
  ];
  if (d0) lines.push(`最高 ${toDisplayTemp(d0.max, cfg.units)}${unit} / 最低 ${toDisplayTemp(d0.min, cfg.units)}${unit}`);
  lines.push(`${lastError ? '⚠ 更新失败 · ' : ''}更新于 ${hhmm} · ${w.providerName || ''}`);
  return lines.join('\n');
}

function refreshTray() {
  if (!tray) return;
  renderTrayAsync();
  // 悬停卡片开启时不能给托盘图标留 tooltip：Electron 没有「移除 tooltip」的接口，
  // setToolTip('') 在 Windows 11 上会变成一个空白的原生提示框——鼠标停在图标上时，
  // 它正好压在悬停卡片右下角（时间旁边那个小灰方块）。只能重建图标，让它从一开始就没有 tooltip。
  const hoverOn = store.config.tray.hoverPanel !== false;
  if (!hoverOn) {
    tray.setToolTip(tooltipText());
    trayHasTip = true;
  } else if (trayHasTip) {
    recreateTray(false);
  }
}

/* ------------------------------ 数据刷新 ------------------------------ */
// 省调用次数：定时自动刷新只拉「默认城市」（托盘图标与悬停卡片用）；
// 主面板查看的其他城市只在切换到它 / 手动刷新时拉一次，不参与自动更新。

function scheduleNext() {
  clearTimeout(refreshTimer);
  const mins = Math.max(1, Number(store.config.refreshMinutes) || 15);
  refreshTimer = setTimeout(() => refreshDefault(), mins * 60 * 1000);
}

function fetchForLocation(source, loc) {
  if (MOCK_PATH) return Promise.resolve(JSON.parse(fs.readFileSync(path.resolve(ROOT, MOCK_PATH), 'utf8')));
  return fetchWeather(source, loc);
}

function pushHoverIfVisible() {
  if (hoverOnScreen && hoverWin && !hoverWin.isDestroyed()) {
    hoverWin.webContents.send('hover:data', hoverPayload());
  }
}

// 同一时间只跑一个刷新任务；期间又有请求就排队，等本轮结束补一次
async function runRefresh(task) {
  if (refreshing) {
    queuedTask = task;
    return { ok: true, queued: true };
  }
  refreshing = true;
  lastAttemptAt = Date.now();
  const seq = ++refreshSeq;
  broadcast('weather:loading', true);
  try {
    return await task(seq);
  } finally {
    refreshing = false;
    broadcast('weather:loading', false);
    scheduleNext();
    if (queuedTask) {
      const next = queuedTask;
      queuedTask = null;
      setTimeout(() => runRefresh(next), 120);
    }
  }
}

// 只刷新默认城市（定时自动刷新走这里）
function refreshDefault() {
  return runRefresh(async (seq) => {
    const defLoc = defaultCityOf(store.config);
    try {
      const w = await fetchForLocation(store.activeSource(), defLoc);
      if (seq !== refreshSeq) return { ok: true, stale: true };
      if (!sameCity(defaultCityOf(store.config), defLoc)) return { ok: true, stale: true };
      defaultWeather = w;
      defaultError = null;
      store.saveDefaultWeather(w);
      const isCurrent = sameCity(store.config.location, defLoc);
      if (isCurrent) {
        lastWeather = w;
        lastError = null;
        store.saveWeather(w);
      }
      refreshTray();
      if (isCurrent) broadcast('weather:updated', w);
      pushHoverIfVisible();
      return { ok: true, weather: w };
    } catch (err) {
      if (seq !== refreshSeq) return { ok: false, stale: true };
      defaultError = { message: err.message || '获取失败', code: err.code || 'ERROR' };
      if (sameCity(store.config.location, defLoc)) {
        lastError = defaultError;
        refreshTray();
        broadcast('weather:error', lastError);
      }
      pushHoverIfVisible();
      return { ok: false, error: defaultError };
    }
  });
}

// 只刷新主面板当前查看的城市（切换城市 / 手动刷新时调用）
function refreshCurrent() {
  return runRefresh(async (seq) => {
    const loc = store.config.location;
    try {
      const w = await fetchForLocation(store.activeSource(), loc);
      if (seq !== refreshSeq) return { ok: true, stale: true };
      // 请求期间用户又切换了城市：这次结果作废
      if (!sameCity(store.config.location, loc)) return { ok: true, stale: true };
      lastWeather = w;
      lastError = null;
      store.saveWeather(w);
      if (sameCity(defaultCityOf(store.config), loc)) {
        defaultWeather = w;
        defaultError = null;
        store.saveDefaultWeather(w);
        pushHoverIfVisible();
      }
      refreshTray();
      broadcast('weather:updated', w);
      return { ok: true, weather: w };
    } catch (err) {
      if (seq !== refreshSeq) return { ok: false, stale: true };
      lastError = { message: err.message || '获取失败', code: err.code || 'ERROR' };
      if (sameCity(defaultCityOf(store.config), loc)) {
        defaultError = lastError;
        pushHoverIfVisible();
      }
      refreshTray();
      broadcast('weather:error', lastError);
      return { ok: false, error: lastError };
    }
  });
}

// 同时刷新当前城市与默认城市（数据源变化 / 启动 / 删除城市时用）
function refreshAll() {
  return runRefresh(async (seq) => {
    const cfg = store.config;
    const source = store.activeSource();
    const curLoc = cfg.location;
    const defLoc = defaultCityOf(cfg);
    const same = sameCity(curLoc, defLoc);
    const [curRes, defRes] = await Promise.allSettled([
      fetchForLocation(source, curLoc),
      same ? Promise.resolve(null) : fetchForLocation(source, defLoc),
    ]);
    if (seq !== refreshSeq) return { ok: true, stale: true };

    if (defRes.status === 'fulfilled') {
      if (defRes.value) {
        defaultWeather = defRes.value;
        store.saveDefaultWeather(defaultWeather);
      } else if (same && curRes.status === 'fulfilled') {
        defaultWeather = curRes.value;
        store.saveDefaultWeather(defaultWeather);
      }
      defaultError = null;
    } else {
      defaultError = { message: (defRes.reason && defRes.reason.message) || '获取失败', code: (defRes.reason && defRes.reason.code) || 'ERROR' };
    }

    if (curRes.status === 'rejected') {
      lastError = { message: (curRes.reason && curRes.reason.message) || '获取失败', code: (curRes.reason && curRes.reason.code) || 'ERROR' };
      refreshTray();
      broadcast('weather:error', lastError);
      pushHoverIfVisible();
      return { ok: false, error: lastError };
    }
    const weather = curRes.value;
    // 请求期间切换了城市：当前城市结果作废（默认城市部分仍已更新）
    if (!sameCity(store.config.location, curLoc)) {
      refreshTray();
      pushHoverIfVisible();
      return { ok: true, stale: true };
    }
    lastWeather = weather;
    lastError = null;
    store.saveWeather(weather);
    refreshTray();
    broadcast('weather:updated', weather);
    pushHoverIfVisible();
    return { ok: true, weather };
  });
}

// 兼容旧调用：刷新当前查看城市
function refresh() {
  return refreshCurrent();
}

/* ------------------------------ 窗口 ------------------------------ */

function createPanel() {
  panel = new BrowserWindow({
    width: 1020,
    height: 780,
    minWidth: 900,
    minHeight: 660,
    show: false,
    frame: false,
    transparent: false,
    resizable: false,
    center: true,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#1F4F99',
    roundedCorners: true,
    hasShadow: true,
    skipTaskbar: false,
    title: APP_NAME,
    icon: appIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  panel.setMenu(null);
  panel.loadFile(path.join(ROOT, 'renderer', 'index.html'), SHOT_SETTINGS ? { query: { settings: '1' } } : undefined);

  panel.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      panel.hide();
    }
  });

  panel.on('blur', () => {
    // 失焦不自动隐藏，保持桌面常驻查看
  });

  // 面板渲染进程异常退出（休眠唤醒、显卡驱动重置后偶发）时自动重载；
  // 加载完成后顺带重绘托盘，把之前因渲染进程不可用而降级的兜底图标换回高清温度牌
  panel.webContents.on('render-process-gone', () => {
    if (quitting || SHOT_MODE) return;
    setTimeout(() => {
      if (panel && !panel.isDestroyed()) panel.webContents.reload();
    }, 500);
  });
  panel.webContents.on('did-finish-load', () => {
    if (tray) refreshTray();
  });

  panel.once('ready-to-show', () => {
    if (SHOT_MODE) {
      panel.show();
      return;
    }
    if (!HIDDEN_START) {
      panel.show();
      panel.focus();
    }
  });

  if (process.argv.includes('--dev')) panel.webContents.openDevTools({ mode: 'detach' });
}

function showPanel() {
  hideHover();
  if (!panel || panel.isDestroyed()) createPanel();
  if (panel.isMinimized()) panel.restore();
  panel.show();
  panel.focus();
  if (panel.webContents) panel.webContents.send('panel:shown');
}

function togglePanel() {
  if (panel && panel.isVisible() && panel.isFocused()) panel.hide();
  else showPanel();
}

// 丢弃当前悬停卡片窗口（渲染进程已退出/卡死时）：窗口搬运而不是 hide/show 的显隐方式下，
// 渲染进程若在停放期间挂掉，Windows 会一直显示最后一帧旧画面（底部时间停在很久以前）。
// 销毁后下次悬停会重新创建窗口并渲染最新数据，绝不会露出旧帧。
function disposeHover() {
  hoverOnScreen = false;
  hoverPrimed = false;
  hoverInteractive = false;
  hoverShowSeq++;
  const w = hoverWin;
  hoverWin = null;
  if (w && !w.isDestroyed()) {
    try {
      w.destroy();
    } catch (e) {
      /* 已经销毁 */
    }
  }
}

function createHoverWindow() {
  hoverWin = new BrowserWindow({
    width: HOVER_W,
    height: HOVER_H,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  const win = hoverWin;
  hoverWin.setAlwaysOnTop(true, 'screen-saver');
  // 卡片平时整块鼠标穿透（否则会挡住托盘图标，点下去落在卡片上，面板打不开）；
  // 带 forward 让鼠标在卡片上移动时仍把 mousemove 转发给页面——页面据此发现
  // 鼠标移到了「中国天气网」链接上，再通知主进程把窗口临时切成可点击。
  setHoverPassthrough(true);
  hoverWin.loadFile(path.join(ROOT, 'renderer', 'hover.html'));
  hoverWin.webContents.on('did-finish-load', () => {
    if (hoverPending && hoverWin === win) hoverWin.webContents.send('hover:data', hoverPending);
  });
  // 休眠唤醒/显卡驱动重置后渲染进程可能异常退出或卡死；此时旧画面会一直留在屏幕上，
  // 必须销毁窗口，下次悬停重建，才能保证卡片内容与数据一致
  hoverWin.webContents.on('render-process-gone', () => {
    if (hoverWin === win) setTimeout(disposeHover, 30);
  });
  hoverWin.webContents.on('unresponsive', () => {
    if (hoverWin === win) disposeHover();
  });
  // 首次绘制完成后就把窗口「停放」到屏幕外并一直保持 shown。
  // Windows 对透明无边框窗口每次 hide→show 都会播一段约 300ms 的淡入，
  // 这是「第一次正常、之后每次悬停都闪一下」的根源；所以卡片显隐只用挪位置实现，
  // 绝不调用 hide()/show()（截图模式除外）。
  hoverWin.once('ready-to-show', () => {
    if (!SHOT_MODE) primeHover();
  });
  hoverWin.on('closed', () => {
    if (hoverWin === win) {
      hoverWin = null;
      hoverOnScreen = false;
      hoverPrimed = false;
      hoverInteractive = false;
    }
  });
}

// 指定城市（缺省为当前查看城市）在中国天气网上的 40 天预报页；解析不到时退回默认页（见 lib/weather-site）
function weatherSiteUrl(loc) {
  const l = loc || (store && store.config && store.config.location) || (lastWeather && lastWeather.location) || {};
  return weatherPageUrl(l);
}

// 悬停卡片的数据：始终显示「默认城市」的天气
function hoverPayload() {
  const def = store && store.config ? defaultCityOf(store.config) : null;
  return {
    weather: defaultWeather,
    error: defaultError,
    config: publicConfig(),
    siteUrl: weatherSiteUrl(def),
  };
}

// 鼠标是否停在悬停卡片窗口里（用于：鼠标从托盘移向卡片去点链接时，别把卡片藏掉）
function cursorInHover() {
  if (!hoverWin || hoverWin.isDestroyed() || !hoverOnScreen) return false;
  const pt = screen.getCursorScreenPoint();
  const b = hoverWin.getBounds();
  return pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height;
}

// on=true：整窗鼠标穿透，但转发 mousemove（卡片平时状态）
// on=false：正常接收鼠标事件（鼠标正停在链接上，准备点击）
function setHoverPassthrough(on) {
  if (!hoverWin || hoverWin.isDestroyed()) return;
  hoverInteractive = !on;
  if (on) hoverWin.setIgnoreMouseEvents(true, { forward: true });
  else hoverWin.setIgnoreMouseEvents(false);
}

// 悬停卡片尺寸，必须和 createHoverWindow 一致
const HOVER_W = 324;
const HOVER_H = 256;
const HOVER_GAP = 10;
// 停放坐标：所有显示器之外（Windows 允许的最小窗口坐标），肉眼不可见
const HOVER_PARK = -32000;
// 任务栏没被 workArea 扣掉时（自动隐藏的任务栏、副屏任务栏）自己让出的高度
const TASKBAR_FALLBACK = 48;

// 卡片可以落在哪：左右取工作区，底边要落在任务栏上沿之上
function hoverArea(pt) {
  const display = screen.getDisplayNearestPoint(pt);
  const bd = display.bounds;
  const wa = display.workArea;
  // 正常情况下 workArea 已经把任务栏扣掉了；一旦两者底边相同，说明这个屏的
  // workArea 并没有扣任务栏（任务栏自动隐藏 / 副屏任务栏没注册 appbar），
  // 此时按 workArea 贴底定位，卡片就会压住任务栏——正好盖住托盘图标，点不开面板。
  const reserved = wa.y + wa.height >= bd.y + bd.height - 1;
  return {
    left: wa.x,
    top: wa.y,
    right: wa.x + wa.width,
    bottom: reserved ? bd.y + bd.height - TASKBAR_FALLBACK : wa.y + wa.height,
  };
}

function hoverPosition(at) {
  const pt = at || screen.getCursorScreenPoint();
  const area = hoverArea(pt);
  const atTop = pt.y <= area.top + 6;
  const atLeft = pt.x <= area.left + 6;
  const atRight = pt.x >= area.right - 6;

  // 默认：卡片整体放在光标左侧、底边贴住任务栏上沿。
  // 以前是让卡片盖住光标（右边缘 = 光标 + 60），结果托盘图标被卡片压住，
  // 鼠标点击落在卡片上，面板就点不开。
  let x = Math.min(Math.max(pt.x - HOVER_W - HOVER_GAP, area.left + 8), area.right - HOVER_W - 8);
  let y = area.bottom - HOVER_H - HOVER_GAP;

  if (atTop) {
    y = area.top + HOVER_GAP;
  } else if (atLeft) {
    x = area.left + HOVER_GAP;
    y = Math.min(Math.max(pt.y - HOVER_H / 2, area.top + 8), area.bottom - HOVER_H - 8);
  } else if (atRight) {
    x = area.right - HOVER_W - HOVER_GAP;
    y = Math.min(Math.max(pt.y - HOVER_H / 2, area.top + 8), area.bottom - HOVER_H - 8);
  } else if (pt.y < area.top + (area.bottom - area.top) / 2) {
    y = Math.min(pt.y + HOVER_GAP, area.bottom - HOVER_H - 8);
  }
  return { x: Math.round(x), y: Math.round(y), pt, area };
}

// 悬停卡片的位置出问题时（压到任务栏、托盘点不开），这条日志能直接看出当时
// 的 workArea / 窗口外框；只保留最近 30 次，平时不占地方
function logHover(pos) {
  try {
    const file = path.join(app.getPath('userData'), 'hover.log');
    const b = hoverWin.getBounds();
    const line = [
      new Date().toISOString().slice(11, 19),
      `cursor=${pos.pt.x},${pos.pt.y}`,
      `area=${pos.area.left},${pos.area.top},${pos.area.right},${pos.area.bottom}`,
      `pos=${pos.x},${pos.y}`,
      `win=${b.x},${b.y},${b.width}x${b.height}`,
      `winBottom=${b.y + b.height}`,
    ].join(' ');
    let lines = [];
    try {
      lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    } catch (e) {
      /* 首次没有日志文件 */
    }
    lines.push(line);
    fs.writeFileSync(file, `${lines.slice(-30).join('\n')}\n`);
  } catch (e) {
    /* 写日志失败不影响卡片 */
  }
}

// 完成「停放」：窗口显示一次在屏幕外，之后只靠挪位置显隐。
// 必须先 show 再挪：如果先摆到屏幕上再 show，Windows 会对这次 show 播淡入。
function primeHover() {
  if (!hoverWin || hoverWin.isDestroyed() || hoverPrimed) return;
  hoverPrimed = true;
  setHoverPassthrough(true);
  hoverWin.setBounds({ x: HOVER_PARK, y: HOVER_PARK, width: HOVER_W, height: HOVER_H }, false);
  hoverWin.showInactive();
}

// 按真实外框把窗口挪到工作区内（底边留在任务栏上沿之上 HOVER_GAP，右缘不越界）。
// Windows 按物理像素取整，324×256 在 125% 缩放下实际外框是 325×257，
// 直接按常量算的位置会多探出 1px，这里读回真实外框再校正。
function fitHover(pos) {
  if (!hoverWin || hoverWin.isDestroyed()) return;
  const area = pos.area;
  hoverWin.setBounds({ x: pos.x, y: pos.y, width: HOVER_W, height: HOVER_H }, false);
  for (let i = 0; i < 3; i++) {
    const b = hoverWin.getBounds();
    let x = b.x;
    let y = b.y;
    if (x + b.width > area.right - 8) x = area.right - 8 - b.width;
    if (y + b.height > area.bottom - HOVER_GAP) y = area.bottom - HOVER_GAP - b.height;
    if (x < area.left + 8) x = area.left + 8;
    if (y < area.top + 8) y = area.top + 8;
    x = Math.round(x);
    y = Math.round(y);
    if (x === b.x && y === b.y) break;
    hoverWin.setPosition(x, y, false);
  }
}

function showHover() {
  if (!store.config.tray.hoverPanel) return;
  if (!hoverWin || hoverWin.isDestroyed()) createHoverWindow();
  hoverPending = hoverPayload();
  const pos = hoverPosition();
  const seq = ++hoverShowSeq;
  const win = hoverWin;

  // 卡片显隐只靠「屏幕外停放 ↔ 挪到目标位置」：不再 hide()/show()，也不再改
  // 置顶/穿透状态——透明置顶窗口每次改状态都会重新合成，每次 hide→show 还会被
  // Windows 淡入一次，那正是「后续每次悬停闪一下」的原因。
  const reveal = () => {
    if (seq !== hoverShowSeq) return;
    if (!hoverWin || hoverWin !== win || win.isDestroyed() || !store.config.tray.hoverPanel) return;
    try {
      win.webContents.send('hover:data', hoverPending);
    } catch (e) {
      disposeHover();
      showHover();
      return;
    }
    if (!hoverPrimed) primeHover(); // 兜底：ready-to-show 还没来
    fitHover(pos);
    hoverOnScreen = true;
    logHover(pos);
  };

  if (win.webContents.isLoading()) {
    // 首次悬停：等页面加载完、数据送到再显示，避免先露出一帧空白/旧内容
    win.webContents.once('did-finish-load', () => setTimeout(reveal, 30));
    return;
  }
  // 先发数据，等渲染进程把新内容画上去再显示
  try {
    win.webContents.send('hover:data', hoverPending);
  } catch (e) {
    disposeHover();
    showHover();
    return;
  }
  setTimeout(reveal, 20);
}

function hideHover() {
  if (!hoverWin || hoverWin.isDestroyed() || !hoverOnScreen) return;
  hoverOnScreen = false;
  hoverShowSeq++;
  clearTimeout(hoverHideTimer);
  setHoverPassthrough(true); // 下次出现时仍是穿透状态
  // 不 hide()：挪回屏幕外停放，下次出现时不需要 show，就不会被系统淡入
  hoverWin.setBounds({ x: HOVER_PARK, y: HOVER_PARK, width: HOVER_W, height: HOVER_H }, false);
}

// 延迟隐藏卡片；到点时如果鼠标已经移到卡片上（比如去点「中国天气网」链接），
// 就继续留着并稍后再看——鼠标一旦离开卡片（也没回托盘）就藏掉
function scheduleHoverHide(delay) {
  clearTimeout(hoverHideTimer);
  hoverHideTimer = setTimeout(() => {
    if (!hoverOnScreen) return;
    if (cursorInHover()) {
      scheduleHoverHide(180);
      return;
    }
    hideHover();
  }, delay);
}

/* ------------------------------ 托盘 ------------------------------ */

function buildMenu() {
  const cfg = store.config;
  trayMenu = Menu.buildFromTemplate([
    {
      label: (() => {
        const w = defaultWeather || lastWeather;
        return w
          ? `${defaultCityOf(cfg).name} · ${w.current.text} ${toDisplayTemp(w.current.temp, cfg.units)}${cfg.units === 'f' ? '℉' : '℃'}`
          : '正在获取天气…';
      })(),
      enabled: false,
    },
    { type: 'separator' },
    { label: '打开天气面板', click: () => showPanel() },
    { label: '立即刷新', click: () => refreshAll() },
    { type: 'separator' },
    { label: '设置…', click: () => { showPanel(); panel.webContents.send('ui:open-settings'); } },
    {
      label: '开机自启动',
      type: 'checkbox',
      checked: !!cfg.launchAtLogin,
      click: (item) => {
        store.patch({ launchAtLogin: item.checked });
        applyLoginItem();
        broadcast('config:updated', publicConfig());
      },
    },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit(); } },
  ]);
}

function recreateTray(withTip) {
  const old = tray;
  tray = null;
  if (old) {
    try {
      old.destroy();
    } catch (e) {
      /* 已经销毁 */
    }
  }
  createTray(withTip);
}

function createTray(withTip) {
  tray = new Tray(buildTrayImage());
  trayHasTip = false;
  if (withTip) {
    tray.setToolTip(tooltipText());
    trayHasTip = true;
  }
  buildMenu();
  tray.on('click', () => togglePanel());
  tray.on('right-click', () => {
    buildMenu();
    tray.popUpContextMenu(trayMenu);
  });
  tray.on('mouse-enter', () => {
    clearTimeout(hoverHideTimer);
    clearTimeout(hoverShowTimer);
    hoverShowTimer = setTimeout(showHover, 320);
  });
  tray.on('mouse-leave', () => {
    clearTimeout(hoverShowTimer);
    clearTimeout(hoverHideTimer);
    // 不直接 hideHover：鼠标可能是从托盘移向卡片去点里面的链接，
    // 到点时若停在卡片上就继续留着（见 scheduleHoverHide）
    scheduleHoverHide(420);
  });
  tray.on('double-click', () => showPanel());
}

// 绿色版（portable）运行时 execPath 指向临时解压目录，退出即删除，
// 自启动必须指回原始的 portable exe，否则下次开机找到的是不存在的路径
function launchTarget() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function loginItemState() {
  try {
    const s = app.getLoginItemSettings({ path: launchTarget(), args: ['--hidden'] });
    return !!s.openAtLogin;
  } catch (e) {
    return !!store.config.launchAtLogin;
  }
}

function applyLoginItem() {
  if (!app.isPackaged) return false;
  // 截图 / 取数模式只是调试，不碰开机自启——否则从 dist 目录试跑一次
  // 就会把自启项改到临时构建目录上。
  if (SHOT_MODE || SHOT_EVAL) return false;
  try {
    // 迁移：清掉旧 AppUserModelId 名下的自启动项，避免登录时拉起已失效的旧路径
    app.setLoginItemSettings({ openAtLogin: false, name: 'com.clearwin.weather' });
  } catch (e) { /* 旧项不存在时忽略 */ }
  try {
    app.setLoginItemSettings({
      openAtLogin: !!store.config.launchAtLogin,
      path: launchTarget(),
      args: ['--hidden'],
    });
    return true;
  } catch (e) {
    console.error('设置开机自启失败', e);
    return false;
  }
}

/* ------------------------------ 配置 ------------------------------ */

function publicConfig() {
  return JSON.parse(JSON.stringify(store.config));
}

function normalizeSources(cfg) {
  if (!Array.isArray(cfg.sources) || !cfg.sources.length) {
    cfg.sources = [{ id: 'openmeteo', type: 'openmeteo', name: 'Open-Meteo（免密钥）', token: '', baseUrl: '' }];
  }
  return cfg;
}

/* ------------------------------ IPC ------------------------------ */

function registerIpc() {
  ipcMain.handle('app:state', () => ({
    config: normalizeCities(normalizeSources(store.config)),
    weather: lastWeather,
    error: lastError,
    version: app.getVersion(),
    appName: APP_NAME,
    trayMode: store.config.tray.mode,
    siteUrl: weatherSiteUrl(),
  }));

  // 主页面 / 悬停卡片上的「中国天气网」链接地址（随当前城市变化）
  ipcMain.handle('app:site-url', () => weatherSiteUrl());

  // 悬停卡片里的链接：鼠标移到链接上时页面发 true，窗口临时取消穿透才能点击；
  // 移开链接发 false，恢复穿透，卡片继续不挡托盘
  ipcMain.on('hover:interactive', (e, on) => {
    if (!hoverWin || hoverWin.isDestroyed() || e.sender !== hoverWin.webContents) return;
    if (!hoverOnScreen) return;
    setHoverPassthrough(!on);
    // 不管鼠标在不在链接上，都留一个看门狗：鼠标还在卡片里就一直续期，
    // 一旦离开卡片（哪怕页面没来得及发 mouseleave）也会把卡片收起来并恢复穿透
    scheduleHoverHide(on ? 400 : 220);
  });

  ipcMain.handle('weather:refresh', () => refresh());

  ipcMain.handle('settings:patch', (e, partial) => {
    store.patch(partial);
    normalizeSources(store.config);
    normalizeCities(store.config);
    store.save();
    if (partial.refreshMinutes) scheduleNext();
    if (partial.launchAtLogin !== undefined) {
      applyLoginItem();
      const actual = loginItemState();
      if (actual !== !!store.config.launchAtLogin) store.patch({ launchAtLogin: actual });
    }
    refreshTray();
    buildMenu();
    broadcast('config:updated', publicConfig());
    // 换了城市 / 数据源必须重新拉数据，否则面板还停在旧数据上
    if (partial.sources || partial.activeSourceId) refreshAll();
    else if (partial.cities || partial.defaultCityId) refreshDefault();
    else if (partial.location) refreshCurrent();
    return publicConfig();
  });

  ipcMain.handle('source:add', (e, src) => {
    const list = [...(store.config.sources || [])];
    const id = src.id || `src_${Date.now().toString(36)}`;
    const entry = {
      id,
      type: src.type || 'caiyun',
      name: src.name || (src.type === 'openmeteo' ? 'Open-Meteo' : '彩云天气'),
      token: src.token || '',
      baseUrl: src.baseUrl || '',
    };
    const idx = list.findIndex((s) => s.id === id);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    store.patch({ sources: list, activeSourceId: entry.id });
    refreshAll();
    return publicConfig();
  });

  ipcMain.handle('source:remove', (e, id) => {
    const list = (store.config.sources || []).filter((s) => s.id !== id);
    if (!list.length) return { config: publicConfig(), error: '至少保留一个数据源' };
    let active = store.config.activeSourceId;
    if (!list.some((s) => s.id === active)) active = list[0].id;
    store.patch({ sources: list, activeSourceId: active });
    refreshAll();
    return { config: publicConfig() };
  });

  ipcMain.handle('source:activate', (e, id) => {
    store.patch({ activeSourceId: id });
    refreshAll();
    return publicConfig();
  });

  ipcMain.handle('source:test', async (e, src) => {
    try {
      const w = await fetchWeather(
        { type: src.type, token: src.token, baseUrl: src.baseUrl },
        store.config.location,
      );
      return {
        ok: true,
        message: `连接成功 · ${w.providerName} · ${w.location.name} ${w.current.temp}℃ ${w.current.text}`,
        sample: { temp: w.current.temp, text: w.current.text, aqi: w.current.aqi },
      };
    } catch (err) {
      return { ok: false, message: err.message || '连接失败' };
    }
  });

  ipcMain.handle('city:search', async (e, q) => searchCities(q));

  ipcMain.handle('city:locate', async () => {
    const loc = await detectLocationByIP();
    return loc;
  });

  // 切换到列表里的某个城市（主面板显示它）
  ipcMain.handle('city:select', (e, id) => {
    const c = (store.config.cities || []).find((x) => x.id === id);
    if (!c) return { config: publicConfig(), error: '城市不存在' };
    store.patch({ location: locationOf(c) });
    normalizeCities(store.config);
    store.save();
    broadcast('config:updated', publicConfig());
    refreshCurrent();
    return { config: publicConfig() };
  });

  // 设为默认城市：悬停卡片显示默认城市的天气
  ipcMain.handle('city:set-default', (e, id) => {
    const c = (store.config.cities || []).find((x) => x.id === id);
    if (!c) return { config: publicConfig(), error: '城市不存在' };
    store.patch({ defaultCityId: c.id });
    store.save();
    broadcast('config:updated', publicConfig());
    refreshDefault();
    return { config: publicConfig() };
  });

  ipcMain.handle('city:remove', (e, id) => {
    const removed = (store.config.cities || []).find((x) => x.id === id);
    const list = (store.config.cities || []).filter((x) => x.id !== id);
    if (!list.length) return { config: publicConfig(), error: '至少保留一个城市' };
    const patch = { cities: list };
    if (store.config.defaultCityId === id) patch.defaultCityId = list[0].id;
    if (removed && sameCity(store.config.location, removed)) patch.location = locationOf(list[0]);
    store.patch(patch);
    normalizeCities(store.config);
    store.save();
    broadcast('config:updated', publicConfig());
    refreshAll();
    return { config: publicConfig() };
  });

  ipcMain.handle('settings:reset-location', () => {
    store.patch({ location: { name: '北京', lat: 39.9042, lon: 116.4074, admin: '中国' } });
    normalizeCities(store.config);
    store.save();
    broadcast('config:updated', publicConfig());
    refreshCurrent();
    return publicConfig();
  });

  ipcMain.on('window:hide', () => panel && panel.hide());
  ipcMain.on('window:minimize', () => panel && panel.minimize());
  ipcMain.on('app:quit', () => { quitting = true; app.quit(); });
  ipcMain.on('ui:ready', async () => {
    if (!SHOT_MODE) return;
    const wantHover = process.argv.includes('--shot-hover');
    setTimeout(async () => {
      try {
        fs.mkdirSync(path.dirname(SHOT_PATH), { recursive: true });
        if (wantHover) {
          if (!hoverWin) createHoverWindow();
          // --shot-at=x,y 用指定光标位置试算悬停卡片坐标（没法真的把鼠标挪到托盘上，只能算）
          const atArg = (process.argv.find((a) => a.startsWith('--shot-at=')) || '').slice(10);
          if (atArg) {
            const [ax, ay] = atArg.split(',').map(Number);
            const disp = screen.getDisplayNearestPoint({ x: ax, y: ay });
            const pos = hoverPosition({ x: ax, y: ay });
            console.log('POS', JSON.stringify({
              cursor: screen.getCursorScreenPoint(),
              at: { x: ax, y: ay },
              wa: disp.workArea,
              bounds: disp.bounds,
              pos,
              bottom: pos.y + 256,
              taskbarTop: disp.workArea.y + disp.workArea.height,
            }));
          }
          const atArg2 = (process.argv.find((a) => a.startsWith('--shot-at=')) || '').slice(10);
          if (atArg2) {
            const [ax, ay] = atArg2.split(',').map(Number);
            const p2 = hoverPosition({ x: ax, y: ay });
            fitHover(p2);
            console.log('BOUNDS', JSON.stringify(hoverWin.getBounds()));
          } else {
            hoverWin.setPosition(120, 120, false);
          }
          hoverPending = hoverPayload();
          if (hoverWin.webContents.isLoading()) {
            await new Promise((resolve) => hoverWin.webContents.once('did-finish-load', resolve));
          }
          hoverWin.webContents.send('hover:data', hoverPending);
          hoverWin.showInactive();
          await new Promise((r) => setTimeout(r, 900));
          if (SHOT_EVAL) {
            try {
              const r = await hoverWin.webContents.executeJavaScript(SHOT_EVAL);
              console.log('EVAL_RESULT', JSON.stringify(r));
            } catch (e) {
              console.log('EVAL_ERROR', e.message);
            }
            await new Promise((r) => setTimeout(r, 300));
          }
          const img = await hoverWin.webContents.capturePage();
          fs.writeFileSync(SHOT_PATH.replace(/\.png$/, '-hover.png'), img.toPNG());
          if (process.argv.includes('--shot-desktop')) {
            const d = screen.getPrimaryDisplay();
            const want = { width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) };
            const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: want });
            const hit = srcs.find((x) => x.thumbnail.getSize().width === want.width) || srcs[0];
            fs.writeFileSync(SHOT_PATH.replace(/\.png$/, '-desktop.png'), hit.thumbnail.toPNG());
            console.log('SHOT_SAVED desktop');
          }
          console.log('SHOT_SAVED hover');
        } else {
          if (process.argv.includes('--measure')) {
            const m = await panel.webContents.executeJavaScript(`(() => {
              const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.width), Math.round(b.height)]; };
              return { win: [innerWidth, innerHeight], grid: r('.grid'), colR: r('.col.right'), colL: r('.col.left'), hourly: r('.hourly'), precip: r('.precip'), daily: r('.daily'), days: r('.days'), row: r('.day-row'), status: r('.statusbar'), hero: r('.hero'), chips: r('.chips'), stats: r('.stats'),
                font: getComputedStyle(document.body).fontFamily, fontStatus: document.fonts.status, hasFont: document.fonts.check('12px "Noto Sans SC"') };
            })()`);
            console.log('MEASURE', JSON.stringify(m));
          }
          if (SHOT_EVAL) {
            try {
              const r = await panel.webContents.executeJavaScript(SHOT_EVAL);
              console.log('EVAL_RESULT', JSON.stringify(r));
            } catch (e) {
              console.log('EVAL_ERROR', e.message);
            }
            await new Promise((r) => setTimeout(r, 1500));
          }
          if (SHOT_SCROLL) {
            await panel.webContents.executeJavaScript("document.querySelector('.drawer-body').scrollTop = 9999;");
            await new Promise((r) => setTimeout(r, 500));
          }
          if (SHOT_SEARCH) {
            await panel.webContents.executeJavaScript(`(() => {
              document.getElementById('btnSearch').click();
              const i = document.getElementById('cityInput');
              i.value = '深圳';
              i.dispatchEvent(new Event('input'));
            })()`);
            await new Promise((r) => setTimeout(r, 1800));
          }
          const img = await panel.webContents.capturePage();
          fs.writeFileSync(SHOT_PATH, img.toPNG());
          console.log('SHOT_SAVED', SHOT_PATH);
        }
      } catch (e) {
        console.error('截图失败', e);
      }
      quitting = true;
      app.quit();
    }, 4000);
  });

  ipcMain.handle('app:open-external', (e, url) => {
    if (/^https?:\/\//i.test(String(url))) shell.openExternal(url);
    // 从悬停卡片点的链接：打开浏览器后把卡片收起来
    if (hoverWin && !hoverWin.isDestroyed() && e.sender === hoverWin.webContents) hideHover();
  });

  ipcMain.handle('dialog:message', async (e, opts) => {
    const res = await dialog.showMessageBox(panel, opts || {});
    return res.response;
  });
}

/* ------------------------------ 生命周期 ------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showPanel());

  app.whenReady().then(() => {
    app.setAppUserModelId('com.nomoreboisterous.weather');
    store = new Store(app.getPath('userData'));
    normalizeSources(store.config);
    normalizeCities(store.config);
    store.save();
    lastWeather = store.loadWeather();
    defaultWeather = store.loadDefaultWeather();
    {
      // 缓存的默认城市天气如果不是当前默认城市的（改过默认城市），丢弃
      const dc = defaultCityOf(store.config);
      const dl = defaultWeather && defaultWeather.location;
      if (!dl || !dc || !sameCity(dl, dc)) defaultWeather = null;
    }

    try {
      appIcon = nativeImage.createFromPath(path.join(ROOT, 'build', 'icon.png'));
    } catch (e) {
      appIcon = null;
    }

    registerIpc();
    createPanel();
    // 等面板渲染进程就绪后生成 128px 高清托盘图标，再创建托盘；页面异常时由超时兜底
    buildInitialTrayImage().then(() => {
      if (quitting) return;
      createTray(store.config.tray.hoverPanel === false);
      refreshTray();
    });
    applyLoginItem();

    nativeTheme.on('updated', () => {
      trayIconKey = '';
      refreshTray();
    });

    // 休眠期间 setTimeout 不会按时触发，昨天傍晚的数据可能原样留到今天早上；
    // 唤醒/解锁时只要距上次刷新超过 1 分钟就立刻重拉一次（当前城市 + 默认城市），
    // 并重新开始计时，不再苦等被休眠暂停过的旧定时器。
    const onSystemWake = () => {
      if (!store) return;
      if (!lastAttemptAt || Date.now() - lastAttemptAt > 60 * 1000) refreshAll();
      else scheduleNext();
    };
    powerMonitor.on('resume', onSystemWake);
    powerMonitor.on('unlock-screen', onSystemWake);

    refreshAll();
  });

  app.on('window-all-closed', (e) => {
    // 常驻托盘，不退出
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('activate', () => showPanel());
}
