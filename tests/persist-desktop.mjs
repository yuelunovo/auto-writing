/* 桌面端配置持久化 + 零操作自动更新实测
 * 注入完整桌面 API（含 storeRead/storeWrite），验证：
 *  1. 设置变更写入用户数据文件，而非 localStorage
 *  2. 模拟换端口（localStorage 清空）后重新加载，设置仍从文件恢复
 *  3. autoInstall 开启时自动 check→download→install，全程无点击
 */
import { chromium } from 'playwright'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })

await page.addInitScript(() => {
  window.__fileStore = sessionStorage.getItem('__mockFileStore')
  window.__otaCalls = []
  window.awDesktop = {
    isElectron: true,
    platform: async () => 'win32',
    version: async () => '0.2.1',
    openExternal: async () => {},
    selectFile: async () => null,
    storeRead: async () => window.__fileStore,
    storeWrite: async (v) => { window.__fileStore = v; sessionStorage.setItem('__mockFileStore', v || ''); return true },
    ota: {
      check: async () => {
        window.__otaCalls.push('check')
        return {
          ok: true, available: true, version: '0.3.0', current: '0.2.1',
          notes: '## 测试\n- 自动更新',
          pageUrl: 'https://github.com/yuelunovo/auto-writing/releases',
          asset: { name: 'Auto Writing Setup 0.3.0.exe', size: 1234, url: 'https://example.com/s.exe' },
        }
      },
      download: async () => { window.__otaCalls.push('download'); return { ok: true, file: { path: 'C:\\tmp\\s.exe', size: 1234 } } },
      install: async () => { window.__otaCalls.push('install'); return { ok: true } },
      reveal: async () => ({ ok: true }),
      onProgress: () => () => {},
    },
  }
})

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 15000 })
  await page.waitForTimeout(500)

  // 3. 零操作自动更新：默认 autoInstall=true，启动应自动 check→download→install
  const calls = await page.evaluate(() => window.__otaCalls)
  check('自动更新触发检查', calls.includes('check'), JSON.stringify(calls))
  check('自动更新触发下载（无需点击）', calls.includes('download'))
  check('自动更新触发安装（无需点击）', calls.includes('install'))

  // 1. 打开设置 → 版本更新 → 关闭 autoInstall（产生明确状态变更）
  await page.locator('button[title="设置"], button[title="Settings"]').first().click()
  await page.waitForSelector('.fixed.z-50 nav')
  await page.locator('.fixed.z-50 nav button').filter({ hasText: /版本更新|Updates/ }).first().click()
  await page.waitForTimeout(250)
  const switchBtn = page.locator('.aw-switch').filter({ has: page.locator(':scope') }).nth(1)
  // 版本更新分类里有 2 个开关：autoCheck(0)、autoInstall(1)
  const switches = page.locator('.aw-switch')
  const swCount = await switches.count()
  check('版本更新面板含自动更新开关', swCount >= 2, `switch count=${swCount}`)
  if (swCount >= 2) {
    await switches.nth(1).click() // autoInstall: true -> false
    await page.waitForTimeout(500)
  }
  const fileStoreAfter = await page.evaluate(() => window.__fileStore || '')
  check('设置变更写入用户数据文件', fileStoreAfter.includes('"autoInstall":false'), String(fileStoreAfter.length))
  const lsAfter = await page.evaluate(() => localStorage.getItem('auto-writing-storage-v1') || '')
  check('状态未写入 localStorage（避免换端口丢失）', !lsAfter.includes('"autoInstall":false'))

  // 2. 模拟换端口：localStorage 清空后重新加载，设置仍从文件恢复
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 15000 })
  await page.waitForTimeout(500)
  await page.locator('button[title="设置"], button[title="Settings"]').first().click()
  await page.waitForSelector('.fixed.z-50 nav')
  await page.locator('.fixed.z-50 nav button').filter({ hasText: /版本更新|Updates/ }).first().click()
  await page.waitForTimeout(250)
  const restoredSwitch = await page.locator('.aw-switch').nth(1).getAttribute('data-on')
  check('换端口后 autoInstall 从文件恢复为 false', restoredSwitch === 'false', `data-on=${restoredSwitch}`)

  await page.screenshot({ path: 'test-results/13-auto-update.png' })
} catch (e) {
  console.error('ERROR', e.message)
  check('测试执行无异常', false, e.message)
} finally {
  await browser.close()
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} passed`)
process.exit(passed === results.length ? 0 : 1)
