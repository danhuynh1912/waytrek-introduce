// Đặt in (spec/73 §5.5): xem trước lật trang ⇒ dòng đồng ý "Tôi được phép in các ảnh
// này" ⇒ gửi tới ⇒ `shop_place_order` ⇒ màn đơn (VietQR). Mã đơn do MÁY NÀY sinh và
// ghi vào localStorage TRƯỚC khi gọi — mất mạng giữa chừng thì bấm lại gửi đúng mã cũ,
// máy chủ trả đơn đã có thay vì tạo đơn thứ hai (luật 7: khoá do client sinh).

import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { orderErrorText, PHONE_RE } from '../core/order.ts'
import type { AlbumPrice } from '../core/price.ts'
import { vnd } from '../core/price.ts'
import type { ShipInfo } from '../core/types.ts'
import type { RenderCtx } from '../render/context.ts'
import { CoverContent, SpreadContent } from '../render/Spread.tsx'
import { coverWidth } from '../render/style.ts'
import { AlbumError } from '../data/api.ts'
import type { AlbumApi, OrderItem } from '../data/api.ts'
import type { Gate } from './AlbumApp.tsx'
import { navigate } from './nav.ts'

const REGION: Record<string, string> = { north: 'miền Bắc', central: 'miền Trung', south: 'miền Nam' }
const pendingKey = (draftId: string) => `wt-album-pending:${draftId}`

export function Checkout({ api, gate, ctx, recordingId, canOrder, orderLabel, price, prepare, onClose }: {
  api: AlbumApi; gate: Gate; ctx: RenderCtx; recordingId: string; canOrder: boolean; orderLabel: string; price: AlbumPrice | null
  prepare: () => Promise<{ draftId: string; rev: number } | null>
  onClose: () => void
}) {
  const [step, setStep] = useState<'preview' | 'ship'>('preview')
  const [page, setPage] = useState(-1)
  const [consent, setConsent] = useState(false)
  const n = ctx.layout.spreads.length
  const pctx = useMemo<RenderCtx>(() => ({ ...ctx, mode: 'preview' }), [ctx])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return
      if (e.key === 'Escape') onClose()
      if (step !== 'preview') return
      if (e.key === 'ArrowLeft') setPage((p) => Math.max(-1, p - 1))
      if (e.key === 'ArrowRight') setPage((p) => Math.min(n - 1, p + 1))
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [n, onClose, step])

  return (
    <div className="al-modal al-checkout" role="dialog" aria-modal="true" aria-label={step === 'preview' ? 'Xem trước album' : 'Gửi tới'}>
      <div className="al-co-box">
        <header className="al-co-head">
          {step === 'ship' ? (
            <button type="button" className="al-icon-btn" onClick={() => setStep('preview')} aria-label="Quay lại xem trước">‹</button>
          ) : <span />}
          <b>{step === 'preview' ? 'Xem trước' : 'Gửi tới'}</b>
          <button type="button" className="al-icon-btn" onClick={onClose} aria-label="Đóng">✕</button>
        </header>
        {step === 'preview' ? (
          <>
            <div className="al-co-stage">
              <div key={page} className={`al-sheet-wrap is-flip${page < 0 ? ' is-cover' : ''}`}>
                {page < 0 ? (
                  <svg className="al-sheet" viewBox={`0 0 ${coverWidth(pctx)} 200`} role="img" aria-label="Bìa"><CoverContent ctx={pctx} /></svg>
                ) : (
                  <svg className="al-sheet" viewBox="0 0 400 200" role="img" aria-label={`Trang ${2 * page + 1}–${2 * page + 2}`}><SpreadContent ctx={pctx} index={page} /></svg>
                )}
              </div>
            </div>
            <div className="al-stage-nav">
              <button type="button" className="al-icon-btn" onClick={() => setPage((p) => Math.max(-1, p - 1))} disabled={page <= -1} aria-label="Trang trước">‹</button>
              <span>{page < 0 ? 'Bìa' : `Trang ${2 * page + 1}–${2 * page + 2} / ${2 * n}`}</span>
              <button type="button" className="al-icon-btn" onClick={() => setPage((p) => Math.min(n - 1, p + 1))} disabled={page >= n - 1} aria-label="Trang sau">›</button>
            </div>
            <footer className="al-co-foot">
              <label className="al-check">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>Tôi được phép in các ảnh này</span>
              </label>
              <button type="button" className="al-btn al-btn-primary al-btn-order" disabled={!canOrder || !consent} onClick={() => setStep('ship')}>
                {canOrder ? 'Tiếp tục' : orderLabel}
              </button>
            </footer>
          </>
        ) : (
          <ShipForm api={api} gate={gate} recordingId={recordingId} price={price} prepare={prepare} />
        )}
      </div>
    </div>
  )
}

