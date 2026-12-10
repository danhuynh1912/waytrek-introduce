// Hằng + hàm nhỏ của trình vẽ (không phải component — tách khỏi .tsx để Fast Refresh sạch).

import { useId } from 'react'
import { pagesOf, spineMm } from '../core/geometry.ts'
import type { Rect } from '../core/types.ts'
import type { RenderCtx } from './context.ts'

export const LIME = '#BDFE2E'
export const INK = '#1A1A17'
export const PAPER = '#F1EFE7'
export const WHITE = '#FFFFFF'
export const SPINE = '#111110'
/** Font in = TTF của app (`public/album/fonts/`, spec/73 §5.4); tên Google Fonts chỉ là đường lui. */
export const DISPLAY = "'WT Chakra Petch', 'Chakra Petch', sans-serif"
export const BODY = "'WT Inter Tight', 'Inter Tight', sans-serif"

/** id an toàn cho `url(#…)` (useId của React có ký tự lạ). */
export function useSvgId(prefix: string): string {
  return prefix + useId().replace(/[^a-zA-Z0-9_-]/g, '')
}

/** Cỡ chữ to nhất mà không tràn bề ngang (Chakra Petch chữ hoa ≈ 0,66 em/ký tự). */
export const fitSize = (txt: string, maxW: number, maxS: number, em = 0.66): number =>
  Math.min(maxS, maxW / (Math.max(1, Array.from(txt).length) * em))

/** Mở rộng ô chạm mép NGOÀI trang đôi ra lề tràn khi in (mép gáy x = 200 không tràn). */
export function bleedRect(r: Rect, bleed: number, spreadW = 400): Rect {
  if (!bleed) return r
  let { x, y, w, h } = r
  if (x <= 0) { x -= bleed; w += bleed }
  if (x + w >= spreadW) w += bleed
  if (y <= 0) { y -= bleed; h += bleed }
  if (y + h >= 200) h += bleed
  return { x, y, w, h }
}

export const nfVi = (n: number, d = 0): string => n.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d })

export function wrapWords(txt: string, max: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const w of txt.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + ' ' + w).length > max) {
      lines.push(cur)
      cur = w
    } else cur = cur ? cur + ' ' + w : w
  }
  return cur ? [...lines, cur] : lines
}

/** Bề ngang bìa trải phẳng (mm), chưa kể lề tràn. */
export const coverWidth = (ctx: RenderCtx): number => 400 + spineMm(ctx.body, pagesOf(ctx.layout.spreads))
