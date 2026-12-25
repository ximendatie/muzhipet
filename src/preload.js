const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  getState: () => ipcRenderer.invoke('pet:get-state'),
  moveBy: (x, y) => ipcRenderer.send('pet:move-by', { x, y }),
  setScale: (scale) => ipcRenderer.send('pet:set-scale', scale),
  setMousePassthrough: (value) => ipcRenderer.send('pet:set-mouse-passthrough', value),
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  onScale: (callback) => ipcRenderer.on('pet:scale', (_event, scale) => callback(scale)),
});
