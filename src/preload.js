const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  getState: () => ipcRenderer.invoke('pet:get-state'),
  moveBy: (x, y) => ipcRenderer.send('pet:move-by', { x, y }),
  setDragging: (value) => ipcRenderer.send('pet:dragging', value),
  setScale: (scale) => ipcRenderer.send('pet:set-scale', scale),
  setMousePassthrough: (value) => ipcRenderer.send('pet:set-mouse-passthrough', value),
  sitForAttention: () => ipcRenderer.send('pet:clicked'),
  showMenu: () => ipcRenderer.send('pet:show-menu'),
  onScale: (callback) => ipcRenderer.on('pet:scale', (_event, scale) => callback(scale)),
  onWalking: (callback) => ipcRenderer.on('pet:walking', (_event, state) => callback(state)),
  onMode: (callback) => ipcRenderer.on('pet:mode', (_event, state) => callback(state)),
  onReminderState: (callback) => ipcRenderer.on('pet:reminder-state', (_event, state) => callback(state)),
  onTopState: (callback) => ipcRenderer.on('pet:top-state', (_event, value) => callback(value)),
});
