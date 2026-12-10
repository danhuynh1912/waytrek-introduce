// Biên dữ liệu của /album: MỘT giao diện `AlbumApi`, hai bản — Supabase thật (file này)
// và bản trong bộ nhớ cho chế độ thử (`mock.ts`, chỉ `npm run dev`). Màn chỉ gọi giao
// diện này; không màn nào chạm supabase-js trực tiếp.
//
// Mọi lời gọi mạng có trần thời gian (mạng yếu = xoay vô hạn là lỗi). Lỗi máy chủ đi
// ra dưới dạng `AlbumError` có `code` (mã Postgres `bad_album:…`, mã Edge Function).

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/shared/config'
import { supabase } from '@/shared/supabase'
import { errorCode } from '../core/order.ts'
import type { AlbumDraft, AlbumLayout, LayoutBody, MyDraftSummary, MyTrip, PoolPhoto, ShipInfo, ShopCatalog, ShopOrder, TrackGeometry } from '../core/types.ts'

export class AlbumError extends Error {
  code: string
  status: number
  /** Bản nháp hiện tại trên máy chủ khi `draft_conflict`. */
  draft?: AlbumDraft
  /** `pages_too_few`: số trang tối thiểu cho chừng này ảnh. */
  minPages?: number
  constructor(code: string, message: string, status = 0, extra: { draft?: AlbumDraft; minPages?: number } = {}) {
    super(message)
    this.code = code
    this.status = status
    this.draft = extra.draft
    this.minPages = extra.minPages
  }
}

export type FnAction =
  | { action: 'autolayout'; recording_id: string; product_id: string; tz: string; draft_id?: string; force?: boolean }
  | { action: 'insert_photos'; draft_id: string; keys?: string[]; gps?: Record<string, [number, number]> }
  | { action: 'relayout_from'; draft_id: string; spread_index: number }
  | { action: 'relayout_fit'; draft_id: string; pages?: number }

/** Trả lời của Edge Function `album` cho các thao tác xếp trang. */
export interface FnResult {
  draft: AlbumDraft
  /** Ảnh ở lại kho (không lên trang). */
  unplaced?: string[]
  /** "no_elevation", "too_small:n", "over_base_pages:n", "over_max_pages:n"… */
  warnings?: string[]
}

export interface SaveResult {
  conflict: boolean
  draft: AlbumDraft
}

/** Ảnh thư viện đã thu nhỏ ở máy, sẵn để gửi. */
export interface PreparedPhoto {
  key: string
  blob: Blob
  width: number
  height: number
  capturedAt: Date | null
  lat: number | null
  lon: number | null
}

export interface OrderItem {
  product_id: string
  recording_id: string
  album: { draft_id: string; rev: number }
}

export interface AlbumApi {
  readonly mock: boolean
  catalog(): Promise<ShopCatalog>
  layoutBody(version: number): Promise<LayoutBody>
  myTrips(): Promise<MyTrip[]>
  myDrafts(): Promise<MyDraftSummary[]>
  getDraft(recordingId: string, productId: string): Promise<AlbumDraft | null>
  saveDraft(d: { id: string; recording_id: string; product_id: string; layout: AlbumLayout; base_rev: number }): Promise<SaveResult>
  run(req: FnAction): Promise<FnResult>
  track(recordingId: string): Promise<TrackGeometry | null>
  /** URL xem ảnh của kho, theo cỡ (`thumb` cho kho, `view` cho trang). */
  photoUrls(photos: PoolPhoto[], size: 'thumb' | 'view'): Promise<Map<string, string>>
  addLibraryPhoto(draftId: string, p: PreparedPhoto): Promise<void>
  removePhoto(draftId: string, key: string): Promise<void>
  placeOrder(orderId: string, items: OrderItem[], ship: ShipInfo): Promise<ShopOrder>
  myOrders(): Promise<ShopOrder[]>
  claimPaid(orderId: string): Promise<ShopOrder>
  cancelOrder(orderId: string): Promise<ShopOrder>
}

