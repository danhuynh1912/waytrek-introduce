// Giá album hiện trên nút đặt (spec/73 §3.2 D8). CHỈ để hiện — số chốt là của máy
// chủ lúc đặt (`_shop_album_price`). Cùng công thức, khoá bằng bộ ca chung (§13):
//   albumPriceOf(book, pages, specs) = book + max(0, (pages − base_pages) / 2) × extra_spread_price

import type { AlbumSpecs } from './types.ts'

export interface AlbumPrice {
  total: number
  book: number
  basePages: number
  extraSpreads: number
  extraSpreadPrice: number
}

/** null khi sản phẩm chưa đặt đủ thông số trang (máy chủ cũng từ chối: `album_specs_missing`). */
export function albumPriceOf(book: number, pages: number, specs: AlbumSpecs): AlbumPrice | null {
  // Admin có thể lưu specs dạng chuỗi số ("6") — đọc như `nullif(…, '')::int` của SQL.
  const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)))
  const base = num(specs.base_pages)
  const extra = num(specs.extra_spread_price)
  if (base == null || extra == null || extra <= 0) return null
  // Chia nguyên như SQL (int / int): số trang luôn chẵn nên không có phần lẻ.
  const extraSpreads = Math.max(0, Math.trunc((pages - base) / 2))
  return { total: book + extraSpreads * extra, book, basePages: base, extraSpreads, extraSpreadPrice: extra }
}

const VND = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

/** "590.000 đ" — như app; khoảng trắng không ngắt để "đ" không rơi xuống dòng. */
export const vnd = (n: number): string => `${VND.format(Math.round(n))}\u00a0đ`
