// Kho ảnh (luôn mở bên trái trên màn rộng): ảnh chuyến + ảnh thêm từ máy. Dấu ✓ = đã
// có trên trang. Kéo ảnh vào ô, hoặc chạm để đặt vào ô đang chọn. Thêm ảnh: chọn tệp
// hoặc kéo thả tệp vào đây.

import { useRef, useState } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import type { PoolPhoto } from '../../core/types.ts'
import type { UploadItem } from '../useAlbumEditor.ts'

export interface PoolProps {
  pool: PoolPhoto[]
  thumbs: ReadonlyMap<string, string>
  used: ReadonlySet<string>
  uploads: UploadItem[]
  highlight: boolean
  onDown: (e: RPointerEvent, photo: PoolPhoto, url: string | null) => void
  onAdd: (files: File[]) => void
  onDismissUpload: (u: UploadItem) => void
}

const order = (a: PoolPhoto, b: PoolPhoto) => (a.captured_at ?? '9').localeCompare(b.captured_at ?? '9') || a.key.localeCompare(b.key)

function hm(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function Pool({ pool, thumbs, used, uploads, highlight, onDown, onAdd, onDismissUpload }: PoolProps) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const sorted = pool.slice().sort(order)
  return (
    <section
      className={`al-pool${over ? ' is-over' : ''}${highlight ? ' is-hl' : ''}`}
      data-pool
      aria-label="Kho ảnh"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setOver(false)
        onAdd(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="al-pool-head">
        <h2 className="al-h3">Ảnh · {pool.length}</h2>
        <button type="button" className="al-btn al-btn-small" onClick={() => input.current?.click()}>
          Thêm ảnh
        </button>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (files.length) onAdd(files)
          }}
        />
      </div>
      <div className="al-pool-grid">
        {uploads.map((u, i) => (
          <div key={`u${i}-${u.name}`} className={`al-thumb is-up${u.status === 'failed' ? ' is-failed' : ''}`} title={u.name}>
            {u.previewUrl ? <img src={u.previewUrl} alt="" draggable={false} /> : null}
            {u.status === 'failed' ? (
              <button type="button" className="al-thumb-state" onClick={() => onDismissUpload(u)} aria-label={`${u.error ?? 'Chưa tải được'} — ẩn`}>
                {u.error ?? 'Lỗi'} ✕
              </button>
            ) : (
              <span className="al-thumb-state" role="status">
                <span className="al-spin" aria-hidden="true" />
                {u.status === 'preparing' ? 'Đang nén' : 'Đang tải'}
              </span>
            )}
          </div>
        ))}
        {sorted.map((p) => {
          const url = thumbs.get(p.key) ?? null
          const t = hm(p.captured_at)
          return (
            <button
              type="button"
              key={p.key}
              className={`al-thumb${used.has(p.key) ? ' is-used' : ''}`}
              aria-label={`Ảnh ${t ?? 'không giờ'}${used.has(p.key) ? ', đã dùng' : ''}`}
              onPointerDown={(e) => onDown(e, p, url)}
            >
              {url ? <img src={url} alt="" draggable={false} loading="lazy" /> : <span className="al-skel al-thumb-skel" />}
              {t ? <span className="al-thumb-time">{t}</span> : null}
              {used.has(p.key) ? <span className="al-thumb-check" aria-hidden="true">✓</span> : null}
              {!p.uploaded ? <span className="al-thumb-state">Chưa tải xong</span> : null}
            </button>
          )
        })}
      </div>
      {!pool.length && !uploads.length ? <p className="al-muted al-pool-empty">Kéo ảnh vào đây</p> : null}
    </section>
  )
}
