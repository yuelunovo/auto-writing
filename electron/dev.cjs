/* 开发模式启动 Electron：设置环境变量后加载主进程 */
process.env.AW_ELECTRON_DEV = '1'
require('./main.cjs')
