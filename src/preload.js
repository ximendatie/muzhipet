const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  getState: () => ipcRenderer.invoke('pet:get-state'),
  drag: (point, offset) => ipcRenderer.send('pet:drag', point, offset),
  zoom: (direction) => ipcRenderer.send('pet:zoom', direction),
  setMousePassthrough: (value) => ipcRenderer.send('pet:set-mouse-passthrough', value),
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  onScale: (callback) => ipcRenderer.on('pet:scale', (_event, scale) => callback(scale)),
  onMotion: (callback) => ipcRenderer.on('pet:motion', (_event, motion) => callback(motion)),
});
