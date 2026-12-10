// Thao tác MÁY MÓC trên bố cục (spec/73 §11.2 "Thao tác tại chỗ"): làm ngay ở máy,
// không gọi mạng, rồi `album_draft_save(base_rev)`. Mọi hàm THUẦN: nhận bố cục, trả
// bố cục mới (không sửa bản cũ — hoàn tác giữ được từng bước). Không hàm nào tính
// số liệu / giờ / vị trí ảnh: đó là việc của engine (N8).

import { dpiOf, frameAt, normCrop, slotsOf } from './geometry.ts'
import type { Side } from './geometry.ts'
import type { AlbumLayout, Crop, CoverText, Frame, LayoutBody, PageTemplate, PhotoMeta, PoolPhoto, Spread } from './types.ts'

const EMPTY_META: PhotoMeta = {
  time: null, day: null, km: null, frac: null, elev: null, lat: null, lon: null, caption: '', lowres_ack: false,
}

function withSpread(layout: AlbumLayout, i: number, f: (s: Spread) => Spread): AlbumLayout {
  if (i < 0 || i >= layout.spreads.length) throw new RangeError(`spread ${i} không có`)
  const spreads = layout.spreads.slice()
  spreads[i] = f(spreads[i])
  return { ...layout, spreads }
}

function setFrame(s: Spread, slot: string, frame: Frame | null): Spread {
  const rest = (s.frames ?? []).filter((f) => f.slot !== slot)
  return { ...s, frames: frame ? [...rest, frame] : rest }
}

/** Ảnh trong kho chưa có dòng `photos` (vd vừa đồng bộ) ⇒ dòng rỗng: không giờ, không ghim — không bịa số. */
function ensureMeta(layout: AlbumLayout, key: string): AlbumLayout {
  if (layout.photos[key]) return layout
  return { ...layout, photos: { ...layout.photos, [key]: { ...EMPTY_META } } }
}

/** Đặt ảnh từ kho vào ô (ô đang có ảnh thì thay; khung cắt về giữa). */
export function placePhoto(layout: AlbumLayout, i: number, slot: string, photo: string): AlbumLayout {
  return withSpread(ensureMeta(layout, photo), i, (s) => setFrame(s, slot, { slot, photo, crop: { cx: 0.5, cy: 0.5, zoom: 1 } }))
}

/** Kéo ảnh từ ô này sang ô kia: ô đích có ảnh thì ĐỔI CHỖ hai ảnh; khung cắt về giữa. */
export function moveFrame(layout: AlbumLayout, from: { spread: number; slot: string }, to: { spread: number; slot: string }): AlbumLayout {
  if (from.spread === to.spread && from.slot === to.slot) return layout
  const a = frameAt(layout.spreads[from.spread], from.slot)
  if (!a) return layout
  const b = frameAt(layout.spreads[to.spread], to.slot)
  const crop = { cx: 0.5, cy: 0.5, zoom: 1 }
  let next = withSpread(layout, from.spread, (s) => setFrame(s, from.slot, b ? { slot: from.slot, photo: b.photo, crop } : null))
  next = withSpread(next, to.spread, (s) => setFrame(s, to.slot, { slot: to.slot, photo: a.photo, crop }))
  return next
}

export function removeFrame(layout: AlbumLayout, i: number, slot: string): AlbumLayout {
  return withSpread(layout, i, (s) => setFrame(s, slot, null))
}

export function setCrop(layout: AlbumLayout, i: number, slot: string, crop: Crop): AlbumLayout {
  return withSpread(layout, i, (s) => {
    const f = frameAt(s, slot)
    return f ? setFrame(s, slot, { ...f, crop: normCrop(crop) }) : s
  })
}

