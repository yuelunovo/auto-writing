import type { DesktopAPI } from './types'

declare global {
  interface Window {
    awDesktop?: DesktopAPI
  }
}

export {}
