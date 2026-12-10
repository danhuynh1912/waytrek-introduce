// Đọc EXIF của ảnh JPEG thêm từ máy tính: giờ chụp (`DateTimeOriginal` +
// `OffsetTimeOriginal`) và GPS. Bộ đọc nhỏ tự viết (chỉ ba thứ này) thay cho thư viện.
// Chuẩn hoá CÙNG LUẬT app (`PhotoExif.normalize`, way_trek): có offset thì quy đúng
// về UTC, không có thì coi là giờ của máy đang mở trang; bỏ giờ trước 2000 hoặc sau
// bây giờ quá 1 ngày; toạ độ cả cặp hoặc không gì, bỏ (0,0) và ngoài phạm vi.

export interface RawExif {
  dateTimeOriginal: string | null
  offsetTimeOriginal: string | null
  lat: number | null
  lon: number | null
}

const EMPTY: RawExif = { dateTimeOriginal: null, offsetTimeOriginal: null, lat: null, lon: null }

/** Chỉ đọc phần đầu file là đủ (APP1 nằm ngay sau SOI, ≤ 64 KB). Không phải JPEG / hỏng ⇒ rỗng. */
export function readExif(buf: ArrayBuffer): RawExif {
  const v = new DataView(buf)
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return EMPTY
  let p = 2
  while (p + 4 <= v.byteLength) {
    if (v.getUint8(p) !== 0xff) return EMPTY
    const marker = v.getUint8(p + 1)
    if (marker === 0xda || marker === 0xd9) return EMPTY // bắt đầu ảnh: không có EXIF
    const len = v.getUint16(p + 2)
    if (marker === 0xe1 && p + 10 <= v.byteLength && v.getUint32(p + 4) === 0x45786966 && v.getUint16(p + 8) === 0) {
      try {
        return readTiff(v, p + 10, Math.min(v.byteLength, p + 2 + len))
      } catch {
        return EMPTY
      }
    }
    p += 2 + len
  }
  return EMPTY
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

function readTiff(v: DataView, t0: number, end: number): RawExif {
  const order = v.getUint16(t0)
  const le = order === 0x4949
  if (!le && order !== 0x4d4d) return EMPTY
  const u16 = (o: number) => v.getUint16(t0 + o, le)
  const u32 = (o: number) => v.getUint32(t0 + o, le)
  if (u16(2) !== 42) return EMPTY

  type Entry = { type: number; count: number; at: number }
  const ifd = (off: number): Map<number, Entry> => {
    const out = new Map<number, Entry>()
    if (off <= 0 || t0 + off + 2 > end) return out
    const n = u16(off)
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12
      if (t0 + e + 12 > end) break
      const type = u16(e + 2), count = u32(e + 4)
      const size = (TYPE_SIZE[type] ?? 1) * count
      out.set(u16(e), { type, count, at: size <= 4 ? e + 8 : u32(e + 8) })
    }
    return out
  }
  const ascii = (e: Entry | undefined): string | null => {
    if (!e || e.type !== 2) return null
    let s = ''
    for (let i = 0; i < e.count && t0 + e.at + i < end; i++) {
      const c = v.getUint8(t0 + e.at + i)
      if (c === 0) break
      s += String.fromCharCode(c)
    }
    return s.trim() || null
  }
  const rationals = (e: Entry | undefined): number[] | null => {
    if (!e || (e.type !== 5 && e.type !== 10) || t0 + e.at + e.count * 8 > end) return null
    const out: number[] = []
    for (let i = 0; i < e.count; i++) {
      const num = e.type === 5 ? u32(e.at + i * 8) : v.getInt32(t0 + e.at + i * 8, le)
      const den = e.type === 5 ? u32(e.at + i * 8 + 4) : v.getInt32(t0 + e.at + i * 8 + 4, le)
      out.push(den ? num / den : NaN)
    }
    return out
  }
  const ptr = (e: Entry | undefined): number => (e && (e.type === 4 || e.type === 13) ? u32(e.at) : 0)

  const ifd0 = ifd(u32(4))
  const exif = ifd(ptr(ifd0.get(0x8769)))
  const gps = ifd(ptr(ifd0.get(0x8825)))
  const dms = (vals: number[] | null, ref: string | null, neg: string): number | null => {
    if (!vals || vals.length < 3 || vals.some((x) => !Number.isFinite(x))) return null
    const deg = vals[0] + vals[1] / 60 + vals[2] / 3600
    return ref?.toUpperCase() === neg ? -deg : deg
  }
  return {
    dateTimeOriginal: ascii(exif.get(0x9003)),
    offsetTimeOriginal: ascii(exif.get(0x9011)),
    lat: dms(rationals(gps.get(0x0002)), ascii(gps.get(0x0001)), 'S'),
    lon: dms(rationals(gps.get(0x0004)), ascii(gps.get(0x0003)), 'W'),
  }
}

export interface PhotoExif {
  /** Giờ chụp (UTC) hoặc null khi không có / không tin được. */
  capturedAt: Date | null
  lat: number | null
  lon: number | null
}

/** `+07:00` / `-05:30` → phút có dấu; sai dạng ⇒ null. */
export function parseOffset(value: string | null): number | null {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(value?.trim() ?? '')
  if (!m) return null
  const minutes = Number(m[2]) * 60 + Number(m[3])
  return m[1] === '-' ? -minutes : minutes
}

export function normalizeExif(raw: RawExif, now: Date): PhotoExif {
  const { lat, lon } = raw
  const okLoc = lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
  let capturedAt: Date | null = null
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.dateTimeOriginal ?? '')
  if (m) {
    const [y, mo, d, h, mi, s] = m.slice(1).map(Number)
    const off = parseOffset(raw.offsetTimeOriginal)
    const t = off == null ? new Date(y, mo - 1, d, h, mi, s) : new Date(Date.UTC(y, mo - 1, d, h, mi, s) - off * 60000)
    const earliest = Date.UTC(2000, 0, 1)
    const latest = now.getTime() + 86400000
    if (!Number.isNaN(t.getTime()) && t.getTime() >= earliest && t.getTime() <= latest) capturedAt = t
  }
  return { capturedAt, lat: okLoc ? lat : null, lon: okLoc ? lon : null }
}
