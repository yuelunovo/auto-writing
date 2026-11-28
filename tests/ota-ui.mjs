/* OTA 设置界面实测：注入模拟桌面 API，走检查 → 下载 → 安装全流程 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const OUT = path.resolve('test-results')
fs.mkdirSync(OUT, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })

await page.addInitScript(() => {
  const listeners = []
  window.__otaCalls = []
  window.__otaTicks = []
  window.awDesktop = {
    isElectron: true,
    platform: async () => 'win32',
    version: async () => '0.2.0',
    openExternal: async () => {},
    selectFile: async () => null,
    ota: {
      check: async () => {
        window.__otaCalls.push('check')
        return {
          ok: true, available: true, version: '0.3.0', current: '0.2.0',
          notes: '## 测试更新\n- 修复了若干问题',
          pageUrl: 'https://github.com/yuelunovo/auto-writing/releases',
          asset: { name: 'Auto Writing Setup 0.3.0.exe', size: 123456, url: 'https://example.com/setup.exe' },
        }
      },
      download: async () => {
        window.__otaCalls.push('download')
        for (const p of [25, 50, 75, 100]) {
          await new Promise((r) => setTimeout(r, 20))
          window.__otaTicks.push(p)
          listeners.forEach((cb) => cb({ received: p * 1234, total: 123456, percent: p }))
        }
        return { ok: true, file: { path: 'C:\\tmp\\Auto Writing Setup 0.3.0.exe', size: 123456, name: 'Auto Writing Setup 0.3.0.exe' } }
      },
      install: async () => { window.__otaCalls.push('install'); return { ok: true } },
      reveal: async () => { window.__otaCalls.push('reveal'); return { ok: true } },
      onProgress: (cb) => { listeners.push(cb); return () => listeners.splice(listeners.indexOf(cb), 1) },
    },
  }
})

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 15000 })

  // 启动自动检查应触发一次静默检查
  await page.waitForTimeout(600)
  check('启动时自动检查更新', await page.evaluate(() => window.__otaCalls.includes('check')))
  check('发现新版本有提示', await page.locator('.aw-toast').count() > 0)

  await page.locator('button[title="设置"], button[title="Settings"]').first().click()
  await page.waitForSelector('.fixed.z-50 nav')
  await page.locator('.fixed.z-50 nav button').filter({ hasText: /版本更新|Updates/ }).first().click()
  await page.waitForTimeout(250)

  const modal = page.locator('.fixed.z-50')
  const text = await modal.innerText()
  check('更新分类显示当前版本号', /0\.2\.0/.test(text), text.slice(0, 120).replace(/\n/g, '/'))
  check('更新设置说明齐全', await modal.locator('.aw-hint').count() >= 3)
  await page.screenshot({ path: path.join(OUT, '11-update-panel.png') })

  const checkBtn = modal.locator('button').filter({ hasText: /检查更新|Check for updates/ }).first()
  await checkBtn.click()
  await page.waitForTimeout(400)
  check('手动检查显示可用版本', (await modal.innerText()).includes('0.3.0'))
  check('出现下载按钮', await modal.locator('button').filter({ hasText: /下载并安装|Download and install/ }).count() > 0)

  await modal.locator('button').filter({ hasText: /下载并安装|Download and install/ }).first().click()
  await page.waitForTimeout(600)
  const ticks = await page.evaluate(() => window.__otaTicks)
  check('下载进度回调到 100%', ticks.at(-1) === 100, `ticks=${ticks.join(',')}`)
  check('出现安装按钮', await modal.locator('button').filter({ hasText: /立即安装|Install now/ }).count() > 0)
  check('下载完成状态可见', (await modal.innerText()).includes('已下载，准备安装'))
  await page.screenshot({ path: path.join(OUT, '12-update-downloaded.png') })

  await modal.locator('button').filter({ hasText: /立即安装|Install now/ }).first().click()
  await page.waitForTimeout(300)
  check('安装调用已触发', await page.evaluate(() => window.__otaCalls.includes('install')))

  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} passed`)
  if (passed !== results.length) process.exitCode = 1
} catch (e) {
  console.error('ERROR', e)
  process.exitCode = 1
} finally {
  await browser.close()
}
