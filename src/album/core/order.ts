// Đơn album: trạng thái hiển thị + lỗi máy chủ → câu ngắn (chữ theo app, `shopPhase*`).

import type { ShopOrder } from './types.ts'

export type Phase =
  | 'awaiting'
  | 'checking'
  | 'paid'
  | 'in_production'
  | 'shipped'
  | 'delivered'
  | 'expired'
  | 'cancelled'
  | 'refunded'

export function phaseOf(o: Pick<ShopOrder, 'status' | 'claimed_paid_at' | 'cancel_reason'>): Phase {
  switch (o.status) {
    case 'awaiting_payment':
      return o.claimed_paid_at ? 'checking' : 'awaiting'
    case 'cancelled':
      return o.cancel_reason === 'expired' ? 'expired' : 'cancelled'
    default:
      return o.status
  }
}

export const PHASE_LABEL: Record<Phase, string> = {
  awaiting: 'Chờ chuyển khoản',
  checking: 'Đang chờ ngân hàng báo',
  paid: 'Đã nhận tiền',
  in_production: 'Đang in',
  shipped: 'Đã gửi',
  delivered: 'Đã nhận',
  expired: 'Đơn đã hết hạn',
  cancelled: 'Đã huỷ',
  refunded: 'Đã hoàn tiền',
}

/** Lỗi RPC / Edge Function → câu ≤ 7 chữ cho người dùng; chi tiết vẫn in ra console. */
export function orderErrorText(code: string): string {
  if (code.startsWith('bad_album:min_photos')) return 'Cần thêm ảnh khác nhau'
  if (code.startsWith('bad_album:lowres')) return 'Có ảnh nhỏ chưa xác nhận'
  if (code.startsWith('bad_album:photo_not_uploaded')) return 'Có ảnh chưa tải xong'
  if (code.startsWith('bad_album:pages')) return 'Số trang chưa hợp lệ'
  if (code.startsWith('bad_album:caption') || code.startsWith('bad_album:title')) return 'Chữ quá dài'
  if (code.startsWith('bad_album:photo_not_yours')) return 'Có ảnh không thuộc chuyến'
  if (code.startsWith('bad_album')) return 'Album chưa hợp lệ'
  if (code === 'draft_conflict') return 'Đã sửa ở máy khác'
  if (code === 'too_many_pending') return 'Còn đơn chờ chuyển khoản'
  if (code === 'payment_not_configured') return 'Chưa nhận chuyển khoản lúc này'
  if (code === 'bad_shipping') return 'Kiểm lại địa chỉ gửi'
  if (code === 'bad_province') return 'Chọn tỉnh / thành'
  if (code === 'shop_closed' || code === 'product_not_found') return 'Cửa hàng đang đóng'
  if (code.startsWith('not_printable')) return 'Chuyến này chưa in được'
  if (code === 'network') return 'Mất mạng, thử lại'
  return 'Chưa đặt được đơn'
}

/** Mã lỗi từ thông điệp Postgres (`raise exception 'bad_album:lowres:k'`). */
export function errorCode(message: string): string {
  const m = /^([a-z_]+(?::[a-z0-9_-]+)*)/i.exec(message.trim())
  return m ? m[1] : message
}

/** Số điện thoại cùng luật `shop_place_order`. */
export const PHONE_RE = /^\+?[0-9 .-]{8,16}$/
