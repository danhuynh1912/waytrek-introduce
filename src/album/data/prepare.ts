// Chuẩn bị một ảnh thêm từ máy tính: đọc EXIF (giờ + GPS) từ file GỐC, thu nhỏ trong
// Web Worker, sinh khoá ổn định. Không gửi gì lên mạng ở đây.

import { normalizeExif, readExif } from '../core/exif.ts'
import type { PreparedPhoto } from './api.ts'

export const MAX_EDGE = 4800
export const JPEG_QUALITY = 0.88
const PREVIEW_EDGE = 1600

export interface Prepared extends PreparedPhoto {
  /** Bản xem nhỏ (object URL) cho màn sửa — không phải thứ được in. */
  previewUrl: string
}

type Res = { id: number; ok: true; full: { blob: Blob; width: number; height: number }; preview: { blob: Blob } } | { id: number; ok: false; error: string }

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, (r: Res) => void>()

function getWorker(): Worker | null {
  if (typeof OffscreenCanvas === 'undefined') return null
  if (!worker) {
    worker = new Worker(new URL('./downscale.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<Res>) => {
      waiting.get(e.data.id)?.(e.data)
      waiting.delete(e.data.id)
    }
    worker.onerror = (e) => console.error('album: worker thu ảnh hỏng —', e.message)
  }
  return worker
}

/** Đường lui khi trình duyệt chưa có OffscreenCanvas (Safari cũ): làm ở luồng chính. */
async function onMain(file: Blob, edge: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * k))
  c.height = Math.max(1, Math.round(bmp.height * k))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', quality))
  if (!blob) throw new Error('Không nén được ảnh')
  return { blob, width: c.width, height: c.height }
}

async function downscale(file: Blob): Promise<{ full: { blob: Blob; width: number; height: number }; preview: Blob }> {
  const w = getWorker()
  if (!w) {
    const full = await onMain(file, MAX_EDGE, JPEG_QUALITY)
    const preview = await onMain(file, PREVIEW_EDGE, 0.82)
    return { full, preview: preview.blob }
  }
  const id = ++seq
  const res = await new Promise<Res>((resolve) => {
    waiting.set(id, resolve)
    w.postMessage({ id, file, maxEdge: MAX_EDGE, previewEdge: PREVIEW_EDGE, quality: JPEG_QUALITY })
  })
  if (!res.ok) throw new Error(res.error)
  return { full: res.full, preview: res.preview.blob }
}

/** Khoá ảnh thư viện: `l_` + 12 ký tự [a-z0-9] — khớp `^[a-z0-9_-]{6,64}$` của máy chủ. */
export function libraryKey(): string {
  const a = new Uint8Array(12)
  crypto.getRandomValues(a)
  return 'l_' + Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')
}

export const isImageFile = (f: File): boolean => /^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name)

export async function preparePhoto(file: File): Promise<Prepared> {
  const head = await file.slice(0, 256 * 1024).arrayBuffer()
  const exif = normalizeExif(readExif(head), new Date())
  const { full, preview } = await downscale(file)
  return {
    key: libraryKey(),
    blob: full.blob,
    width: full.width,
    height: full.height,
    capturedAt: exif.capturedAt,
    lat: exif.lat,
    lon: exif.lon,
    previewUrl: URL.createObjectURL(preview),
  }
}
