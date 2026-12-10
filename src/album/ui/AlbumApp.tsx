// /album — trình sửa album ảnh chuyến đi trên web (WayTrek spec/73 §6, D7 + D11: web
// trước app). Chunk tải lười. Cổng: đã đăng nhập + `shop_catalog_v2().enabled` + có
// sản phẩm album hiện với người này (bản nháp chỉ admin thấy — D3, C10).

import './album.css'
import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useTheme } from '@/hooks/useTheme'
import { useAuth, avatarUrl, displayName, signOut } from '@/shared/auth'
import { AuthDialog } from '@/shared/AuthDialog'
import type { AuthRequest } from '@/shared/AuthDialog'
import { Wordmark } from '@/shared/Wordmark'
import type { ShopCatalog, ShopProduct } from '../core/types.ts'
import { supabaseAlbumApi } from '../data/api.ts'
import type { AlbumApi } from '../data/api.ts'
import { Editor } from './Editor.tsx'
import { albumHref, isMockMode, navigate, useAlbumRoute } from './nav.ts'
import { OrderPage } from './OrderPage.tsx'
import { TripList } from './TripList.tsx'

export interface Gate {
  catalog: ShopCatalog
  product: ShopProduct
}

export default function AlbumApp() {
  const route = useAlbumRoute()
  const mock = isMockMode()
  const auth = useAuth()
  const [mode, toggleTheme] = useTheme()
  const [api, setApi] = useState<AlbumApi | null>(mock ? null : supabaseAlbumApi)
  const [authReq, setAuthReq] = useState<AuthRequest | null>(null)
  const [gate, setGate] = useState<Gate | 'closed' | 'error' | null>(null)
  const signedIn = mock || !!auth.session

  useEffect(() => {
    // Chế độ thử: chỉ bản dev mới có mã này (Vite bỏ nhánh khi build).
    if (import.meta.env.DEV && mock) {
      void import('../data/mock.ts').then((m) => {
        setApi(m.mockAlbumApi)
        if (window.location.pathname.replace(/\/+$/, '') === '/album/demo') navigate(`/album/${m.DEMO_RECORDING}`, { replace: true })
      })
    }
  }, [mock])

  useEffect(() => {
    // Album là dữ liệu riêng: không cho lập chỉ mục (kèm X-Robots-Tag ở `public/_headers`).
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.appendChild(robots)
    document.title = 'Album chuyến đi · WayTrek'
    return () => robots.remove()
  }, [])

  useEffect(() => {
    if (!api || !signedIn) return
    let alive = true
    api
      .catalog()
      .then((c) => {
        if (!alive) return
        const product = c.enabled ? c.products?.find((p) => p.kind === 'photo_album' && p.album) : undefined
        setGate(product ? { catalog: c, product } : 'closed')
      })
      .catch((e) => {
        console.error('album: đọc cửa hàng hỏng —', e)
        if (alive) setGate('error')
      })
    return () => {
      alive = false
    }
  }, [api, signedIn])

  const ready = mock || auth.ready
  let page
  if (!ready || !api) page = <div className="al-page"><div className="al-skel al-skel-title" /><div className="al-skel al-skel-row" /></div>
  else if (!signedIn) page = <SignIn onLogin={() => setAuthReq({ reason: 'Đăng nhập để làm album' })} />
  else if (gate === null) page = <div className="al-page"><div className="al-skel al-skel-title" /><div className="al-skel al-skel-row" /><div className="al-skel al-skel-row" /></div>
  else if (gate === 'error') page = <Message title="Chưa tải được" body="Kiểm tra mạng rồi tải lại." />
  else if (gate === 'closed') page = <Message title="Album chưa mở" body="Sắp có trên WayTrek." />
  else if (route.kind === 'list' || route.kind === 'demo') page = <TripList api={api} gate={gate} />
  else if (route.kind === 'editor') page = <Editor key={route.recordingId} api={api} gate={gate} recordingId={route.recordingId} />
  else if (route.kind === 'order') page = <OrderPage key={route.orderId} api={api} orderId={route.orderId} />
  else page = <Message title="Không thấy trang này" body="" />

  return (
    <div className={`al-app${route.kind === 'editor' ? ' is-editor' : ''}`}>
      {route.kind !== 'editor' ? <AlbumBar session={mock ? null : auth.session} mock={mock} mode={mode} onToggleTheme={toggleTheme} onLogin={() => setAuthReq({})} /> : null}
      {mock ? <div className="al-mock" role="status">Bản thử · dữ liệu giả</div> : null}
      {page}
      <AuthDialog request={authReq} onClose={() => setAuthReq(null)} />
    </div>
  )
}

function SignIn({ onLogin }: { onLogin: () => void }) {
  return (
    <main className="al-page al-center">
      <h1 className="al-h1">Album chuyến đi</h1>
      <p className="al-muted">Đăng nhập để làm album.</p>
      <button type="button" className="al-btn al-btn-primary" onClick={onLogin}>Đăng nhập</button>
    </main>
  )
}

export function Message({ title, body }: { title: string; body: string }) {
  return (
    <main className="al-page al-center">
      <h1 className="al-h1">{title}</h1>
      {body ? <p className="al-muted">{body}</p> : null}
      <a className="al-btn" href={albumHref('/album')} onClick={(e) => { e.preventDefault(); navigate('/album') }}>Về danh sách</a>
    </main>
  )
}

const Sun = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
)
const Moon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
)

export function ThemeButton({ mode, onToggle }: { mode: 'light' | 'dark'; onToggle: () => void }) {
  const label = mode === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'
  return (
    <button type="button" className="al-icon-btn" onClick={onToggle} aria-label={label} data-tip={label}>
      {mode === 'dark' ? <Sun /> : <Moon />}
    </button>
  )
}

function AlbumBar({ session, mock, mode, onToggleTheme, onLogin }: { session: Session | null; mock: boolean; mode: 'light' | 'dark'; onToggleTheme: () => void; onLogin: () => void }) {
  return (
    <header className="al-top">
      <a className="al-brand" href="/" aria-label="WayTrek — trang chủ">
        <Wordmark />
        <span className="al-brand-sub">Album</span>
      </a>
      <nav className="al-top-right">
        <ThemeButton mode={mode} onToggle={onToggleTheme} />
        {session ? (
          <button type="button" className="al-avatar" aria-label={`Đăng xuất ${displayName(session)}`} data-tip="Đăng xuất" onClick={() => void signOut()}>
            {avatarUrl(session) ? <img src={avatarUrl(session)!} alt="" referrerPolicy="no-referrer" /> : <span>{displayName(session).slice(0, 1).toUpperCase()}</span>}
          </button>
        ) : mock ? null : (
          <button type="button" className="al-btn al-btn-quiet" onClick={onLogin}>Đăng nhập</button>
        )}
      </nav>
    </header>
  )
}
