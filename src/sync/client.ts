import type { Settings } from '../types'

export interface SyncPayload {
  settings: (Settings & { __syncedAt?: number }) | null
  documents: unknown[]
  versions: unknown[]
  checkLogs: unknown[]
  chats: Record<string, unknown[]>
}

export interface SyncState {
  ok: boolean
  updatedAt: number
  payload: SyncPayload | null
  error?: string
}

const idx = (list: unknown[] = []) => new Map((list as { id: string }[]).map((x) => [x.id, x]))

/** 与服务端一致的合并策略：按 id + 时间戳，双方内容都保留 */
export function mergePayload(local: SyncPayload | null, remote: SyncPayload | null): SyncPayload | null {
  if (!local) return remote
  if (!remote) return local
  const mergeList = (a: unknown[], b: unknown[]) => {
    const m = idx(a)
    for (const item of b as { id: string; updatedAt?: number; createdAt?: number }[]) {
      const old = m.get(item.id) as { updatedAt?: number; createdAt?: number } | undefined
      if (!old || (item.updatedAt || item.createdAt || 0) >= (old.updatedAt || old.createdAt || 0)) m.set(item.id, item)
    }
    return [...m.values()]
  }
  const chats: Record<string, unknown[]> = { ...(local.chats || {}) }
  for (const [docId, msgs] of Object.entries(remote.chats || {})) {
    const m = idx(chats[docId] || [])
    for (const msg of msgs as { id: string; createdAt?: number }[]) {
      const old = m.get(msg.id) as { createdAt?: number } | undefined
      if (!old || (msg.createdAt || 0) >= (old.createdAt || 0)) m.set(msg.id, msg)
    }
    chats[docId] = [...m.values()]
  }
  return {
    settings: ((remote.settings?.__syncedAt || 0) >= (local.settings?.__syncedAt || 0) ? remote.settings : local.settings),
    documents: mergeList(local.documents, remote.documents),
    versions: mergeList(local.versions, remote.versions),
    checkLogs: mergeList(local.checkLogs, remote.checkLogs),
    chats,
  }
}

export async function health(endpoint: string, apiKey?: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(new URL('/api/health', endpoint).toString(), {
      headers: apiKey ? { 'X-Api-Key': apiKey } : {},
      signal: AbortSignal.timeout(8000),
    })
    const j = await r.json()
    return { ok: !!j.ok, error: j.error }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export async function pull(endpoint: string, apiKey?: string): Promise<SyncState> {
  try {
    const r = await fetch(new URL('/api/state', endpoint).toString(), {
      headers: apiKey ? { 'X-Api-Key': apiKey } : {},
      signal: AbortSignal.timeout(15000),
    })
    const j = await r.json()
    if (!r.ok || !j.ok) return { ok: false, updatedAt: 0, payload: null, error: j.error || `HTTP ${r.status}` }
    return { ok: true, updatedAt: j.updatedAt || 0, payload: j.payload || null }
  } catch (e) {
    return { ok: false, updatedAt: 0, payload: null, error: (e as Error).message }
  }
}

export async function push(endpoint: string, deviceId: string, payload: SyncPayload, apiKey?: string): Promise<SyncState> {
  try {
    const r = await fetch(new URL('/api/state', endpoint).toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-Api-Key': apiKey } : {}) },
      body: JSON.stringify({ deviceId, payload }),
      signal: AbortSignal.timeout(20000),
    })
    const j = await r.json()
    if (!r.ok || !j.ok) return { ok: false, updatedAt: 0, payload: null, error: j.error || `HTTP ${r.status}` }
    return { ok: true, updatedAt: j.updatedAt || 0, payload: j.payload || null }
  } catch (e) {
    return { ok: false, updatedAt: 0, payload: null, error: (e as Error).message }
  }
}
