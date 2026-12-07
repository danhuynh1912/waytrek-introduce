import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/shared/config'
import { PLAY_URL, STORE_URL } from '@/shared/links'
import { detectPlatform } from '@/shared/platform'
import {
  type ModelInfo,
  type ModelSummary,
  modelArPage,
  modelPackageFunction,
  modelSchemeLink,
  packageFile,
  parseModelInfo,
  startDateVn,
  summarizePackage,
} from './core'
import './model.css'

// Trang `/M/<MÃ>` (WayTrek spec/70 §2.2, §11): người cầm mô hình quét QR trên đế.
// Không theo công tắc cửa hàng (C15) — Edge Function `model-package` chỉ kiểm trạng
// thái mô hình. Tên / ngày / ảnh chỉ có khi CHỦ mô hình bật. Chưa dịch (cùng nhóm /j/).
// Camera soi là trang tĩnh riêng (`public/ar/model.html`, MindAR): trang này không
// kéo three.js / MindAR theo.

const TIMEOUT_MS = 20_000

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'closed'; info: ModelInfo }
  | { kind: 'ready'; info: Extract<ModelInfo, { status: 'ready' }>; summary: ModelSummary }

async function fetchJson(url: string, init: RequestInit = {}): Promise<{ status: number; body: unknown }> {
  // Mạng yếu không được thành xoay vô hạn: mỗi lời gọi có trần.
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    const body = await res.json().catch(() => null)
    return { status: res.status, body }
  } finally {
    clearTimeout(timer)
  }
}

async function load(code: string): Promise<State> {
  const fn = await fetchJson(modelPackageFunction(SUPABASE_URL, code), {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  })
  if (fn.status >= 500) throw new Error(`model-package HTTP ${fn.status}`)
  const info = parseModelInfo(fn.body, fn.status)
  if (info.status !== 'ready') return { kind: 'closed', info }
  const pkg = await fetchJson(packageFile(info.packageUrl, 'model.json'))
  if (pkg.status !== 200) throw new Error(`model.json HTTP ${pkg.status}`)
  return { kind: 'ready', info, summary: summarizePackage(pkg.body) }
}

const CLOSED_TEXT: Record<string, string> = {
  not_found: 'Không tìm thấy mô hình này.',
  building: 'Mô hình đang được dựng.',
  cancelled: 'Mô hình này không còn hiển thị.',
  revoked: 'Mô hình này không còn hiển thị.',
}

const vnNumber = (n: number, digits = 0) =>
  n.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export default function ModelPage({ code }: { code: string | null }) {
  const platform = detectPlatform(navigator.userAgent)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [viewing, setViewing] = useState<number | null>(null)

  // setState chỉ chạy khi lời gọi xong (bất đồng bộ), không chạy đồng bộ trong effect.
  const fetchModel = useCallback(() => {
    if (!code) return
    load(code).then(setState, (e: unknown) => {
      console.error('WayTrek /M/: không tải được mô hình', code, e)
      setState({ kind: 'error' })
    })
  }, [code])

  const retry = () => {
    setState({ kind: 'loading' })
    fetchModel()
  }

  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.appendChild(robots)
    fetchModel()
    return () => robots.remove()
  }, [fetchModel])

  useEffect(() => {
    document.title = state.kind === 'ready' && state.summary.trail
      ? `${state.summary.trail} · Mô hình WayTrek`
      : 'Mô hình núi · WayTrek'
  }, [state])

  if (!code) return <Notice text="Mã mô hình không đúng." />
  if (state.kind === 'loading') return <Skeleton />
  if (state.kind === 'error') {
    return (
      <Notice text="Không tải được mô hình.">
        <button className="model-secondary" type="button" onClick={retry}>Thử lại</button>
      </Notice>
    )
  }
  if (state.kind === 'closed') return <Notice text={CLOSED_TEXT[state.info.status]} />

  const { summary: s, info } = state
  const date = startDateVn(info.startAt)
  const photos = info.photos
  return (
    <main className="model wt-dark">
      <div className="model-wrap">
        <p className="model-brand">Mô hình núi in 3D</p>
        <h1 className="model-title">{s.trail || 'Mô hình WayTrek'}</h1>
        {(s.peakM != null || s.place) && (
          <p className="model-sub">
            {[s.peakM != null ? `${vnNumber(s.peakM)} m` : null, s.place].filter(Boolean).join(' · ')}
          </p>
        )}
        {(info.printedName || date) && (
          <p className="model-who">{[info.printedName, date].filter(Boolean).join(' · ')}</p>
        )}
        <div className="model-stats">
          {s.distanceKm != null && (
            <div><b>{vnNumber(s.distanceKm, 1)}</b><span>km</span></div>
          )}
          {s.gainText && <div><b>{s.gainText.replace(/\s*m$/i, '')}</b><span>m leo</span></div>}
          {s.pois.length > 0 && <div><b>{s.pois.length}</b><span>điểm trên đường</span></div>}
        </div>
        {photos.length > 0 && (
          <>
            <h2 className="model-h2">Ảnh của chuyến</h2>
            <div className="model-grid">
              {photos.map((p, i) => (
                <button key={p.id} type="button" onClick={() => setViewing(i)} aria-label={`Ảnh ${i + 1}`}>
                  <img src={p.thumb} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          </>
        )}
        {s.pois.length > 0 && (
          <>
            <h2 className="model-h2">Điểm trên đường đi</h2>
            <div className="model-pois">
              {s.pois.map((p, i) => (
                <div key={i}><b>{p.name}</b><span>{p.cat}</span></div>
              ))}
            </div>
          </>
        )}
        <div className="model-store">
          {platform !== 'android' && (
            <a href={STORE_URL} data-tip="Tải WayTrek cho iPhone">App Store</a>
          )}
          {platform !== 'ios' && (
            <a href={PLAY_URL} data-tip="Tải WayTrek cho điện thoại Android">CH Play</a>
          )}
        </div>
      </div>
      <div className="model-cta">
        <div className="model-cta-row">
          {platform === 'ios' && (
            <a className="model-secondary" href={modelSchemeLink(code)} data-tip="Đã cài app thì soi trong WayTrek">
              Mở trong WayTrek
            </a>
          )}
          <a className="model-primary" href={modelArPage(code)} data-tip="Bật camera, hướng vào dải chữ trên đế">
            Soi mô hình
          </a>
        </div>
      </div>
      {viewing != null && photos[viewing] && (
        <div className="model-viewer" role="dialog" aria-label="Ảnh của chuyến" onClick={() => setViewing(null)}>
          <img src={photos[viewing].medium} alt="" />
        </div>
      )}
    </main>
  )
}

function Notice({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <main className="model model-notice wt-dark">
      <p className="model-lead">{text}</p>
      {children}
      <a className="model-link" href="/">WayTrek</a>
    </main>
  )
}

/** Khung xương đúng chỗ tiêu đề + hàng số — chờ nội dung không dùng vòng xoay. */
function Skeleton() {
  return (
    <main className="model wt-dark" aria-busy="true">
      <div className="model-wrap">
        <span className="model-bone" style={{ width: 120, height: 14 }} />
        <span className="model-bone" style={{ width: '70%', height: 36, marginTop: 18 }} />
        <span className="model-bone" style={{ width: '45%', height: 16, marginTop: 10 }} />
        <span className="model-bone" style={{ width: '100%', height: 58, marginTop: 24 }} />
      </div>
    </main>
  )
}
