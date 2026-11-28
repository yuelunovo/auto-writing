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
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const a = await ctxA.newPage()
const b = await ctxB.newPage()

async function enableSync(page, deviceId) {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror')
  await page.evaluate((id) => {
    const k = 'auto-writing-storage-v1'
    const raw = localStorage.getItem(k)
    const s = raw ? JSON.parse(raw) : { state: {}, version: 0 }
    s.state.settings = s.state.settings || {}
    s.state.settings.sync = { enabled: true, endpoint: 'http://127.0.0.1:8787', apiKey: '', deviceId: id, autoPullSec: 10, lastSyncAt: null }
    localStorage.setItem(k, JSON.stringify(s))
  }, deviceId)
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror')
}

try {
  await enableSync(a, 'device-A')
  await enableSync(b, 'device-B')
  await a.waitForTimeout(2500)
  await b.waitForTimeout(2500)

  // A 写文档 → 触发同步
  await a.locator('.ProseMirror').click()
  await a.keyboard.press('Control+End')
  await a.keyboard.type('\n\n【设备A】这是从桌面端写入的同步测试内容。')
  await a.waitForTimeout(1500)
  await a.getByTitle('设置').click()
  await a.locator('.fixed.z-50 nav button').filter({ hasText: '三端同步' }).first().click()
  await a.getByRole('button', { name: '立即同步', exact: true }).click()
  await a.waitForTimeout(1200)
  check('设备A 同步成功', (await a.locator('.fixed.z-50').innerText()).includes('已同步') || (await a.locator('.fixed.z-50').innerText()).includes('同步服务正常'))
  await a.locator('.fixed.z-50 button[title="关闭"]').click()

  // B 手动同步 → 应看到 A 的内容
  await b.getByTitle('设置').click()
  await b.locator('.fixed.z-50 nav button').filter({ hasText: '三端同步' }).first().click()
  await b.getByRole('button', { name: '立即同步', exact: true }).click()
  await b.waitForTimeout(1500)
  await b.locator('.fixed.z-50 button[title="关闭"]').click()
  const bText = await b.locator('.ProseMirror').innerText()
  check('设备B 收到设备A 的文档', bText.includes('【设备A】'), bText.slice(-100))

  // B 写回 → A 再同步应收到
  await b.locator('.ProseMirror').click()
  await b.keyboard.press('Control+End')
  await b.keyboard.type('\n【设备B】移动端回复内容。')
  await b.waitForTimeout(1200)
  await b.getByTitle('设置').click()
  await b.locator('.fixed.z-50 nav button').filter({ hasText: '三端同步' }).first().click()
  await b.getByRole('button', { name: '立即同步', exact: true }).click()
  await b.waitForTimeout(1200)
  await b.locator('.fixed.z-50 button[title="关闭"]').click()

  await a.getByTitle('设置').click()
  await a.locator('.fixed.z-50 nav button').filter({ hasText: '三端同步' }).first().click()
  await a.getByRole('button', { name: '立即同步', exact: true }).click()
  await a.waitForTimeout(1200)
  await a.locator('.fixed.z-50 button[title="关闭"]').click()
  const aText = await a.locator('.ProseMirror').innerText()
  check('设备A 收到设备B 的回复', aText.includes('【设备B】'), aText.slice(-100))
  await b.screenshot({ path: path.join(OUT, '11-sync-device-b.png') })

  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} passed`)
  if (passed !== results.length) process.exitCode = 1
} catch (e) {
  console.error('ERROR', e)
  process.exitCode = 1
} finally {
  await browser.close()
}
