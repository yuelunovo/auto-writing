/* OTA 实测：用本地假 GitHub API + 真实 HTTP 下载走完整流程（不安装） */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { OTAService, compareVersions, selectAsset } = require('../electron/ota.cjs')

const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

check('版本比较 0.2.1 > 0.2.0', compareVersions('0.2.1', '0.2.0') === 1)
check('版本比较 0.10.0 > 0.9.9', compareVersions('v0.10.0', '0.9.9') === 1)
check('版本比较相等', compareVersions('0.2.0', 'v0.2.0') === 0)
check('版本比较更旧', compareVersions('0.1.9', '0.2.0') === -1)
check('选择 Setup 安装包', selectAsset([
  { name: 'source.zip', browser_download_url: 'http://x/source.zip' },
  { name: 'Auto Writing Setup 0.3.0.exe', browser_download_url: 'http://x/setup.exe' },
  { name: 'portable.exe', browser_download_url: 'http://x/portable.exe' },
]).name === 'Auto Writing Setup 0.3.0.exe')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ota-test-'))
const installerPath = path.join(tmp, 'payload.exe')
const payload = Buffer.alloc(700 * 1024, 0x5a)
fs.writeFileSync(installerPath, payload)

let mode = 'new'
let downloads = 0
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/repos/')) {
    if (mode === 'error') { res.writeHead(500); return res.end('boom') }
    const tag = mode === 'old' ? '0.1.0' : mode === 'same' ? '0.2.0' : '0.3.0'
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({
      tag_name: `v${tag}`,
      html_url: 'https://github.com/yuelunovo/auto-writing/releases/tag/v' + tag,
      published_at: '2026-11-28T00:00:00Z',
      body: '## 测试更新\n- 修复问题',
      assets: [{ name: 'Auto Writing Setup 0.3.0.exe', size: payload.length, browser_download_url: `http://127.0.0.1:${server.address().port}/download` }],
    }))
  }
  if (req.url === '/download') {
    downloads++
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) })
    return res.end(payload)
  }
  res.writeHead(404); res.end('nope')
})

try {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  const dlDir = path.join(tmp, 'downloads')
  const app = { getVersion: () => '0.2.0', getPath: (k) => (k === 'downloads' ? dlDir : tmp), quit() {} }
  const ota = new OTAService({ app, apiBase: base, log: () => {} })

  const latest = await ota.check()
  check('检测到新版本', latest.ok && latest.available && latest.version === '0.3.0', JSON.stringify({ ok: latest.ok, v: latest.version, a: latest.available }))
  check('Release 信息完整', !!latest.asset?.url && latest.notes.includes('测试更新'))

  mode = 'old'
  const old = await ota.check()
  check('旧版本不提示更新', old.ok && !old.available)

  mode = 'same'
  const same = await ota.check()
  check('同版本不提示更新', same.ok && !same.available)

  mode = 'error'
  const err = await ota.check()
  check('接口失败返回结构化错误', !err.ok && !!err.error)

  mode = 'new'
  const progress = []
  const dl = await ota.download(latest, (p) => progress.push(p.percent))
  check('真实下载安装包成功', !!dl.path && fs.existsSync(dl.path) && dl.size === payload.length, JSON.stringify(dl))
  check('下载进度回调覆盖到 100%', progress.length > 0 && progress.at(-1) === 100, `ticks=${progress.length}`)
  check('下载次数正确', downloads === 1)

  const bad = await ota.install({ path: path.join(tmp, 'not-exist.exe') }).catch((e) => ({ ok: false, error: e.message }))
  check('安装不存在的包被拒绝', !bad.ok)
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
