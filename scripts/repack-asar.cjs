/**
 * 从已打包的 win-unpacked 中提取 app.asar，替换 dist 与源码为最新构建后重新打包。
 * 用途：在 electron-builder 因杀毒软件锁定临时 asar 而无法完整重打时，增量更新客户端代码。
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const asar = require('@electron/asar')

const ROOT = path.resolve(__dirname, '..')
const TARGET = process.argv[2] || path.join(ROOT, 'release-final', 'win-unpacked', 'resources', 'app.asar')
const STAGE = path.join(os.tmpdir(), 'aw-asar-stage-' + Date.now())

console.log('target:', TARGET)
fs.mkdirSync(STAGE, { recursive: true })
asar.extractAll(TARGET, STAGE)
console.log('extracted to', STAGE)

// 用最新 dist 覆盖（先清空旧的）
const distDst = path.join(STAGE, 'dist')
fs.rmSync(distDst, { recursive: true, force: true })
fs.cpSync(path.join(ROOT, 'dist'), distDst, { recursive: true })

// 用最新源码覆盖主进程与配置
for (const f of ['electron/main.cjs', 'electron/preload.cjs', 'package.json']) {
  fs.copyFileSync(path.join(ROOT, f), path.join(STAGE, f))
}

// 新 asar 写到临时文件后原子替换
const tmpAsar = TARGET + '.new'
asar.createPackage(STAGE, tmpAsar)
// 先尝试直接覆盖写入（Windows 下若目标仅被共享锁打开，仍可写入）
try {
  fs.copyFileSync(tmpAsar, TARGET)
  fs.rmSync(tmpAsar, { force: true })
} catch (e) {
  fs.rmSync(TARGET, { force: true })
  fs.renameSync(tmpAsar, TARGET)
}
console.log('repacked:', TARGET, (fs.statSync(TARGET).size / 1024 / 1024).toFixed(1) + 'MB')

// 清理 stage
fs.rmSync(STAGE, { recursive: true, force: true })
console.log('done')
