'use strict';
// 校验托盘图标的多倍率表示，并打印 Windows 实际分配的图标尺寸
const { app, Tray, nativeImage, screen } = require('electron');
const { renderTrayIcon } = require('../electron/lib/tray-icon');

app.whenReady().then(() => {
  const base = { code: 'MODERATE_RAIN', isDay: true, temp: 11, mode: 'both', iconTheme: 'auto', taskbarDark: true };
  const img = nativeImage.createFromBuffer(renderTrayIcon({ ...base, size: 16 }));
  img.addRepresentation({ scaleFactor: 1.5, width: 24, height: 24, buffer: renderTrayIcon({ ...base, size: 24 }) });
  img.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: renderTrayIcon({ ...base, size: 32 }) });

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
