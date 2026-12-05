import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const OUT = path.resolve('test-results')
fs.mkdirSync(OUT, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log('[ai-mode]', ok ? 'PASS' : 'FAIL', name, detail ? '— ' + detail : '')
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
const calls = []
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.addInitScript(() => {
  const existing = JSON.parse(localStorage.getItem('auto-writing-storage-v1') || '{}')
  existing.state = existing.state || {}
  existing.state.settings = {
    ...(existing.state.settings || {}),
    ai: {
      mode: 'custom',
      providerId: 'custom',
      baseUrl: 'https://mock.local/v1',
      apiKey: 'test-key',
      model: 'mock-model',
      temperature: 0.2,
      maxTokens: 1000,
      topP: 1,
      timeoutSec: 20,
      checkSystemPrompt: 'mock check prompt',
      chatSystemPrompt: 'mock chat prompt',
      streamResponses: false,
      retryOnError: 0,
    },
    check: { ...(existing.state.settings?.check || {}), intervalSec: 3, enabled: true, scope: 'delta' },
  }
  localStorage.setItem('auto-writing-storage-v1', JSON.stringify(existing))
})

await page.route('**/chat/completions', async (route) => {
  const body = JSON.parse(route.request().postData() || '{}')
  const last = body.messages?.[body.messages.length - 1]?.content || ''
  calls.push({ jsonMode: !!body.response_format, last: last.slice(0, 120) })
  const isCheck = !!body.response_format
  let content
  if (isCheck) {
    const idx = last.indexOf('teh')
    const issues = idx >= 0 ? [{
      start: idx, end: idx + 3, original: 'teh', replacement: 'the',
      category: 'grammar', severity: 'high', message: 'Mock AI: typo',
    }] : []
    content = JSON.stringify({ issues })
  } else {
    content = '**Mock reply** — 这是来自模拟接口的润色建议。'
  }
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }),
  })
})

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror')
  check('自定义 AI 配置生效', (await page.locator('footer').innerText()).includes('mock-model'))

  await page.locator('.ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' Thissentence has teh typo and needs checking.')
  await page.waitForTimeout(6000)

  const marks = await page.locator('.aw-suggestion').count()
  const fixes = await page.locator('.aw-suggestion-fix').count()
  check('自定义 AI 检查请求被调用', calls.some((c) => c.jsonMode), `calls=${calls.length}`)
  check('自定义 AI 返回标记渲染', marks > 0 && fixes > 0, `marks=${marks} fixes=${fixes}`)

  // F1 接受光标下建议
  const fix = page.locator('.aw-suggestion-fix').first()
  if (await fix.count()) {
    await fix.click()
    await page.waitForTimeout(300)
    check('点击建议弹出详情卡片', await page.locator('.aw-popover').count() > 0)
    await page.locator('.aw-popover [data-aw-suggestion-apply]').click()
    await page.waitForTimeout(300)
    const nowText = await page.locator('.ProseMirror').innerText()
    const at = nowText.indexOf('typo')
    check('接受后文本修正', nowText.includes('the typo'), JSON.stringify(nowText.slice(Math.max(0, at - 50), at + 30)))
  }

  // 对话
  await page.locator('aside').last().locator('textarea').fill('请润色')
  await page.keyboard.press('Control+Enter')
  await page.waitForTimeout(1200)
  const chat = await page.locator('aside').last().innerText()
  check('自定义 AI 对话正常', chat.includes('Mock reply'), chat.slice(-100))
  check('无运行时异常', errors.length === 0, errors.slice(0, 2).join(' | '))

  await page.screenshot({ path: path.join(OUT, '08-ai-mode.png') })
} catch (e) {
  check('AI 模式测试执行完成', false, String(e))
  await page.screenshot({ path: path.join(OUT, 'ai-error.png') }).catch(() => {})
} finally {
  await browser.close()
}

fs.writeFileSync(path.join(OUT, 'ai-report.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n[ai-mode] ${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exitCode = 1
