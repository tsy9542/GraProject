// 網站重新部署後，打包檔的檔名會改變。已開啟的分頁再去載入舊檔名就會失敗，
// 這時自動重新整理一次，改拿新版；同一個分頁只重試一次，避免無限重新整理。
import { lazy, type ComponentType } from 'react'

const KEY = 'gp-chunk-reload'

export function isChunkError(err: unknown) {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(text)
}

export function reloadOnce() {
  try {
    if (sessionStorage.getItem(KEY)) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    return false
  }
  window.location.reload()
  return true
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithReload<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await factory()
      try { sessionStorage.removeItem(KEY) } catch { /* 忽略 */ }
      return mod
    } catch (err) {
      if (isChunkError(err) && reloadOnce()) return new Promise<{ default: T }>(() => {})
      throw err
    }
  })
}
