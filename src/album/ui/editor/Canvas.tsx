// Trang đôi đang sửa, to nhất giữa màn. Vẽ bằng trình vẽ chung (`render/`), đè lên
// một lớp nhận chạm: ô ảnh (chọn / kéo / cắt khung), nửa trang (chọn trang để đổi kiểu),
// dấu cảnh báo ảnh nhỏ. Không giữ state — mọi thao tác báo lên `Editor`.

import { forwardRef } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import { dpiOf, frameAt, normCrop, sidesOf, slotsOf, templateOf } from '../../core/geometry.ts'
import type { Side, SlotBox } from '../../core/geometry.ts'
import type { PoolPhoto } from '../../core/types.ts'
import type { RenderCtx } from '../../render/context.ts'
import { CoverContent, SpreadContent } from '../../render/Spread.tsx'
import { coverWidth } from '../../render/style.ts'

export interface Selection {
  slot: string | null
  side: Side | null
}

export interface CanvasProps {
  ctx: RenderCtx
  index: number
  selection: Selection
  hoverSlot: string | null
  pool: ReadonlyMap<string, PoolPhoto>
  onSlotDown: (e: RPointerEvent, slot: SlotBox) => void
  onSideDown: (side: Side) => void
  onLowRes: (slot: SlotBox) => void
  onCoverDown: () => void
}

export const Canvas = forwardRef<SVGSVGElement, CanvasProps>(function Canvas(p, ref) {
  const { ctx, index } = p
  if (index < 0) {
    const w = coverWidth(ctx)
    return (
      <svg ref={ref} className="al-sheet" viewBox={`0 0 ${w} 200`} role="img" aria-label="Bìa album" onPointerDown={p.onCoverDown}>
        <CoverContent ctx={ctx} />
      </svg>
    )
  }
  const spread = ctx.layout.spreads[index]
  const slots = slotsOf(ctx.body, spread)
  return (
    <svg ref={ref} className="al-sheet" viewBox="0 0 400 200" role="img" aria-label={`Trang ${2 * index + 1}–${2 * index + 2}`}>
      <SpreadContent ctx={ctx} index={index} />
      <line x1={200} x2={200} y1={0} y2={200} stroke="#000" strokeOpacity={0.12} strokeWidth={0.3} pointerEvents="none" />
      {sidesOf(spread).map((side) => {
        const x = side === 'R' ? 200 : 0
        const w = side === 'S' ? 400 : 200
        const fixed = templateOf(ctx.body, spread, side)?.fixed
        const on = p.selection.side === side && !p.selection.slot
        return (
          <rect
            key={side}
            data-side={side}
            className={`al-hit-side${on ? ' is-on' : ''}`}
            x={x}
            y={0}
            width={w}
            height={200}
            fill="transparent"
            vectorEffect="non-scaling-stroke"
            aria-label={fixed ? 'Trang tự dựng' : 'Chọn trang'}
            onPointerDown={() => p.onSideDown(side)}
          />
        )
      })}
      {slots.map((s) => {
        const f = frameAt(spread, s.key)
        const ph = f ? p.pool.get(f.photo) : undefined
        const low = f && ph && ph.width && ph.height ? dpiOf(ph.width, ph.height, s.w, s.h, normCrop(f.crop).zoom) < ctx.body.min_dpi : false
        const acked = f ? !!ctx.layout.photos[f.photo]?.lowres_ack : false
        const on = p.selection.slot === s.key
        return (
          <g key={s.key}>
            <rect
              data-slot={s.key}
              className={`al-hit-slot${on ? ' is-on' : ''}${p.hoverSlot === s.key ? ' is-drop' : ''}${f ? '' : ' is-empty'}`}
              x={s.x}
              y={s.y}
              width={s.w}
              height={s.h}
              fill="transparent"
              vectorEffect="non-scaling-stroke"
              onPointerDown={(e) => p.onSlotDown(e, s)}
            />
            {!f && ctx.mode === 'edit' ? (
              <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 1.2} fontSize={Math.min(3.4, s.w / 14)} textAnchor="middle" className="al-slot-hint" pointerEvents="none">
                Kéo ảnh vào đây
              </text>
            ) : null}
            {low && !acked ? (
              <g className="al-lowres" role="button" aria-label="Ảnh nhỏ, in sẽ mờ" onPointerDown={(e) => { e.stopPropagation(); p.onLowRes(s) }}>
                <circle cx={s.x + s.w - 6} cy={s.y + 6} r={3.6} />
                <text x={s.x + s.w - 6} y={s.y + 7.4} fontSize={4.2} textAnchor="middle">!</text>
              </g>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
})
