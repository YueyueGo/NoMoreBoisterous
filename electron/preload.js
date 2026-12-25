'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const LISTEN_CHANNELS = new Set([
  'weather:updated',
  'weather:error',
  'weather:loading',
  'config:updated',
  'ui:open-settings',
  'panel:shown',
  'hover:data',
]);

contextBridge.exposeInMainWorld('cw', {
  getState: () => ipcRenderer.invoke('app:state'),
  refresh: () => ipcRenderer.invoke('weather:refresh'),
  patch: (partial) => ipcRenderer.invoke('settings:patch', partial),
  addSource: (src) => ipcRenderer.invoke('source:add', src),
  removeSource: (id) => ipcRenderer.invoke('source:remove', id),
  activateSource: (id) => ipcRenderer.invoke('source:activate', id),
  testSource: (src) => ipcRenderer.invoke('source:test', src),
  searchCity: (q) => ipcRenderer.invoke('city:search', q),
  locate: () => ipcRenderer.invoke('city:locate'),
  selectCity: (id) => ipcRenderer.invoke('city:select', id),
  setDefaultCity: (id) => ipcRenderer.invoke('city:set-default', id),
  removeCity: (id) => ipcRenderer.invoke('city:remove', id),
  resetLocation: () => ipcRenderer.invoke('settings:reset-location'),
  hideWindow: () => ipcRenderer.send('window:hide'),
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  quit: () => ipcRenderer.send('app:quit'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  siteUrl: () => ipcRenderer.invoke('app:site-url'),
  hoverInteractive: (on) => ipcRenderer.send('hover:interactive', !!on),
  uiReady: () => ipcRenderer.send('ui:ready'),
  on: (channel, cb) => {
    if (!LISTEN_CHANNELS.has(channel)) return () => {};
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
