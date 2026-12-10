// /album/print — trang in cho bộ dựng PDF (spec/73 §7, §11.2). Bộ dựng (Chrome không
// đầu, chặn mạng ngoài Supabase Storage) đặt `window.__ALBUM_PRINT__` rồi chờ
// `window.__ALBUM_PRINT_READY__ === true` (mọi ảnh + font đã tải). Hỏng ⇒
// `window.__ALBUM_PRINT_ERROR__` = lý do và KHÔNG bao giờ báo sẵn sàng — bộ dựng dừng.
// Chunk riêng: không kéo supabase-js, không gọi mạng ngoài URL ảnh được đưa vào.
//
// Khổ: `pages` 203 × 206 mm mỗi trang (tràn 3 mép ngoài, mép gáy không tràn) ·
// `spreads` 406 × 206 · `cover` (400 + gáy + 2 × tràn) × 206. Khổ thật in ra ở
// `window.__ALBUM_PRINT_SHEET__` để bộ dựng đặt `page.pdf({ width, height })`.

import '../render/fonts.css'
import { useEffect, useMemo, useState } from 'react'
import { segmentsOf } from '../core/mapping.ts'
import { parsePrintPayload, sheetSize } from '../core/print.ts'
import type { PrintPayload } from '../core/print.ts'
import type { RenderCtx } from '../render/context.ts'
import { CoverContent, SpreadContent } from '../render/Spread.tsx'

declare global {
  interface Window {
    __ALBUM_PRINT__?: unknown
    __ALBUM_PRINT_READY__?: boolean
    __ALBUM_PRINT_ERROR__?: string
    __ALBUM_PRINT_SHEET__?: { mode: string; w_mm: number; h_mm: number; count: number }
  }
}

const WAIT_MS = 30_000

function fail(msg: string) {
  window.__ALBUM_PRINT_ERROR__ = msg
  console.error('album/print:', msg)
}

async function demoPayload(): Promise<unknown> {
  if (!import.meta.env.DEV) return undefined
  const q = new URLSearchParams(window.location.search)
  if (q.get('mock') !== '1') return undefined
  const m = await import('../data/mock.ts')
  const mode = q.get('mode')
  return m.demoPrintPayload(mode === 'spreads' || mode === 'cover' ? mode : 'pages')
}

/** Chờ bộ dựng đặt dữ liệu (đặt trước hay sau khi trang chạy đều được). */
async function waitForPayload(): Promise<unknown> {
  const t0 = Date.now()
  while (window.__ALBUM_PRINT__ === undefined) {
    const demo = await demoPayload()
    if (demo !== undefined) return demo
    if (Date.now() - t0 > WAIT_MS) throw new Error('không nhận được __ALBUM_PRINT__ sau 30 s')
    await new Promise((r) => setTimeout(r, 100))
  }
  return window.__ALBUM_PRINT__
}

function loadImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      img.decode().then(resolve, resolve)
    }
    img.onerror = () => reject(new Error(url))
    img.src = url
  })
}

export default function PrintPage() {
  const [p, setP] = useState<PrintPayload | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.appendChild(robots)
    window.__ALBUM_PRINT_READY__ = false
    waitForPayload()
      .then((raw) => setP(parsePrintPayload(raw)))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e)
        fail(msg)
        setError(msg)
      })
    return () => robots.remove()
  }, [])

  const ctx: RenderCtx | null = useMemo(() => {
    if (!p) return null
    const byKey = new Map(p.photos.map((x) => [x.key, x]))
    let track: number[][][] = []
    try {
      track = segmentsOf(p.track ?? null)
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    }
    return {
      body: p.layout_body, layout: p.layout, track, terrain: p.terrain, mode: 'print', bleed: p.bleed_mm, backQuote: p.back_quote,
      photoOf: (k) => {
        const x = byKey.get(k)
        return x ? { url: x.url, width: x.width, height: x.height } : null
      },
    }
  }, [p])

  const sheet = useMemo(() => (p ? sheetSize(p) : null), [p])

  useEffect(() => {
    if (!p || !sheet) return
    const count = p.mode === 'pages' ? 2 * p.layout.spreads.length : p.mode === 'spreads' ? p.layout.spreads.length : 1
    window.__ALBUM_PRINT_SHEET__ = { mode: p.mode, w_mm: sheet.w, h_mm: sheet.h, count }
    const urls = [...new Set([...p.photos.map((x) => x.url), ...(p.terrain ? [p.terrain.href] : [])])]
    let alive = true
    const fonts = ["700 10px 'WT Chakra Petch'", "400 10px 'WT Inter Tight'", "500 10px 'WT Inter Tight'", "600 10px 'WT Inter Tight'"].map((f) =>
      document.fonts.load(f, 'ĐÃ LÊN ĐỈNH').then((list) => {
        if (!list.length) throw new Error(`font ${f}`)
      }),
    )
    Promise.all([...fonts, ...urls.map(loadImage)])
      .then(() => document.fonts.ready)
      .then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      .then(() => {
        if (alive && !window.__ALBUM_PRINT_ERROR__) window.__ALBUM_PRINT_READY__ = true
      })
      .catch((e: unknown) => {
        const msg = `asset_failed: ${e instanceof Error ? e.message : String(e)}`
        fail(msg)
        if (alive) setError(msg)
      })
    return () => {
      alive = false
    }
  }, [p, sheet])

  if (error) return <pre className="al-print-error" role="alert">album/print: {error}</pre>
  if (!p || !ctx || !sheet) return null
  const b = p.bleed_mm
  const pageCss = `@page { size: ${sheet.w}mm ${sheet.h}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
.al-pg { width: ${sheet.w}mm; height: ${sheet.h}mm; break-after: page; page-break-after: always; overflow: hidden }
.al-pg svg { display: block; width: 100%; height: 100% }`
  let sheets
  if (p.mode === 'cover') {
    sheets = [
      <div className="al-pg" key="cover">
        <svg viewBox={`${-b} ${-b} ${sheet.w} ${sheet.h}`} xmlns="http://www.w3.org/2000/svg"><CoverContent ctx={ctx} /></svg>
      </div>,
    ]
  } else if (p.mode === 'spreads') {
    sheets = p.layout.spreads.map((sp, i) => (
      <div className="al-pg" key={sp.id}>
        <svg viewBox={`${-b} ${-b} ${sheet.w} ${sheet.h}`} xmlns="http://www.w3.org/2000/svg"><SpreadContent ctx={ctx} index={i} /></svg>
      </div>
    ))
  } else {
    sheets = p.layout.spreads.flatMap((sp, i) => [
      <div className="al-pg" key={`${sp.id}-L`}>
        <svg viewBox={`${-b} ${-b} ${sheet.w} ${sheet.h}`} xmlns="http://www.w3.org/2000/svg"><SpreadContent ctx={ctx} index={i} /></svg>
      </div>,
      <div className="al-pg" key={`${sp.id}-R`}>
        <svg viewBox={`200 ${-b} ${sheet.w} ${sheet.h}`} xmlns="http://www.w3.org/2000/svg"><SpreadContent ctx={ctx} index={i} /></svg>
      </div>,
    ])
  }
  return (
    <>
      <style>{pageCss}</style>
      {sheets}
    </>
  )
}
