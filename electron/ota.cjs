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

// 2026-12-05 实测：以下前缀均可在国内直连下载 Release 附件，且返回真实 exe（MZ 文件头）。
// 顺序仅为兜底参考，实际下载前会并发探测，按实时吞吐排序。
const DEFAULT_MIRRORS = [
  'https://cors.isteed.cc/',
  'https://gh-proxy.at9.net/',
  'https://cdn.gh-proxy.com/',
  'https://githubproxy.cc/',
  'https://gh-proxy.org/',
  'https://gh-proxy.com/',
  'https://ghproxy.net/',
  '', // GitHub 官方直连兜底
]

/** 只给 GitHub Release 附件加镜像；本地测试源/第三方地址保持原样 */
function isGithubReleaseAsset(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && /(^|\.)github\.com$/i.test(u.hostname) && u.pathname.includes('/releases/download/')
  } catch { return false }
}

function mirrorName(prefix) {
  if (!prefix) return 'github.com'
  try { return new URL(prefix).hostname } catch { return String(prefix) }
}

function candidateSources(originalUrl, mirrors) {
  if (!isGithubReleaseAsset(originalUrl)) return [{ name: 'direct', url: originalUrl }]
  const out = []
  for (const prefix of mirrors) {
    const url = `${prefix}${originalUrl}`
    if (!out.some((s) => s.url === url)) out.push({ name: mirrorName(prefix), url })
  }
  return out
}

/** 并发探测：读前 256KB 验证确实是 exe，并按实测吞吐排序；失败的排最后仍可尝试 */
async function probeSources(fetchImpl, sources, log) {
  if (sources.length <= 1) return sources
  const WINDOW = 3500
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), WINDOW + 700)
  const jobs = sources.map(async (s) => {
    const started = Date.now()
    try {
      const res = await fetchImpl(s.url, {
        headers: { 'User-Agent': USER_AGENT, Range: 'bytes=0-262143', Accept: 'application/octet-stream' },
        redirect: 'follow',
        signal: controller.signal,
      })
      if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`)
      if (!res.body || !res.body.getReader) throw new Error('无响应体')
      const reader = res.body.getReader()
      let first = null
      let bytes = 0
      while (Date.now() - started < WINDOW && bytes < 262144) {
        const { value, done } = await reader.read()
        if (done) break
        if (value && value.length) {
          if (!first) first = value
          bytes += value.length
        }
      }
      try { await reader.cancel() } catch {}
      if (!first || first.length < 2 || first[0] !== 0x4d || first[1] !== 0x5a) throw new Error('响应不是安装程序')
      return { ...s, ok: true, speed: Math.round((bytes / Math.max(1, Date.now() - started)) * 1000 / 1024) }
    } catch (e) {
      return { ...s, ok: false, error: (e && e.name === 'AbortError') ? '探测超时' : ((e && e.message) || String(e)) }
    }
  })
  const results = await Promise.all(jobs)
  clearTimeout(timer)
  const usable = results.filter((r) => r.ok).sort((a, b) => b.speed - a.speed)
  const failed = results.filter((r) => !r.ok)
  log('OTA PROBE', usable.map((r) => `${r.name}=${r.speed}KB/s`).join(' ') || '(none)')
  if (failed.length) log('OTA PROBE FAIL', failed.map((r) => `${r.name}:${r.error}`).join(' '))
  return [...usable, ...failed]
}

function looksLikeExe(file) {
  try {
    const fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(2)
    fs.readSync(fd, head, 0, 2, 0)
    fs.closeSync(fd)
    return head[0] === 0x4d && head[1] === 0x5a
  } catch { return false }
}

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
    this.mirrors = Array.isArray(opts.mirrors) ? opts.mirrors : DEFAULT_MIRRORS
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

  /** 下载安装包到“下载”目录：多镜像竞速 → 最快源下载 → 中断自动续传 → 完整性校验 */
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

    const total = Number(info.asset.size) || 0
    const sources = await probeSources(this.fetchImpl, candidateSources(url, this.mirrors), this.log)
    if (!sources.length) throw new Error('没有可用的下载源')

    let offset = 0
    const errors = []
    for (const source of sources) {
      if (total && offset >= total) break
      const controller = new AbortController()
      let lastData = Date.now()
      const overall = setTimeout(() => controller.abort(), 10 * 60 * 1000)
      const idle = setInterval(() => { if (Date.now() - lastData > 25000) controller.abort() }, 5000)
      try {
        const headers = { 'User-Agent': USER_AGENT }
        if (offset > 0) headers.Range = `bytes=${offset}-`
        const res = await this.fetchImpl(source.url, { headers, redirect: 'follow', signal: controller.signal })
        const resuming = offset > 0 && res.status === 206
        if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`)
        if (offset > 0 && !resuming) throw new Error('该源不支持断点续传')
        if (!res.body) throw new Error('下载响应为空')

        const counter = new Transform({
          transform(chunk, _enc, cb) {
            lastData = Date.now()
            offset += chunk.length
            const percent = total ? Math.min(100, Math.round((offset / total) * 100)) : 0
            if (onProgress) onProgress({ received: offset, total, percent, source: source.name })
            cb(null, chunk)
          },
        })
        await pipeline(
          Readable.fromWeb(res.body),
          counter,
          fs.createWriteStream(dest, { flags: resuming ? 'r+' : 'w', start: resuming ? offset : 0 }),
        )
        if (fs.existsSync(dest)) offset = fs.statSync(dest).size
        this.log('OTA SOURCE OK', source.name, offset)
        break
      } catch (e) {
        const message = e && e.name === 'AbortError' ? '超时' : ((e && e.message) || String(e))
        errors.push(`${source.name}: ${message}`)
        this.log('OTA SOURCE FAIL', source.name, message)
        if (fs.existsSync(dest)) offset = fs.statSync(dest).size
      } finally {
        clearTimeout(overall)
        clearInterval(idle)
      }
    }

    if (!fs.existsSync(dest)) throw new Error(`下载失败：${errors.join('; ') || '未知错误'}`)
    const stat = fs.statSync(dest)
    const bad = stat.size < 512 * 1024
      || (total && stat.size !== total)
      || (isGithubReleaseAsset(url) && !looksLikeExe(dest))
    if (bad) {
      try { fs.unlinkSync(dest) } catch {}
      throw new Error(`下载内容校验失败（${stat.size}/${total || '?'} 字节），已删除损坏文件`)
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

module.exports = {
  OTAService, compareVersions, parseVersion, selectAsset, DEFAULT_REPO,
  DEFAULT_MIRRORS, candidateSources, probeSources, isGithubReleaseAsset, looksLikeExe,
}
