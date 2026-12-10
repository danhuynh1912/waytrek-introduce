// Web Worker: thu ảnh về cạnh dài ≤ 4800 px, JPEG q 0,88 (spec/73 C6) + một bản xem
// ≤ 1600 px cho màn sửa. Chạy ngoài luồng chính để kéo thả 30 ảnh không đơ trang.
// Hướng ảnh (EXIF Orientation) do `createImageBitmap` xoay sẵn.

interface Req {
  id: number
  file: Blob
  maxEdge: number
  previewEdge: number
  quality: number
}

async function scaled(bmp: ImageBitmap, edge: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height))
  const width = Math.max(1, Math.round(bmp.width * k))
  const height = Math.max(1, Math.round(bmp.height * k))
  const canvas = new OffscreenCanvas(width, height)
  const g = canvas.getContext('2d')
  if (!g) throw new Error('OffscreenCanvas 2d không có')
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, width, height)
  return { blob: await canvas.convertToBlob({ type: 'image/jpeg', quality }), width, height }
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, file, maxEdge, previewEdge, quality } = e.data
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const full = await scaled(bmp, maxEdge, quality)
    const preview = await scaled(bmp, previewEdge, 0.82)
    bmp.close()
    self.postMessage({ id, ok: true, full, preview })
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
