// Công cụ bên phải: Kiểu trang (≤ 5, có hình) · Ảnh (độ nét, phóng, bỏ khỏi ô) ·
// Chữ (chú thích / chữ trang / ba dòng bìa) · ⋯ (xếp lại, thêm / xoá trang đôi, gọn về
// số trang gốc). Chỉ hiện thứ dùng được ở chỗ đang chọn.

import { useState } from 'react'
import type { Side } from '../../core/geometry.ts'
import { MAX_ZOOM, dpiOf, frameAt, normCrop, slotsOf, templateOf } from '../../core/geometry.ts'
import { framesOfSide, templateCandidates } from '../../core/ops.ts'
import type { AlbumLayout, CoverText, LayoutBody, PoolPhoto } from '../../core/types.ts'

/** Một lựa chọn "Kiểu trang": đổi một trang, hoặc cả trang đôi (tràn hai trang ↔ hai trang). */
export type LayoutChoice =
  | { kind: 'page'; side: 'L' | 'R'; name: string }
  | { kind: 'spread'; target: { spread: string } | { pages: [string, string] } }

export function TemplateThumb({ body, name, wide }: { body: LayoutBody; name: string; wide: boolean }) {
  const t = wide ? body.spreads[name] : body.pages[name]
  const w = wide ? 400 : 200
  if (!t) return null
  return (
    <svg viewBox={`0 0 ${w} 200`} aria-hidden="true" className={wide ? 'is-wide' : ''}>
      <rect width={w} height={200} className="al-tt-paper" />
      {t.photos.map((c) => <rect key={c.slot} x={c.x} y={c.y} width={c.w} height={c.h} className="al-tt-photo" />)}
      {t.texts.map((c) => <rect key={c.slot} x={c.x} y={c.y + c.h / 2 - 3} width={c.w * 0.6} height={6} className="al-tt-text" />)}
    </svg>
  )
}

/**
 * ≤ 5 kiểu (Hick): kiểu đang dùng + các kiểu có ĐÚNG số ảnh của trang (luật engine
 * `templateCandidates`) + "Tràn hai trang" khi cả trang đôi chỉ có ≤ 1 ảnh.
 */
