// /album/order/<id> — đơn album: trạng thái, VietQR để quét bằng app ngân hàng trên
// điện thoại (spec/73 §6), "Tôi đã chuyển", huỷ đơn. Đang chờ chuyển khoản thì hỏi lại
// trạng thái mỗi 20 s khi trang đang mở (có chặn chồng lượt + trần thời gian).

import { useCallback, useEffect, useRef, useState } from 'react'
import { phaseOf, PHASE_LABEL } from '../core/order.ts'
import { vnd } from '../core/price.ts'
import type { ShopOrder } from '../core/types.ts'
import { encodeVietQr, isValidPaymentRef } from '../core/vietqr.ts'
import type { AlbumApi } from '../data/api.ts'
import { albumHref, navigate } from './nav.ts'
import { QrCode } from './QrCode.tsx'

const dt = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

function qrOf(o: ShopOrder): string | null {
  if (!o.pay || !isValidPaymentRef(o.payment_ref)) return null
  try {
    return encodeVietQr({ bankBin: o.pay.bank_bin, accountNo: o.pay.account_no, amount: o.total, reference: o.payment_ref })
  } catch (e) {
    console.error('album: dữ liệu đơn không dựng được VietQR —', e)
    return null
  }
}

export function OrderPage({ api, orderId }: { api: AlbumApi; orderId: string }) {
  const [order, setOrder] = useState<ShopOrder | null | 'missing'>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<'claim' | 'cancel' | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const loading = useRef(false)

  const load = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    try {
      const all = await api.myOrders()
      setOrder(all.find((o) => o.order_id === orderId) ?? 'missing')
      setErr(null)
    } catch (e) {
      console.error('album: đọc đơn hỏng —', e)
      setErr('Chưa tải được đơn')
    } finally {
      loading.current = false
    }
  }, [api, orderId])

  useEffect(() => {
    let alive = true
    api
      .myOrders()
      .then((all) => alive && setOrder(all.find((o) => o.order_id === orderId) ?? 'missing'))
      .catch((e) => {
        console.error('album: đọc đơn hỏng —', e)
        if (alive) setErr('Chưa tải được đơn')
      })
    return () => {
      alive = false
    }
  }, [api, orderId])

  const awaiting = order && order !== 'missing' && order.status === 'awaiting_payment'
  useEffect(() => {
    if (!awaiting) return
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 20_000)
    return () => window.clearInterval(t)
  }, [awaiting, load])

  const act = async (kind: 'claim' | 'cancel') => {
    setBusy(kind)
    try {
      setOrder(kind === 'claim' ? await api.claimPaid(orderId) : await api.cancelOrder(orderId))
      setErr(null)
    } catch (e) {
      console.error(`album: ${kind} hỏng —`, e)
      setErr('Chưa làm được, thử lại')
    } finally {
      setBusy(null)
      setConfirmCancel(false)
    }
  }

  const copy = (label: string, v: string) => {
    void navigator.clipboard?.writeText(v).then(() => {
      setCopied(label)
      window.setTimeout(() => setCopied((c) => (c === label ? null : c)), 1600)
    })
  }

  if (order === null) {
    return (
      <main className="al-page">
        {err ? <p className="al-error" role="alert">{err}</p> : <><div className="al-skel al-skel-title" /><div className="al-skel al-skel-qr" /></>}
      </main>
    )
  }
  if (order === 'missing') {
    return (
      <main className="al-page al-center">
        <h1 className="al-h1">Không thấy đơn này</h1>
        <a className="al-btn" href={albumHref('/album')} onClick={(e) => { e.preventDefault(); navigate('/album') }}>Về danh sách</a>
      </main>
    )
  }

  const phase = phaseOf(order)
  const item = order.items.find((i) => i.kind === 'photo_album') ?? order.items[0]
  const qr = order.status === 'awaiting_payment' ? qrOf(order) : null
  const copyBtn = (label: string, v: string) => (
    <button type="button" className="al-btn al-btn-small al-btn-quiet" onClick={() => copy(label, v)} aria-label={`Chép ${label}`}>
      {copied === label ? 'Đã chép' : 'Chép'}
    </button>
  )

  return (
    <main className="al-page al-order">
      <a className="al-back" href={albumHref('/album')} onClick={(e) => { e.preventDefault(); navigate('/album') }}>‹ Album của tôi</a>
      <h1 className="al-h1">Đơn · {order.payment_ref}</h1>
      <p className={`al-phase is-${phase}`} role="status">{PHASE_LABEL[phase]}</p>
      {item?.album ? <p className="al-muted">{item.name} · {item.album.pages} trang · {item.album.photos} ảnh</p> : null}

      {order.status === 'awaiting_payment' ? (
        <section className="al-pay">
          {qr ? (
            <div className="al-pay-qr">
              <QrCode text={qr} label={`Mã VietQR chuyển ${vnd(order.total)}`} />
              <small className="al-muted">Quét bằng app ngân hàng</small>
            </div>
          ) : order.pay ? (
            <p className="al-error" role="alert">Mã đơn hỏng, hãy liên hệ</p>
          ) : (
            <p className="al-error" role="alert">Chưa nhận chuyển khoản lúc này</p>
          )}
          {order.pay ? (
            <dl className="al-pay-info">
              <dt>Ngân hàng</dt><dd>{order.pay.bank_name ?? order.pay.bank_bin}</dd>
              <dt>Số tài khoản</dt><dd><b>{order.pay.account_no}</b>{copyBtn("số tài khoản", order.pay.account_no)}</dd>
              {order.pay.account_name ? <><dt>Chủ tài khoản</dt><dd>{order.pay.account_name}</dd></> : null}
              <dt>Số tiền</dt><dd><b>{vnd(order.total)}</b>{copyBtn("số tiền", String(order.total))}</dd>
              <dt>Nội dung</dt><dd><b>{order.payment_ref}</b>{copyBtn("nội dung", order.payment_ref)}</dd>
            </dl>
          ) : null}
          {order.expires_at ? <p className="al-muted">Giữ đơn tới {dt(order.expires_at)}</p> : null}
          {phase === 'awaiting' ? (
            <button type="button" className="al-btn al-btn-primary al-btn-order" disabled={!!busy} onClick={() => void act('claim')}>
              {busy === 'claim' ? <span className="al-spin" aria-hidden="true" /> : null}Tôi đã chuyển
            </button>
          ) : (
            <p className="al-muted">Xác nhận trong ngày, có thông báo</p>
          )}
          {confirmCancel ? (
            <div className="al-confirm" role="alertdialog" aria-label="Huỷ đơn này?">
              <b>Huỷ đơn này?</b>
              <div className="al-row-btns">
                <button type="button" className="al-btn al-btn-small al-btn-danger" disabled={!!busy} onClick={() => void act('cancel')}>Huỷ đơn</button>
                <button type="button" className="al-btn al-btn-small" onClick={() => setConfirmCancel(false)}>Giữ đơn</button>
              </div>
            </div>
          ) : !order.claimed_paid_at ? (
            <button type="button" className="al-btn al-btn-quiet" onClick={() => setConfirmCancel(true)}>Huỷ đơn</button>
          ) : null}
        </section>
      ) : null}

      {order.tracking_no ? <p className="al-muted">Mã vận đơn · {order.carrier ? `${order.carrier} ` : ''}{order.tracking_no}</p> : null}
      <dl className="al-sum">
        <dt>Album</dt><dd>{vnd(order.subtotal)}</dd>
        <dt>Phí gửi</dt><dd>{order.shipping_fee ? vnd(order.shipping_fee) : 'Miễn phí'}</dd>
        <dt><b>Tổng</b></dt><dd><b>{vnd(order.total)}</b></dd>
      </dl>
      <p className="al-muted">Gửi tới {order.ship.name} · {order.ship.phone}<br />{order.ship.address}</p>
      {err ? <p className="al-error" role="alert">{err}</p> : null}
    </main>
  )
}
