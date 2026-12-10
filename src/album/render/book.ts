// Tra cứu nhỏ trên bố cục cho trình vẽ (không tính số liệu — chỉ đọc).

import type { AlbumLayout } from '../core/types.ts'

/** Ảnh có mặt trên trang, theo thứ tự xuất hiện trong cuốn (mỗi ảnh một lần). */
export function bookPhotos(layout: AlbumLayout): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const sp of layout.spreads) for (const f of sp.frames ?? []) if (!seen.has(f.photo)) { seen.add(f.photo); out.push(f.photo) }
  return out
}

/** "04.12 · 08:06" — chỉ phần engine đã ghi; không có giờ ⇒ null (D1). */
export function whenOf(layout: AlbumLayout, key: string): string | null {
  const m = layout.photos[key]
  if (!m || !m.time) return null
  return m.day ? `${m.day} · ${m.time}` : m.time
}

/** Tên người leo + tháng cho bìa sau: lấy từ `cover.line2` ("MINH AN · 04–05.12.2026"). */
export function giftLine(layout: AlbumLayout): string {
  const [name] = layout.cover.line2.split(' · ')
  const month = /(\d{2}\.\d{4})\s*$/.exec(layout.stats.date_range ?? layout.cover.line2)?.[1]
  return ['WAYTREK TẶNG', [name?.trim(), month].filter(Boolean).join(' · ')].filter(Boolean).join(' ')
}
