// CHẾ ĐỘ THỬ (chỉ `npm run dev` — `import.meta.env.DEV`): cùng giao diện `AlbumApi`
// nhưng chạy trong bộ nhớ, để nhìn trình sửa / đặt in / trang in mà không cần máy chủ.
// Bản nháp viết tay THEO HỢP ĐỒNG spec/73 §11.2, ảnh là 5 ảnh của chủ dự án ở
// `public/J/TCN0509/img/`. Các thao tác "máy chủ" ở đây là giả lập thô — KHÔNG phải
// luật của engine (engine thật là Edge Function `album`).

import { paymentRefCheckChar, PAYMENT_REF_ALPHABET } from '../core/vietqr.ts'
import type { AlbumDraft, AlbumLayout, LayoutBody, MyDraftSummary, MyTrip, PhotoMeta, PoolPhoto, ShopCatalog, ShopOrder } from '../core/types.ts'
import { AlbumError } from './api.ts'
import type { AlbumApi, FnAction, PreparedPhoto } from './api.ts'
import { DEMO_BBOX, DEMO_PROFILE, DEMO_SNAPS, DEMO_TOTAL_KM, DEMO_TRACK } from './demo-trip.ts'
import layoutV1 from './layout-v1.mock.json'

export const DEMO_RECORDING = '3c1a7d2e-5b6f-4a8e-9c0d-1e2f3a4b5c6d'
const PRODUCT = '0d3f6a2b-1c4e-4f5a-8b9c-7d6e5f4a3b2c'
const SNAP_KEYS = ['s_ta1917', 's_ta0639', 's_ta0648', 's_ta0708', 's_ta1513']

const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms))
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

function metaOf(i: number, caption = ''): PhotoMeta {
  const s = DEMO_SNAPS[i]
  const [d, t] = s.at.split(' ')
  return { time: t, day: d.replace('/', '.'), km: s.km, frac: s.frac, elev: s.elev, lat: s.lat, lon: s.lon, caption, lowres_ack: false }
}

function demoLayout(): AlbumLayout {
  const photos: Record<string, PhotoMeta> = {}
  SNAP_KEYS.forEach((k, i) => (photos[k] = metaOf(i)))
  photos[SNAP_KEYS[0]].caption = 'Xuất phát'
  photos[SNAP_KEYS[3]].lowres_ack = true
  photos[SNAP_KEYS[4]].lowres_ack = true
  const auto = { title: 'TÀ CHÌ NHÙ', line2: 'DANH HUỲNH · 05–06.09.2026', line3: '2.979 m · 12,5 km' }
  return {
    v: 1, layout_version: 1, tz: 'Asia/Ho_Chi_Minh',
    cover: { style: 'map', ...auto, auto },
    stats: { distance_km: '12,5', gain_m: '2.125', hours: '30', date_range: '05–06.09.2026', peak_m: '2.979', summit_at: '06:39', summit_day: '06.09.2026' },
    profile: DEMO_PROFILE,
    track_bbox: DEMO_BBOX as [number, number, number, number],
    chapters: [
      { n: 1, title: 'NGÀY 1 · 05.09.2026', range: '09:17 → 09:17', count: 1, from_frac: 0, to_frac: 0.42, note: 'Xuất phát từ Trạm Tấu.' },
      { n: 2, title: 'NGÀY 2 · 06.09.2026', range: '06:39 → 15:13', count: 4, from_frac: 0.42, to_frac: 1, note: 'Bình minh trên đỉnh.' },
    ],
    spreads: [
      { id: 'sp_map', pages: ['map', 'index'] },
      { id: 'sp_ch1', pages: ['chapter', 'big'], chapter: 1, frames: [{ slot: 'R.a', photo: SNAP_KEYS[0], crop: { cx: 0.5, cy: 0.5, zoom: 1 } }] },
      { id: 'sp_ch2', pages: ['chapter', 'pair'], chapter: 2, frames: [{ slot: 'R.a', photo: SNAP_KEYS[1] }, { slot: 'R.b', photo: SNAP_KEYS[2] }], texts: { 'R.head': 'Bình minh trên đỉnh' } },
      { id: 'sp_top', pages: ['summit', 'summit_stats'], frames: [{ slot: 'L.a', photo: SNAP_KEYS[3] }] },
      { id: 'sp_pan', spread: 'pano', frames: [{ slot: 'S.a', photo: SNAP_KEYS[4], crop: { cx: 0.5, cy: 0.55, zoom: 1 } }] },
      { id: 'sp_end', pages: ['profile', 'end'] },
    ],
    photos,
  }
}

