// Trang in `/album/print` (spec/73 §11.2): bộ dựng PDF mở trang này trong Chrome không
// đầu, đặt `window.__ALBUM_PRINT__` rồi chờ `window.__ALBUM_PRINT_READY__ === true`.
// Ở đây: đọc + kiểm hình dạng dữ liệu (biên hệ thống — hỏng thì NÓI RÕ, không vẽ bừa)
// và khổ giấy của từng chế độ.

import { pagesOf, spineMm } from './geometry.ts'
import type { BBox } from './mapping.ts'
import type { AlbumLayout, LayoutBody, TrackGeometry } from './types.ts'

export type PrintMode = 'pages' | 'spreads' | 'cover'

export interface PrintPhoto {
  key: string
  url: string
  width: number
  height: number
}

export interface PrintPayload {
  layout_body: LayoutBody
  layout: AlbumLayout
  photos: PrintPhoto[]
  back_quote: string
  terrain: { bbox: BBox; href: string } | null
  mode: PrintMode
  bleed_mm: number
  /**
   * Hình học tuyến (`album_build_claim().track`) để vẽ đường đi phẳng. Hợp đồng §11.2
   * không ghi khoá này: thiếu ⇒ coi như lớp địa hình đã có đường đi, trình vẽ chỉ ghim ảnh.
   */
  track?: TrackGeometry | null
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isBBox = (v: unknown): v is BBox => Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === 'number' && Number.isFinite(x))

export function parsePrintPayload(raw: unknown): PrintPayload {
  if (!isObj(raw)) throw new Error('__ALBUM_PRINT__ không phải object')
  const body = raw.layout_body, layout = raw.layout
  if (!isObj(body) || !isObj(body.pages) || !isObj(body.spreads) || typeof body.min_dpi !== 'number') throw new Error('__ALBUM_PRINT__.layout_body thiếu / sai')
  if (!isObj(layout) || layout.v !== 1 || !Array.isArray(layout.spreads) || !isObj(layout.cover)) throw new Error('__ALBUM_PRINT__.layout thiếu / sai (v phải là 1)')
  if (layout.layout_version !== body.version) throw new Error(`__ALBUM_PRINT__: layout_version ${String(layout.layout_version)} ≠ bảng hình học ${String(body.version)}`)
  if (!Array.isArray(raw.photos)) throw new Error('__ALBUM_PRINT__.photos phải là mảng')
  const photos: PrintPhoto[] = raw.photos.map((p, i) => {
    if (!isObj(p) || typeof p.key !== 'string' || typeof p.url !== 'string' || typeof p.width !== 'number' || typeof p.height !== 'number' || p.width <= 0 || p.height <= 0) {
      throw new Error(`__ALBUM_PRINT__.photos[${i}] sai (cần key, url, width, height)`)
    }
    return { key: p.key, url: p.url, width: p.width, height: p.height }
  })
  const mode = raw.mode
  if (mode !== 'pages' && mode !== 'spreads' && mode !== 'cover') throw new Error(`__ALBUM_PRINT__.mode lạ: ${String(mode)}`)
  const bleed = raw.bleed_mm == null ? (body.bleed_mm as number) : raw.bleed_mm
  if (typeof bleed !== 'number' || !(bleed >= 0 && bleed <= 10)) throw new Error('__ALBUM_PRINT__.bleed_mm sai')
  let terrain: PrintPayload['terrain'] = null
  if (raw.terrain != null) {
    const t = raw.terrain
    if (!isObj(t) || !isBBox(t.bbox) || typeof t.href !== 'string' || !t.href) throw new Error('__ALBUM_PRINT__.terrain sai (cần bbox [w,s,e,n] + href)')
    terrain = { bbox: t.bbox, href: t.href }
  }
  // Ảnh nào trên trang mà không có trong `photos` ⇒ dừng: bản in thiếu ảnh là bản hỏng.
  const have = new Set(photos.map((p) => p.key))
  for (const sp of layout.spreads as { frames?: { photo: string }[] }[]) {
    for (const f of sp.frames ?? []) if (!have.has(f.photo)) throw new Error(`__ALBUM_PRINT__: thiếu ảnh ${f.photo}`)
  }
  return {
    layout_body: body as unknown as LayoutBody,
    layout: layout as unknown as AlbumLayout,
    photos,
    back_quote: typeof raw.back_quote === 'string' ? raw.back_quote : '',
    terrain,
    mode,
    bleed_mm: bleed,
    track: (raw.track as TrackGeometry | null | undefined) ?? null,
  }
}

/** Khổ mỗi trang PDF (mm) theo chế độ — `pages`: 203 × 206 (tràn 3 mép ngoài), `spreads`: 406 × 206, bìa: sau + gáy + trước. */
export function sheetSize(p: Pick<PrintPayload, 'layout_body' | 'layout' | 'mode' | 'bleed_mm'>): { w: number; h: number; spine: number } {
  const [pw, ph] = p.layout_body.page_mm
  const b = p.bleed_mm
  const spine = spineMm(p.layout_body, pagesOf(p.layout.spreads))
  if (p.mode === 'pages') return { w: pw + b, h: ph + 2 * b, spine }
  if (p.mode === 'spreads') return { w: 2 * pw + 2 * b, h: ph + 2 * b, spine }
  return { w: 2 * pw + spine + 2 * b, h: ph + 2 * b, spine }
}
