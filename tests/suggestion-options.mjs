/* 无头实测：点击红绿标记 → 展开详细理由 → 选备选改写 → 应用到正文 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const OUT = path.resolve('test-results')
fs.mkdirSync(OUT, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log('[suggestion-options]', ok ? 'PASS' : 'FAIL', name, detail ? '— ' + detail : '')
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.addInitScript(() => {
  const existing = JSON.parse(localStorage.getItem('auto-writing-storage-v1') || '{}')
  existing.state = existing.state || {}
  existing.state.settings = {
    ...(existing.state.settings || {}),
    ai: {
      mode: 'custom', providerId: 'custom', baseUrl: 'https://mock.local/v1',
      apiKey: 'test-key', model: 'mock-model', temperature: 0.2,
      maxTokens: 1000, topP: 1, timeoutSec: 20,
      checkSystemPrompt: 'mock check prompt', chatSystemPrompt: 'mock chat prompt',
      streamResponses: false, retryOnError: 0,
    },
    check: { ...(existing.state.settings?.check || {}), enabled: false, intervalSec: 60, scope: 'full' },
  }
  localStorage.setItem('auto-writing-storage-v1', JSON.stringify(existing))
})

await page.route('**/chat/completions', async (route) => {
  const body = JSON.parse(route.request().postData() || '{}')
  const isCheck = !!body.response_format
  let content
  if (isCheck) {
    const text = body.messages?.[body.messages.length - 1]?.content || ''
    const idx = text.indexOf('teh')
    const issues = idx >= 0 ? [{
      start: idx, end: idx + 3, original: 'teh', replacement: 'the',
      category: 'grammar', severity: 'high', message: 'Mock AI: typo',
      reason: '这是英文中常见的拼写错误，the 是定冠词的标准写法。改后句子更符合语法规范。',
      alternatives: ['that', 'this'],
    }] : []
    content = JSON.stringify({ issues })
  } else {
    content = 'mock reply'
  }
  await route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }),
  })
})

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror')

  await page.locator('.ProseMirror').click()
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('This sentence has teh typo and needs checking.')
  await page.keyboard.press('F5')
  await page.waitForTimeout(1800)

  const marks = await page.locator('.aw-suggestion').count()
  check('AI 检查产生红绿标记', marks > 0, `marks=${marks}`)
  if (!marks) throw new Error('No suggestion rendered')

  await page.locator('.aw-suggestion-fix').first().click()
  await page.waitForTimeout(300)
  check('点击标记弹出详情气泡', await page.locator('[data-aw-suggestion-popover]').count() === 1)
  check('气泡显示简短说明', (await page.locator('[data-aw-suggestion-popover]').innerText()).includes('Mock AI: typo'))
  check('气泡提供 3 个改写方案', await page.locator('[data-aw-suggestion-option]').count() === 3,
    `options=${await page.locator('[data-aw-suggestion-option]').count()}`)
  check('推荐方案默认选中', (await page.locator('[data-aw-suggestion-option].selected').innerText()).includes('the'))

  // 展开详细理由
  await page.locator('.aw-reason-toggle').click()
  await page.waitForTimeout(150)
  check('展开后显示详细理由', (await page.locator('[data-aw-suggestion-reason-text]').innerText()).includes('定冠词'))

  // 切换备选方案并应用
  await page.locator('[data-aw-suggestion-option="that"]').click()
  await page.waitForTimeout(150)
  check('备选方案可被选中', (await page.locator('[data-aw-suggestion-option].selected').innerText()).includes('that'))
  await page.locator('[data-aw-suggestion-apply]').click()
  await page.waitForTimeout(400)

  const nowText = await page.locator('.ProseMirror').innerText()
  check('应用的是选中的备选方案而非推荐方案', nowText.includes('that typo') && !nowText.includes('the typo'),
    JSON.stringify(nowText.slice(Math.max(0, nowText.indexOf('that') - 40), nowText.indexOf('that') + 40)))
  check('应用后标记消失', (await page.locator('.aw-suggestion').count()) === 0)
  check('无运行时异常', errors.length === 0, errors.slice(0, 2).join(' | '))

  await page.screenshot({ path: path.join(OUT, 'suggestion-options.png') })
} catch (e) {
  check('多方案建议测试执行完成', false, String(e))
  await page.screenshot({ path: path.join(OUT, 'suggestion-options-error.png') }).catch(() => {})
} finally {
  await browser.close()
}

fs.writeFileSync(path.join(OUT, 'suggestion-options-report.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n[suggestion-options] ${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exitCode = 1
