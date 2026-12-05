/* OTA 镜像加速实测：本地假镜像服务器验证竞速探测、故障续传、内容校验 */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  OTAService, candidateSources, probeSources, isGithubReleaseAsset, looksLikeExe, DEFAULT_MIRRORS,
} = require('../electron/ota.cjs')

const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ota-mirror-'))
const payload = Buffer.alloc(700 * 1024, 0x5a)
payload[0] = 0x4d
payload[1] = 0x5a // MZ
const html = Buffer.from('<html>not a setup</html>')
const requests = []

const server = http.createServer((req, res) => {
  const [, kind, host] = req.url.split('/')
  const range = req.headers.range || ''
  const isProbe = range.startsWith('bytes=0-262143')
  requests.push({ kind, host, range })

  if (kind === 'html') {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    return res.end(html)
  }

  if (kind === 'broken' && !isProbe) {
    // 下载阶段：先给 100KB，然后断线，逼迫切换到备用镜像续传
    res.writeHead(200, { 'Content-Length': String(payload.length), 'Content-Type': 'application/octet-stream' })
    res.write(payload.subarray(0, 100 * 1024))
    setTimeout(() => res.destroy(), 60)
    return
  }

  if (kind === 'slow') {
    const start = range ? Number(range.match(/bytes=(\d+)/)?.[1] || 0) : 0
    const body = payload.subarray(start)
    res.writeHead(range ? 206 : 200, { 'Content-Length': String(body.length), 'Content-Type': 'application/octet-stream' })
    let i = 0
    const timer = setInterval(() => {
      if (res.destroyed) return clearInterval(timer)
      res.write(body.subarray(i, i + 8192))
      i += 8192
      if (i >= body.length) { clearInterval(timer); res.end() }
    }, 35)
    return
  }

  // good 源故意在探测阶段超时（慢启动），但真正下载时正常支持 Range
  if (kind === 'good' && isProbe) {
    const timer = setTimeout(() => {
      if (!res.destroyed) {
        res.writeHead(206, { 'Content-Length': '262144', 'Content-Type': 'application/octet-stream' })
        res.end(payload.subarray(0, 262144))
      }
    }, 5000)
    req.on('close', () => clearTimeout(timer))
    return
  }

  // normal / good：完整支持 Range
  const start = range ? Number(range.match(/bytes=(\d+)/)?.[1] || 0) : 0
  const body = payload.subarray(start)
  res.writeHead(range ? 206 : 200, {
    'Content-Length': String(body.length),
    'Content-Type': 'application/octet-stream',
  })
  res.end(body)
})

let port = 0
let fetchImpl = null

try {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  port = server.address().port
  const kindFor = (host) => ({
    'cors.isteed.cc': 'normal',
    'github.com': 'normal',
    'gh-proxy.at9.net': 'broken',
    'cdn.gh-proxy.com': 'slow',
    'githubproxy.cc': 'html',
  }[host] || 'normal')

  fetchImpl = async (url, opts) => {
    const u = new URL(url)
    return globalThis.fetch(`http://127.0.0.1:${port}/${kindFor(u.hostname)}/${u.hostname}${u.pathname}`, opts)
  }

  const assetUrl = 'https://github.com/yuelunovo/auto-writing/releases/download/v9.9.9/Auto.Writing.Setup.9.9.9.exe'
  const localUrl = `http://127.0.0.1:${port}/normal/github.com/download`

  check('识别 GitHub Release 附件', isGithubReleaseAsset(assetUrl))
  check('不误判本地/raw 地址', !isGithubReleaseAsset(localUrl) && !isGithubReleaseAsset('https://raw.githubusercontent.com/a/b/main/x'))
  check('GitHub 附件生成全部镜像候选', candidateSources(assetUrl, DEFAULT_MIRRORS).length === DEFAULT_MIRRORS.length,
    `n=${candidateSources(assetUrl, DEFAULT_MIRRORS).length}`)
  check('本地地址不套镜像', candidateSources(localUrl, DEFAULT_MIRRORS).length === 1)
  check('内置镜像含多个实测可用源', DEFAULT_MIRRORS.length >= 6)

  const sources = candidateSources(assetUrl, DEFAULT_MIRRORS)
  const probed = await probeSources(fetchImpl, sources, () => {})
  const usable = probed.filter((r) => r.ok)
  const failed = probed.filter((r) => !r.ok)
  check('探测过滤掉非 exe 镜像', failed.some((r) => r.name === 'githubproxy.cc'), failed.map((r) => r.name).join(','))
  check('探测保留真实 exe 镜像', usable.length >= 3, usable.map((r) => `${r.name}:${r.speed}`).join(' '))
  check('探测按吞吐降序排列', usable.every((r, i) => i === 0 || usable[i - 1].speed >= r.speed))

  const app = { getVersion: () => '0.1.0', getPath: (k) => (k === 'downloads' ? tmp : tmp), quit() {} }
  const info = { asset: { name: 'Auto.Writing.Setup.9.9.9.exe', size: payload.length, url: assetUrl } }

  // 主源（broken）探测最快、在 100KB 处断线；备用源探测超时但仍被尝试，应从 100KB 处续传
  const progress = []
  const fetchImpl2 = async (url, opts) => {
    const u = new URL(url)
    const kind = u.hostname === 'gh-proxy.at9.net' ? 'broken' : 'good'
    return globalThis.fetch(`http://127.0.0.1:${port}/${kind}/${u.hostname}${u.pathname}`, opts)
  }
  const ota = new OTAService({
    app, fetchImpl: fetchImpl2, mirrors: ['https://gh-proxy.at9.net/', 'https://cors.isteed.cc/'], log: () => {},
  })
  const dl = await ota.download(info, (p) => progress.push(p))
  check('断线后从备用镜像续传成功', dl.size === payload.length, `size=${dl.size}`)
  check('确实发生了断点续传请求', requests.some((r) => r.kind === 'good' && r.range.startsWith('bytes=102400-')),
    requests.filter((r) => r.kind === 'good' || r.kind === 'broken').map((r) => `${r.kind}:${r.range || '-'}`).join(' '))
  check('进度回调带来源且到 100%', progress.at(-1)?.percent === 100 && !!progress.at(-1)?.source,
    JSON.stringify(progress.at(-1)))
  check('下载文件是有效 exe', looksLikeExe(dl.path))
  fs.rmSync(dl.path, { force: true })

  // 只有假 HTML 镜像时，下载内容必须被拒绝并删除
  const badInfo = { asset: { name: 'Auto.Writing.Setup.9.9.9.exe', size: html.length, url: assetUrl } }
  const badOta = new OTAService({ app, fetchImpl, mirrors: ['https://githubproxy.cc/'], log: () => {} })
  const bad = await badOta.download(badInfo).then(() => null, (e) => e)
  check('非 exe 内容被校验拦截', !!bad && /校验失败/.test(bad.message), bad?.message || '')
} catch (e) {
  console.error('ERROR', e)
  results.push(false)
} finally {
  await new Promise((r) => server.close(r))
  fs.rmSync(tmp, { recursive: true, force: true })
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} passed`)
if (passed !== results.length) process.exitCode = 1
