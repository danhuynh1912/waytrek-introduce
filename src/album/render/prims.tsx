/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Mảnh vẽ chung của trình vẽ trang album (spec/73 §6): chữ, ảnh cắt khung, nhãn giờ,
// logo, giấy. MỌI chữ là text node của React ⇒ tự thoát ký tự (B6) — tuyệt đối
// không bao giờ chèn chuỗi HTML ở thư mục này (test render_test.tsx chặn).
// Thiết kế chép từ `marketing/album-chuyen-di/chuyen-that/album.html` (đã duyệt).

import type { ReactNode } from 'react'
import type { Crop, Rect } from '../core/types.ts'
import type { RenderCtx } from './context.ts'
import { cropViewBox } from '../core/geometry.ts'
import { BODY, DISPLAY, INK, LIME, PAPER, WHITE, fitSize, useSvgId } from './style.ts'




interface TProps {
  x: number
  y: number
  s: number
  children: ReactNode
  f?: string
  w?: number
  a?: 'start' | 'middle' | 'end'
  ls?: number
  o?: number
  c?: string
  tr?: string
}

export function T({ x, y, s, children, f = BODY, w = 500, a, ls, o, c = INK, tr }: TProps) {
  return (
    <text x={x} y={y} fontFamily={f} fontWeight={w} fontSize={s} letterSpacing={ls} textAnchor={a} fill={c} fillOpacity={o} transform={tr}>
      {children}
    </text>
  )
}

export const Label = (p: { x: number; y: number; children: ReactNode; s?: number; o?: number; c?: string; a?: 'start' | 'middle' | 'end' }) => (
  <T x={p.x} y={p.y} s={p.s ?? 2.1} w={600} ls={0.4} o={p.o ?? 0.55} c={p.c} a={p.a}>
    {p.children}
  </T>
)

export const Display = (p: { x: number; y: number; s: number; children: ReactNode; c?: string; a?: 'start' | 'middle' | 'end'; ls?: number }) => (
  <T x={p.x} y={p.y} s={p.s} f={DISPLAY} w={700} c={p.c} a={p.a} ls={p.ls}>
    {p.children}
  </T>
)

export const Paper = ({ x, w = 200 }: { x: number; w?: number }) => <rect x={x} y={0} width={w} height={200} fill={PAPER} />

const W_PATH =
  'M20.5562 61.8462L20.5562 31.979L14.6157 38.8188L10.0571 34.8599L21.2954 21.9185L26.5933 23.8979L26.5933 49.4731L40.5825 22.5083L46.2808 23.9507L45.8511 48.6304L58.9282 22.5454L61.6265 20.8794L73.8257 20.8794L73.8257 26.9165L63.4897 26.9165L45.2993 63.1987L39.5825 61.7935L40.021 36.7017L26.2544 63.2358L20.5562 61.8462Z'

export const Logo = ({ x, y, s }: { x: number; y: number; s: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect width={s} height={s} rx={s * 0.32} fill="#000" />
    <path transform={`translate(${s * 0.04} ${s * 0.04}) scale(${s * 0.011})`} d={W_PATH} fill={LIME} />
  </g>
)

/** Ảnh cắt theo khung (crop), phủ kín ô. Chưa có ảnh ⇒ ô xám (màn sửa) / để giấy (in). */
export function Photo({ ctx, photo, rect, crop }: { ctx: RenderCtx; photo: string; rect: Rect; crop?: Crop }) {
  const src = ctx.photoOf(photo)
  if (!src || !src.width || !src.height) {
    return ctx.mode === 'print' ? null : <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill={INK} fillOpacity={0.1} />
  }
  const [vx, vy, vw, vh] = cropViewBox(src.width, src.height, rect.w, rect.h, crop)
  return (
    <svg x={rect.x} y={rect.y} width={rect.w} height={rect.h} viewBox={`${vx} ${vy} ${vw} ${vh}`} preserveAspectRatio="none">
      {src.url ? <image href={src.url} width={src.width} height={src.height} preserveAspectRatio="none" /> : <rect width={src.width} height={src.height} fill={INK} fillOpacity={0.1} />}
    </svg>
  )
}


/** Nhãn nhỏ đè lên ảnh: giờ chụp (+ chú thích). Không đánh số ảnh (D6). */
export function Chip({ x, y, time, caption, maxW = 80 }: { x: number; y: number; time: string | null; caption: string; maxW?: number }) {
  let txt = [time, caption].filter(Boolean).join(' · ')
  if (!txt) return null
  const maxChars = Math.floor((maxW - 3) / 1.12)
  if (Array.from(txt).length > maxChars) txt = Array.from(txt).slice(0, Math.max(1, maxChars - 1)).join('') + '…'
  const w = Math.min(maxW, 3 + Array.from(txt).length * 1.12)
  return (
    <g>
      <rect x={x} y={y} width={w} height={4.6} rx={2.3} fill="#000" fillOpacity={0.55} />
      <T x={x + 1.6} y={y + 3.25} s={2.3} w={600} c={WHITE}>
        {txt}
      </T>
    </g>
  )
}

/** Chú thích trên nền tối dần ở đáy ảnh tràn (trang `full`, kiểu `pano`). */
export function ScrimCap({ x, w, caption, when }: { x: number; w: number; caption: string; when: string | null }) {
  const id = useSvgId('sc')
  return (
    <g>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopOpacity={0} />
          <stop offset="1" stopOpacity={0.55} />
        </linearGradient>
      </defs>
      <rect x={x} y={170} width={w} height={30} fill={`url(#${id})`} />
      {caption ? (
        <Display x={x + 12} y={181} s={Math.min(7, fitSize(caption, w - 24, 7, 0.56))} c={WHITE}>
          {caption}
        </Display>
      ) : null}
      {when ? (
        <T x={x + 12} y={188} s={2.8} w={600} c={WHITE} ls={0.3}>
          {when}
        </T>
      ) : null}
    </g>
  )
}

export function Vignette({ r, inner = 0.5 }: { r: Rect; inner?: number }) {
  const id = useSvgId('vig')
  return (
    <g>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={PAPER} stopOpacity={0} />
          <stop offset={inner} stopColor={PAPER} stopOpacity={0} />
          <stop offset=".86" stopColor={PAPER} stopOpacity={0.92} />
          <stop offset="1" stopColor={PAPER} />
        </radialGradient>
      </defs>
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={`url(#${id})`} />
    </g>
  )
}

