const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('awDesktop', {
  isElectron: true,
  platform: () => ipcRenderer.invoke('aw:platform'),
  version: () => ipcRenderer.invoke('aw:version'),
  openExternal: (url) => ipcRenderer.invoke('aw:open-external', url),
  selectFile: () => ipcRenderer.invoke('aw:select-file'),
})
