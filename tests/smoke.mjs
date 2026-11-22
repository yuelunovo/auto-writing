import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const OUT = path.resolve('test-results')
fs.mkdirSync(OUT, { recursive: true })

const log = (...a) => console.log('[smoke]', ...a)
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`) })

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror', { timeout: 15000 })
  check('页面加载 + 编辑器挂载', true)
  await page.screenshot({ path: path.join(OUT, '01-desktop.png'), fullPage: false })

  const left = await page.locator('aside').count()
  check('三栏布局（左右侧栏）', left >= 2, `aside=${left}`)

  // 写入含明显错误的文本
  await page.locator('.ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('\n这是一个测试文本。这个文本有的的重复和非常非常严重的错误，teh quick brown fox jumped over teh lazy dog. 这是最后一句。')
  await page.waitForTimeout(13000)

  const marks = await page.locator('.aw-suggestion').count()
  const fixes = await page.locator('.aw-suggestion-fix').count()
  check('定时检查产生红色标记', marks > 0, `marks=${marks}`)
  check('定时检查产生绿色建议', fixes > 0, `fixes=${fixes}`)
  await page.screenshot({ path: path.join(OUT, '02-suggestions.png') })

  // F2 接受全部
  await page.keyboard.press('F2')
  await page.waitForTimeout(500)
  const after = await page.locator('.aw-suggestion').count()
  check('F2 接受全部后标记清空', after === 0, `after=${after}`)
  const body = await page.locator('.ProseMirror').innerText()
  check('接受后新增文本被修正', body.includes('这个文本有的重复和非常严重的错误') && body.includes('the quick brown fox'), body.slice(-90))

  // 保存历史版本
  const saveBtn = page.getByTitle('保存版本').first()
  if (await saveBtn.count()) {
    await saveBtn.click()
    await page.waitForTimeout(300)
    const versions = await page.locator('aside').first().locator('text=手动').count()
    check('历史版本保存', versions > 0, `manual=${versions}`)
  }

  // AI 对话（离线）
  const quick = page.locator('aside').last().getByRole('button', { name: '修改建议' })
  if (await quick.count()) {
    await quick.click()
    await page.waitForTimeout(1000)
    const chat = await page.locator('aside').last().innerText()
    check('AI 对话返回建议', chat.includes('离线审阅结果') || chat.includes('Offline'), chat.slice(-160))
    await page.screenshot({ path: path.join(OUT, '06-chat.png') })
  } else {
    check('AI 对话返回建议', false, 'quick action not found')
  }

  // 源码模式
  await page.getByTitle('源码模式').click()
  await page.waitForSelector('.aw-source', { timeout: 5000 })
  check('Markdown 源码模式', true)
  await page.screenshot({ path: path.join(OUT, '03-source-preview.png') })
  await page.getByTitle('所见即所得').click()
  await page.waitForTimeout(400)

  // 设置 + 语言切换
  await page.getByTitle('设置').click()
  await page.waitForSelector('text=设置', { timeout: 5000 })
  await page.locator('select').first().selectOption('en')
  await page.waitForTimeout(300)
  const enUI = await page.locator('body').innerText()
  check('中英文界面切换', enUI.includes('Interface language') && enUI.includes('Smart Check'))
  await page.screenshot({ path: path.join(OUT, '04-settings-en.png') })
  await page.locator('select').first().selectOption('zh')
  await page.locator('.fixed.z-50 button[title="关闭"]').click()
  await page.waitForTimeout(200)

  // 移动端布局
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(OUT, '05-mobile.png') })
  check('移动端布局渲染', true)

  // 移动端设置面板
  await page.locator('header button[title="设置"]').click().catch(async () => {
    await page.getByTitle('设置').first().click()
  })
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(OUT, '07-mobile-settings.png') })
  check('移动端设置面板可用', await page.locator('text=界面语言').count() > 0)
  await page.locator('.fixed.z-50 button[title="关闭"]').click()

  check('无 JS 运行时错误', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (e) {
  check('冒烟测试执行完成', false, String(e))
  await page.screenshot({ path: path.join(OUT, 'error.png') }).catch(() => {})
} finally {
  await browser.close()
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n[smoke] ${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exitCode = 1
