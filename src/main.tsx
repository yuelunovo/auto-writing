import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './index.css'
import { prepareDesktopState, useAppStore } from './store/useAppStore'

// PWA：移动端可添加到主屏幕并离线打开（开发模式不注册）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  registerSW({ immediate: true })
}

// 桌面端先读取 userData 中的状态再渲染，确保 zustand 用正确数据水合
async function boot() {
  if (window.awDesktop?.storeRead) {
    try { await useAppStore.persist.rehydrate() } catch { /* 回退默认状态 */ }
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

prepareDesktopState().then(boot).catch(boot)
