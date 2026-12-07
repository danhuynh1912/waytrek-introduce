// Trang mô hình núi in 3D `/M/<MÃ>` (WayTrek spec/70 §11) — phần THUẦN: đọc mã từ
// đường dẫn, hợp đồng Edge Function `model-package`, đọc gói v1. Không React, không
// mạng (test: `npm run test:model`).
//
// Mã cùng luật với app (`ModelCode`, `lib/features/model_ar/domain/model_code.dart`)
// và Edge Function (`parseModelCode`): 8 ký tự Crockford base32 chữ hoa, KHÔNG đổi
// chữ dễ nhầm (máy chủ không đổi, đổi ở đây là mở một mã máy chủ trả "không có").

const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/

/** `/M/<MÃ>` (QR in trên đế viết hoa cả đường dẫn; gõ tay có thể thường). */
export const isModelPath = (pathname: string): boolean => /^\/m\/[^/]+\/?$/i.test(pathname)

/** Mã đã chuẩn hoá từ path, hoặc null khi không phải mã mô hình. */
export function modelCodeFromPath(pathname: string): string | null {
  const m = /^\/m\/([^/]+)\/?$/i.exec(pathname)
  if (!m) return null
  let raw: string
  try {
    raw = decodeURIComponent(m[1])
  } catch {
    return null
  }
  const code = raw.trim().toUpperCase()
  return CODE.test(code) ? code : null
}

/** Mở camera soi trong app (C9: đoạn đầu CHỮ THƯỜNG — Dart hạ chữ thường host). */
export const modelSchemeLink = (code: string): string => `waytrek://model/${code}`

/** Trang soi camera trên web (MindAR, tĩnh, tải lười — trang chủ không kéo theo). */
export const modelArPage = (code: string): string => `/ar/model.html?code=${encodeURIComponent(code)}`

export const modelPackageFunction = (supabaseUrl: string, code: string): string =>
  `${supabaseUrl}/functions/v1/model-package?code=${encodeURIComponent(code)}`

export type ModelPhoto = {
  id: string
  lat: number
  lng: number
  captured_at: string | null
  thumb: string
  medium: string
}

/** Trả lời của Edge Function `model-package` (`_shared/model_package.ts`). */
export type ModelInfo =
  | { status: 'ready'; packageUrl: string; printedName: string | null; startAt: string | null; photos: ModelPhoto[] }
  | { status: 'building' | 'cancelled' | 'revoked' | 'not_found' }

export function parseModelInfo(raw: unknown, httpStatus: number): ModelInfo {
  if (httpStatus === 404) return { status: 'not_found' }
  if (!raw || typeof raw !== 'object') throw new Error('model-package: trả lời không phải object')
  const o = raw as Record<string, unknown>
  switch (o.status) {
    case 'building':
    case 'cancelled':
    case 'revoked':
    case 'not_found':
      return { status: o.status }
    case 'ready': {
      if (typeof o.package_url !== 'string' || !o.package_url) {
        throw new Error('model-package: ready mà thiếu package_url')
      }
      const photos = Array.isArray(o.photos)
        ? (o.photos as ModelPhoto[]).filter(
            (p) => p && typeof p.lat === 'number' && typeof p.lng === 'number' && typeof p.thumb === 'string',
          )
        : []
      return {
        status: 'ready',
        packageUrl: o.package_url,
        printedName: typeof o.printed_name === 'string' ? o.printed_name : null,
        startAt: typeof o.start_at === 'string' ? o.start_at : null,
        photos,
      }
    }
    default:
      throw new Error(`model-package: trạng thái lạ ${String(o.status)}`)
  }
}

/** URL một file trong thư mục gói (gói đặt `package_url` có hay không có `/` cuối). */
export const packageFile = (packageUrl: string, name: string): string =>
  `${packageUrl.endsWith('/') ? packageUrl : `${packageUrl}/`}${name}`

/** Phần trang thông tin cần từ `model.json` (gói v1 — bộ dựng là chủ định dạng). */
export type ModelSummary = {
  trail: string
  place: string | null
  peakM: number | null
  distanceKm: number | null
  gainText: string | null
  pois: { name: string; cat: string }[]
}

export function summarizePackage(raw: unknown): ModelSummary {
  if (!raw || typeof raw !== 'object') throw new Error('model.json: không phải object')
  const m = raw as Record<string, unknown>
  if (m.version !== 1) throw new Error(`model.json: version ${String(m.version)} — trang chỉ đọc v1`)
  const num = (v: unknown): number | null => {
    if (typeof v === 'number' && Number.isFinite(v)) return v
    if (typeof v === 'string') {
      const n = Number(v.replace(',', '.'))
      return Number.isFinite(n) ? n : null
    }
    return null
  }
  const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return {
    trail: str(m.trail) ?? '',
    place: str(m.place),
    peakM: num(m.peak_m),
    distanceKm: num(m.distance_km),
    gainText: str(m.gain_text),
    pois: Array.isArray(m.pois)
      ? (m.pois as Record<string, unknown>[]).map((p) => ({ name: str(p?.name) ?? '', cat: str(p?.cat) ?? '' }))
      : [],
  }
}

/** "5/9/2026" theo giờ Việt Nam — ngày bắt đầu chuyến (chỉ có khi chủ bật hiện tên). */
export function startDateVn(iso: string | null): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  const d = new Date(t + 7 * 3600_000)
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`
}