function ShipForm({ api, gate, recordingId, price, prepare }: {
  api: AlbumApi; gate: Gate; recordingId: string; price: AlbumPrice | null; prepare: () => Promise<{ draftId: string; rev: number } | null>
}) {
  const [ship, setShip] = useState<ShipInfo>({ name: '', phone: '', address: '', province: '' })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const provinces = gate.catalog.provinces ?? []
  const region = provinces.find((p) => p.code === ship.province)?.region
  const fee = region ? (gate.catalog.ship_fees?.[region] ?? 0) : null
  const total = price && fee != null ? price.total + fee : null

  const bad = {
    name: !ship.name.trim() ? 'Cần điền ô này' : null,
    phone: !ship.phone.trim() ? 'Cần điền ô này' : !PHONE_RE.test(ship.phone.trim()) ? 'Số điện thoại chưa đúng' : null,
    address: !ship.address.trim() ? 'Cần điền ô này' : null,
    province: !ship.province ? 'Chọn tỉnh / thành' : null,
  }
  const ok = !bad.name && !bad.phone && !bad.address && !bad.province

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (!ok || busy) return
    setBusy(true)
    setError(null)
    try {
      const d = await prepare()
      if (!d) {
        setError('Chưa lưu được, thử lại')
        return
      }
      const items: OrderItem[] = [{ product_id: gate.product.id, recording_id: recordingId, album: { draft_id: d.draftId, rev: d.rev } }]
      const clean: ShipInfo = { name: ship.name.trim(), phone: ship.phone.trim(), address: ship.address.trim(), province: ship.province }
      const sig = JSON.stringify({ items, ship: clean })
      let orderId: string = crypto.randomUUID()
      try {
        const prev = JSON.parse(localStorage.getItem(pendingKey(d.draftId)) ?? 'null') as { order_id: string; sig: string } | null
        if (prev?.sig === sig) orderId = prev.order_id
        localStorage.setItem(pendingKey(d.draftId), JSON.stringify({ order_id: orderId, sig }))
      } catch {
        /* không ghi được: vẫn đặt, chỉ mất khả năng gửi lại đúng mã */
      }
      try {
        const o = await api.placeOrder(orderId, items, clean)
        localStorage.removeItem(pendingKey(d.draftId))
        navigate(`/album/order/${o.order_id}`)
      } catch (err) {
        const ae = err instanceof AlbumError ? err : new AlbumError('unknown', String(err))
        console.error('album: đặt đơn hỏng —', ae.code, ae.message)
        // Máy chủ đã từ chối (không phải mất mạng) ⇒ không có đơn nào mang mã này; bỏ mã chờ.
        if (ae.code !== 'network') localStorage.removeItem(pendingKey(d.draftId))
        setError(orderErrorText(ae.code))
      }
    } finally {
      setBusy(false)
    }
  }

  const field = (k: keyof ShipInfo) => ({
    value: ship[k],
    onChange: (e: { target: { value: string } }) => setShip((s) => ({ ...s, [k]: e.target.value })),
    'aria-invalid': touched && !!bad[k],
  })

  return (
    <form className="al-ship" onSubmit={submit} noValidate>
      <label className="al-field"><span>Người nhận</span><input autoComplete="name" maxLength={80} {...field('name')} />{touched && bad.name ? <small className="al-err">{bad.name}</small> : null}</label>
      <label className="al-field"><span>Số điện thoại</span><input type="tel" autoComplete="tel" inputMode="tel" maxLength={16} {...field('phone')} />{touched && bad.phone ? <small className="al-err">{bad.phone}</small> : null}</label>
      <label className="al-field"><span>Địa chỉ</span><input autoComplete="street-address" maxLength={240} placeholder="Số nhà, đường, phường" {...field('address')} />{touched && bad.address ? <small className="al-err">{bad.address}</small> : null}</label>
      <label className="al-field">
        <span>Tỉnh / thành</span>
        <select {...field('province')}>
          <option value="">Chọn…</option>
          {provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
        {touched && bad.province ? <small className="al-err">{bad.province}</small> : null}
      </label>
      <dl className="al-sum">
        {price ? <><dt>Album {price.basePages + price.extraSpreads * 2} trang</dt><dd>{vnd(price.total)}</dd></> : null}
        {fee != null ? <><dt>Phí gửi · {REGION[region!] ?? region}</dt><dd>{fee ? vnd(fee) : 'Miễn phí'}</dd></> : null}
        {total != null ? <><dt><b>Tổng</b></dt><dd><b>{vnd(total)}</b></dd></> : null}
      </dl>
      {error ? <p className="al-error" role="alert">{error}</p> : null}
      <button type="submit" className="al-btn al-btn-primary al-btn-order" disabled={busy}>
        {busy ? <span className="al-spin" aria-hidden="true" /> : null}
        {total != null ? `Đặt in · ${vnd(total)}` : 'Đặt in'}
      </button>
    </form>
  )
}
