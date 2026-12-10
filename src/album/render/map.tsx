/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Bản đồ trên giấy: đường đi IN PHẲNG (viền mực mảnh + lõi xanh chuối, không bóng đổ),
// ghim chỗ chụp theo giờ (không đánh số), tam giác đỉnh. Địa hình chỉ có ở bản in
// (lớp bộ dựng đưa vào, đặt theo `terrain.bbox`); màn sửa / xem trước ghi nhỏ
// "In kèm địa hình" (spec/73 C4).

import { clusterPins, highestPoint, pathOf, projection, sliceByFrac } from '../core/mapping.ts'
import type { BBox } from '../core/mapping.ts'
import type { Rect } from '../core/types.ts'
import type { RenderCtx } from './context.ts'
import { T, Vignette } from './prims.tsx'
import { INK, LIME, PAPER, useSvgId } from './style.ts'
import { bookPhotos } from './book.ts'

export interface MapProps {
  ctx: RenderCtx
  /** Khung chiếu (mm). */
  frame: Rect
  /** Vùng vẽ + cắt (mặc định = khung); bản in tràn lề vẽ rộng hơn mà KHÔNG xê dịch đường đi. */
  clip?: Rect
  pad: number
  /** `all`: ghim mọi ảnh trong cuốn; `ends`: ghim ảnh đầu + cuối của đoạn `range`. */
  pins?: 'all' | 'ends' | null
  /** Đoạn đậm (phần quãng đường) — trang chương. */
  range?: [number, number] | null
  /** Hệ số nét theo cỡ khung (bản đồ nhỏ thì nét mảnh hơn). */
  k?: number
  /** Làm mờ mép vào giấy (bản đồ tràn trang / bìa). */
  vignette?: boolean
  /** Nhãn "In kèm địa hình" ở góc (màn sửa / xem trước). */
  terrainNote?: boolean
}

function bboxOf(ctx: RenderCtx): BBox | null {
  return ctx.layout.track_bbox ?? null
}

export function MapLayer({ ctx, frame, clip = frame, pad, pins = null, range = null, k = 1, vignette = false, terrainNote = false }: MapProps) {
  const clipId = useSvgId('mc')
  const bbox = bboxOf(ctx)
  if (!bbox) {
    return <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} fill={PAPER} />
  }
  const pr = projection(bbox, frame, pad)
  const full = pathOf(ctx.track, pr.project)
  const part = range ? pathOf(sliceByFrac(ctx.track, range[0], range[1]), pr.project) : null
  const peak = highestPoint(ctx.track)
  const terrain = ctx.mode === 'print' && ctx.terrain ? pr.rectOf(ctx.terrain.bbox) : null

  const photos = bookPhotos(ctx.layout)
    .map((key) => ({ key, m: ctx.layout.photos[key] }))
    .filter((p) => p.m && p.m.lat != null && p.m.lon != null)
    .sort((a, b) => (a.m.frac ?? 2) - (b.m.frac ?? 2))
    .map((p) => {
      const [x, y] = pr.project(p.m.lon!, p.m.lat!)
      return { x, y, time: p.m.time, frac: p.m.frac }
    })
  let shown = photos
  if (pins === 'ends' && range) {
    const inRange = photos.filter((p) => p.frac != null && p.frac >= range[0] && p.frac <= range[1])
    shown = inRange.length > 1 ? [inRange[0], inRange[inRange.length - 1]] : inRange
  }
  const clusters = pins ? clusterPins(shown, 6) : []

  return (
    <g>
      <defs>
        <clipPath id={clipId}>
          <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} fill={PAPER} />
        {terrain && ctx.terrain ? <image href={ctx.terrain.href} x={terrain.x} y={terrain.y} width={terrain.w} height={terrain.h} preserveAspectRatio="none" /> : null}
        {terrain && vignette ? <Vignette r={{ x: clip.x - 14, y: clip.y - 6, w: clip.w + 28, h: clip.h + 16 }} inner={0.55} /> : null}
        {part ? (
          <>
            <path d={full} fill="none" stroke={INK} strokeOpacity={0.3} strokeWidth={0.45 * k} strokeLinecap="round" strokeLinejoin="round" />
            <path d={part} fill="none" stroke={INK} strokeOpacity={0.85} strokeWidth={1.15 * k} strokeLinecap="round" strokeLinejoin="round" />
            <path d={part} fill="none" stroke={LIME} strokeWidth={0.75 * k} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <>
            <path d={full} fill="none" stroke={INK} strokeOpacity={0.85} strokeWidth={1.15 * k} strokeLinecap="round" strokeLinejoin="round" />
            <path d={full} fill="none" stroke={LIME} strokeWidth={0.75 * k} strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {peak ? <PeakMark at={pr.project(peak[0], peak[1])} /> : null}
        {clusters.map((c, i) => (
          <Pin key={i} x={c[0].x} y={c[0].y} up={i % 2 === 0} label={c[0].time ?? ''} />
        ))}
      </g>
      {terrainNote && ctx.mode !== 'print' ? (
        <T x={frame.x + frame.w - 4} y={frame.y + frame.h - 4} s={2.2} w={600} a="end" o={0.5}>
          In kèm địa hình
        </T>
      ) : null}
    </g>
  )
}

const PeakMark = ({ at: [x, y] }: { at: [number, number] }) => <path d={`M${x} ${y - 3.4}l2.1 3.6h-4.2z`} fill={INK} />

function Pin({ x, y, up, label }: { x: number; y: number; up: boolean; label: string }) {
  const dy = up ? -7 : 7
  const w = 2.6 + Array.from(label).length * 1.25
  return (
    <g>
      <line x1={x} y1={y} x2={x} y2={y + dy} stroke={INK} strokeWidth={0.22} />
      <circle cx={x} cy={y} r={1.1} fill={INK} />
      {label ? (
        <>
          <rect x={x - w / 2} y={y + dy - (up ? 4.4 : 0)} width={w} height={4.4} rx={2.2} fill={INK} />
          <T x={x} y={y + dy + (up ? -1.25 : 3.15)} s={2.4} f="'WT Chakra Petch', 'Chakra Petch', sans-serif" w={700} c="#FFFFFF" a="middle">
            {label}
          </T>
        </>
      ) : null}
    </g>
  )
}
