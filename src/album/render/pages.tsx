/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Vẽ MỘT trang (x0 = 0 trang trái, 200 trang phải) hoặc một trang đôi tràn, từ bảng
// hình học + bố cục. Kiểu trang cố định vẽ từ `stats`/`profile`/`chapters`/`photos`/
// `cover` (spec/73 §11.2) — chỉ ĐỌC số engine đã ghi, không tính lại.

import type { ReactNode } from 'react'
import { frameAt, sideX0 } from '../core/geometry.ts'
import type { Side } from '../core/geometry.ts'
import { MAP_PAD, projection, scaleLabel } from '../core/mapping.ts'
import type { Frame, PageTemplate, Rect, Spread } from '../core/types.ts'
import { bookPhotos, whenOf } from './book.ts'
import type { RenderCtx } from './context.ts'
import { MapLayer } from './map.tsx'
import { Chip, Display, Label, Logo, Paper, Photo, ScrimCap, T } from './prims.tsx'
import { BODY, DISPLAY, INK, LIME, WHITE, bleedRect, fitSize, nfVi } from './style.ts'

export interface PageArgs {
  ctx: RenderCtx
  spread: Spread
  index: number
  side: Side
  tpl: PageTemplate
  name: string
}

const pageNo = (index: number, side: Side) => (side === 'R' ? 2 * index + 2 : 2 * index + 1)

const Folio = ({ x0, n, light }: { x0: number; n: number; light?: boolean }) => (
  <Label x={x0 === 0 ? 10 : 390} y={194} a={x0 === 0 ? 'start' : 'end'} o={light ? 0.8 : 0.45} s={2} c={light ? WHITE : INK}>
    {String(n).padStart(2, '0')}
  </Label>
)

function RunHead({ ctx, x0 }: { ctx: RenderCtx; x0: number }) {
  const { title } = ctx.layout.cover
  const peak = ctx.layout.stats.peak_m
  const txt = [title, peak ? `${peak} M` : null].filter(Boolean).join(' · ')
  return (
    <Label x={x0 === 0 ? 10 : 390} y={9} a={x0 === 0 ? 'start' : 'end'} o={0.35} s={1.8}>
      {txt}
    </Label>
  )
}

/** Ô ảnh của trang: ảnh cắt khung, ô trống chỉ hiện ở màn sửa. */
function Cell({ ctx, rect, frame, chip }: { ctx: RenderCtx; rect: Rect & { bleed?: boolean }; frame: Frame | undefined; chip?: { maxW: number } }) {
  if (!frame) {
    if (ctx.mode !== 'edit') return null
    return <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill={INK} fillOpacity={0.06} stroke={INK} strokeOpacity={0.25} strokeWidth={0.3} strokeDasharray="1.2 1.2" />
  }
  const r = ctx.mode === 'print' ? bleedRect(rect, ctx.bleed) : rect
  const meta = ctx.layout.photos[frame.photo]
  return (
    <g>
      <Photo ctx={ctx} photo={frame.photo} rect={r} crop={frame.crop} />
      {chip ? <Chip x={rect.x + 2} y={rect.y + rect.h - 6.6} time={meta?.time ?? null} caption={meta?.caption ?? ''} maxW={Math.min(chip.maxW, rect.w - 4)} /> : null}
    </g>
  )
}

const cellRect = (x0: number, c: Rect & { bleed?: boolean }): Rect & { bleed?: boolean } => ({ x: x0 + c.x, y: c.y, w: c.w, h: c.h, bleed: c.bleed })

function textOf(spread: Spread, side: Side, slot: string): string {
  return spread.texts?.[`${side}.${slot}`] ?? ''
}

