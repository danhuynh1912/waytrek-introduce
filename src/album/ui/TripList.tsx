// /album — chuyến của tôi (kèm số ảnh + nháp dở) và đơn album đã đặt.

import { useEffect, useState } from 'react'
import { phaseOf, PHASE_LABEL } from '../core/order.ts'
import { vnd } from '../core/price.ts'
import type { MyTrip, ShopOrder } from '../core/types.ts'
import type { AlbumApi } from '../data/api.ts'
import type { Gate } from './AlbumApp.tsx'
import { albumHref, navigate } from './nav.ts'
import { readDraftHints } from './useAlbumEditor.ts'

const dateVi = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
}
const km = (m: number | null) => (m == null ? null : `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km`)

export function TripList({ api, gate }: { api: AlbumApi; gate: Gate }) {
  const [trips, setTrips] = useState<MyTrip[] | null>(null)
  const [orders, setOrders] = useState<ShopOrder[]>([])
  const [error, setError] = useState(false)
  // Gợi ý trên máy hiện ngay; danh sách thật của máy chủ (`album_my_drafts`) thay khi về — kể cả nháp làm ở máy khác.
  const [local] = useState(readDraftHints)
  const [server, setServer] = useState<Map<string, { pages: number }> | null>(null)

  useEffect(() => {
    let alive = true
    api.myTrips().then((t) => alive && setTrips(t)).catch((e) => {
      console.error('album: đọc chuyến hỏng —', e)
      if (alive) setError(true)
    })
    api
      .myDrafts()
      .then((ds) => alive && setServer(new Map(ds.filter((d) => d.product_id === gate.product.id).map((d) => [d.recording_id, { pages: 2 * d.spreads }]))))
      .catch((e) => console.warn('album: đọc nháp hỏng, dùng gợi ý trên máy —', e))
    api.myOrders().then((o) => alive && setOrders(o.filter((x) => x.items.some((i) => i.kind === 'photo_album')))).catch((e) => console.warn('album: đọc đơn hỏng —', e))
    return () => {
      alive = false
    }
  }, [api, gate.product.id])

  const p = gate.product
  return (
    <main className="al-page">
      <header className="al-list-head">
        <h1 className="al-h1">Album chuyến đi</h1>
        <p className="al-muted">
          Sách ảnh 20 × 20 cm · từ {vnd(p.price)}
          {p.draft ? <span className="al-tag">Nháp</span> : null}
        </p>
      </header>

      {orders.length ? (
        <section className="al-section">
          <h2 className="al-h2">Đơn của tôi</h2>
          <ul className="al-rows">
            {orders.map((o) => (
              <li key={o.order_id}>
                <a className="al-row" href={albumHref(`/album/order/${o.order_id}`)} onClick={(e) => { e.preventDefault(); navigate(`/album/order/${o.order_id}`) }}>
                  <span className="al-row-main">
                    <b>{o.payment_ref}</b>
                    <small>{dateVi(o.created_at)} · {vnd(o.total)}</small>
                  </span>
                  <span className="al-chip">{PHASE_LABEL[phaseOf(o)]}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="al-section">
        <h2 className="al-h2">Chọn chuyến</h2>
        {error ? (
          <p className="al-error" role="alert">Chưa tải được chuyến. Tải lại trang.</p>
        ) : trips === null ? (
          <ul className="al-rows" aria-label="Đang tải">
            {[0, 1, 2].map((i) => <li key={i} className="al-skel al-skel-row" />)}
          </ul>
        ) : trips.length === 0 ? (
          <p className="al-muted">Chưa có chuyến nào.</p>
        ) : (
          <ul className="al-rows">
            {trips.map((t) => {
              const h = server ? server.get(t.id) : local[t.id]
              return (
                <li key={t.id}>
                  <a className="al-row" href={albumHref(`/album/${t.id}`)} onClick={(e) => { e.preventDefault(); navigate(`/album/${t.id}`) }}>
                    <span className="al-row-main">
                      <b>{t.name}</b>
                      <small>{[dateVi(t.started_at), km(t.distance_m), `${t.photos} ảnh`].filter(Boolean).join(' · ')}</small>
                    </span>
                    {h ? <span className="al-chip al-chip-accent">Nháp · {h.pages} trang</span> : <span className="al-chip">Làm album</span>}
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )
}
