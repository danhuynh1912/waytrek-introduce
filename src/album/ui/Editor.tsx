// Trình sửa album trên web (spec/73 §5.2 + §6, canvas S99): trang đôi ở giữa, kho ảnh
// bên trái (kéo thẳng vào ô), công cụ bên phải, dải trang đôi ở đáy. Màn hẹp: công cụ
// thành thẻ dưới trang. Phím: ⌘Z / ⇧⌘Z, ← → đổi trang đôi, Delete bỏ ảnh khỏi ô.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import { useTheme } from '@/hooks/useTheme'
import { frameAt, normCrop, panCrop, zoomCrop } from '../core/geometry.ts'
import type { Side, SlotBox } from '../core/geometry.ts'
import { addSpread, changePageTemplate, changeSpreadTemplate, deleteSpread, moveFrame, moveSpread, placePhoto, readiness, removeFrame, resetCover, setCaption, setCoverLine, setCrop, setLowresAck, setPageText, usedPhotos } from '../core/ops.ts'
import { albumPriceOf, vnd } from '../core/price.ts'
import type { AlbumLayout, Crop, PoolPhoto } from '../core/types.ts'
import type { RenderCtx } from '../render/context.ts'
import type { AlbumApi } from '../data/api.ts'
import type { Gate } from './AlbumApp.tsx'
import { Message, ThemeButton } from './AlbumApp.tsx'
import { Checkout } from './Checkout.tsx'
import { Canvas } from './editor/Canvas.tsx'
import type { Selection } from './editor/Canvas.tsx'
import { Pool } from './editor/Pool.tsx'
import { Strip } from './editor/Strip.tsx'
import { LayoutTool, MoreTool, PhotoTool, TextTool } from './editor/Tools.tsx'
import type { LayoutChoice } from './editor/Tools.tsx'
import { albumHref, navigate } from './nav.ts'
import { useAlbumEditor } from './useAlbumEditor.ts'

type Tab = 'pool' | 'photo' | 'layout' | 'text' | 'more'
const TABS: [Tab, string][] = [['pool', 'Kho ảnh'], ['photo', 'Ô ảnh'], ['layout', 'Kiểu trang'], ['text', 'Chữ'], ['more', '⋯']]

type Drag =
  | { kind: 'pool'; photo: string; url: string | null; touch: boolean }
  | { kind: 'slot'; slot: string; photo: string; url: string | null }
  | { kind: 'crop'; slot: SlotBox; before: AlbumLayout; crop: Crop; img: PoolPhoto }
  | { kind: 'strip'; index: number }

const SAVE_LABEL = { saved: 'Đã lưu', dirty: 'Chưa lưu', saving: 'Đang lưu…', offline: 'Mất mạng · sẽ thử lại', conflict: 'Đã sửa ở máy khác' } as const

