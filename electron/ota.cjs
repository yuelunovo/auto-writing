/* OTA 更新：GitHub Release 检测 → 下载安装包 → 静默安装
 * 纯 Node 实现，不依赖 electron-builder 的 autoUpdater（我们用的是 Inno Setup）。
 * 依赖可注入，便于用本地假 API 做真实流程测试。
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { Readable } = require('node:stream')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const DEFAULT_REPO = 'yuelunovo/auto-writing'
const USER_AGENT = 'Auto-Writing-OTA'

function parseVersion(v) {
  const m = String(v || '').trim().match(/(\d+)\.(\d+)(?:\.(\d+))?/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : [0, 0, 0]
}

/** 返回 1 表示 a 比 b 新，-1 表示更旧，0 相同 */
function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    if (x[i] > y[i]) return 1
    if (x[i] < y[i]) return -1
  }
  return 0
}

/** 从 Release assets 里挑安装包：优先名字含 Setup 的 exe */
function selectAsset(assets) {
  const exes = (Array.isArray(assets) ? assets : []).filter(
    (a) => a && typeof a.name === 'string' && /\.exe$/i.test(a.name) && typeof a.browser_download_url === 'string',
  )
  return exes.find((a) => /setup/i.test(a.name)) || exes[0] || null
}

function withTimeout(fetchImpl, url, options, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return fetchImpl(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer))
}

class OTAService {
  constructor(opts = {}) {
    this.app = opts.app || null
    this.log = typeof opts.log === 'function' ? opts.log : () => {}
    this.repo = opts.repo || DEFAULT_REPO
    this.apiBase = (opts.apiBase || 'https://api.github.com').replace(/\/+$/, '')
    this.fetchImpl = opts.fetchImpl || globalThis.fetch
    this.shell = opts.shell || null
  }

  currentVersion() {
    return (this.app && this.app.getVersion && this.app.getVersion()) || '0.0.0'
  }

  /** 检查最新 Release；任何失败都返回结构化结果，不抛异常给渲染进程 */
  async check() {
    const current = this.currentVersion()
    try {
      const url = `${this.apiBase}/repos/${this.repo}/releases/latest`
      const res = await withTimeout(
        this.fetchImpl, url,
        { headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' } },
        15000,
      )
      if (!res.ok) {
        if (res.status === 404) return { ok: true, available: false, current, reason: 'no-release', version: '' }
        throw new Error(`HTTP ${res.status}`)
      }
      const rel = await res.json()
      const asset = selectAsset(rel.assets)
      const version = String(rel.tag_name || '').replace(/^v/i, '')
      const available = !!asset && !!version && compareVersions(version, current) > 0
      this.log('OTA CHECK', version, 'current', current, 'available', available)
      return {
        ok: true,
        available,
        version,
        current,
        publishedAt: rel.published_at || null,
        notes: typeof rel.body === 'string' ? rel.body.slice(0, 4000) : '',
        pageUrl: rel.html_url || `https://github.com/${this.repo}/releases`,
        asset: asset ? { name: asset.name, size: asset.size || 0, url: asset.browser_download_url } : null,
      }
    } catch (e) {
      const message = e && e.name === 'AbortError' ? '检查超时' : (e && e.message) || String(e)
      this.log('OTA CHECK FAIL', message)
      return { ok: false, available: false, current, error: message }
    }
  }

  /** 下载安装包到“下载”目录，通过 onProgress 回报进度 */
  async download(info, onProgress) {
    if (!info || !info.asset || !info.asset.url) throw new Error('该版本没有可下载的安装包')
    const url = info.asset.url
    if (!/^https?:\/\//i.test(url)) throw new Error('下载地址无效')

    const dir = this.app && this.app.getPath ? this.app.getPath('downloads') : os.tmpdir()
    fs.mkdirSync(dir, { recursive: true })
    const baseName = path.basename(info.asset.name || 'Auto Writing Setup.exe')
      .replace(/[^a-zA-Z0-9._\- ()]/g, '_')
    let dest = path.join(dir, baseName)
    if (fs.existsSync(dest)) {
      const stamp = Date.now().toString(36)
      dest = path.join(dir, `${path.basename(baseName, '.exe')}-${stamp}.exe`)
    }

    const res = await withTimeout(
      this.fetchImpl, url,
      { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' },
      10 * 60 * 1000,
    )
    if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
    if (!res.body) throw new Error('下载响应为空')

    const total = Number(res.headers && res.headers.get && res.headers.get('content-length')) || Number(info.asset.size) || 0
    let received = 0
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        received += chunk.length
        const percent = total ? Math.min(100, Math.round((received / total) * 100)) : 0
        if (onProgress) onProgress({ received, total, percent })
        cb(null, chunk)
      },
    })
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(dest))
    const stat = fs.statSync(dest)
    if (stat.size < 1024 * 512) {
      try { fs.unlinkSync(dest) } catch {}
      throw new Error('下载内容不完整，已删除损坏文件')
    }
    this.log('OTA DOWNLOADED', dest, stat.size)
    return { path: dest, size: stat.size, name: path.basename(dest) }
  }

  /** 启动 Inno Setup 静默安装并退出当前程序；非 Windows 直接打开文件所在位置 */
  async install(result) {
    if (!result || !result.path || !fs.existsSync(result.path)) throw new Error('安装包不存在，请重新下载')
    if (process.platform !== 'win32') {
      if (this.shell && this.shell.showItemInFolder) this.shell.showItemInFolder(result.path)
      return { ok: true, external: true }
    }
    const exeDir = this.app && this.app.getPath ? path.dirname(this.app.getPath('exe')) : ''
    // OTA 更新必须沿用当前安装目录，绝不搬迁用户数据/快捷方式位置。
    const args = ['/VERYSILENT', '/NORESTART', '/CLOSEAPPLICATIONS', '/RESTARTAPPLICATIONS']
    if (exeDir && fs.existsSync(exeDir)) args.push(`/DIR=${exeDir}`)
    this.log('OTA DIR', exeDir, '(current install dir)')
    const child = spawn(result.path, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', (e) => this.log('OTA INSTALL ERROR', e.message))
    child.unref()
    setTimeout(() => { if (this.app && this.app.quit) this.app.quit() }, 900)
    this.log('OTA INSTALL', result.path, args.join(' '))
    return { ok: true, external: false }
  }
}

module.exports = { OTAService, compareVersions, parseVersion, selectAsset, DEFAULT_REPO }
