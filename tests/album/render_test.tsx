/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Trình vẽ SVG của album (spec/73 §6, B6): chữ người dùng (chú thích, chữ bìa, chữ trang) là
// text node của React ⇒ in NGUYÊN VĂN, không bao giờ thành thẻ. Trang in mở trong Chrome của
// bộ dựng — một chú thích chèn được <script> là chạy mã trên máy admin.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AlbumLayout, LayoutBody } from '../../src/album/core/types.ts'
import type { RenderCtx } from '../../src/album/render/context.ts'
import { CoverContent, SpreadContent } from '../../src/album/render/Spread.tsx'

const BODY = JSON.parse(await Deno.readTextFile(new URL('../../src/album/data/layout-v1.mock.json', import.meta.url))) as LayoutBody
const XSS = '<script>alert(1)</script>'
const IMG = '<img src=x onerror=alert(1)>'

function ctx(): RenderCtx {
  const meta = (caption: string) => ({ time: '08:06', day: '04.12', km: 0, frac: 0.1, elev: 1105, lat: 22.52, lon: 103.62, caption, lowres_ack: false })
  const auto = { title: XSS, line2: IMG, line3: '3.046 m' }
  const layout: AlbumLayout = {
    v: 1, layout_version: 1, tz: 'Asia/Ho_Chi_Minh', cover: { style: 'map', ...auto, auto },
    stats: { distance_km: '12,3', gain_m: '2.142', hours: '26', date_range: '04–05.12.2026', peak_m: '3.046', summit_at: '10:10', summit_day: '05.12.2026' },
    profile: [[0, 1100], [6, 3046], [12.3, 1100]], track_bbox: [103.58, 22.5, 103.66, 22.54],
    chapters: [{ n: 1, title: XSS, range: '08:06 → 16:07', count: 2, from_frac: 0, to_frac: 1, note: IMG }],
    spreads: [
      { id: 'a', pages: ['full', 'big'], frames: [{ slot: 'L.a', photo: 'x' }, { slot: 'R.a', photo: 'y' }] },
      { id: 'b', pages: ['pair', 'grid4'], frames: [{ slot: 'L.a', photo: 'x' }, { slot: 'R.a', photo: 'y' }], texts: { 'L.head': XSS } },
      { id: 'c', spread: 'pano', frames: [{ slot: 'S.a', photo: 'y' }] },
      { id: 'd', pages: ['chapter', 'index'], chapter: 1, texts: { 'R.title': IMG } },
      { id: 'e', pages: ['map', 'end'] },
    ],
    photos: { x: meta(XSS), y: meta(IMG) },
  }
  return {
    body: BODY, layout, track: [[[103.6, 22.51, 1100], [103.62, 22.53, 3046]], [[103.63, 22.53, 2000], [103.65, 22.52, 1200]]],
    terrain: null, mode: 'print', bleed: 3, backQuote: XSS,
    photoOf: () => ({ url: 'https://example.test/a.jpg', width: 3000, height: 2000 }),
  }
}

Deno.test('chú thích / chữ bìa / chữ trang có <script>, <img onerror> ⇒ hiện nguyên văn, không thành thẻ', () => {
  // Bắt: ai đó đổi trình vẽ sang chuỗi HTML (innerHTML) — chèn mã vào trang in (B6).
  const c = ctx()
  const html = [renderToStaticMarkup(<svg><CoverContent ctx={c} /></svg>), ...c.layout.spreads.map((_, i) => renderToStaticMarkup(<svg><SpreadContent ctx={c} index={i} /></svg>))].join('\n')
  assertEquals(/<script/i.test(html), false)
  assertEquals(/<img/i.test(html), false)
  assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'chú thích <script> phải in nguyên văn')
  assert(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'chú thích <img> phải in nguyên văn')
})

Deno.test('trình vẽ album không dùng innerHTML / dangerouslySetInnerHTML', async () => {
  // Bắt: một lối tắt vẽ chuỗi HTML lọt vào thư mục album (kể cả màn sửa).
  const bad: string[] = []
  const walk = async (dir: URL) => {
    for await (const e of Deno.readDir(dir)) {
      const u = new URL(e.name + (e.isDirectory ? '/' : ''), dir)
      if (e.isDirectory) await walk(u)
      else if (/\.(tsx?|css)$/.test(e.name) && /dangerouslySetInnerHTML|\.innerHTML\b|insertAdjacentHTML/.test(await Deno.readTextFile(u))) bad.push(e.name)
    }
  }
  await walk(new URL('../../src/album/', import.meta.url))
  assertEquals(bad, [])
})

Deno.test('ảnh tràn lề khi in: ô chạm mép ngoài nới thêm lề tràn, mép gáy thì không', () => {
  // Bắt: bản in có viền trắng ở mép cắt (ảnh không ra lề tràn) hoặc ảnh lấn qua gáy.
  const c = ctx()
  const html = renderToStaticMarkup(<svg><SpreadContent ctx={c} index={2} /></svg>)
  assert(html.includes('x="-3" y="-3" width="406" height="206"'), html.slice(0, 400))
  const full = renderToStaticMarkup(<svg><SpreadContent ctx={c} index={0} /></svg>)
  assert(full.includes('x="-3" y="-3" width="203" height="206"'), 'trang trái tràn trái/trên/dưới, không tràn gáy')
})
