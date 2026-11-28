import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { health, mergePayload, pull, push, type SyncPayload } from './client'

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'ok' | 'error' | 'off'
  message?: string
  lastAt?: number
}

/** 三端同步 hook：按设置中的间隔自动 pull→merge→push，也可手动触发 */
export function useSync() {
  const settings = useAppStore((s) => s.settings.sync)
  const [status, setStatus] = useState<SyncStatus>({ state: settings.enabled ? 'idle' : 'off' })
  const busy = useRef(false)
  const dirty = useRef(false)

  useEffect(() => {
    const unsub = useAppStore.subscribe((s, prev) => {
      if (s.documents !== prev.documents || s.versions !== prev.versions || s.chats !== prev.chats) dirty.current = true
    })
    return unsub
  }, [])

  const syncNow = useCallback(async (announce = true): Promise<boolean> => {
    if (busy.current) return false
    if (!settings.enabled || !settings.endpoint) {
      if (announce) setStatus({ state: 'off', message: '同步未启用或未填写地址' })
      return false
    }
    busy.current = true
    if (announce) setStatus((s) => ({ ...s, state: 'syncing' }))
    try {
      const local = useAppStore.getState().getSyncPayload() as SyncPayload
      const remote = await pull(settings.endpoint, settings.apiKey)
      if (!remote.ok) throw new Error(remote.error || '拉取失败')
      const merged = mergePayload(local, remote.payload)
      const result = await push(settings.endpoint, settings.deviceId || 'desktop', merged!, settings.apiKey)
      if (!result.ok) throw new Error(result.error || '上传失败')
      if (result.payload) useAppStore.getState().applySyncPayload(result.payload)
      dirty.current = false
      setStatus({ state: 'ok', lastAt: Date.now() })
      return true
    } catch (e) {
      setStatus({ state: 'error', message: (e as Error).message })
      return false
    } finally {
      busy.current = false
    }
  }, [settings.enabled, settings.endpoint, settings.apiKey, settings.deviceId])

  const testConnection = useCallback(async () => {
    if (!settings.endpoint) return { ok: false, error: '请先填写服务地址' }
    return health(settings.endpoint, settings.apiKey)
  }, [settings.endpoint, settings.apiKey])

  useEffect(() => {
    if (!settings.enabled || !settings.endpoint) { setStatus({ state: 'off' }); return }
    setStatus({ state: 'idle' })
    dirty.current = true
    const ms = Math.max(10, settings.autoPullSec || 60) * 1000
    void syncNow(false)
    const timer = setInterval(() => { if (dirty.current) void syncNow(false) }, ms)
    return () => clearInterval(timer)
  }, [settings.enabled, settings.endpoint, settings.autoPullSec, syncNow])

  return { status, syncNow, testConnection }
}
