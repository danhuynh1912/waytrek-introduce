// Link chia sẻ một bài viết (WayTrek spec/37 §6): `https://www.waytrek.site/p/<uuid>`.
// Bản web của PostLink trong app (way_trek/lib/features/posts/domain/post_link.dart) —
// giữ cùng hình dạng link. Phần thuần (không React, không mạng) để test bằng deno.

import { ANDROID_PACKAGE, PLAY_URL } from '../shared/links.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export const isPostPath = (pathname: string) => /^\/p\//i.test(pathname)

/** Id bài từ path `/p/<uuid>`; null khi không phải uuid. */
export function postIdFromPath(pathname: string): string | null {
  const m = /^\/p\/([^/]+)\/?$/i.exec(pathname)
  if (!m) return null
  let raw: string
  try {
    raw = decodeURIComponent(m[1])
  } catch {
    return null
  }
  const id = raw.trim().toLowerCase()
  return UUID.test(id) ? id : null
}

export const postSchemeLink = (id: string) => `waytrek://p/${id}`

/** Android: có app → mở bài; không có → CH Play. */
export const postAndroidIntent = (id: string) =>
  `intent://p/${id}#Intent;scheme=waytrek;package=${ANDROID_PACKAGE};` +
  `S.browser_fallback_url=${encodeURIComponent(PLAY_URL)};end`

type Pos = [number, number]

/**
 * Các đoạn của tuyến (LineString lẫn MultiLineString — chuyến có tạm dừng là
 * MultiLineString, nối hai đoạn rời là bịa lối đi), chiếu về khung `w × h` giữ
 * tỉ lệ (kinh độ co theo vĩ độ). Trả [] khi không có hình học vẽ được.
 */
export function routeSegments(geojson: unknown, w: number, h: number, pad = 12): Pos[][] {
  const g = geojson as { type?: string; coordinates?: unknown } | null
  if (!g || !Array.isArray(g.coordinates)) return []
  const lines: number[][][] =
    g.type === 'LineString' ? [g.coordinates as number[][]]
    : g.type === 'MultiLineString' ? (g.coordinates as number[][][])
    : []
  const segs = lines
    .map((l) => (Array.isArray(l) ? l.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) : []))
    .filter((l) => l.length >= 2)
  if (segs.length === 0) return []
  const all = segs.flat()
  const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length
  const kx = Math.cos((lat0 * Math.PI) / 180)
  const xs = all.map((p) => p[0] * kx)
  const ys = all.map((p) => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const spanX = Math.max(maxX - minX, 1e-9), spanY = Math.max(maxY - minY, 1e-9)
  const s = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY)
  const ox = (w - spanX * s) / 2, oy = (h - spanY * s) / 2
  return segs.map((l) => l.map((p): Pos => [ox + (p[0] * kx - minX) * s, oy + (maxY - p[1]) * s]))
}

/** "13 giờ 58 phút" / "42 phút" từ giây. */
export function durationText(sec: number | null | undefined): string | null {
  if (!sec || sec <= 0) return null
  const m = Math.round(sec / 60)
  const h = Math.floor(m / 60)
  return h > 0 ? `${h} giờ ${m % 60} phút` : `${m} phút`
}

// ── spec/76: bài STATUS và bài ĐƠN VỊ (đọc qua get_feed_extra_posts khi get_trek_feed không có bài) ──

export type ExtraPostRow = {
  id: string
  kind: string
  author_name: string | null
  author_avatar_url: string | null
  caption: string | null
  visibility: string | null
  created_at: string
  react_count: number | null
  comment_count: number | null
  provider: { id?: unknown; name?: unknown; logo_path?: unknown } | null
  media: unknown
  track: { geojson?: unknown; trail_name?: unknown } | null
  program: { title?: unknown } | null
}

export type ExtraPostView = {
  kind: 'status' | 'provider'
  name: string
  avatar: string | null
  caption: string | null
  createdAt: string
  /** Ảnh bài đơn vị: bản thu nhỏ trong bucket CÔNG KHAI (video: khung đầu). Tối đa 4 ô. */
  photos: { url: string; video: boolean }[]
  morePhotos: number
  geojson: unknown
  trailName: string | null
  programTitle: string | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
// Đường dẫn trong bucket công khai: chỉ ký tự an toàn, không `..`, không `/` đầu hay `//` — không cho máy chủ lạ nhét URL vào ảnh.
const SAFE_PATH = /^(?!\/)(?!.*\/\/)(?!.*\.\.)[A-Za-z0-9/_.-]{1,300}$/

/** Ảnh công khai của Storage (bucket PUBLIC). `null` khi đường dẫn lạ. */
export function publicObjectUrl(base: string, bucket: string, path: unknown): string | null {
  return typeof path === 'string' && SAFE_PATH.test(path)
    ? `${base}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`
    : null
}

/**
 * Dòng `get_feed_extra_posts` → thẻ web. `null` = không hiện (không công khai, loại lạ, thiếu đơn vị).
 * Bài đơn vị đứng TÊN + LOGO đơn vị (C4), không hiện người đăng.
 */
export function extraPostView(r: ExtraPostRow | null | undefined, base: string): ExtraPostView | null {
  if (!r || typeof r.id !== 'string' || typeof r.created_at !== 'string') return null
  if (r.kind === 'status') {
    if (r.visibility !== 'public') return null
    return {
      kind: 'status', name: r.author_name ?? 'Người leo WayTrek', avatar: str(r.author_avatar_url),
      caption: str(r.caption), createdAt: r.created_at, photos: [], morePhotos: 0, geojson: null, trailName: null,
      programTitle: null,
    }
  }
  if (r.kind !== 'provider') return null
  const name = str(r.provider?.name)
  if (!name) return null
  const media = Array.isArray(r.media) ? r.media : []
  const photos = media
    .map((m) => {
      const o = m as { kind?: unknown; thumb_path?: unknown } | null
      const url = publicObjectUrl(base, 'provider-post-media', o?.thumb_path)
      return url ? { url, video: o?.kind === 'video' } : null
    })
    .filter((x): x is { url: string; video: boolean } => x !== null)
  return {
    kind: 'provider', name, avatar: publicObjectUrl(base, 'findtrek-media', r.provider?.logo_path),
    caption: str(r.caption), createdAt: r.created_at, photos: photos.slice(0, 4), morePhotos: Math.max(0, photos.length - 4),
    geojson: r.track?.geojson ?? null, trailName: str(r.track?.trail_name), programTitle: str(r.program?.title),
  }
}
