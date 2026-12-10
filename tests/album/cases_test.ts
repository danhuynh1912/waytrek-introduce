// Bộ ca CHUNG của spec/73 (`supabase/album/cases/*.json`, chép vào tests/album/fixtures/ vì
// repo landing_web build tách riêng): phần web tự tính lại (giá hiện, đổi kiểu trang, độ nét +
// ngưỡng ảnh + số trang trước khi đặt) phải ra CÙNG kết quả engine + SQL.
import { assert, assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { albumPriceOf } from '../../src/album/core/price.ts'
import { changePageTemplate, changeSpreadTemplate, OpError, readiness, templateCandidates } from '../../src/album/core/ops.ts'
import type { AlbumLayout, AlbumSpecs, LayoutBody, PoolPhoto } from '../../src/album/core/types.ts'

// deno-lint-ignore no-explicit-any
type Any = any
const load = async (f: string): Promise<Any> => JSON.parse(await Deno.readTextFile(new URL(`./fixtures/${f}`, import.meta.url)))
const BODY = JSON.parse(await Deno.readTextFile(new URL('../../src/album/data/layout-v1.mock.json', import.meta.url))) as LayoutBody

// Bản chép phải khớp nguồn (bỏ qua khi chạy trong repo landing_web tách riêng).
const SRC = new URL('../../../supabase/album/cases/', import.meta.url)
const hasSrc = await Deno.stat(SRC).then(() => true, () => false)
Deno.test({ name: 'bản chép bộ ca = supabase/album/cases', ignore: !hasSrc, fn: async () => {
  // Bắt: engine thêm / sửa ca mà web vẫn chạy bản cũ.
  for (const e of Deno.readDirSync(SRC)) {
    if (!e.name.endsWith('.json')) continue
    assertEquals(await load(e.name), JSON.parse(await Deno.readTextFile(new URL(e.name, SRC))), e.name)
  }
} })

const price = await load('price_pages.json')
for (const c of price.cases) {
  Deno.test(`giá · ${c.name}`, () => {
    // Bắt: c.catches
    const r = albumPriceOf(c.book, c.pages, c.specs as AlbumSpecs)
    if (typeof c.expect === 'number') assertEquals(r?.total, c.expect, c.catches)
    else assertEquals(r, null, c.catches)
  })
}

const ops = await load('ops_change_template.json')
for (const c of ops.cases) {
  Deno.test(`đổi kiểu trang · ${c.name}`, () => {
    const op = c.op
    if (op.kind === 'candidates') return assertEquals(templateCandidates(BODY, op.n), c.expect.candidates, c.catches)
    const layout = { v: 1, layout_version: 1, spreads: c.spreads, photos: {} } as unknown as AlbumLayout
    const run = () => (op.kind === 'change_page' ? changePageTemplate(BODY, layout, op.spread_index, op.side, op.template) : changeSpreadTemplate(BODY, layout, op.spread_index, op.target))
    if (c.expect.error) {
      const e = assertThrows(run, OpError)
      return assertEquals(e.code, c.expect.error, c.catches)
    }
    const r = run()
    for (const [i, sp] of Object.entries(c.expect.spreads_at)) assertEquals(r.layout.spreads[Number(i)], sp, c.catches)
    c.spreads.forEach((sp: Any, i: number) => {
      if (!(String(i) in c.expect.spreads_at)) assertEquals(r.layout.spreads[i], sp, 'trang đôi khác phải giữ nguyên')
    })
    assertEquals(r.returned, c.expect.returned, c.catches)
  })
}

// Kiểm sớm của web (`readiness`) chỉ gánh bốn luật: số trang, ảnh chưa tải, độ nét, ngưỡng ảnh.
// Ca của luật khác (ô, kiểu trang, chủ ảnh, chữ…) là việc của máy chủ — bỏ qua ở đây.
const val = await load('validate_rules.json')
const MINE = /^bad_album:(pages|photo_not_uploaded|lowres|min_photos)/
for (const c of val.cases) {
  const err: string | undefined = c.expect.error
  const touchesOther = c.delete || c.pad || (c.patch && Object.keys(c.patch).some((k) => !['spreads', 'photos'].includes(k)))
  if ((err && !MINE.test(err)) || (!err && touchesOther)) continue
  if (c.pool?.some?.((p: Any) => p.foreign || p.deleted)) continue
  Deno.test(`kiểm sớm · ${c.name}`, () => {
    const layout = { ...structuredClone(val.defaults.layout), ...structuredClone(c.patch ?? {}) } as AlbumLayout
    if (Array.isArray(layout.photos)) return
    const usesForeign = layout.spreads.some((s) => (s.frames ?? []).some((f) => /frgn|dele/.test(f.photo ?? '')))
    if (usesForeign || layout.spreads.some((s) => (s.frames ?? []).some((f) => !f.photo))) return
    const specs = c.specs ?? val.defaults.specs
    const pool = new Map<string, PoolPhoto>((c.pool ?? val.defaults.pool).map((p: Any) => [p.key, { ...p, ref_id: null, path: null, captured_at: null }]))
    const r = readiness(BODY, layout, pool, specs.min_photos ?? 5, specs.min_pages ?? null, specs.max_pages ?? null)
    if (!err) {
      assert(r.pagesOk && !r.lowRes.length && !r.notUploaded.length && !r.missingPhotos, c.catches)
      assertEquals([r.pages, r.distinctPhotos], [c.expect.pages, c.expect.photos])
    } else if (err === 'bad_album:pages') assert(!r.pagesOk, c.catches)
    else if (err === 'bad_album:min_photos') assert(r.missingPhotos > 0, c.catches)
    else if (err.startsWith('bad_album:lowres:')) assert(r.lowRes.some((x) => x.photo === err.split(':')[2]), c.catches)
    else assert(r.notUploaded.includes(err.split(':')[2]), c.catches)
  })
}
