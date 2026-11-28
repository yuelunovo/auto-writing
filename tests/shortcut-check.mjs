import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const OUT = path.resolve('test-results')
fs.mkdirSync(OUT, { recursive: true })
const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 15000 })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror')

  // 关闭自动检查，避免定时检查干扰验证
  await page.getByTitle('设置').click()
  await page.locator('.fixed.z-50 nav button').filter({ hasText: '智能检查' }).first().click()
  const toggles = page.locator('.fixed.z-50 button[role="switch"], .fixed.z-50 input[type="checkbox"]')
  const enabledRow = page.locator('.fixed.z-50').getByText('启用自动检查').locator('..').locator('..')
  await enabledRow.locator('button').first().click()
  await page.waitForTimeout(200)
  await page.locator('.fixed.z-50 button[title="关闭"]').click()

  // 快捷键设置中出现新项
  await page.getByTitle('设置').click()
  await page.locator('.fixed.z-50 nav button').filter({ hasText: '快捷键' }).first().click()
  const scText = await page.locator('.fixed.z-50').innerText()
  check('设置中出现「立即发起 AI 检查」项', scText.includes('立即发起 AI 检查'), '')
  check('默认快捷键为 F5', /\bF5\b/.test(scText), scText.match(/.{0,10}F5.{0,10}/)?.[0] || '')
  await page.locator('.fixed.z-50 button[title="关闭"]').click()

  // 写入错误文本，不等待自动检查
  await page.locator('.ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('\n这一段有非常非常严重的错误，还有的的重复。')
  await page.waitForTimeout(1200)
  check('按下快捷键前无标记', (await page.locator('.aw-suggestion').count()) === 0)

  // F5 强制检查
  await page.keyboard.press('F5')
  await page.waitForTimeout(1500)
  const marks = await page.locator('.aw-suggestion').count()
  check('F5 触发全文检查并产生标记', marks > 0, `marks=${marks}`)
  await page.screenshot({ path: path.join(OUT, '12-shortcut-check.png') })

  // 修改快捷键后 F5 不再触发（用设置面板改成 F6）
  await page.getByTitle('设置').click()
  await page.locator('.fixed.z-50 nav button').filter({ hasText: '快捷键' }).first().click()
  const row = page.locator('.fixed.z-50').getByText('立即发起 AI 检查（全文）').locator('..').locator('..')
  const field = row.locator('button.aw-input').first()
  await field.click()
  await page.keyboard.press('F6')
  await page.waitForTimeout(300)
  await page.locator('.fixed.z-50 button[title="关闭"]').click()

  await page.locator('.ProseMirror').click()
  await page.keyboard.press('F2') // 清掉已有标记
  await page.waitForTimeout(300)
  await page.keyboard.type(' 另外再加一处非常非常错误。')
  await page.waitForTimeout(500)
  await page.keyboard.press('F5')
  await page.waitForTimeout(1200)
  check('改键后 F5 不再触发检查', (await page.locator('.aw-suggestion').count()) === 0)
  await page.keyboard.press('F6')
  await page.waitForTimeout(1200)
  check('新键 F6 仍能触发检查', (await page.locator('.aw-suggestion').count()) > 0)

  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} passed`)
  if (passed !== results.length) process.exitCode = 1
} catch (e) {
  console.error('ERROR', e)
  process.exitCode = 1
} finally {
  await browser.close()
}
