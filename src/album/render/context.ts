// Đầu vào của trình vẽ — cùng một trình vẽ cho màn sửa, xem trước và trang in.

import type { BBox } from '../core/mapping.ts'
import type { AlbumLayout, LayoutBody } from '../core/types.ts'

export interface PhotoSrc {
  url: string | null
  width: number
  height: number
}

export interface RenderCtx {
  body: LayoutBody
  layout: AlbumLayout
  /** Ảnh để vẽ: màn sửa = URL ký / ảnh trên máy; in = URL bộ dựng đưa. */
  photoOf: (key: string) => PhotoSrc | null
  /** Đoạn tuyến [lon, lat, ele?] — giữ ranh giới đoạn. Rỗng ⇒ không vẽ đường đi. */
  track: number[][][]
  /** Lớp địa hình (chỉ bản in — xem trước không vẽ địa hình, C4). */
  terrain: { bbox: BBox; href: string } | null
  /** `edit`: có ô trống + nhãn "In kèm địa hình"; `preview`: như in, không địa hình; `print`: tràn lề. */
  mode: 'edit' | 'preview' | 'print'
  /** Lề tràn (mm) — chỉ khác 0 khi in. */
  bleed: number
  backQuote: string
}
