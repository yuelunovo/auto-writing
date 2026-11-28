import { chromium } from 'playwright'

const BASE = process.env.AW_BASE || 'http://127.0.0.1:5173'
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await page.goto(BASE)
await page.evaluate(() => localStorage.clear())
await page.reload()
await page.waitForTimeout(1200)

console.log('初始标记数:', await page.locator('.aw-suggestion').count())

await page.locator('.ProseMirror').click()
await page.keyboard.press('F5')
await page.waitForTimeout(2500)

const details = await page.evaluate(() => {
  const out = []
  for (const el of document.querySelectorAll('.aw-suggestion')) {
    const id = el.getAttribute('data-suggestion-id')
    const fix = document.querySelector(`.aw-suggestion-fix[data-suggestion-id="${CSS.escape(id)}"]`)
    out.push({
      original: JSON.stringify(el.textContent),
      replacement: fix ? JSON.stringify(fix.textContent) : null,
      title: el.getAttribute('title'),
    })
  }
  return out
})
console.log('F5 后标记数:', details.length)
for (const d of details) console.log(JSON.stringify(d))

await page.screenshot({ path: 'test-results/10-welcome-repro.png', fullPage: false })
await browser.close()
