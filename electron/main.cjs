/* Electron 主进程：本地静态服务 + 原生窗口 */
const { app, BrowserWindow, shell, Menu, ipcMain, dialog } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { OTAService } = require('./ota.cjs')

// 启动诊断日志（便于排查打包后白屏/闪退）
const LOG = path.join(app.getPath('userData'), 'aw-launch.log')
try { fs.mkdirSync(app.getPath('userData'), { recursive: true }) } catch {}
const log = (...a) => { try { fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${a.join(' ')}\n`) } catch {} }
process.on('uncaughtException', (e) => log('UNCAUGHT', e.stack || e.message))
process.on('unhandledRejection', (e) => log('UNHANDLED', String(e)))
log('BOOT', 'electron', process.versions.electron, 'node', process.versions.node, 'cwd', process.cwd())

const DEV_URL = process.env.AW_DEV_URL || 'http://127.0.0.1:5173'
const isDev = process.env.AW_ELECTRON_DEV === '1'
const DIST = path.join(__dirname, '..', 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.map': 'application/json',
}

let server = null
let mainWindow = null

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let rel = decodeURIComponent((req.url || '/').split('?')[0])
      if (rel === '/' || rel === '') rel = '/index.html'
      let file = path.join(DIST, path.normalize(rel).replace(/^([/\\])+/, ''))
      if (!file.startsWith(DIST)) { res.writeHead(403); return res.end('forbidden') }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); return res.end('not found') }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        res.end(buf)
      })
    })
    srv.on('error', (e) => { log('SERVER ERROR', e.message); reject(e) })
    srv.listen(0, '127.0.0.1', () => { log('SERVER LISTEN', srv.address().port); resolve(srv) })
  })
}

async function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 860, minHeight: 600,
    title: 'Auto Writing · 自助写作',
    icon: path.join(__dirname, '..', 'public', 'icons', 'icon-512.png'),
    backgroundColor: '#11151f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false,
      spellcheck: false,
    },
  })
  Menu.setApplicationMenu(null)
  await mainWindow.loadURL(url)

  // 外部链接用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url: u }) => {
    if (/^https?:/.test(u)) shell.openExternal(u)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, u) => {
    if (u !== url && /^https?:/.test(u) && !u.startsWith(url.split('/').slice(0, 3).join('/'))) {
      e.preventDefault(); shell.openExternal(u)
    }
  })
  if (isDev || process.env.AW_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' })
  mainWindow.on('closed', () => { mainWindow = null })
}

// 应用状态持久化到 userData 文件：不随静态服务端口（origin）变化而丢失
const STORE_FILE = path.join(app.getPath('userData'), 'aw-state.json')
ipcMain.handle('aw:store-read', () => {
  try {
    if (!fs.existsSync(STORE_FILE)) return null
    const raw = fs.readFileSync(STORE_FILE, 'utf8')
    return raw && raw.trim() ? raw : null
  } catch (e) { log('STORE READ FAIL', e.message); return null }
})
ipcMain.handle('aw:store-write', (_e, value) => {
  try {
    const tmp = `${STORE_FILE}.tmp`
    fs.writeFileSync(tmp, typeof value === 'string' ? value : '')
    fs.renameSync(tmp, STORE_FILE)
    return true
  } catch (e) { log('STORE WRITE FAIL', e.message); return false }
})

ipcMain.handle('aw:platform', () => process.platform)
ipcMain.handle('aw:version', () => app.getVersion())
ipcMain.handle('aw:open-external', (_e, url) => shell.openExternal(url))
const ota = new OTAService({ app, shell, log })
ipcMain.handle('aw:ota-check', () => ota.check())
ipcMain.handle('aw:ota-download', async (_e, info) => {
  try {
    return { ok: true, file: await ota.download(info, (p) => {
      try { mainWindow && mainWindow.webContents.send('aw:ota-progress', p) } catch {}
    }) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) }
  }
})
ipcMain.handle('aw:ota-install', async (_e, file) => {
  try { return { ok: true, ...(await ota.install(file)) } }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) } }
})
ipcMain.handle('aw:ota-reveal', async (_e, p) => {
  try { await shell.showItemInFolder(p); return { ok: true } }
  catch (e) { return { ok: false, error: (e && e.message) || String(e) } }
})
ipcMain.handle('aw:select-file', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] })
  return r.canceled ? null : r.filePaths[0]
})

app.whenReady().then(async () => {
  log('READY')
  let url
  if (isDev) {
    url = DEV_URL
  } else {
    server = await startStaticServer()
    url = `http://127.0.0.1:${server.address().port}/`
  }
  log('LOAD', url, 'DIST exists=', fs.existsSync(DIST))
  await createWindow(url)
  log('WINDOW CREATED')
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(url) })
}).catch((e) => log('READY FAIL', e.stack || String(e)))

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', () => { if (server) server.close() })
