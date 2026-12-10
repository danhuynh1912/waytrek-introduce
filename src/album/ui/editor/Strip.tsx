// Dải trang đôi ở đáy: Bìa · 1–2 · 3–4 … · ＋. Chạm để tới, kéo để đổi thứ tự.

import { memo, useEffect, useRef } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import type { RenderCtx } from '../../render/context.ts'
import { CoverContent, SpreadContent } from '../../render/Spread.tsx'
import { coverWidth } from '../../render/style.ts'

export interface StripProps {
  ctx: RenderCtx
  cur: number
  dropAt: number | null
  dragging: number | null
  canAdd: boolean
  onDown: (e: RPointerEvent, index: number) => void
  onGo: (index: number) => void
  onAdd: () => void
}

const Mini = memo(function Mini({ ctx, index }: { ctx: RenderCtx; index: number }) {
  return index < 0 ? (
    <svg viewBox={`0 0 ${coverWidth(ctx)} 200`} aria-hidden="true"><CoverContent ctx={ctx} /></svg>
  ) : (
    <svg viewBox="0 0 400 200" aria-hidden="true"><SpreadContent ctx={ctx} index={index} /></svg>
  )
})

export function Strip({ ctx, cur, dropAt, dragging, canAdd, onDown, onGo, onAdd }: StripProps) {
  const box = useRef<HTMLOListElement>(null)
  useEffect(() => {
    box.current?.querySelector('.is-cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [cur])
  const n = ctx.layout.spreads.length
  return (
    <nav className="al-strip" aria-label="Các trang đôi">
      <ol ref={box}>
        <li>
          <button type="button" className={`al-strip-item${cur === -1 ? ' is-cur' : ''}`} onClick={() => onGo(-1)} aria-current={cur === -1 ? 'true' : undefined} aria-label="Bìa">
            <Mini ctx={ctx} index={-1} />
            <span>Bìa</span>
          </button>
        </li>
        {ctx.layout.spreads.map((sp, i) => (
          <li key={sp.id} className={dropAt === i && dragging !== i ? 'is-drop' : ''}>
            <button
              type="button"
              data-strip={i}
              className={`al-strip-item${cur === i ? ' is-cur' : ''}${dragging === i ? ' is-drag' : ''}`}
              onPointerDown={(e) => onDown(e, i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onGo(i)
                }
              }}
              aria-current={cur === i ? 'true' : undefined}
              aria-label={`Trang ${2 * i + 1}–${2 * i + 2}`}
            >
              <Mini ctx={ctx} index={i} />
              <span>{`${2 * i + 1}–${2 * i + 2}`}</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="al-strip-add" onClick={onAdd} disabled={!canAdd} aria-label="Thêm trang đôi" data-tip={canAdd ? 'Thêm trang đôi' : 'Đã tối đa số trang'}>
            ＋
          </button>
        </li>
      </ol>
      <span className="sr-only" aria-live="polite">{n} trang đôi</span>
    </nav>
  )
}
