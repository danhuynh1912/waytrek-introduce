// Điều hướng trong /album (không thư viện định tuyến). Chế độ thử `?mock=1` (chỉ khi
// `npm run dev`) được giữ qua mọi lần điều hướng.

import { useEffect, useState } from 'react'
import { parseAlbumPath } from '../core/route.ts'
import type { AlbumRoute } from '../core/route.ts'

const EVENT = 'wt-album-navigate'

/** Chế độ thử chỉ có ở bản dev — bản build cho người dùng không bao giờ chạy API giả. */
export function isMockMode(): boolean {
  if (!import.meta.env.DEV) return false
  const p = new URLSearchParams(window.location.search)
  return p.get('mock') === '1' || window.location.pathname.replace(/\/+$/, '') === '/album/demo'
}

export function albumHref(path: string): string {
  if (!isMockMode()) return path
  return path + (path.includes('?') ? '&' : '?') + 'mock=1'
}

export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  const href = albumHref(path)
  if (opts.replace) window.history.replaceState(null, '', href)
  else window.history.pushState(null, '', href)
  window.scrollTo(0, 0)
  window.dispatchEvent(new Event(EVENT))
}

export function useAlbumRoute(): AlbumRoute {
  const [route, setRoute] = useState(() => parseAlbumPath(window.location.pathname))
  useEffect(() => {
    const sync = () => setRoute(parseAlbumPath(window.location.pathname))
    window.addEventListener('popstate', sync)
    window.addEventListener(EVENT, sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener(EVENT, sync)
    }
  }, [])
  return route
}