export function Editor({ api, gate, recordingId }: { api: AlbumApi; gate: Gate; recordingId: string }) {
  const ed = useAlbumEditor(api, recordingId, gate.product)
  const specs = gate.product.album!
  const [mode, toggleTheme] = useTheme()
  const [cur, setCur] = useState(0)
  const [sel, setSel] = useState<Selection>({ slot: null, side: null })
  const [tab, setTab] = useState<Tab>('pool')
  const [hoverSlot, setHoverSlot] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [dragStrip, setDragStrip] = useState<number | null>(null)
  const [ghost, setGhost] = useState<{ x: number; y: number; url: string | null } | null>(null)
  const [checkout, setCheckout] = useState(false)
  const [priceOpen, setPriceOpen] = useState(false)
  const [poolHl, setPoolHl] = useState(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ d: Drag; x0: number; y0: number; started: boolean } | null>(null)

  const { body, layout, poolMap, views, thumbs, track } = ed
  const n = layout?.spreads.length ?? 0
  const index = Math.min(cur, n - 1)

  const ctx: RenderCtx | null = useMemo(
    () =>
      body && layout
        ? {
            body, layout, track, terrain: null, mode: 'edit', bleed: 0, backQuote: gate.catalog.album_back_quote ?? '',
            photoOf: (k) => {
              const p = poolMap.get(k)
              return p ? { url: views.get(k) ?? null, width: p.width, height: p.height } : null
            },
          }
        : null,
    [body, layout, track, poolMap, views, gate.catalog.album_back_quote],
  )
  const stripCtx: RenderCtx | null = useMemo(
    () => (ctx ? { ...ctx, photoOf: (k) => { const p = poolMap.get(k); return p ? { url: thumbs.get(k) ?? null, width: p.width, height: p.height } : null } } : null),
    [ctx, poolMap, thumbs],
  )

  const go = useCallback((i: number) => {
    setCur(Math.max(-1, Math.min(i, n - 1)))
    setSel({ slot: null, side: null })
  }, [n])

  const layoutRef = useRef(layout)
  const selRef = useRef(sel)
  useLayoutEffect(() => {
    layoutRef.current = layout
    selRef.current = sel
  })

  // Phím tắt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]') || checkout) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) ed.redo()
        else ed.undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        ed.redo()
      } else if (e.key === 'ArrowLeft' && !mod) go(index - 1)
      else if (e.key === 'ArrowRight' && !mod) go(index + 1)
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selRef.current.slot && index >= 0) {
        e.preventDefault()
        const slot = selRef.current.slot
        ed.apply((l) => removeFrame(l, index, slot))
      } else if (e.key === 'Escape') setSel({ slot: null, side: null })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ed, go, index, checkout])

  // Cuộn để phóng trong ô đang chọn (listener KHÔNG thụ động để chặn cuộn trang).
  const edRef = useRef(ed)
  useLayoutEffect(() => {
    edRef.current = ed
  })
  const wheel = useRef<{ before: AlbumLayout | null; timer: number }>({ before: null, timer: 0 })
  const hasCtx = !!ctx
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const w = wheel.current
    const onWheel = (e: WheelEvent) => {
      const el = (e.target as Element).closest('[data-slot]')
      const slot = el?.getAttribute('data-slot')
      const l = layoutRef.current
      if (!slot || !l || slot !== selRef.current.slot || index < 0) return
      const f = frameAt(l.spreads[index], slot)
      if (!f) return
      e.preventDefault()
      w.before ??= l
      edRef.current.setTransient(setCrop(l, index, slot, zoomCrop(f.crop, Math.exp(-e.deltaY * 0.0015))))
      window.clearTimeout(w.timer)
      w.timer = window.setTimeout(() => {
        if (w.before) edRef.current.commitFrom(w.before)
        w.before = null
      }, 400)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [index, hasCtx])

  const endDrag = useCallback(() => {
    drag.current = null
    setGhost(null)
    setHoverSlot(null)
    setDropAt(null)
    setDragStrip(null)
  }, [])

  const placeSelected = useCallback(
    (photo: string) => {
      const s = selRef.current.slot
      if (s && index >= 0) ed.apply((l) => placePhoto(l, index, s, photo))
      else ed.say('Chọn một ô trước')
    },
    [ed, index],
  )

  const startDrag = useCallback(
    (e: RPointerEvent, d: Drag) => {
      if (e.button !== 0) return
      drag.current = { d, x0: e.clientX, y0: e.clientY, started: false }
      const move = (ev: PointerEvent) => {
        const g = drag.current
        if (!g) return
        const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0
        if (!g.started) {
          if (Math.hypot(dx, dy) < 5) return
          if (g.d.kind === 'pool' && g.d.touch) return // chạm trên màn cảm ứng = chọn, không kéo (để cuộn kho)
          g.started = true
          if (g.d.kind === 'strip') setDragStrip(g.d.index)
        }
        if (g.d.kind === 'crop') {
          const svg = svgRef.current
          const l = layoutRef.current
          if (!svg || !l) return
          const mmPerPx = 400 / svg.getBoundingClientRect().width
          const c = panCrop(g.d.img.width, g.d.img.height, g.d.slot.w, g.d.slot.h, g.d.crop, dx * mmPerPx, dy * mmPerPx)
          ed.setTransient(setCrop(g.d.before, index, g.d.slot.key, c))
          return
        }
        const under = document.elementFromPoint(ev.clientX, ev.clientY)
        if (g.d.kind === 'strip') {
          const s = under?.closest('[data-strip]')?.getAttribute('data-strip')
          setDropAt(s != null ? Number(s) : null)
          return
        }
        setGhost({ x: ev.clientX, y: ev.clientY, url: g.d.url })
        setHoverSlot(under?.closest('[data-slot]')?.getAttribute('data-slot') ?? null)
      }
      const up = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        const g = drag.current
        if (!g) return endDrag()
        const under = document.elementFromPoint(ev.clientX, ev.clientY)
        const slot = under?.closest('[data-slot]')?.getAttribute('data-slot') ?? null
        const d = g.d
        if (d.kind === 'crop') {
          if (g.started) ed.commitFrom(d.before)
        } else if (d.kind === 'pool') {
          if (!g.started) placeSelected(d.photo)
          else if (slot && index >= 0) {
            ed.apply((l) => placePhoto(l, index, slot, d.photo))
            setSel({ slot, side: slot.split('.')[0] as Side })
            setPoolHl(false)
          }
        } else if (d.kind === 'slot') {
          if (g.started) {
            if (slot && slot !== d.slot && index >= 0) {
              ed.apply((l) => moveFrame(l, { spread: index, slot: d.slot }, { spread: index, slot }))
              setSel({ slot, side: slot.split('.')[0] as Side })
            } else if (under?.closest('[data-pool]') && index >= 0) ed.apply((l) => removeFrame(l, index, d.slot))
          }
        } else if (d.kind === 'strip') {
          const s = under?.closest('[data-strip]')?.getAttribute('data-strip')
          if (!g.started) go(d.index)
          else if (s != null && Number(s) !== d.index) {
            const to = Number(s)
            ed.apply((l) => moveSpread(l, d.index, to))
            setCur(to)
          }
        }
        endDrag()
      }
      const cancel = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        const g = drag.current
        if (g?.d.kind === 'crop' && g.started) ed.commitFrom(g.d.before)
        endDrag()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
    },
    [ed, index, endDrag, go, placeSelected],
  )

  const onSlotDown = useCallback(
    (e: RPointerEvent, s: SlotBox) => {
      const l = layoutRef.current
      if (!l) return
      const f = frameAt(l.spreads[index], s.key)
      const img = f ? poolMap.get(f.photo) : undefined
      if (selRef.current.slot === s.key && f && img) {
        e.preventDefault()
        startDrag(e, { kind: 'crop', slot: s, before: l, crop: normCrop(f.crop), img })
        return
      }
      setSel({ slot: s.key, side: s.side })
      if (f) startDrag(e, { kind: 'slot', slot: s.key, photo: f.photo, url: thumbs.get(f.photo) ?? null })
    },
    [index, poolMap, thumbs, startDrag],
  )

  if (ed.phase === 'error') {
    const t = ed.loadError === 'network' ? 'Mất mạng' : ed.loadError?.startsWith('not_printable') ? 'Chuyến này chưa làm album được' : 'Chưa mở được album'
    return <Message title={t} body="Thử lại sau." />
  }
  if (ed.phase === 'loading' || !ctx || !stripCtx || !body || !layout) return <EditorSkeleton />

  const used = usedPhotos(layout)
  const rd = readiness(body, layout, poolMap, specs.min_photos, specs.min_pages, specs.max_pages)
  const price = albumPriceOf(gate.product.price, rd.pages, specs)

  const order = (() => {
    if (rd.missingPhotos > 0) return { label: `Cần thêm ${rd.missingPhotos} ảnh`, ok: false, act: () => { setPoolHl(true); setTab('pool'); ed.say('Kéo thêm ảnh vào trang') } }
    if (rd.lowRes.length) {
      const f = rd.lowRes[0]
      return { label: `Còn ${rd.lowRes.length} ảnh nhỏ`, ok: false, act: () => { setCur(f.spread); setSel({ slot: f.slot, side: f.slot.split('.')[0] as Side }); setTab('photo') } }
    }
    if (rd.notUploaded.length) return { label: 'Ảnh đang tải lên', ok: false, act: () => ed.say('Chờ ảnh tải xong') }
    if (specs.min_pages == null || specs.max_pages == null) return { label: 'Chưa mở đặt in', ok: false, act: () => ed.say('Sản phẩm chưa đủ thông số') }
    if (!rd.pagesOk) {
      const over = specs.max_pages != null && rd.pages > specs.max_pages
      return { label: over ? `Tối đa ${specs.max_pages} trang` : `Tối thiểu ${specs.min_pages} trang`, ok: false, act: () => setTab('more') }
    }
    if (!price) return { label: 'Chưa mở đặt in', ok: false, act: () => ed.say('Sản phẩm chưa đủ thông số') }
    return { label: `Đặt in · ${vnd(price.total)}`, ok: true, act: () => setCheckout(true) }
  })()

  const more = {
    relayoutFrom: () => void ed.runServer('relayout_from', (id) => ({ action: 'relayout_from', draft_id: id, spread_index: Math.max(0, index) })),
    addSpread: () => {
      if (specs.max_pages != null && rd.pages + 2 > specs.max_pages) return ed.say(`Tối đa ${specs.max_pages} trang`)
      const at = index < 0 ? n - 1 : index
      ed.apply((l) => addSpread(l, at, `sp_${Math.random().toString(36).slice(2, 10)}`))
      setCur(at + 1)
      setSel({ slot: null, side: null })
    },
    deleteSpread: () => {
      if (index < 0) return
      if (specs.min_pages != null && rd.pages - 2 < specs.min_pages) return ed.say(`Tối thiểu ${specs.min_pages} trang`)
      ed.apply((l) => deleteSpread(l, index))
      go(Math.max(0, index - 1))
    },
    fit: async () => {
      const err = await ed.runServer('relayout_fit', (id) => ({ action: 'relayout_fit', draft_id: id, pages: specs.base_pages ?? undefined }))
      if (err?.code === 'pages_too_few') ed.say(`Cần ${err.minPages ?? '?'} trang cho chừng này ảnh`)
    },
  }

  const pickTemplate = (c: LayoutChoice) => {
    if (index < 0) return
    try {
      const r = c.kind === 'page' ? changePageTemplate(body, layout, index, c.side, c.name) : changeSpreadTemplate(body, layout, index, c.target)
      ed.apply(() => r.layout)
      setSel({ slot: null, side: c.kind === 'page' ? c.side : 'spread' in c.target ? 'S' : 'L' })
      if (r.returned.length) ed.say(`${r.returned.length} ảnh về kho`)
    } catch (err) {
      console.error('album: đổi kiểu trang hỏng —', err)
      ed.say('Trang này không đổi kiểu được')
    }
  }

  const photoTool = (
    <PhotoTool
      body={body} layout={layout} index={index} slot={sel.slot} pool={poolMap}
      onAck={(p, a) => ed.apply((l) => setLowresAck(l, p, a))}
      onSwap={() => { setPoolHl(true); setTab('pool'); ed.say('Kéo ảnh khác vào ô') }}
      onZoom={(z) => sel.slot && ed.apply((l) => { const f = frameAt(l.spreads[index], sel.slot!); return f ? setCrop(l, index, sel.slot!, { ...normCrop(f.crop), zoom: z }) : l })}
      onRemove={() => sel.slot && ed.apply((l) => removeFrame(l, index, sel.slot!))}
    />
  )
  const layoutTool = <LayoutTool body={body} layout={layout} index={index} side={sel.side} onPick={pickTemplate} />
  const textTool = (
    <TextTool
      body={body} layout={layout} index={index} slot={sel.slot} side={sel.side}
      onCaption={(p, v) => ed.apply((l) => setCaption(body, l, p, v))}
      onPageText={(k, v) => ed.apply((l) => setPageText(body, l, index, k, v))}
      onCover={(f, v) => ed.apply((l) => setCoverLine(body, l, f, v))}
      onCoverReset={() => ed.apply(resetCover)}
    />
  )
  const moreTool = <MoreTool index={index} pages={rd.pages} base={specs.base_pages} max={specs.max_pages} busy={ed.busy} actions={more} />
  const pool = (
    <Pool
      pool={ed.pool} thumbs={thumbs} used={used} uploads={ed.uploads} highlight={poolHl}
      onDown={(e, p, url) => startDrag(e, { kind: 'pool', photo: p.key, url, touch: e.pointerType === 'touch' })}
      onAdd={(files) => void ed.addFiles(files)}
      onDismissUpload={ed.dismissUpload}
    />
  )

  return (
    <>
    <div className="al-editor" inert={checkout || !!ed.conflict} onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()} onDrop={(e) => {
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      void ed.addFiles(Array.from(e.dataTransfer.files))
    }}>
      <header className="al-ed-top">
        <a className="al-icon-btn" href={albumHref('/album')} aria-label="Về danh sách chuyến" data-tip="Về danh sách" onClick={(e) => { e.preventDefault(); navigate('/album') }}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </a>
        <div className="al-ed-title">
          <b>Album · {layout.cover.title || 'Chuyến đi'}</b>
          <small className={`al-save is-${ed.save}`} role="status">{SAVE_LABEL[ed.save]}</small>
        </div>
        <div className="al-ed-actions">
          <button type="button" className="al-icon-btn" onClick={ed.undo} disabled={!ed.canUndo} aria-label="Hoàn tác" data-tip="Hoàn tác · ⌘Z">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></svg>
          </button>
          <button type="button" className="al-icon-btn" onClick={ed.redo} disabled={!ed.canRedo} aria-label="Làm lại" data-tip="Làm lại · ⇧⌘Z">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 000 11H13" /></svg>
          </button>
          <span className="al-hide-phone"><ThemeButton mode={mode} onToggle={toggleTheme} /></span>
          <button type="button" className="al-btn al-btn-quiet al-btn-preview" onClick={() => setCheckout(true)}>Xem trước</button>
        </div>
      </header>

      <aside className="al-ed-left">{pool}</aside>

      <main className="al-ed-center">
        <div className="al-stage">
          <div key={index} className={`al-sheet-wrap${index < 0 ? ' is-cover' : ''}`}>
            <Canvas
              ref={svgRef} ctx={ctx} index={index} selection={sel} hoverSlot={hoverSlot} pool={poolMap}
              onSlotDown={onSlotDown}
              onSideDown={(side) => setSel({ slot: null, side })}
              onLowRes={(s) => { setSel({ slot: s.key, side: s.side }); setTab('photo') }}
              onCoverDown={() => { setSel({ slot: null, side: null }); setTab('text') }}
            />
          </div>
          <div className="al-stage-nav">
            <button type="button" className="al-icon-btn" onClick={() => go(index - 1)} disabled={index <= -1} aria-label="Trang đôi trước" data-tip="Trang trước · ←">‹</button>
            <span>{index < 0 ? 'Bìa' : `Trang ${2 * index + 1}–${2 * index + 2} / ${2 * n}`}</span>
            <button type="button" className="al-icon-btn" onClick={() => go(index + 1)} disabled={index >= n - 1} aria-label="Trang đôi sau" data-tip="Trang sau · →">›</button>
          </div>
        </div>
        <Strip ctx={stripCtx} cur={index} dropAt={dropAt} dragging={dragStrip} canAdd={specs.max_pages == null || rd.pages + 2 <= specs.max_pages}
          onDown={(e, i) => startDrag(e, { kind: 'strip', index: i })} onGo={go} onAdd={more.addSpread} />
      </main>

      <aside className="al-ed-right">
        <nav className="al-tabs" role="tablist" aria-label="Công cụ">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`al-tab${tab === k ? ' is-on' : ''}${k === 'pool' ? ' al-only-phone' : ''}`} onClick={() => setTab(k)} aria-label={k === 'more' ? 'Thêm thao tác' : undefined}>
              {label}
            </button>
          ))}
        </nav>
        <div className={`al-panel al-only-phone${tab === 'pool' ? ' is-on' : ''}`}>{tab === 'pool' ? pool : null}</div>
        <section className={`al-panel${tab === 'photo' ? ' is-on' : ''}`} aria-label="Ô ảnh"><h3 className="al-h3 al-hide-phone">Ô ảnh</h3>{photoTool}</section>
        <section className={`al-panel${tab === 'layout' ? ' is-on' : ''}`} aria-label="Kiểu trang"><h3 className="al-h3 al-hide-phone">Kiểu trang</h3>{layoutTool}</section>
        <section className={`al-panel${tab === 'text' ? ' is-on' : ''}`} aria-label="Chữ"><h3 className="al-h3 al-hide-phone">Chữ</h3>{textTool}</section>
        <section className={`al-panel${tab === 'more' ? ' is-on' : ''}`} aria-label="Thêm thao tác"><h3 className="al-h3 al-hide-phone">Thêm</h3>{moreTool}</section>

        <div className="al-orderbar">
          {price && order.ok ? (
            <div className="al-price-wrap">
              <button type="button" className="al-info" aria-expanded={priceOpen} aria-label="Cách tính giá" onClick={() => setPriceOpen((o) => !o)}>i</button>
              {priceOpen ? (
                <div className="al-price-pop" role="status">
                  <span>{price.basePages} trang · {vnd(price.book)}</span>
                  {price.extraSpreads ? <span>+ {price.extraSpreads * 2} trang thêm · {vnd(price.extraSpreads * price.extraSpreadPrice)}</span> : <span>Chưa thêm trang</span>}
                </div>
              ) : null}
            </div>
          ) : null}
          <button type="button" className={`al-btn al-btn-order${order.ok ? ' al-btn-primary' : ''}`} onClick={order.act} disabled={!!ed.busy && order.ok}>
            {order.label}
          </button>
        </div>
      </aside>

      {ed.busy ? <div className="al-busy" role="status"><span className="al-spin" aria-hidden="true" />{ed.busy === 'insert_photos' ? 'Đang xếp ảnh mới…' : 'Đang xếp lại…'}</div> : null}
      {ed.notice ? <div className="al-toast" role="status">{ed.notice}</div> : null}
      {ghost ? (
        <div className="al-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
          {ghost.url ? <img src={ghost.url} alt="" /> : null}
        </div>
      ) : null}
    </div>
      {ed.conflict ? (
        <div className="al-modal" role="alertdialog" aria-modal="true" aria-labelledby="al-conflict-t">
          <div className="al-modal-box">
            <h2 id="al-conflict-t" className="al-h2">Đã sửa ở máy khác</h2>
            <div className="al-row-btns">
              <button type="button" className="al-btn al-btn-primary" onClick={() => ed.resolveConflict(false)}>Dùng bản mới nhất</button>
              <button type="button" className="al-btn" onClick={() => ed.resolveConflict(true)}>Giữ bản này</button>
            </div>
          </div>
        </div>
      ) : null}
      {checkout ? (
        <Checkout
          api={api} gate={gate} ctx={ctx} recordingId={recordingId} canOrder={order.ok} orderLabel={order.label} price={price}
          prepare={async () => ((await ed.flush()) ? { draftId: ed.draftId(), rev: ed.rev() } : null)}
          onClose={() => setCheckout(false)}
        />
      ) : null}
    </>
  )
}

function EditorSkeleton() {
  return (
    <div className="al-editor" aria-label="Đang mở album">
      <header className="al-ed-top"><div className="al-skel" style={{ width: 220, height: 20 }} /></header>
      <aside className="al-ed-left"><div className="al-pool-grid">{Array.from({ length: 9 }, (_, i) => <div key={i} className="al-skel al-thumb-skel" />)}</div></aside>
      <main className="al-ed-center"><div className="al-stage"><div className="al-sheet-wrap"><div className="al-skel al-skel-sheet" /></div></div></main>
      <aside className="al-ed-right"><div className="al-skel" style={{ height: 120 }} /></aside>
    </div>
  )
}