const RPC_TIMEOUT = 20_000
const FN_TIMEOUT = 60_000
const UPLOAD_TIMEOUT = 120_000

function timeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms)
}

function toError(e: unknown, fallback = 'network'): AlbumError {
  if (e instanceof AlbumError) return e
  if (e && typeof e === 'object' && 'message' in e) {
    const msg = String((e as { message: unknown }).message)
    if ((e as { name?: string }).name === 'AbortError' || (e as { name?: string }).name === 'TimeoutError' || /fetch|network|timed? ?out/i.test(msg)) {
      return new AlbumError('network', msg)
    }
    return new AlbumError(errorCode(msg), msg)
  }
  return new AlbumError(fallback, String(e))
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    const { data, error } = await supabase.rpc(fn, args).abortSignal(timeoutSignal(RPC_TIMEOUT))
    if (error) throw new AlbumError(errorCode(error.message), `${fn}: ${error.message}`)
    return data as T
  } catch (e) {
    throw toError(e)
  }
}

async function uid(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new AlbumError('not_signed_in', 'Chưa đăng nhập')
  return id
}

const layoutCache = new Map<number, LayoutBody>()
const LAYOUT_KEY = (v: number) => `wt-album-layout-v${v}`

/** Bộ chạy Supabase thật. */
export const supabaseAlbumApi: AlbumApi = {
  mock: false,

  catalog: () => rpc<ShopCatalog>('shop_catalog_v2'),

  async layoutBody(version) {
    const hit = layoutCache.get(version)
    if (hit) return hit
    // Đĩa trước: bảng hình học một version KHÔNG BAO GIỜ đổi (spec §3.3) ⇒ cache vĩnh viễn theo version.
    try {
      const raw = localStorage.getItem(LAYOUT_KEY(version))
      if (raw) {
        const body = JSON.parse(raw) as LayoutBody
        layoutCache.set(version, body)
        return body
      }
    } catch (e) {
      console.warn('album: cache hình học hỏng, tải lại —', e)
    }
    // RPC `album_layouts()` (đọc thẳng bảng `shop_album_layouts`); Edge `layouts` trả cùng dạng.
    const rows = await rpc<{ version: number; body: LayoutBody; md5: string }[]>('album_layouts')
    for (const v of rows ?? []) {
      layoutCache.set(v.version, v.body)
      try {
        localStorage.setItem(LAYOUT_KEY(v.version), JSON.stringify(v.body))
      } catch {
        /* đầy bộ nhớ: lần sau tải lại */
      }
    }
    const body = layoutCache.get(version)
    if (!body) throw new AlbumError('layout_version', `Máy chủ không có bảng hình học v${version}`)
    return body
  },

  async myTrips() {
    const me = await uid()
    try {
      const { data, error } = await supabase
        .from('track_recordings')
        .select('id, name, started_at, ended_at, distance_m, elevation_gain_m, trails(name)')
        .eq('recorder_id', me)
        .is('deleted_at', null)
        .not('geojson', 'is', null)
        .not('ended_at', 'is', null)
        .order('started_at', { ascending: false })
        .limit(100)
        .abortSignal(timeoutSignal(RPC_TIMEOUT))
      if (error) throw new AlbumError(errorCode(error.message), error.message)
      const rows = (data ?? []) as unknown as {
        id: string; name: string | null; started_at: string; ended_at: string | null
        distance_m: number | null; elevation_gain_m: number | null; trails: { name: string } | null
      }[]
      const ids = rows.map((r) => r.id)
      const counts = new Map<string, number>()
      if (ids.length) {
        const [snaps, posts] = await Promise.all([
          supabase.from('snapshots').select('recording_id').eq('uploader_id', me).is('deleted_at', null).in('recording_id', ids).limit(5000).abortSignal(timeoutSignal(RPC_TIMEOUT)),
          supabase.from('post_photos').select('recording_id').eq('author_id', me).is('deleted_at', null).in('recording_id', ids).limit(5000).abortSignal(timeoutSignal(RPC_TIMEOUT)),
        ])
        // Đếm ảnh chỉ để hiện: hỏng thì nói ra ở console, danh sách vẫn hiện (không có số).
        for (const r of [snaps, posts]) {
          if (r.error) console.warn('album: đếm ảnh hỏng —', r.error.message)
          for (const row of (r.data ?? []) as { recording_id: string }[]) counts.set(row.recording_id, (counts.get(row.recording_id) ?? 0) + 1)
        }
      }
      return rows.map((r) => ({
        id: r.id,
        name: r.trails?.name || r.name || 'Chuyến đi',
        started_at: r.started_at,
        ended_at: r.ended_at,
        distance_m: r.distance_m,
        gain_m: r.elevation_gain_m,
        photos: counts.get(r.id) ?? 0,
      }))
    } catch (e) {
      throw toError(e)
    }
  },

  myDrafts: () => rpc<MyDraftSummary[]>('album_my_drafts'),

  getDraft: (recordingId, productId) => rpc<AlbumDraft | null>('album_draft_get', { p_recording: recordingId, p_product: productId }),

  saveDraft: (d) =>
    rpc<SaveResult>('album_draft_save', { p_id: d.id, p_recording: d.recording_id, p_product: d.product_id, p_layout: d.layout, p_base_rev: d.base_rev }),

  async run(req) {
    const res = await callFn<FnResult>(req)
    if (!res?.draft) throw new AlbumError('bad_response', `album.${req.action}: thiếu draft`)
    return res
  },

  async track(recordingId) {
    const { data, error } = await supabase
      .from('track_recordings')
      .select('geojson')
      .eq('id', recordingId)
      .abortSignal(timeoutSignal(RPC_TIMEOUT))
      .maybeSingle()
    if (error) throw toError(error)
    return ((data as { geojson: TrackGeometry | null } | null)?.geojson) ?? null
  },

  async photoUrls(photos, size) {
    const out = new Map<string, string>()
    const snapIds = photos.filter((p) => p.source === 'snapshot' && p.ref_id).map((p) => p.ref_id!)
    const postIds = photos.filter((p) => p.source === 'post_photo' && p.ref_id).map((p) => p.ref_id!)
    const col = size === 'thumb' ? 'storage_path_thumb' : 'storage_path_medium'
    const sign = async (bucket: string, rows: { id: string; path: string }[]) => {
      if (!rows.length) return new Map<string, string>()
      const { data, error } = await supabase.storage.from(bucket).createSignedUrls(rows.map((r) => r.path), 86400)
      if (error) throw toError(error)
      const byPath = new Map((data ?? []).map((d) => [d.path ?? '', d.signedUrl]))
      return new Map(rows.map((r) => [r.id, byPath.get(r.path) ?? '']))
    }
    const paths = async (table: 'snapshots' | 'post_photos', ids: string[]) => {
      if (!ids.length) return []
      const { data, error } = await supabase.from(table).select(`id, ${col}`).in('id', ids).abortSignal(timeoutSignal(RPC_TIMEOUT))
      if (error) throw toError(error)
      return ((data ?? []) as unknown as Record<string, string>[]).map((r) => ({ id: r.id, path: r[col] }))
    }
    const [snapUrls, postUrls] = await Promise.all([
      paths('snapshots', snapIds).then((r) => sign('snapshots', r)),
      paths('post_photos', postIds).then((r) => sign('post-photos', r)),
    ])
    for (const p of photos) {
      if (p.source === 'snapshot' && p.ref_id) out.set(p.key, snapUrls.get(p.ref_id) ?? '')
      else if (p.source === 'post_photo' && p.ref_id) out.set(p.key, postUrls.get(p.ref_id) ?? '')
    }
    // Ảnh thư viện ≤ 4800 px: KHÔNG tải bản gốc để xem — render endpoint thu nhỏ theo cỡ dùng.
    const lib = photos.filter((p) => p.source === 'library' && p.path && p.uploaded)
    await Promise.all(
      lib.map(async (p) => {
        const { data, error } = await supabase.storage
          .from('album-photos')
          .createSignedUrl(p.path!, 86400, { transform: { width: size === 'thumb' ? 320 : 1600, resize: 'contain' } })
        if (error) console.warn('album: ký URL ảnh thư viện hỏng —', p.key, error.message)
        else out.set(p.key, data.signedUrl)
      }),
    )
    return out
  },

  async addLibraryPhoto(draftId, p) {
    const added = await rpc<{ key: string; path: string | null; uploaded: boolean }>('album_photo_add', {
      p_draft: draftId, p_key: p.key, p_source: 'library', p_ref_id: null,
      p_width: p.width, p_height: p.height, p_captured_at: p.capturedAt ? p.capturedAt.toISOString() : null,
    })
    if (added.uploaded) return
    if (!added.path) throw new AlbumError('bad_response', 'album_photo_add: thiếu path')
    try {
      // Ảnh riêng tư, bất biến theo khoá ⇒ cache dài (luật EGRESS); upsert để gửi lại được.
      const up = supabase.storage.from('album-photos').upload(added.path, p.blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '31536000' })
      const { error } = await Promise.race([up, new Promise<never>((_, rej) => setTimeout(() => rej(new AlbumError('network', 'Tải ảnh quá lâu')), UPLOAD_TIMEOUT))])
      if (error) throw toError(error)
    } catch (e) {
      throw toError(e)
    }
    await rpc('album_photo_uploaded', { p_draft: draftId, p_key: p.key })
  },

  async removePhoto(draftId, key) {
    const res = await rpc<{ path: string | null }>('album_photo_remove', { p_draft: draftId, p_key: key })
    if (res?.path) {
      const { error } = await supabase.storage.from('album-photos').remove([res.path])
      // Dòng kho đã bỏ; file còn sót thì hàng đợi dọn 30 ngày xoá (spec §3.8) — nói ra, không chặn người dùng.
      if (error) console.warn('album: xoá file ảnh thư viện hỏng, để hàng đợi dọn —', error.message)
    }
  },

  placeOrder: (orderId, items, ship) => rpc<ShopOrder>('shop_place_order', { p_order_id: orderId, p_items: items, p_ship: ship }),
  myOrders: () => rpc<ShopOrder[]>('shop_my_orders'),
  claimPaid: (orderId) => rpc<ShopOrder>('shop_claim_paid', { p_order_id: orderId }),
  cancelOrder: (orderId) => rpc<ShopOrder>('shop_cancel_order', { p_order_id: orderId }),
}

/** Edge Function `album` (spec §11.2): POST JSON, JWT người dùng bắt buộc. */
async function callFn<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new AlbumError('not_signed_in', 'Chưa đăng nhập')
  let res: Response
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/album`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: timeoutSignal(FN_TIMEOUT),
    })
  } catch (e) {
    throw toError(e)
  }
  let json: Record<string, unknown> | null = null
  try {
    json = (await res.json()) as Record<string, unknown>
  } catch {
    /* thân không phải JSON: rơi xuống nhánh lỗi dưới */
  }
  if (!res.ok || !json) {
    const code = typeof json?.error === 'string' ? json.error : `http_${res.status}`
    const msg = typeof json?.message === 'string' ? json.message : `album.${String(body.action)}: HTTP ${res.status}`
    throw new AlbumError(code, msg, res.status, {
      draft: (json?.draft as AlbumDraft | undefined) ?? undefined,
      minPages: typeof json?.min_pages === 'number' ? json.min_pages : undefined,
    })
  }
  return json as T
}
