import { zh } from './zh'
import { en } from './en'
import type { Lang } from '../types'

const dicts: Record<Lang, Record<string, string>> = { zh, en }

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = dicts[lang]?.[key] ?? dicts.en[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`%${k}`, String(v))
  }
  return s
}

export { zh, en }