/** Trang có ô ảnh (full, big, portrait, pair, stack2, trio, grid4, summit). */
function PhotoPage({ ctx, spread, index, side, tpl, name }: PageArgs) {
  const x0 = sideX0(side)
  const frames = tpl.photos.map((c) => frameAt(spread, `${side}.${c.slot}`))
  const lead = frames[0] ? frames[0].photo : null
  const meta = lead ? ctx.layout.photos[lead] : undefined
  if (name === 'full') {
    return (
      <g>
        <Paper x={x0} />
        <Cell ctx={ctx} rect={cellRect(x0, tpl.photos[0])} frame={frames[0]} />
        {lead ? <ScrimCap x={x0} w={200} caption={meta?.caption ?? ''} when={whenOf(ctx.layout, lead)} /> : null}
        <Folio x0={x0} n={pageNo(index, side)} light={!!lead} />
      </g>
    )
  }
  const parts: ReactNode[] = []
  const chips = name !== 'big'
  tpl.photos.forEach((c, i) => parts.push(<Cell key={c.slot} ctx={ctx} rect={cellRect(x0, c)} frame={frames[i]} chip={chips ? { maxW: 82 } : undefined} />))
  if (name === 'big' && lead) {
    const cap = meta?.caption ?? ''
    const when = whenOf(ctx.layout, lead)
    const capCell = tpl.texts.find((t) => t.slot === 'cap')
    const cx = x0 + (capCell?.x ?? 22)
    const cy = capCell?.y ?? 160
    parts.push(
      <g key="cap">
        {cap ? <Display x={cx} y={cy + 10} s={fitSize(`“${cap}”`, capCell?.w ?? 156, 8, 0.56)}>{`“${cap}”`}</Display> : null}
        {when ? <T x={cx} y={cap ? cy + 18 : cy + 8} s={2.9} w={600} ls={0.3}>{when}</T> : null}
      </g>,
    )
  }
  const head = tpl.texts.find((t) => t.slot === 'head')
  if (head) {
    const h = textOf(spread, side, 'head')
    if (h) parts.push(<Display key="head" x={x0 + head.x} y={head.y + 16} s={fitSize(h, head.w, 10, 0.62)}>{h}</Display>)
  }
  if (tpl.stamp) parts.push(<Stamp key="stamp" x0={x0} st={tpl.stamp} peak={ctx.layout.stats.peak_m} />)
  return (
    <g>
      <Paper x={x0} />
      <RunHead ctx={ctx} x0={x0} />
      {parts}
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

function Stamp({ x0, st, peak }: { x0: number; st: { cx: number; cy: number; r: number }; peak: string | null }) {
  const x = x0 + st.cx, y = st.cy
  return (
    <g transform={`rotate(-8 ${x} ${y})`}>
      <circle cx={x} cy={y} r={st.r} fill={LIME} />
      <T x={x} y={y - 3.6} s={1.9} w={600} a="middle" ls={0.4}>ĐÃ LÊN ĐỈNH</T>
      {peak ? <Display x={x} y={y + 3.6} s={6.4} a="middle">{peak}</Display> : null}
      {peak ? <T x={x} y={y + 7.8} s={2} w={600} a="middle" ls={0.3}>MÉT</T> : null}
    </g>
  )
}

/** Trang bản đồ ghim chỗ chụp. */
function MapPage({ ctx, index, side, tpl }: PageArgs) {
  const x0 = sideX0(side)
  const m = tpl.map ?? { x: 0, y: 0, w: 200, h: 200, bleed: true }
  const frame = ctx.mode === 'print' && m.bleed ? bleedRect(cellRect(x0, m), ctx.bleed) : cellRect(x0, m)
  const inner = cellRect(x0, m)
  const bbox = ctx.layout.track_bbox
  const scale = bbox ? scaleLabel(projection(bbox, inner, MAP_PAD.page).metersPerMm) : null
  return (
    <g>
      <Paper x={x0} />
      <MapLayer ctx={ctx} frame={inner} clip={frame} pad={MAP_PAD.page} pins="all" vignette terrainNote />
      <RunHead ctx={ctx} x0={x0} />
      {scale ? <Label x={x0 + 14} y={184} s={1.8} o={0.5}>{scale}</Label> : null}
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

function Stat({ x, y, l, v, u }: { x: number; y: number; l: string; v: string; u: string }) {
  return (
    <g>
      <Label x={x} y={y} s={1.9}>{l}</Label>
      <T x={x} y={y + 9} s={8.5} f={DISPLAY} w={700}>
        {v}
        {u ? <tspan fontFamily={BODY} fontWeight={500} fontSize={3} fillOpacity={0.6} dx={1}>{u}</tspan> : null}
      </T>
    </g>
  )
}

/** Mục lục ảnh: tên chuyến + số đo + lưới ảnh nhỏ kèm giờ. */
function IndexPage({ ctx, spread, index, side }: PageArgs) {
  const x0 = sideX0(side)
  const L = ctx.layout
  const title = textOf(spread, side, 'title') || L.cover.title
  const stats = [
    L.stats.distance_km ? { l: 'QUÃNG ĐƯỜNG', v: L.stats.distance_km, u: 'km' } : null,
    L.stats.gain_m ? { l: 'ĐỘ LEO', v: L.stats.gain_m, u: 'm' } : null,
    L.stats.hours ? { l: 'THỜI GIAN', v: L.stats.hours, u: 'giờ' } : null,
    L.stats.summit_at ? { l: 'LÊN ĐỈNH', v: L.stats.summit_at, u: '' } : null,
  ].filter((s): s is { l: string; v: string; u: string } => !!s)
  const keys = bookPhotos(L)
  const area = { x: x0 + 14, y: 104, w: 172, h: 84 }
  let cols = 9, cell = 19.2
  if (keys.length > 36) {
    cols = Math.ceil(Math.sqrt((keys.length * area.w) / area.h))
    cell = Math.min(area.w / cols, area.h / Math.ceil(keys.length / cols))
  }
  const th = cell * 0.917
  return (
    <g>
      <Paper x={x0} />
      <RunHead ctx={ctx} x0={x0} />
      <Label x={x0 + 14} y={26} s={2}>CHUYẾN ĐI</Label>
      <Display x={x0 + 14} y={42} s={fitSize(title, 172, 13)}>{title}</Display>
      {L.stats.date_range ? <T x={x0 + 14} y={50} s={3.3} o={0.66}>{L.stats.date_range}</T> : null}
      {stats.map((s, i) => <Stat key={s.l} x={x0 + 14 + i * 43} y={62} l={s.l} v={s.v} u={s.u} />)}
      <Label x={x0 + 14} y={98} s={1.9}>{`${keys.length} ẢNH TRONG CUỐN`}</Label>
      {keys.map((k, i) => {
        const x = area.x + (i % cols) * cell, y = area.y + Math.floor(i / cols) * cell
        const t = L.photos[k]?.time
        return (
          <g key={k}>
            <Photo ctx={ctx} photo={k} rect={{ x, y, w: th, h: th }} />
            {t ? (
              <>
                <rect x={x} y={y + th - 4} width={Math.min(th, 9.2)} height={4} fill="#000" fillOpacity={0.55} />
                <T x={x + Math.min(th, 9.2) / 2} y={y + th - 1} s={2.2} f={DISPLAY} w={700} a="middle" c={WHITE}>{t}</T>
              </>
            ) : null}
          </g>
        )
      })}
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

/** Mở chương: số chương to, ngày, khoảng giờ, ghi chú, dải bản đồ đoạn của chương. */
function ChapterPage({ ctx, spread, index, side, tpl }: PageArgs) {
  const x0 = sideX0(side)
  const chs = ctx.layout.chapters
  const ch = chs.find((c) => c.n === spread.chapter) // `chapter` là số `n` (1-based), không phải chỉ số mảng
  const note = textOf(spread, side, 'note') || ch?.note || ''
  const m = tpl.map ?? { x: 14, y: 112, w: 172, h: 70 }
  return (
    <g>
      <Paper x={x0} />
      <RunHead ctx={ctx} x0={x0} />
      {ch ? (
        <>
          <Display x={x0 + 14} y={56} s={40}>{String(ch.n).padStart(2, '0')}</Display>
          <Label x={x0 + 14} y={68} s={2.6} o={0.7}>{ch.title}</Label>
          <T x={x0 + 14} y={84} s={4.2}>{[ch.range, ch.count ? `${ch.count} ảnh` : null].filter(Boolean).join(' · ')}</T>
        </>
      ) : null}
      {note ? <T x={x0 + 14} y={90.5} s={4.2} o={0.6}>{note}</T> : null}
      <MapLayer ctx={ctx} frame={cellRect(x0, m)} pad={MAP_PAD.strip} pins="ends" range={ch ? [ch.from_frac, ch.to_frac] : null} k={0.8} />
      <rect x={x0 + m.x} y={m.y} width={m.w} height={m.h} fill="none" stroke={INK} strokeOpacity={0.2} strokeWidth={0.2} />
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

function SummitStatsPage({ ctx, index, side }: PageArgs) {
  const x0 = sideX0(side)
  const s = ctx.layout.stats
  const rows = [
    s.peak_m ? ['ĐỘ CAO', `${s.peak_m} m`] : null,
    s.distance_km ? ['ĐÃ ĐI', `${s.distance_km} km`] : null,
    s.gain_m ? ['ĐÃ LEO', `+${s.gain_m} m`] : null,
    s.hours ? ['CẢ CHUYẾN', `${s.hours} giờ`] : null,
  ].filter((r): r is string[] => !!r)
  return (
    <g>
      <Paper x={x0} />
      <RunHead ctx={ctx} x0={x0} />
      <Display x={x0 + 14} y={40} s={22}>ĐỈNH</Display>
      <Label x={x0 + 14} y={50} s={2.6} o={0.7}>{[s.summit_day, s.summit_at].filter(Boolean).join(' · ')}</Label>
      {rows.map(([l, v], i) => (
        <g key={l}>
          <Label x={x0 + 14} y={74 + i * 26} s={2}>{l}</Label>
          <Display x={x0 + 14} y={84 + i * 26} s={9}>{v}</Display>
        </g>
      ))}
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

/** Hồ sơ độ cao gắn ảnh: chấm mọi ảnh có vị trí trên đường, ≤ `thumbs` ảnh nhỏ ghim lên. */
function ProfilePage({ ctx, index, side, tpl }: PageArgs) {
  const x0 = sideX0(side)
  const L = ctx.layout
  const g = tpl.profile ?? { x: 14, y: 98, w: 172, h: 58, thumbs: 8 }
  const x = x0 + g.x, y = g.y, w = g.w, h = g.h
  const P = L.profile
  const D = P.length ? P[P.length - 1][0] : 0
  const eMin = P.length ? Math.min(...P.map((p) => p[1])) : 0
  const eMax = P.length ? Math.max(...P.map((p) => p[1])) : 1
  const xy = (d: number, e: number): [number, number] => [x + (D ? (d / D) * w : 0), y + h - ((e - eMin) / Math.max(1, eMax - eMin)) * h]
  const at = (frac: number) => P.reduce((b, p) => (Math.abs(p[0] - frac * D) < Math.abs(b[0] - frac * D) ? p : b), P[0])[1]
  const line = P.length > 1 ? 'M' + P.map(([d, e]) => xy(d, e).map((v) => v.toFixed(2)).join(' ')).join('L') : ''
  const placed = bookPhotos(L).filter((k) => L.photos[k]?.frac != null).sort((a, b) => L.photos[a].frac! - L.photos[b].frac!)
  const n = Math.min(g.thumbs, placed.length)
  const thumbs = n ? Array.from({ length: n }, (_, i) => placed[Math.round((i * (placed.length - 1)) / Math.max(1, n - 1))]) : []
  const head = [L.stats.distance_km ? `${L.stats.distance_km} km` : null, L.stats.hours ? `trong ${L.stats.hours} giờ` : null].filter(Boolean).join(' ')
  return (
    <g>
      <Paper x={x0} />
      <RunHead ctx={ctx} x0={x0} />
      <Label x={x0 + 14} y={26} s={2}>CẢ CHUYẾN</Label>
      {head ? <Display x={x0 + 14} y={42} s={fitSize(head, 172, 12, 0.6)}>{head}</Display> : null}
      <T x={x0 + 14} y={50} s={3.3} o={0.66}>Mỗi ảnh đúng chỗ bấm máy.</T>
      {line ? (
        <>
          <path d={`${line}L${x + w} ${y + h}L${x} ${y + h}Z`} fill={LIME} fillOpacity={0.35} />
          <path d={line} fill="none" stroke={INK} strokeWidth={0.35} strokeLinejoin="round" />
          <line x1={x} x2={x + w} y1={y + h} y2={y + h} stroke={INK} strokeOpacity={0.3} strokeWidth={0.15} />
          {placed.map((k) => {
            const [px, py] = xy(L.photos[k].frac! * D, at(L.photos[k].frac!))
            return <circle key={k} cx={px} cy={py} r={0.75} fill={INK} />
          })}
          {thumbs.map((k, i) => {
            const tx = x + (n > 1 ? (i * (w - 15)) / (n - 1) : (w - 15) / 2), ty = y - 32
            const [px, py] = xy(L.photos[k].frac! * D, at(L.photos[k].frac!))
            return (
              <g key={`${k}-${i}`}>
                <line x1={px} y1={py} x2={tx + 7.5} y2={ty + 15} stroke={INK} strokeOpacity={0.35} strokeWidth={0.2} />
                <Photo ctx={ctx} photo={k} rect={{ x: tx, y: ty, w: 15, h: 15 }} />
                <rect x={tx} y={ty} width={15} height={15} fill="none" stroke={WHITE} strokeWidth={0.5} />
                {L.photos[k].time ? <T x={tx + 7.5} y={ty - 1.6} s={2.3} f={DISPLAY} w={700} a="middle">{L.photos[k].time}</T> : null}
                <circle cx={px} cy={py} r={1.2} fill={INK} />
              </g>
            )
          })}
          <Label x={x} y={y + h + 5} s={1.9}>0 KM</Label>
          <Label x={x + w} y={y + h + 5} s={1.9} a="end">{`${nfVi(D, 1)} KM`}</Label>
          <Label x={x} y={y + h + 10} s={1.9} o={0.4}>{`${nfVi(eMin)} – ${nfVi(eMax)} M`}</Label>
        </>
      ) : null}
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

function EndPage({ ctx, index, side }: PageArgs) {
  const x0 = sideX0(side)
  const cx = x0 + 100
  const c = ctx.layout.cover, s = ctx.layout.stats
  const last = [s.peak_m ? `${s.peak_m} m` : null, s.summit_at].filter(Boolean).join(' · ')
  return (
    <g>
      <Paper x={x0} />
      <Label x={cx} y={72} a="middle" s={2.6} o={0.6}>ĐÃ LÊN ĐỈNH</Label>
      <Display x={cx} y={94} s={fitSize(c.title, 170, 17)} a="middle" ls={0.2}>{c.title}</Display>
      {c.line2 ? <Display x={cx} y={106} s={fitSize(c.line2, 170, 7)} a="middle" ls={0.3}>{c.line2}</Display> : null}
      {last ? <T x={cx} y={114} s={3.4} o={0.6} a="middle">{last}</T> : null}
      <Logo x={cx - 5} y={150} s={10} />
      <Label x={cx} y={186} a="middle" s={1.8} o={0.35}>GHI BẰNG WAYTREK · WAYTREK.SITE</Label>
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

function NotesPage({ index, side }: PageArgs) {
  const x0 = sideX0(side)
  return (
    <g>
      <Paper x={x0} />
      <Label x={x0 + 14} y={26} s={2.2} o={0.55}>GHI CHÚ CHUYẾN ĐI</Label>
      {Array.from({ length: 16 }, (_, i) => (
        <line key={i} x1={x0 + 14} x2={x0 + 186} y1={40 + i * 9} y2={40 + i * 9} stroke={INK} strokeOpacity={0.32} strokeWidth={0.18} strokeDasharray=".5 1.1" />
      ))}
      <Folio x0={x0} n={pageNo(index, side)} />
    </g>
  )
}

const FIXED: Record<string, (a: PageArgs) => ReactNode> = {
  map: MapPage,
  index: IndexPage,
  chapter: ChapterPage,
  summit_stats: SummitStatsPage,
  profile: ProfilePage,
  end: EndPage,
  notes: NotesPage,
}

export function PageView(a: PageArgs) {
  const F = FIXED[a.name]
  if (F) return <>{F(a)}</>
  return <PhotoPage {...a} />
}

/** Kiểu tràn hai trang (`pano`): một ảnh 400 × 200, chú thích trên nền tối dần. */
export function WideView({ ctx, spread, index, tpl }: Omit<PageArgs, 'side' | 'name'>) {
  const c = tpl.photos[0]
  const f = frameAt(spread, `S.${c.slot}`)
  const meta = f ? ctx.layout.photos[f.photo] : undefined
  return (
    <g>
      <Paper x={0} w={400} />
      <Cell ctx={ctx} rect={cellRect(0, c)} frame={f} />
      {f ? <ScrimCap x={0} w={400} caption={meta?.caption ?? ''} when={whenOf(ctx.layout, f.photo)} /> : null}
      <Folio x0={0} n={pageNo(index, 'L')} light={!!f} />
      <Folio x0={200} n={pageNo(index, 'R')} light={!!f} />
    </g>
  )
}
