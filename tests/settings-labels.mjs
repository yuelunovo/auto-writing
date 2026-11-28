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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } })

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 15000 })

  const openSettings = async () => {
    await page.locator('button[title="设置"], button[title="Settings"]').first().click()
    await page.waitForSelector('.fixed.z-50 nav', { timeout: 5000 })
  }
  const pickCheck = async () => {
    await page.locator('.fixed.z-50 nav button').filter({ hasText: /智能检查|Smart Check/ }).first().click()
    await page.waitForTimeout(250)
  }

  await openSettings()
  await pickCheck()

  const nav = page.locator('.fixed.z-50 nav')
  const navWide = await nav.innerText()
  check('宽屏分类导航显示文字', /常规|General/.test(navWide) && /智能检查|Auto-check/.test(navWide), navWide.replace(/\n/g, '/'))
  check('分类按钮文字实际可见', await nav.locator('button').nth(2).locator('span').isVisible())

  const hintsWide = await page.locator('.fixed.z-50 .aw-hint').allInnerTexts()
  check('检查分类补全说明文字', hintsWide.length >= 12, `hints=${hintsWide.length}`)
  check('说明内容正确', hintsWide.some((h) => /新增文本|newly written text/i.test(h)))
  check('提示文字可见', await page.locator('.fixed.z-50 .aw-hint').first().isVisible())
  await page.screenshot({ path: path.join(OUT, '08-settings-hints-wide.png') })

  // 用户截图对应的窄窗口宽度
  await page.setViewportSize({ width: 525, height: 900 })
  await page.waitForTimeout(400)
  const navNarrow = await nav.innerText()
  check('窄屏分类导航仍显示文字', /智能检查|Auto-check/.test(navNarrow), navNarrow.replace(/\n/g, '/'))
  check('窄屏分类按钮文字可见', await nav.locator('button').nth(2).locator('span').isVisible())
  check('窄屏说明文字仍可见', await page.locator('.fixed.z-50 .aw-hint').first().isVisible())
  await page.screenshot({ path: path.join(OUT, '09-settings-hints-narrow.png') })

  // 英文界面
  await page.setViewportSize({ width: 1600, height: 950 })
  await page.waitForTimeout(300)
  await page.locator('.fixed.z-50 nav button').filter({ hasText: /常规|General/ }).first().click()
  await page.waitForTimeout(200)
  await page.locator('.fixed.z-50 select').first().selectOption('en')
  await page.waitForTimeout(300)
  await pickCheck()
  const hintsEn = await page.locator('.fixed.z-50 .aw-hint').allInnerTexts()
  check('英文界面说明文字齐全', hintsEn.length >= 12 && hintsEn.some((h) => /newly written text/i.test(h)), `hints=${hintsEn.length}`)
  await page.screenshot({ path: path.join(OUT, '10-settings-hints-en.png') })

  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} passed`)
  if (passed !== results.length) process.exitCode = 1
} catch (e) {
  console.error('ERROR', e)
  process.exitCode = 1
} finally {
  await browser.close()
}
