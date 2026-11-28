import { chromium } from 'playwright'
import http from 'node:http'

const BASE = process.env.AW_BASE || 'http://127.0.0.1:5173'
const MOCK_PORT = 8791
let pass = 0, fail = 0
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log('PASS', name) }
  else { fail++; console.log('FAIL', name, detail) }
}

// Mock AI：返回截图里那几条坏建议 + 一条正常建议
let lastInput = ''
const mock = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', '*')
  res.setHeader('Access-Control-Allow-Methods', '*')
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    try {
      const j = JSON.parse(body)
      lastInput = j.messages?.find((m) => m.role === 'user')?.content || ''
      const payload = {
        issues: [
          { start: 0, end: 4, original: '红色标记', replacement: '会以红色标记', category: 'wording', severity: 'medium', message: '上下文污染' },
          { start: 0, end: 4, original: '非常非常', replacement: '"非常非常"', category: 'wording', severity: 'medium', message: '带引号' },
          { start: 0, end: 3, original: 'teh', replacement: '"teh"', category: 'grammar', severity: 'high', message: '带引号2' },
          { start: 0, end: 3, original: '的', replacement: '输入的', category: 'wording', severity: 'medium', message: '上下文污染2' },
          { start: 0, end: 8, original: '行内 E = mc', replacement: '行内：，块级：', category: 'grammar', severity: 'high', message: '公式区误报' },
          { start: 0, end: 4, original: ' Apps', replacement: '应用', category: 'wording', severity: 'low', message: '正常建议' },
        ],
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }))
    } catch (e) {
      res.writeHead(500); res.end(String(e))
    }
  })
})
await new Promise((r) => mock.listen(MOCK_PORT, r))

const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await page.goto(BASE)
await page.evaluate(() => localStorage.clear())
await page.reload()
await page.waitForTimeout(1000)

// 配置自定义 AI（直接改持久化 state）
await page.evaluate((port) => {
  const key = 'auto-writing-storage-v1'
  const raw = JSON.parse(localStorage.getItem(key))
  raw.state.settings.ai.mode = 'custom'
  raw.state.settings.ai.baseUrl = `http://127.0.0.1:${port}/v1`
  raw.state.settings.ai.apiKey = 'test-key'
  raw.state.settings.ai.model = 'mock-model'
  raw.state.settings.check.intervalSec = 120
  localStorage.setItem(key, JSON.stringify(raw))
}, MOCK_PORT)
await page.reload()
await page.waitForTimeout(1000)

// 写入测试文本（含公式与代码示例）
await page.locator('.ProseMirror').click()
await page.keyboard.type('非常非常的好，teh Apps，行内 $E = mc^2$ 公式。')
await page.waitForTimeout(300)
await page.keyboard.press('F5')
await page.waitForTimeout(2500)

const details = await page.evaluate(() => {
  const out = []
  for (const el of document.querySelectorAll('.aw-suggestion')) {
    const id = el.getAttribute('data-suggestion-id')
    const fix = document.querySelector(`.aw-suggestion-fix[data-suggestion-id="${CSS.escape(id)}"]`)
    out.push({ original: el.textContent, replacement: fix ? fix.textContent.replace(/^→/, '') : null })
  }
  return out
})
console.log('实际建议:', JSON.stringify(details))
console.log('AI 收到的输入:', JSON.stringify(lastInput))

check('AI 输入中公式被屏蔽', !lastInput.includes('mc^2') && lastInput.includes('非常非常'), JSON.stringify(lastInput))
check('上下文污染建议被过滤', !details.some((d) => d.replacement === '会以红色标记' || d.replacement === '输入的'))
check('带引号的坏建议被过滤', !details.some((d) => d.replacement === '"非常非常"' || d.replacement === '"teh"'))
check('公式区误报被过滤', !details.some((d) => d.replacement === '行内：，块级：'))
check('正常建议保留', details.some((d) => d.replacement === '应用'), JSON.stringify(details))

await browser.close()
mock.close()
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
