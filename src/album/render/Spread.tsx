/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Trình vẽ trang album — MỘT trình vẽ cho màn sửa, xem trước và trang in (spec/73 §6).
// Toạ độ mm: trang đôi 400 × 200 (trái 0–200, phải 200–400); bìa = sau · gáy · trước.

import type { ReactNode } from 'react'
import { sidesOf, spineMm, templateOf, pagesOf } from '../core/geometry.ts'
import { MAP_PAD } from '../core/mapping.ts'
import { giftLine } from './book.ts'
import type { RenderCtx } from './context.ts'
import { MapLayer } from './map.tsx'
import { PageView, WideView } from './pages.tsx'
import { Display, Label, Logo, T, Vignette } from './prims.tsx'
import { BODY, DISPLAY, INK, PAPER, SPINE, bleedRect, fitSize, useSvgId, wrapWords } from './style.ts'

/** Nội dung một trang đôi (`<g>` trong hệ 400 × 200). Lớp nhận chạm của màn sửa nằm ở `ui/editor/Canvas`. */
export function SpreadContent({ ctx, index }: { ctx: RenderCtx; index: number }) {
  const spread = ctx.layout.spreads[index]
  if (!spread) return null
  const parts: ReactNode[] = []
  for (const side of sidesOf(spread)) {
    const tpl = templateOf(ctx.body, spread, side)
    if (!tpl) {
      // Bố cục trỏ tới kiểu không có trong bảng hình học: nói ra ngay trên trang (máy chủ cũng từ chối).
      parts.push(
        <T key={side} x={side === 'R' ? 300 : 100} y={100} s={4} a="middle" c="#D93A30">
          Kiểu trang lạ
        </T>,
      )
      continue
    }
    if (side === 'S') parts.push(<WideView key="S" ctx={ctx} spread={spread} index={index} tpl={tpl} />)
    else parts.push(<PageView key={side} ctx={ctx} spread={spread} index={index} side={side} tpl={tpl} name={spread.pages![side === 'L' ? 0 : 1]} />)
  }
  return (
    <g>
      {ctx.mode === 'print' ? <rect x={-ctx.bleed} y={-ctx.bleed} width={400 + 2 * ctx.bleed} height={200 + 2 * ctx.bleed} fill={PAPER} /> : null}
      {parts}
    </g>
  )
}

/** Bìa: sau (câu WayTrek tặng) · gáy · trước (bản đồ + tên núi to nhất + tên + ngày). */
export function CoverContent({ ctx }: { ctx: RenderCtx }) {
  const sp = spineMm(ctx.body, pagesOf(ctx.layout.spreads))
  const fx = 200 + sp
  const c = ctx.layout.cover
  const fm = ctx.body.cover.front.map
  const b = ctx.mode === 'print' ? ctx.bleed : 0
  const fade = useSvgId('fade')
  const quoteLines = wrapWords(ctx.backQuote, 20)
  const lh = 10.8
  const y0 = 98 - ((quoteLines.length - 1) * lh) / 2
  const spineTxt = [c.title, c.line2].filter(Boolean).join(' · ')
  const logoS = Math.min(9, sp * 0.7)
  return (
    <g>
      <rect x={-b} y={-b} width={400 + sp + 2 * b} height={200 + 2 * b} fill={PAPER} />
      {/* bìa sau */}
      {quoteLines.length ? (
        <>
          <T x={100} y={y0 - 14} s={26} f={DISPLAY} w={700} a="middle" o={0.14}>“</T>
          {quoteLines.map((l, i) => (
            <T key={i} x={100} y={y0 + i * lh} s={8.4} w={600} a="middle">{l}</T>
          ))}
          <Label x={100} y={y0 + (quoteLines.length - 1) * lh + 13} a="middle" s={2.2} o={0.6}>{giftLine(ctx.layout)}</Label>
        </>
      ) : null}
      <Logo x={95.5} y={166} s={9} />
      <Label x={100} y={186} a="middle" s={1.9} o={0.4}>WAYTREK.SITE</Label>
      {/* gáy */}
      <rect x={200} y={-b} width={sp} height={200 + 2 * b} fill={SPINE} />
      <Logo x={200 + (sp - logoS) / 2} y={200 - logoS - 5} s={logoS} />
      <T x={200 + sp / 2} y={100} s={Math.min(3.4, sp * 0.45)} f={DISPLAY} w={700} a="middle" c="#F7F7F7" ls={0.8} tr={`rotate(90 ${200 + sp / 2} 100)`} >
        {spineTxt}
      </T>
      {/* bìa trước */}
      <MapLayer ctx={ctx} frame={{ x: fx + fm.x, y: fm.y, w: fm.w, h: fm.h }} clip={bleedRect({ x: fx + fm.x, y: fm.y, w: fm.w, h: fm.h }, b, 400 + sp)} pad={MAP_PAD.cover} vignette />
      <defs>
        <linearGradient id={fade} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={PAPER} stopOpacity={0} />
          <stop offset="1" stopColor={PAPER} />
        </linearGradient>
      </defs>
      <rect x={fx} y={fm.y + fm.h - 20} width={200 + b} height={21} fill={`url(#${fade})`} />
      {ctx.mode === 'print' && ctx.terrain ? <Vignette r={{ x: fx - 14, y: -6, w: 228, h: fm.h + 6 }} inner={0.55} /> : null}
      <Logo x={fx + 12} y={12} s={9} />
      <T x={fx + 24} y={18.2} s={3.6} f={DISPLAY} w={700} ls={0.7}>WAYTREK</T>
      <Display x={fx + 12} y={166} s={fitSize(c.title, 176, 19)} ls={0.2}>{c.title}</Display>
      {c.line2 ? <Display x={fx + 12} y={177.5} s={fitSize(c.line2, 176, 7)} ls={0.3}>{c.line2}</Display> : null}
      {c.line3 ? <T x={fx + 12} y={185} s={3.4} f={BODY} o={0.65}>{c.line3}</T> : null}
      {ctx.mode === 'edit' && !c.title ? <rect x={fx + 12} y={150} width={176} height={18} fill={INK} fillOpacity={0.06} /> : null}
    </g>
  )
}