export function LayoutTool({ body, layout, index, side, onPick }: { body: LayoutBody; layout: AlbumLayout; index: number; side: Side | null; onPick: (c: LayoutChoice) => void }) {
  if (index < 0) return <p className="al-muted">Bìa có một kiểu.</p>
  const sp = layout.spreads[index]
  const s: Side = sp.spread ? 'S' : side === 'R' ? 'R' : 'L'
  const tpl = templateOf(body, sp, s)
  if (!tpl) return null
  if (tpl.fixed) return <p className="al-muted">{tpl.label.vi} · trang tự dựng</p>
  type Item = { key: string; label: string; name: string; wide: boolean; on: boolean; choice: LayoutChoice }
  const items: Item[] = []
  if (s === 'S') {
    items.push({ key: `s-${sp.spread}`, label: tpl.label.vi, name: sp.spread!, wide: true, on: true, choice: { kind: 'spread', target: { spread: sp.spread! } } })
    for (const n of templateCandidates(body, 1)) items.push({ key: `p-${n}`, label: body.pages[n].label.vi, name: n, wide: false, on: false, choice: { kind: 'spread', target: { pages: [n, n] } } })
  } else {
    const current = sp.pages![s === 'L' ? 0 : 1]
    const n = framesOfSide(body, sp, s).length
    items.push({ key: `p-${current}`, label: tpl.label.vi, name: current, wide: false, on: true, choice: { kind: 'page', side: s, name: current } })
    for (const name of templateCandidates(body, Math.max(1, n))) {
      if (name !== current) items.push({ key: `p-${name}`, label: body.pages[name].label.vi, name, wide: false, on: false, choice: { kind: 'page', side: s, name } })
    }
    const both = sp.pages!.every((p) => !body.pages[p]?.fixed)
    const total = (sp.frames ?? []).length
    for (const [name, t] of Object.entries(body.spreads)) {
      if (both && total <= t.photos.length) items.push({ key: `s-${name}`, label: t.label.vi, name, wide: true, on: false, choice: { kind: 'spread', target: { spread: name } } })
    }
  }
  return (
    <div>
      {s !== 'S' ? <p className="al-tool-sub">{s === 'L' ? 'Trang trái' : 'Trang phải'}</p> : null}
      <div className="al-tpl-grid" role="radiogroup" aria-label="Kiểu trang">
        {items.slice(0, 5).map((it) => (
          <button key={it.key} type="button" role="radio" aria-checked={it.on} aria-label={it.label} className={`al-tpl${it.on ? ' is-on' : ''}${it.wide ? ' is-wide' : ''}`} onClick={() => !it.on && onPick(it.choice)}>
            <TemplateThumb body={body} name={it.name} wide={it.wide} />
            <span>{it.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function PhotoTool({ body, layout, index, slot, pool, onAck, onSwap, onZoom, onRemove }: {
  body: LayoutBody; layout: AlbumLayout; index: number; slot: string | null; pool: ReadonlyMap<string, PoolPhoto>
  onAck: (photo: string, ack: boolean) => void; onSwap: () => void; onZoom: (z: number) => void; onRemove: () => void
}) {
  if (index < 0 || !slot) return <p className="al-muted">Chọn một ô ảnh.</p>
  const sp = layout.spreads[index]
  const f = frameAt(sp, slot)
  const box = slotsOf(body, sp).find((s) => s.key === slot)
  if (!f || !box) return <p className="al-muted">Kéo ảnh từ kho vào ô.</p>
  const p = pool.get(f.photo)
  const zoom = normCrop(f.crop).zoom
  const dpi = p ? Math.round(dpiOf(p.width, p.height, box.w, box.h, zoom)) : null
  const low = dpi != null && dpi < body.min_dpi
  const meta = layout.photos[f.photo]
  return (
    <div className="al-photo-tool">
      <p className="al-tool-sub">{[meta?.day, meta?.time].filter(Boolean).join(' · ') || 'Ảnh không có giờ'}{dpi != null ? ` · ${dpi} dpi` : ''}</p>
      {low ? (
        <div className={`al-warn${meta?.lowres_ack ? ' is-acked' : ''}`} role={meta?.lowres_ack ? undefined : 'alert'}>
          <b>{meta?.lowres_ack ? 'Đã chấp nhận ảnh nhỏ' : 'Ảnh nhỏ, in sẽ mờ'}</b>
          <div className="al-row-btns">
            {meta?.lowres_ack ? (
              <button type="button" className="al-btn al-btn-small" onClick={() => onAck(f.photo, false)}>Bỏ chấp nhận</button>
            ) : (
              <button type="button" className="al-btn al-btn-small" onClick={() => onAck(f.photo, true)}>Vẫn dùng</button>
            )}
            <button type="button" className="al-btn al-btn-small" onClick={onSwap}>Đổi ảnh</button>
          </div>
        </div>
      ) : null}
      <label className="al-field">
        <span>Phóng</span>
        <input type="range" min={1} max={MAX_ZOOM} step={0.05} value={zoom} onChange={(e) => onZoom(Number(e.target.value))} aria-valuetext={`${zoom.toFixed(1)} lần`} />
      </label>
      <p className="al-hint">Kéo trong ô để cắt · cuộn để phóng</p>
      <button type="button" className="al-btn al-btn-small al-btn-quiet" onClick={onRemove}>Bỏ khỏi ô</button>
    </div>
  )
}

/** Ô nhập giữ chữ đang gõ cục bộ, ghi vào bố cục khi rời ô / Enter — một bước hoàn tác cho một lần sửa. */
function TextInput({ label, value, max, onCommit, placeholder }: { label: string; value: string; max: number; onCommit: (v: string) => void; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const v = draft ?? value
  return (
    <label className="al-field">
      <span>{label}</span>
      <input
        type="text"
        value={v}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft != null && draft !== value) onCommit(draft)
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(null)
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
      <small className="al-count">{Array.from(v).length}/{max}</small>
    </label>
  )
}

const PAGE_TEXT_LABEL: Record<string, string> = { head: 'Tiêu đề trang', note: 'Ghi chú chương', title: 'Tên trên mục lục', cap: '' }

export function TextTool({ body, layout, index, slot, side, onCaption, onPageText, onCover, onCoverReset }: {
  body: LayoutBody; layout: AlbumLayout; index: number; slot: string | null; side: Side | null
  onCaption: (photo: string, v: string) => void; onPageText: (key: string, v: string) => void
  onCover: (f: keyof CoverText, v: string) => void; onCoverReset: () => void
}) {
  if (index < 0) {
    const c = layout.cover
    const isAuto = c.title === c.auto.title && c.line2 === c.auto.line2 && c.line3 === c.auto.line3
    return (
      <div>
        <TextInput key={`t-${c.title}`} label="Tên núi" value={c.title} max={body.limits.title_max} onCommit={(v) => onCover('title', v)} />
        <TextInput key={`2-${c.line2}`} label="Tên · ngày" value={c.line2} max={body.limits.title_max} onCommit={(v) => onCover('line2', v)} />
        <TextInput key={`3-${c.line3}`} label="Dòng nhỏ" value={c.line3} max={body.limits.title_max} onCommit={(v) => onCover('line3', v)} />
        <button type="button" className="al-btn al-btn-small al-btn-quiet" disabled={isAuto} onClick={onCoverReset}>Về mặc định</button>
      </div>
    )
  }
  const sp = layout.spreads[index]
  const f = slot ? frameAt(sp, slot) : undefined
  const s: Side | null = slot ? (slot.split('.')[0] as Side) : side
  const tpl = s ? templateOf(body, sp, s) : null
  const pageTexts = (tpl?.texts ?? []).filter((t) => PAGE_TEXT_LABEL[t.slot])
  if (!f && !pageTexts.length) return <p className="al-muted">Chọn ảnh để viết chú thích.</p>
  return (
    <div>
      {f ? <TextInput key={`c-${f.photo}`} label="Chú thích" value={layout.photos[f.photo]?.caption ?? ''} max={body.limits.caption_max} onCommit={(v) => onCaption(f.photo, v)} /> : null}
      {s && pageTexts.map((t) => {
        const k = `${s}.${t.slot}`
        return <TextInput key={`${index}-${k}`} label={PAGE_TEXT_LABEL[t.slot]} value={sp.texts?.[k] ?? ''} max={body.limits.caption_max} onCommit={(v) => onPageText(k, v)} />
      })}
    </div>
  )
}

export interface MoreActions {
  relayoutFrom: () => void
  addSpread: () => void
  deleteSpread: () => void
  fit: () => void
}

export function MoreTool({ index, pages, base, max, busy, actions }: { index: number; pages: number; base: number | null; max: number | null; busy: string | null; actions: MoreActions }) {
  const [confirm, setConfirm] = useState(false)
  const atMax = max != null && pages >= max
  const [maxNote, setMaxNote] = useState(false)
  return (
    <div className="al-more">
      {confirm ? (
        <div className="al-confirm" role="alertdialog" aria-label="Xếp lại từ trang này?">
          <b>Xếp lại từ trang này?</b>
          <div className="al-row-btns">
            <button type="button" className="al-btn al-btn-small al-btn-primary" onClick={() => { setConfirm(false); actions.relayoutFrom() }}>Xếp lại</button>
            <button type="button" className="al-btn al-btn-small" onClick={() => setConfirm(false)}>Thôi</button>
          </div>
        </div>
      ) : (
        <button type="button" className="al-menu-item" disabled={index < 0 || !!busy} onClick={() => setConfirm(true)}>
          {busy === 'relayout_from' ? <span className="al-spin" aria-hidden="true" /> : null}Xếp lại từ trang này
        </button>
      )}
      <button type="button" className={`al-menu-item${atMax ? ' is-dim' : ''}`} onClick={() => (atMax ? setMaxNote(true) : actions.addSpread())}>
        Thêm trang đôi
      </button>
      {maxNote && atMax ? <p className="al-hint" role="status">Tối đa {max} trang</p> : null}
      <button type="button" className="al-menu-item" disabled={index < 0 || pages <= 2} onClick={actions.deleteSpread}>
        Xoá trang đôi này
      </button>
      {base != null && pages > base ? (
        <button type="button" className="al-menu-item" disabled={!!busy} onClick={actions.fit}>
          {busy === 'relayout_fit' ? <span className="al-spin" aria-hidden="true" /> : null}Gọn về {base} trang
        </button>
      ) : null}
    </div>
  )
}
