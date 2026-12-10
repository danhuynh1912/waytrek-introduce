// Hình học trang: đọc bảng `LayoutBody` (một nguồn — spec/73 C5) để biết một trang
// đôi có những ô ảnh nào, ở đâu (mm, toạ độ trang đôi 400 × 200), và độ nét của
// ảnh trong ô. Thuần, không React.

import type { Crop, Frame, LayoutBody, PageTemplate, PhotoCell, Rect, Spread } from './types.ts'

export const SPREAD_W = 400
export const PAGE = 200

export type Side = 'L' | 'R' | 'S'

/** Một ô ảnh đã đặt vào toạ độ trang đôi. */
export interface SlotBox extends Rect {
  /** Khoá ô trong bố cục: `L.a`, `R.b`, `S.a`. */
  key: string
  side: Side
  bleed: boolean
}

export const sideX0 = (side: Side): number => (side === 'R' ? PAGE : 0)

/** Kiểu trang của một bên, hoặc null khi bố cục trỏ tới kiểu không có trong bảng. */
export function templateOf(body: LayoutBody, spread: Spread, side: Side): PageTemplate | null {
  if (side === 'S') return spread.spread ? (body.spreads[spread.spread] ?? null) : null
  if (!spread.pages) return null
  return body.pages[spread.pages[side === 'L' ? 0 : 1]] ?? null
}

export function sidesOf(spread: Spread): Side[] {
  return spread.spread ? ['S'] : ['L', 'R']
}

/** Mọi ô ảnh của trang đôi, theo thứ tự đọc (trái → phải, rồi thứ tự trong bảng). */
export function slotsOf(body: LayoutBody, spread: Spread): SlotBox[] {
  const out: SlotBox[] = []
  for (const side of sidesOf(spread)) {
    const tpl = templateOf(body, spread, side)
    if (!tpl) continue
    const x0 = sideX0(side)
    for (const c of tpl.photos) out.push(box(side, x0, c))
  }
  return out
}

function box(side: Side, x0: number, c: PhotoCell): SlotBox {
  return { key: `${side}.${c.slot}`, side, x: x0 + c.x, y: c.y, w: c.w, h: c.h, bleed: !!c.bleed }
}

export function frameAt(spread: Spread, slotKey: string): Frame | undefined {
  return spread.frames?.find((f) => f.slot === slotKey)
}

/** Số trang của cuốn (không kể bìa) — cùng cách đếm với `_shop_album_validate`. */
export const pagesOf = (spreads: readonly Spread[]): number => 2 * spreads.length

/** Bề dày gáy (mm) theo bảng hình học: `per_20_pages` cho 20 trang đầu + mỗi trang đôi thêm. */
export function spineMm(body: LayoutBody, pages: number): number {
  const extra = Math.max(0, (pages - 20) / 2)
  return body.spine_mm.per_20_pages + extra * body.spine_mm.per_extra_spread
}

export const DEFAULT_CROP: Crop = { cx: 0.5, cy: 0.5, zoom: 1 }

export function normCrop(c: Crop | undefined): Crop {
  if (!c) return DEFAULT_CROP
  const f = (v: number, d: number) => (Number.isFinite(v) ? v : d)
  return { cx: f(c.cx, 0.5), cy: f(c.cy, 0.5), zoom: Math.max(1, f(c.zoom, 1)) }
}

/**
 * Vùng ảnh (px) hiện trong ô `w × h` mm: ảnh phủ kín ô (slice), phóng thêm `zoom`,
 * tâm ở (cx, cy) phần ảnh — kẹp để vùng không chạy ra ngoài ảnh. Trả `[x, y, w, h]`
 * cho `viewBox` của `<svg>` bọc `<image>`.
 */
export function cropViewBox(imgW: number, imgH: number, w: number, h: number, crop: Crop | undefined): [number, number, number, number] {
  const c = normCrop(crop)
  const mmPerPx = Math.max(w / imgW, h / imgH) * c.zoom
  const vw = Math.min(imgW, w / mmPerPx)
  const vh = Math.min(imgH, h / mmPerPx)
  const x = clamp(c.cx * imgW - vw / 2, 0, imgW - vw)
  const y = clamp(c.cy * imgH - vh / 2, 0, imgH - vh)
  return [x, y, vw, vh]
}

/** Kéo khung cắt `dx, dy` mm trên trang ⇒ crop mới (ảnh đi theo ngón tay), kẹp trong ảnh. */
export function panCrop(imgW: number, imgH: number, w: number, h: number, crop: Crop | undefined, dxMm: number, dyMm: number): Crop {
  const c = normCrop(crop)
  const mmPerPx = Math.max(w / imgW, h / imgH) * c.zoom
  const vw = w / mmPerPx
  const vh = h / mmPerPx
  const cx = clamp(c.cx - dxMm / mmPerPx / imgW, vw / 2 / imgW, 1 - vw / 2 / imgW)
  const cy = clamp(c.cy - dyMm / mmPerPx / imgH, vh / 2 / imgH, 1 - vh / 2 / imgH)
  return { cx: round4(cx), cy: round4(cy), zoom: c.zoom }
}

export const MAX_ZOOM = 4

export function zoomCrop(crop: Crop | undefined, factor: number): Crop {
  const c = normCrop(crop)
  return { ...c, zoom: round4(clamp(c.zoom * factor, 1, MAX_ZOOM)) }
}

/** Độ nét (dpi) của ảnh `imgW × imgH` px trong ô `w × h` mm — CÙNG công thức `_shop_album_validate`. */
export function dpiOf(imgW: number, imgH: number, w: number, h: number, zoom = 1): number {
  const mmPerPx = Math.max(w / imgW, h / imgH) * Math.max(1, zoom)
  return 25.4 / mmPerPx
}

export const clamp = (v: number, lo: number, hi: number): number => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)))
const round4 = (v: number): number => Math.round(v * 10000) / 10000