function demoPool(): PoolPhoto[] {
  return SNAP_KEYS.map((key, i) => ({
    key, source: 'snapshot' as const, ref_id: `00000000-0000-4000-8000-00000000000${i + 1}`, path: null,
    width: 800, height: 800, captured_at: isoOf(DEMO_SNAPS[i].at), uploaded: true,
  }))
}

function isoOf(at: string): string {
  const [d, t] = at.split(' ')
  const [dd, mm] = d.split('/')
  return `2026-${mm}-${dd}T${t}:00+07:00`
}

const local = new Map<string, string>() // khoá ảnh thư viện → object URL (chỉ trong phiên này)
let draft: AlbumDraft | null = null
const orders = new Map<string, ShopOrder>()

function bump(layout: AlbumLayout): AlbumDraft {
  if (!draft) throw new AlbumError('draft_not_found', 'Chưa có nháp')
  draft = { ...draft, rev: draft.rev + 1, layout: clone(layout), touched_at: new Date().toISOString() }
  return clone(draft)
}

function newRef(): string {
  let body = ''
  for (let i = 0; i < 6; i++) body += PAYMENT_REF_ALPHABET[Math.floor(Math.random() * 32)]
  return `WT${body}${paymentRefCheckChar(body)}`
}

const fmtTime = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const fmtDay = (d: Date) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`

export const mockAlbumApi: AlbumApi = {
  mock: true,

  async catalog(): Promise<ShopCatalog> {
    await delay()
    return {
      enabled: true, payment_auto: false, hold_hours: 72,
      ship_fees: { north: 30000, central: 35000, south: 40000 },
      album_back_quote: 'Một nơi lưu giữ cho thế hệ sau được thấy',
      provinces: [
        { code: 'ha-noi', name: 'Hà Nội', region: 'north' }, { code: 'lao-cai', name: 'Lào Cai', region: 'north' },
        { code: 'da-nang', name: 'Đà Nẵng', region: 'central' }, { code: 'ho-chi-minh', name: 'TP. Hồ Chí Minh', region: 'south' },
      ],
      products: [{
        id: PRODUCT, code: 'album-20', kind: 'photo_album', name: 'Album chuyến đi', list_price: 690000, price: 590000,
        discount_ends_at: null, price_is_personal: false, draft: true,
        album: { min_photos: 5, min_pages: 12, base_pages: 12, max_pages: 40, extra_spread_price: 40000 },
      }],
    }
  },

  async layoutBody(version: number): Promise<LayoutBody> {
    if (version !== 1) throw new AlbumError('layout_version', `Chế độ thử chỉ có v1`)
    return layoutV1 as unknown as LayoutBody
  },

  async myTrips(): Promise<MyTrip[]> {
    await delay()
    return [{ id: DEMO_RECORDING, name: 'Tà Chì Nhù', started_at: '2026-09-05T02:10:00Z', ended_at: '2026-09-06T08:10:00Z', distance_m: DEMO_TOTAL_KM * 1000, gain_m: 2125, photos: 5 }]
  },

  async myDrafts(): Promise<MyDraftSummary[]> {
    await delay()
    if (!draft) return []
    return [{ id: draft.id, recording_id: draft.recording_id, product_id: draft.product_id, rev: draft.rev, touched_at: draft.touched_at,
      spreads: draft.layout.spreads.length, title: draft.layout.cover.title, photos: draft.photos.length }]
  },

  async getDraft() {
    await delay()
    return draft ? clone(draft) : null
  },

  async saveDraft(d) {
    await delay(300)
    if (!draft) {
      draft = { id: d.id, recording_id: d.recording_id, product_id: d.product_id, rev: 1, layout: clone(d.layout), touched_at: new Date().toISOString(), photos: demoPool() }
      return { conflict: false, draft: clone(draft) }
    }
    if (draft.rev !== d.base_rev) return { conflict: true, draft: clone(draft) }
    return { conflict: false, draft: bump(d.layout) }
  },

  async run(req: FnAction) {
    await delay(700)
    if (req.action === 'autolayout') {
      if (!draft || req.force) {
        draft = { id: req.draft_id ?? crypto.randomUUID(), recording_id: req.recording_id, product_id: req.product_id, rev: 1, layout: demoLayout(), touched_at: new Date().toISOString(), photos: demoPool() }
        return { draft: clone(draft), unplaced: [], warnings: [] }
      }
      // Nháp đã có, force:false: engine giữ trang, chỉ đồng bộ kho + làm tươi số liệu ⇒ rev mới.
      return { draft: bump(draft.layout), unplaced: [], warnings: [] }
    }
    if (!draft) throw new AlbumError('draft_not_found', 'Chưa có nháp', 404)
    const L = clone(draft.layout)
    if (req.action === 'insert_photos') {
      const placed = new Set(L.spreads.flatMap((s) => (s.frames ?? []).map((f) => f.photo)))
      const keys = (req.keys ?? draft.photos.map((p) => p.key)).filter((k) => !placed.has(k))
      for (const k of keys) {
        const p = draft.photos.find((x) => x.key === k)
        const at = p?.captured_at ? new Date(p.captured_at) : null
        const g = req.gps?.[k]
        L.photos[k] ??= { time: at ? fmtTime(at) : null, day: at ? fmtDay(at) : null, km: null, frac: null, elev: null, lat: g?.[0] ?? null, lon: g?.[1] ?? null, caption: '', lowres_ack: false }
      }
      for (let i = 0; i < keys.length; i += 8) {
        const chunk = keys.slice(i, i + 8)
        const slots = ['L.a', 'L.b', 'L.c', 'L.d', 'R.a', 'R.b', 'R.c', 'R.d']
        L.spreads.splice(L.spreads.length - 1, 0, { id: `sp_${Math.random().toString(36).slice(2, 8)}`, pages: ['grid4', 'grid4'], frames: chunk.map((photo, j) => ({ slot: slots[j], photo })) })
      }
      return { draft: bump(L) }
    }
    if (req.action === 'relayout_from') return { draft: bump(L) }
    // relayout_fit: bỏ trang đôi trống (không phải trang cố định) cho tới khi vừa.
    const target = req.pages ?? 12
    while (2 * L.spreads.length > target) {
      const i = L.spreads.findIndex((s) => s.pages?.every((p) => p === 'grid4' || p === 'trio' || p === 'stack2') && !(s.frames ?? []).length)
      if (i < 0) throw new AlbumError('pages_too_few', 'Cần nhiều trang hơn', 422, { minPages: 2 * L.spreads.length })
      L.spreads.splice(i, 1)
    }
    return { draft: bump(L) }
  },

  async track() {
    return DEMO_TRACK
  },

  async photoUrls(photos, size) {
    const out = new Map<string, string>()
    for (const p of photos) {
      const i = SNAP_KEYS.indexOf(p.key)
      if (i >= 0) out.set(p.key, `/J/TCN0509/img/${i + 1}-${size === 'thumb' ? 'thumb' : 'medium'}.jpg`)
      else if (local.has(p.key)) out.set(p.key, local.get(p.key)!)
    }
    return out
  },

  async addLibraryPhoto(draftId: string, p: PreparedPhoto) {
    await delay(500)
    if (!draft || draft.id !== draftId) throw new AlbumError('draft_not_found', 'Chưa có nháp')
    local.set(p.key, URL.createObjectURL(p.blob))
    draft.photos.push({ key: p.key, source: 'library', ref_id: null, path: `demo/${draftId}/${p.key}.jpg`, width: p.width, height: p.height, captured_at: p.capturedAt?.toISOString() ?? null, uploaded: true })
  },

  async removePhoto(_draftId, key) {
    if (draft) draft.photos = draft.photos.filter((p) => p.key !== key)
  },

  async placeOrder(orderId, items, ship) {
    await delay(600)
    const hit = orders.get(orderId)
    if (hit) return clone(hit)
    const it = items[0]
    if (!draft || draft.id !== it.album.draft_id) throw new AlbumError('draft_not_found', 'Không thấy nháp')
    if (draft.rev !== it.album.rev) throw new AlbumError('draft_conflict', 'draft_conflict')
    const pages = 2 * draft.layout.spreads.length
    const extra = Math.max(0, (pages - 12) / 2)
    const unit = 590000 + extra * 40000
    const fee = ship.province === 'ho-chi-minh' ? 40000 : ship.province === 'da-nang' ? 35000 : 30000
    const used = new Set(draft.layout.spreads.flatMap((s) => (s.frames ?? []).map((f) => f.photo)))
    const o: ShopOrder = {
      order_id: orderId, status: 'awaiting_payment', subtotal: unit, shipping_fee: fee, total: unit + fee, payment_ref: newRef(),
      expires_at: new Date(Date.now() + 72 * 3600e3).toISOString(), claimed_paid_at: null, created_at: new Date().toISOString(),
      shipped_at: null, cancelled_at: null, cancel_reason: null, carrier: null, tracking_no: null, ship,
      // Tài khoản GIẢ của chế độ thử — trang đơn hiện dải "Bản thử", không ai được chuyển tiền vào đây.
      pay: { bank_bin: '970436', bank_name: 'Vietcombank (THỬ)', account_no: '0000000000', account_name: 'BAN THU KHONG CHUYEN' },
      items: [{ seq: 1, product_id: it.product_id, name: 'Album chuyến đi', kind: 'photo_album', recording_id: it.recording_id, unit_price: unit,
        album: { status: 'ready', pages, extra_spreads: extra, book_price: 590000, extra_spread_price: 40000, photos: used.size, draft_id: draft.id } }],
    }
    orders.set(orderId, o)
    return clone(o)
  },

  async myOrders() {
    await delay()
    return [...orders.values()].map(clone)
  },

  async claimPaid(orderId) {
    const o = orders.get(orderId)
    if (!o) throw new AlbumError('order_not_found', 'Không thấy đơn')
    o.claimed_paid_at = new Date().toISOString()
    return clone(o)
  },

  async cancelOrder(orderId) {
    const o = orders.get(orderId)
    if (!o) throw new AlbumError('order_not_found', 'Không thấy đơn')
    o.status = 'cancelled'
    o.cancel_reason = 'user'
    o.cancelled_at = new Date().toISOString()
    return clone(o)
  },
}

/** Dữ liệu cho `/album/print?mock=1` — cùng hình dạng bộ dựng đưa vào `window.__ALBUM_PRINT__`. */
export function demoPrintPayload(mode: 'pages' | 'spreads' | 'cover') {
  const layout = demoLayout()
  layout.photos[SNAP_KEYS[2]].caption = '<script>alert(1)</script>'
  return {
    layout_body: layoutV1, layout,
    photos: SNAP_KEYS.map((key, i) => ({ key, url: `/J/TCN0509/img/${i + 1}-medium.jpg`, width: 800, height: 800 })),
    back_quote: 'Một nơi lưu giữ cho thế hệ sau được thấy',
    terrain: null, mode, bleed_mm: 3, track: DEMO_TRACK,
  }
}
