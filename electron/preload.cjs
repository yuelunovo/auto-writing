const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('awDesktop', {
  isElectron: true,
  platform: () => ipcRenderer.invoke('aw:platform'),
  version: () => ipcRenderer.invoke('aw:version'),
  openExternal: (url) => ipcRenderer.invoke('aw:open-external', url),
  selectFile: () => ipcRenderer.invoke('aw:select-file'),
  storeRead: () => ipcRenderer.invoke('aw:store-read'),
  storeWrite: (value) => ipcRenderer.invoke('aw:store-write', value),
  ota: {
    check: () => ipcRenderer.invoke('aw:ota-check'),
    download: (info) => ipcRenderer.invoke('aw:ota-download', info),
    install: (file) => ipcRenderer.invoke('aw:ota-install', file),
    reveal: (filePath) => ipcRenderer.invoke('aw:ota-reveal', filePath),
    onProgress: (cb) => {
      const handler = (_event, progress) => cb(progress)
      ipcRenderer.on('aw:ota-progress', handler)
      return () => ipcRenderer.removeListener('aw:ota-progress', handler)
    },
  },
})
