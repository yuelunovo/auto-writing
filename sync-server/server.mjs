/**
 * Auto Writing 轻量同步服务（零依赖）
 * 启动：node sync-server/server.mjs 或双击 start-sync.bat
 * 接口：
 *   GET  /api/health   -> { ok, version, devices }
 *   GET  /api/state    -> { updatedAt, payload }
 *   POST /api/state    -> { deviceId, updatedAt, payload } -> { ok, updatedAt }
 * 数据落盘到 sync-server/data.json，多端按文档 updatedAt 合并。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const PORT = Number(process.env.AW_SYNC_PORT || 8787)
const HOST = process.env.AW_SYNC_HOST || '0.0.0.0'
const DATA = path.resolve('sync-server/data.json')
const TOKEN = process.env.AW_SYNC_TOKEN || ''

let state = { updatedAt: 0, payload: null, devices: {} }
try {
  if (fs.existsSync(DATA)) state = { ...state, ...JSON.parse(fs.readFileSync(DATA, 'utf8')) }
} catch (e) {
  console.error('[sync] 读取本地数据失败，将使用空库：', e.message)
}

function persist() {
  const tmp = DATA + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(state), 'utf8')
  fs.renameSync(tmp, DATA)
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Api-Key, Authorization',
}

function send(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...CORS,
  })
  res.end(body)
}

function authorized(req) {
  if (!TOKEN) return true
  return req.headers['x-api-key'] === TOKEN || req.headers.authorization === `Bearer ${TOKEN}`
}

/** 合并两份 payload：文档/版本/对话按 id + 时间戳去重，保留双方内容 */
function mergePayload(a, b) {
  if (!a) return b
  if (!b) return a
  const byId = (list = []) => new Map(list.map((x) => [x.id, x]))
  const mergeList = (ka, kb) => {
    const m = byId(ka)
    for (const item of kb || []) {
      const old = m.get(item.id)
      if (!old || (item.updatedAt || item.createdAt || 0) >= (old.updatedAt || old.createdAt || 0)) m.set(item.id, item)
    }
    return [...m.values()]
  }
  const chats = { ...(a.chats || {}) }
  for (const [docId, msgs] of Object.entries(b.chats || {})) {
    const m = byId(chats[docId] || [])
    for (const msg of msgs || []) {
      const old = m.get(msg.id)
      if (!old || (msg.createdAt || 0) >= (old.createdAt || 0)) m.set(msg.id, msg)
    }
    chats[docId] = [...m.values()]
  }
  return {
    settings: (b.settings?.__syncedAt || 0) >= (a.settings?.__syncedAt || 0) ? b.settings : a.settings,
    documents: mergeList(a.documents, b.documents),
    versions: mergeList(a.versions, b.versions),
    checkLogs: mergeList(a.checkLogs, b.checkLogs),
    chats,
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end() }
  if (!authorized(req)) return send(res, 401, { ok: false, error: 'unauthorized' })

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return send(res, 200, { ok: true, version: '1.0', updatedAt: state.updatedAt, devices: state.devices })
  }
  if (req.method === 'GET' && url.pathname === '/api/state') {
    return send(res, 200, { ok: true, updatedAt: state.updatedAt, payload: state.payload })
  }
  if (req.method === 'POST' && url.pathname === '/api/state') {
    let body = ''
    req.on('data', (c) => { body += c; if (body.length > 50 * 1024 * 1024) req.destroy() })
    req.on('end', () => {
      try {
        const { deviceId, payload } = JSON.parse(body)
        if (!payload || typeof payload !== 'object') throw new Error('invalid payload')
        state.payload = mergePayload(state.payload, payload)
        state.updatedAt = Date.now()
        state.devices[deviceId || 'unknown'] = state.updatedAt
        const ids = Object.keys(state.devices)
        if (ids.length > 50) delete state.devices[ids[0]]
        persist()
        console.log(`[sync] ${new Date().toLocaleString()} 收到 ${deviceId || 'unknown'} 的数据，文档 ${state.payload.documents?.length || 0} 篇`)
        return send(res, 200, { ok: true, updatedAt: state.updatedAt, payload: state.payload })
      } catch (e) {
        return send(res, 400, { ok: false, error: e.message })
      }
    })
    return
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end('<!doctype html><title>Auto Writing Sync</title><h2>Auto Writing 同步服务运行中</h2><p>在客户端设置 → 三端同步中填入本机地址即可。</p>')
  }
  send(res, 404, { ok: false, error: 'not found' })
})

server.listen(PORT, HOST, () => {
  const nets = Object.values(os.networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal)
  console.log(`\n  Auto Writing 同步服务已启动`)
  console.log(`  本机： http://127.0.0.1:${PORT}`)
  for (const n of nets) console.log(`  局域网： http://${n.address}:${PORT}  ← 手机/其他电脑用这个`)
  console.log(`  数据文件： ${DATA}`)
  console.log(`  按 Ctrl+C 停止\n`)
})

process.on('SIGINT', () => { server.close(); process.exit(0) })
