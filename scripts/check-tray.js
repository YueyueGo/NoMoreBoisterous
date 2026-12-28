'use strict';
// 校验托盘图标源图尺寸与 Windows 实际分配的托盘槽位
// Electron 在 Windows 上用 nativeImage 的 1x 位图生成 HICON（倍率图不生效），
// 所以托盘固定给 32px 源图，由系统缩放到 16/20/24px 的托盘槽位。
const { app, Tray, nativeImage, screen } = require('electron');
const { renderTrayIcon } = require('../electron/lib/tray-icon');

app.whenReady().then(() => {
  const base = { code: 'MODERATE_RAIN', isDay: true, temp: 11, mode: 'both', iconTheme: 'auto', taskbarDark: true };
  const img = nativeImage.createFromBuffer(renderTrayIcon({ ...base, size: 32 }));

  console.log('IMG size=', JSON.stringify(img.getSize()), 'scales=', JSON.stringify(img.getScaleFactors()));
  const d = screen.getPrimaryDisplay();
  console.log('DISPLAY scaleFactor=', d.scaleFactor, 'size=', JSON.stringify(d.size), 'work=', JSON.stringify(d.workAreaSize));

  const tray = new Tray(img);
  tray.setToolTip('tray-probe');
  setTimeout(() => {
    console.log('TRAY bounds=', JSON.stringify(tray.getBounds()));
    setTimeout(() => app.quit(), 4000);
  }, 1200);
});