/** Bỏ ký tự điều khiển (máy chủ từ chối `[[:cntrl:]]`) và cắt theo trần của bảng hình học. */
export function cleanText(v: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  return Array.from(v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')).slice(0, max).join('')
}

export function setCaption(body: LayoutBody, layout: AlbumLayout, photo: string, caption: string): AlbumLayout {
  const base = ensureMeta(layout, photo)
  const meta = { ...base.photos[photo], caption: cleanText(caption, body.limits.caption_max) }
  return { ...base, photos: { ...base.photos, [photo]: meta } }
}

export function setLowresAck(layout: AlbumLayout, photo: string, ack: boolean): AlbumLayout {
  const base = ensureMeta(layout, photo)
  return { ...base, photos: { ...base.photos, [photo]: { ...base.photos[photo], lowres_ack: ack } } }
}

export function setCoverLine(body: LayoutBody, layout: AlbumLayout, field: keyof CoverText, value: string): AlbumLayout {
  return { ...layout, cover: { ...layout.cover, [field]: cleanText(value, body.limits.title_max) } }
}

/** "Về mặc định": ba dòng bìa về bản engine tính. */
export function resetCover(layout: AlbumLayout): AlbumLayout {
  const a = layout.cover.auto
  return { ...layout, cover: { ...layout.cover, title: a.title, line2: a.line2, line3: a.line3 } }
}

export function setPageText(body: LayoutBody, layout: AlbumLayout, i: number, key: string, value: string): AlbumLayout {
  return withSpread(layout, i, (s) => ({ ...s, texts: { ...(s.texts ?? {}), [key]: cleanText(value, body.limits.caption_max) } }))
}

export function moveSpread(layout: AlbumLayout, from: number, to: number): AlbumLayout {
  const n = layout.spreads.length
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return layout
  const spreads = layout.spreads.slice()
  const [s] = spreads.splice(from, 1)
  spreads.splice(to, 0, s)
  return { ...layout, spreads }
}

/** Thêm trang đôi trống `["grid4","grid4"]` ngay sau `after` (spec §11.2). */
export function addSpread(layout: AlbumLayout, after: number, id: string): AlbumLayout {
  const spreads = layout.spreads.slice()
  spreads.splice(after + 1, 0, { id, pages: ['grid4', 'grid4'], frames: [] })
  return { ...layout, spreads }
}

export function deleteSpread(layout: AlbumLayout, i: number): AlbumLayout {
  if (layout.spreads.length <= 1) return layout
  return { ...layout, spreads: layout.spreads.filter((_, k) => k !== i) }
}

// ---------- Đổi kiểu trang — CÙNG quy tắc engine (`supabase/functions/album/engine/ops.ts`),
// khoá bằng bộ ca chung `supabase/album/cases/ops_change_template.json` (bản chép ở
// tests/album/fixtures/). Ảnh lấp ô mới THEO THỨ TỰ Ô của kiểu cũ, thừa về kho, khung cắt
// về mặc định (ô đổi tỉ lệ).

export class OpError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

export interface OpResult {
  layout: AlbumLayout
  /** Ảnh rời trang (về kho), theo thứ tự cũ. */
  returned: string[]
}

const CROP = (): Crop => ({ cx: 0.5, cy: 0.5, zoom: 1 })

/** Ứng viên cho một trang có `n` ảnh: kiểu ảnh (không cố định, trừ `summit`) có ĐÚNG n ô, ≤ 5, thứ tự bảng. */
export function templateCandidates(body: LayoutBody, n: number): string[] {
  return Object.entries(body.pages)
    .filter(([name, t]) => !t.fixed && name !== 'summit' && (t.photos?.length ?? 0) === n)
    .map(([name]) => name)
    .slice(0, 5)
}

const slotOrder = (tpl: PageTemplate | undefined): string[] => (tpl?.photos ?? []).map((c) => c.slot)

/** Khung ảnh của một bên, theo thứ tự ô của kiểu đang dùng (ô lạ xuống cuối, giữ thứ tự cũ). */
export function framesOfSide(body: LayoutBody, sp: Spread, side: Side): Frame[] {
  const tpl = side === 'S' ? body.spreads[sp.spread ?? ''] : body.pages[sp.pages?.[side === 'L' ? 0 : 1] ?? '']
  const order = slotOrder(tpl)
  const rank = (f: Frame) => {
    const i = order.indexOf(f.slot.slice(2))
    return i < 0 ? order.length : i
  }
  return (sp.frames ?? [])
    .filter((f) => f.slot.startsWith(`${side}.`))
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
    .map((x) => x.f)
}

function fill(keys: string[], tpl: PageTemplate, side: string): { frames: Frame[]; rest: string[] } {
  const slots = slotOrder(tpl)
  return { frames: keys.slice(0, slots.length).map((photo, i) => ({ slot: `${side}.${slots[i]}`, photo, crop: CROP() })), rest: keys.slice(slots.length) }
}

function cloneWithSpread(layout: AlbumLayout, i: number): { out: AlbumLayout; sp: Spread } {
  if (!Number.isInteger(i) || i < 0 || i >= layout.spreads.length) throw new OpError('bad_spread_index')
  const out = structuredClone(layout)
  return { out, sp: out.spreads[i] }
}

/** Đổi kiểu MỘT trang (trái/phải) sang kiểu ảnh `template`. */
export function changePageTemplate(body: LayoutBody, layout: AlbumLayout, i: number, side: 'L' | 'R', template: string): OpResult {
  const { out, sp } = cloneWithSpread(layout, i)
  if (!sp.pages) throw new OpError('not_a_page_spread')
  const tpl = body.pages[template]
  if (!tpl || tpl.fixed) throw new OpError('bad_template')
  const page = side === 'L' ? 0 : 1
  if (body.pages[sp.pages[page]]?.fixed) throw new OpError('fixed_page')
  const keys = framesOfSide(body, sp, side).map((f) => f.photo)
  const { frames, rest } = fill(keys, tpl, side)
  const other = (sp.frames ?? []).filter((f) => !f.slot.startsWith(`${side}.`))
  sp.pages = page === 0 ? [template, sp.pages[1]] : [sp.pages[0], template]
  const all = side === 'L' ? [...frames, ...other] : [...other, ...frames]
  if (all.length) sp.frames = all
  else delete sp.frames
  return { layout: out, returned: rest }
}

/** Đổi kiểu cả trang đôi: sang tràn hai trang (`{spread}`) hoặc hai kiểu trang (`{pages}`); ảnh trái rồi phải. */
export function changeSpreadTemplate(body: LayoutBody, layout: AlbumLayout, i: number, target: { spread: string } | { pages: [string, string] }): OpResult {
  const { out, sp } = cloneWithSpread(layout, i)
  const isFixed = (n: string) => body.pages[n]?.fixed
  if (sp.pages && (isFixed(sp.pages[0]) || isFixed(sp.pages[1]))) throw new OpError('fixed_page')
  const keys = sp.spread ? framesOfSide(body, sp, 'S').map((f) => f.photo) : [...framesOfSide(body, sp, 'L'), ...framesOfSide(body, sp, 'R')].map((f) => f.photo)
  let frames: Frame[]
  let rest: string[]
  if ('spread' in target) {
    const tpl = body.spreads[target.spread]
    if (!tpl) throw new OpError('bad_template')
    ;({ frames, rest } = fill(keys, tpl, 'S'))
    delete sp.pages
    delete sp.chapter
    sp.spread = target.spread
  } else {
    const [a, b] = target.pages
    const ta = body.pages[a], tb = body.pages[b]
    if (!ta || !tb || ta.fixed || tb.fixed) throw new OpError('bad_template')
    const l = fill(keys, ta, 'L')
    const r = fill(l.rest, tb, 'R')
    frames = [...l.frames, ...r.frames]
    rest = r.rest
    delete sp.spread
    delete sp.chapter
    sp.pages = [a, b]
  }
  if (frames.length) sp.frames = frames
  else delete sp.frames
  return { layout: out, returned: rest }
}

/**
 * Gộp phần ENGINE TÍNH của bản máy chủ (sau `autolayout` force:false: số liệu, hồ sơ độ cao,
 * khung bản đồ, chương, chữ bìa mặc định, meta ảnh) vào bố cục người dùng đang sửa. Phần người
 * dùng làm (trang đôi, chữ bìa đã sửa, chú thích, "Vẫn dùng") giữ nguyên — không ghi đè việc của họ.
 */
export function mergeComputed(mine: AlbumLayout, server: AlbumLayout): AlbumLayout {
  const photos: Record<string, PhotoMeta> = { ...mine.photos }
  for (const [k, m] of Object.entries(server.photos ?? {})) {
    const own = mine.photos[k]
    photos[k] = own ? { ...m, caption: own.caption, lowres_ack: own.lowres_ack } : m
  }
  return {
    ...mine,
    stats: server.stats,
    profile: server.profile,
    track_bbox: server.track_bbox,
    chapters: server.chapters,
    cover: { ...mine.cover, auto: server.cover.auto },
    photos,
  }
}

/** Ảnh đang có mặt trên trang (khoá khác nhau). */
export function usedPhotos(layout: AlbumLayout): Set<string> {
  const s = new Set<string>()
  for (const sp of layout.spreads) for (const f of sp.frames ?? []) s.add(f.photo)
  return s
}

export interface LowRes {
  spread: number
  slot: string
  photo: string
  dpi: number
}

/** Ô có ảnh dưới `min_dpi` mà chưa "Vẫn dùng" — cùng luật máy chủ (`bad_album:lowres`). */
export function lowResFrames(body: LayoutBody, layout: AlbumLayout, pool: ReadonlyMap<string, PoolPhoto>, includeAcked = false): LowRes[] {
  const out: LowRes[] = []
  layout.spreads.forEach((sp, i) => {
    for (const s of slotsOf(body, sp)) {
      const f = frameAt(sp, s.key)
      if (!f) continue
      const p = pool.get(f.photo)
      if (!p || !p.width || !p.height) continue
      const dpi = dpiOf(p.width, p.height, s.w, s.h, normCrop(f.crop).zoom)
      if (dpi < body.min_dpi && (includeAcked || !layout.photos[f.photo]?.lowres_ack)) out.push({ spread: i, slot: s.key, photo: f.photo, dpi })
    }
  })
  return out
}

export interface OrderReadiness {
  pages: number
  distinctPhotos: number
  /** Ảnh còn thiếu để đạt `min_photos` (0 = đủ). */
  missingPhotos: number
  lowRes: LowRes[]
  notUploaded: string[]
  pagesOk: boolean
}

/** Kiểm sớm trước khi đặt (máy chủ vẫn là chủ luật — `_shop_album_validate`). */
export function readiness(body: LayoutBody, layout: AlbumLayout, pool: ReadonlyMap<string, PoolPhoto>, minPhotos: number, minPages: number | null, maxPages: number | null): OrderReadiness {
  const used = usedPhotos(layout)
  const pages = 2 * layout.spreads.length
  return {
    pages,
    distinctPhotos: used.size,
    missingPhotos: Math.max(0, minPhotos - used.size),
    lowRes: lowResFrames(body, layout, pool),
    notUploaded: [...used].filter((k) => !pool.get(k)?.uploaded),
    // Máy chủ đòi CẢ min_pages lẫn max_pages (thiếu ⇒ bad_album:pages).
    pagesOk: minPages != null && maxPages != null && pages >= minPages && pages <= maxPages,
  }
}
