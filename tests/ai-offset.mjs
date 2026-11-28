import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.AW_URL || 'http://127.0.0.1:5173/'
const OUT = path.resolve('test-results')
fs.mkdirSync(OUT, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`[ai-offset] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ headless: true, channel: process.env.AW_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })

// mock AI：故意把 start/end 偏移 OFFSET 个字符，但给出正确的 original 原文
const OFFSET = 7
await page.addInitScript(() => {
  const existing = JSON.parse(localStorage.getItem('auto-writing-storage-v1') || '{}')
  existing.state = existing.state || {}
  existing.state.settings = {
    ...(existing.state.settings || {}),
    ai: {
      mode: 'custom', providerId: 'custom', baseUrl: 'https://mock.local/v1',
      apiKey: 'k', model: 'mock', temperature: 0.2, maxTokens: 1000, topP: 1,
      timeoutSec: 20, checkSystemPrompt: 'mock', chatSystemPrompt: 'mock',
      streamResponses: false, retryOnError: 0,
    },
    check: { ...(existing.state.settings?.check || {}), intervalSec: 3, enabled: true, scope: 'full', minChars: 2 },
  }
  existing.state.documents = [{
    id: 'welcome-doc', title: '错位测试',
    content: '## 小标题\n\n这里有一句非常非常严重的问题句子。',
    createdAt: Date.now(), updatedAt: Date.now(), wordCount: 30,
  }]
  existing.state.ui = { ...(existing.state.ui || {}), activeDocId: 'welcome-doc' }
  localStorage.setItem('auto-writing-storage-v1', JSON.stringify(existing))
})

await page.route('**/chat/completions', async (route) => {
  const body = JSON.parse(route.request().postData() || '{}')
  const isCheck = !!body.response_format
  let content
  if (isCheck) {
    // 原文片段 "非常非常" 真实位置由 mock 自己算，但报告时加上 OFFSET
    const issues = [{
      start: 0 + OFFSET, end: 4 + OFFSET, // 故意错误：真实应在 text 中的某处
      original: '**非常非常**', // AI 把 markdown 加粗标记也算进了原文
      replacement: '非常',
      category: 'wording', severity: 'high', message: '重复副词',
    }]
    content = JSON.stringify({ issues })
  } else {
    content = 'ok'
  }
  await route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }),
  })
})

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.ProseMirror')
  await page.keyboard.press('F5') // 立即全文检查
  await page.waitForTimeout(2500)

  const editorText = await page.locator('.ProseMirror').innerText()
  const marks = await page.locator('.aw-suggestion').count()
  check('产生标记', marks > 0, `marks=${marks}`)

  // 红色标记的文本必须是"非常非常"，而不是被偏移索引截到的其他内容
  const originals = await page.locator('.aw-suggestion').allInnerTexts()
  const marked = originals.join('|')
  check('标记落在正确原文上', marked.includes('非常非常'), `marked=${JSON.stringify(marked)}`)
  check('没有标记到错误位置', !/标题|这里有一/.test(marked), `editor=${JSON.stringify(editorText.slice(0, 40))}`)

  await page.screenshot({ path: path.join(OUT, '13-ai-offset.png') })
} catch (e) {
  check('测试执行完成', false, String(e))
} finally {
  await browser.close()
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} passed`)
if (passed !== results.length) process.exitCode = 1
