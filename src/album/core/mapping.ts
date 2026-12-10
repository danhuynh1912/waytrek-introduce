// Chiếu bản đồ của album — "quy tắc chung của trình vẽ" (spec/73 §11.2): Web Mercator,
// khung `track_bbox` đặt GIỮA khung bản đồ, giữ tỉ lệ, chừa lề `pad` (phần của cạnh
// khung) mỗi phía. Lớp địa hình của bộ dựng (`terrain.href`) phủ đúng `terrain.bbox`
// và được đặt bằng CÙNG phép chiếu này, rồi cắt theo khung ⇒ bộ dựng chỉ cần vẽ
// địa hình cho một bbox rộng hơn khung là khớp.
//
// Hình học tuyến: LineString LẪN MultiLineString; gộp phẳng chỉ để đo, vẽ giữ ranh
// giới đoạn (luật dữ liệu của WayTrek).

import type { Rect, TrackGeometry } from './types.ts'

export type BBox = [number, number, number, number]

/** Lề mặc định theo loại khung (phần của cạnh). Bộ dựng đọc cùng hằng này. */
export const MAP_PAD = { page: 0.12, cover: 0.16, strip: 0.1 } as const

const mercX = (lon: number): number => (lon + 180) / 360
const mercY = (lat: number): number => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2
}

export interface Projection {
  /** [lon, lat] → [x, y] mm. */
  project: (lon: number, lat: number) => [number, number]
  /** Đặt một bbox địa lý vào khung (mm) — cho ảnh địa hình. */
  rectOf: (b: BBox) => Rect
  /** Mét ngoài thực địa trên mỗi mm giấy, ở vĩ độ giữa khung. */
  metersPerMm: number
}

export function projection(bbox: BBox, frame: Rect, pad: number): Projection {
  const [w, s, e, n] = bbox
  const x0 = mercX(w), x1 = mercX(e), y0 = mercY(n), y1 = mercY(s)
  const bw = Math.max(1e-9, x1 - x0), bh = Math.max(1e-9, y1 - y0)
  const scale = Math.min((frame.w * (1 - 2 * pad)) / bw, (frame.h * (1 - 2 * pad)) / bh)
  const xc = (x0 + x1) / 2, yc = (y0 + y1) / 2
  const fx = frame.x + frame.w / 2, fy = frame.y + frame.h / 2
  const project = (lon: number, lat: number): [number, number] => [fx + (mercX(lon) - xc) * scale, fy + (mercY(lat) - yc) * scale]
  const latMid = (s + n) / 2
  return {
    project,
    rectOf: ([bw2, bs, be, bn]) => {
      const [ax, ay] = project(bw2, bn)
      const [bx, by] = project(be, bs)
      return { x: ax, y: ay, w: bx - ax, h: by - ay }
    },
    metersPerMm: (40075016.686 * Math.cos((latMid * Math.PI) / 180)) / scale,
  }
}

/** Đoạn của tuyến (mỗi đoạn một mảng [lon, lat, ele?]). Kiểu lạ ⇒ ném (không rỗng im lặng). */
export function segmentsOf(g: TrackGeometry | null | undefined): number[][][] {
  if (!g) return []
  if (g.type === 'LineString') return [g.coordinates]
  if (g.type === 'MultiLineString') return g.coordinates
  throw new Error(`album: hình học tuyến lạ ${(g as { type?: string }).type}`)
}

export function bboxOfSegments(segs: number[][][]): BBox | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const seg of segs) for (const c of seg) {
    w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1])
  }
  return Number.isFinite(w) ? [w, s, e, n] : null
}

const R = 6371000
function hav(a: number[], b: number[]): number {
  const p1 = (a[1] * Math.PI) / 180, p2 = (b[1] * Math.PI) / 180
  const dp = p2 - p1, dl = ((b[0] - a[0]) * Math.PI) / 180
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * Phần tuyến giữa hai mốc `from..to` (phần [0..1] quãng đường, engine ghi ở
 * `chapters[].from_frac/to_frac`) — CHỈ để vẽ đoạn của chương đậm hơn. Giữ ranh giới đoạn;
 * khe giữa hai đoạn không tính vào quãng đường (cùng cách đo của engine).
 */
export function sliceByFrac(segs: number[][][], from: number, to: number): number[][][] {
  const cum: number[][] = []
  let total = 0
  for (const seg of segs) {
    const c: number[] = []
    seg.forEach((p, i) => {
      if (i > 0) total += hav(seg[i - 1], p)
      c.push(total)
    })
    cum.push(c)
  }
  if (total <= 0) return []
  const a = from * total, b = to * total
  const out: number[][][] = []
  segs.forEach((seg, si) => {
    const part = seg.filter((_, i) => cum[si][i] >= a && cum[si][i] <= b)
    if (part.length >= 2) out.push(part)
  })
  return out
}

/** Điểm cao nhất của tuyến (khi tuyến có cao độ) — đặt tam giác đỉnh. */
export function highestPoint(segs: number[][][]): [number, number] | null {
  let best: number[] | null = null
  for (const seg of segs) for (const c of seg) if (c.length > 2 && Number.isFinite(c[2]) && (!best || c[2] > best[2])) best = c
  return best ? [best[0], best[1]] : null
}

/** Đường SVG (mm) của các đoạn, mỗi đoạn một `M…L…`. */
export function pathOf(segs: number[][][], project: (lon: number, lat: number) => [number, number]): string {
  let d = ''
  for (const seg of segs) {
    if (seg.length < 2) continue
    seg.forEach((c, i) => {
      const [x, y] = project(c[0], c[1])
      d += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`
    })
  }
  return d
}

/** Gom ảnh chụp sát nhau (trên giấy < `mm`) thành một ghim; giữ thứ tự giờ chụp. */
export function clusterPins<T extends { x: number; y: number }>(pts: T[], mm: number): T[][] {
  const out: T[][] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && Math.hypot(p.x - last[0].x, p.y - last[0].y) < mm) last.push(p)
    else out.push([p])
  }
  return out
}

/** "1:27 000" — tỉ lệ làm tròn nghìn, viết như bản mẫu. */
export function scaleLabel(metersPerMm: number): string {
  const n = Math.max(1, Math.round(metersPerMm))
  return `1:${n.toLocaleString('vi-VN')} 000`
}
