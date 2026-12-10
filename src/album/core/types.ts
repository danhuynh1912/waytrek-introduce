// Kiểu dữ liệu album ảnh chuyến đi (WayTrek spec/73 §11.2 "Hợp đồng dữ liệu v1").
// CHỦ của hợp đồng là spec + máy chủ (`supabase/migrations/20261263_album_core.sql`,
// Edge Function `album`) — đổi ở đó trước rồi chép vào đây. Web CHỈ VẼ: mọi số,
// giờ, vị trí ảnh trên track đều do engine ghi sẵn vào bố cục (spec §3.5, N8).
// Thuần TypeScript: không React, không mạng (test: `npm run test:album`).

/** Ô chữ nhật trên trang, toạ độ mm (trang 200 × 200; trang đôi 400 × 200). */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface PhotoCell extends Rect {
  slot: string
  bleed?: boolean
}

export interface TextCell extends Rect {
  slot: string
  style: string
}

export interface PageTemplate {
  label: { vi: string; en: string }
  fixed?: boolean
  photos: PhotoCell[]
  texts: TextCell[]
  map?: Rect & { bleed?: boolean; pins?: boolean | string }
  stamp?: { cx: number; cy: number; r: number }
  profile?: Rect & { thumbs: number }
}

/** Bảng hình học một version (`supabase/album/layouts/v<n>.json` = `shop_album_layouts.body`). */
export interface LayoutBody {
  version: number
  page_mm: [number, number]
  bleed_mm: number
  safe_mm: number
  min_dpi: number
  spine_mm: { per_20_pages: number; per_extra_spread: number }
  pages: Record<string, PageTemplate>
  spreads: Record<string, PageTemplate>
  cover: {
    front: { map: Rect; texts: string[]; title_max: number }
    back: { texts: string[] }
    spine: { texts: string[] }
  }
  limits: { caption_max: number; title_max: number; layout_max_bytes: number }
}

export interface Crop {
  /** Tâm khung cắt theo phần [0..1] của ảnh. */
  cx: number
  cy: number
  /** ≥ 1: ảnh phủ kín ô (slice) rồi phóng thêm. */
  zoom: number
}

export interface Frame {
  /** `L.<slot>` / `R.<slot>` theo pages[0] / pages[1]; `S.<slot>` theo `spread`. */
  slot: string
  photo: string
  crop?: Crop
}

/** Một trang đôi: hoặc hai kiểu trang (`pages`), hoặc một kiểu tràn hai trang (`spread`). */
export interface Spread {
  id: string
  pages?: [string, string]
  spread?: string
  /** Số chương (`chapters[].n`) cho trang `chapter`. */
  chapter?: number
  frames?: Frame[]
  /** Chữ của ô chữ, khoá `L.note`, `R.head`, `S.cap`… */
  texts?: Record<string, string>
}

export interface PhotoMeta {
  time: string | null
  day: string | null
  km: number | null
  frac: number | null
  elev: number | null
  lat: number | null
  lon: number | null
  caption: string
  lowres_ack: boolean
}

export interface CoverText {
  title: string
  line2: string
  line3: string
}

export interface AlbumLayout {
  v: 1
  layout_version: number
  tz: string
  cover: CoverText & { style: string; auto: CoverText }
  stats: {
    distance_km: string | null
    gain_m: string | null
    hours: string | null
    date_range: string | null
    peak_m: string | null
    summit_at: string | null
    summit_day: string | null
  }
  /** ≤ 300 điểm [km, m]. */
  profile: [number, number][]
  /** [w, s, e, n] — khung chiếu bản đồ. */
  track_bbox: [number, number, number, number] | null
  chapters: {
    n: number
    title: string
    range: string
    count: number
    from_frac: number
    to_frac: number
    note: string
  }[]
  spreads: Spread[]
  photos: Record<string, PhotoMeta>
}

export type PhotoSource = 'snapshot' | 'post_photo' | 'library'

/** Một ảnh trong kho của nháp (`_album_draft_json.photos[]`). */
export interface PoolPhoto {
  key: string
  source: PhotoSource
  ref_id: string | null
  path: string | null
  width: number
  height: number
  captured_at: string | null
  uploaded: boolean
}

/** `_album_draft_json`. */
export interface AlbumDraft {
  id: string
  recording_id: string
  product_id: string
  rev: number
  layout: AlbumLayout
  touched_at: string
  photos: PoolPhoto[]
}

/** `_shop_album_specs` — thông số trang của sản phẩm album. */
export interface AlbumSpecs {
  min_photos: number
  min_pages: number | null
  base_pages: number | null
  max_pages: number | null
  extra_spread_price: number | null
}

export interface ShopProduct {
  id: string
  code: string
  kind: 'trail_model' | 'photo_album' | string
  name: string
  list_price: number
  price: number
  discount_ends_at: string | null
  price_is_personal: boolean
  draft?: boolean
  album?: AlbumSpecs | null
}

export interface Province {
  code: string
  name: string
  region: string
}

/** `shop_catalog_v2()`. */
export interface ShopCatalog {
  enabled: boolean
  payment_auto?: boolean
  hold_hours?: number
  ship_fees?: Record<string, number>
  album_back_quote?: string
  provinces?: Province[]
  products?: ShopProduct[]
}

export type OrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'in_production'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded'

/** `_shop_order_json`. */
export interface ShopOrder {
  order_id: string
  status: OrderStatus
  subtotal: number
  shipping_fee: number
  total: number
  payment_ref: string
  expires_at: string | null
  claimed_paid_at: string | null
  created_at: string
  shipped_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  carrier: string | null
  tracking_no: string | null
  ship: { name: string; phone: string; address: string; province: string }
  pay: { bank_bin: string; bank_name: string | null; account_no: string; account_name: string | null } | null
  items: {
    seq: number
    product_id: string
    name: string
    kind: string
    recording_id: string | null
    unit_price: number
    album: {
      status: string
      pages: number
      extra_spreads: number
      book_price: number
      extra_spread_price: number
      photos: number
      draft_id: string | null
    } | null
  }[]
}

export interface ShipInfo {
  name: string
  phone: string
  address: string
  province: string
}

/** `album_my_drafts()` — tóm tắt nháp của chính người gọi. */
export interface MyDraftSummary {
  id: string
  recording_id: string
  product_id: string
  rev: number
  touched_at: string
  /** Số trang đôi (trang = 2 × spreads). */
  spreads: number
  title: string | null
  /** Số ảnh trong kho của nháp. */
  photos: number
}

/** Một chuyến của tôi cho danh sách /album. */
export interface MyTrip {
  id: string
  name: string
  started_at: string
  ended_at: string | null
  distance_m: number | null
  gain_m: number | null
  photos: number
}

/** GeoJSON tuyến: LineString LẪN MultiLineString (luật dữ liệu của WayTrek). */
export type TrackGeometry =
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'MultiLineString'; coordinates: number[][][] }
