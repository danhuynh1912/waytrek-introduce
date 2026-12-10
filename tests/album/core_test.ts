// spec/73 web — phần thuần của /album (giá, VietQR, EXIF, hình học, thao tác máy móc,
// trang in, đường dẫn). Mỗi ca ghi lỗi nó bắt. Chạy: `npm run test:album`.
import { assert, assertAlmostEquals, assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { albumPriceOf } from '../../src/album/core/price.ts'
import { crc16Ccitt, encodeVietQr, isValidPaymentRef, paymentRefCheckChar } from '../../src/album/core/vietqr.ts'
import { normalizeExif, readExif } from '../../src/album/core/exif.ts'
import { cropViewBox, dpiOf, panCrop, slotsOf } from '../../src/album/core/geometry.ts'
import { addSpread, cleanText, deleteSpread, lowResFrames, mergeComputed, moveFrame, moveSpread, placePhoto, readiness, resetCover, setCoverLine, setLowresAck } from '../../src/album/core/ops.ts'
import { historyOf, push, redo, undo, HISTORY_LIMIT } from '../../src/album/core/history.ts'
import { parsePrintPayload, sheetSize } from '../../src/album/core/print.ts'
import { parseAlbumPath } from '../../src/album/core/route.ts'
import { projection, segmentsOf, sliceByFrac } from '../../src/album/core/mapping.ts'
import { errorCode, orderErrorText, phaseOf } from '../../src/album/core/order.ts'
import type { AlbumLayout, LayoutBody, PoolPhoto } from '../../src/album/core/types.ts'

const BODY = JSON.parse(await Deno.readTextFile(new URL('../../src/album/data/layout-v1.mock.json', import.meta.url))) as LayoutBody
const SPECS = { min_photos: 5, min_pages: 12, base_pages: 20, max_pages: 60, extra_spread_price: 40000 }

function layoutOf(spreads: AlbumLayout['spreads']): AlbumLayout {
  const auto = { title: 'KY QUAN SAN', line2: 'MINH AN · 04–05.12.2026', line3: '3.046 m' }
  return {
    v: 1, layout_version: 1, tz: 'Asia/Ho_Chi_Minh', cover: { style: 'map', ...auto, auto },
    stats: { distance_km: '12,3', gain_m: '2.142', hours: '26', date_range: '04–05.12.2026', peak_m: '3.046', summit_at: '10:10', summit_day: '05.12.2026' },
    profile: [[0, 1100], [12.3, 3046]], track_bbox: [103.58, 22.5, 103.66, 22.54], chapters: [], spreads, photos: {},
  }
}
const pool = (entries: [string, number, number][]): Map<string, PoolPhoto> =>
  new Map(entries.map(([key, width, height]) => [key, { key, source: 'snapshot', ref_id: crypto.randomUUID(), path: null, width, height, captured_at: null, uploaded: true }]))

// ---------- giá (D8) ----------
Deno.test('albumPriceOf: đúng base ⇒ giá cuốn; +4 trang ⇒ +2 trang đôi; ít trang hơn không trừ tiền', () => {
  // Bắt: tính theo trang lẻ (×4 thay ×2), trừ tiền khi ít trang, hiện giá lệch máy chủ.
  assertEquals(albumPriceOf(590000, 20, SPECS)!.total, 590000)
  assertEquals(albumPriceOf(590000, 24, SPECS)!.total, 590000 + 2 * 40000)
  assertEquals(albumPriceOf(590000, 24, SPECS)!.extraSpreads, 2)
  assertEquals(albumPriceOf(590000, 12, SPECS)!.total, 590000)
})
Deno.test('albumPriceOf: thiếu thông số trang ⇒ null (máy chủ cũng từ chối album_specs_missing)', () => {
  // Bắt: nút đặt hiện "giá cuốn" như thể không có trang thêm khi admin chưa đặt giá trang.
  assertEquals(albumPriceOf(590000, 24, { ...SPECS, extra_spread_price: null }), null)
  assertEquals(albumPriceOf(590000, 24, { ...SPECS, base_pages: null }), null)
})

// ---------- VietQR (bản TS của viet_qr_payload.dart, cùng ca) ----------
Deno.test('CRC16-CCITT-FALSE: "123456789" → 0x29B1', () => {
  // Bắt: sai đa thức / giá trị khởi đầu — app ngân hàng từ chối mã.
  assertEquals(crc16Ccitt('123456789'), 0x29b1)
})
Deno.test('VietQR: đúng từng ký tự phần thân theo Napas + CRC 4 chữ hex hoa', () => {
  // Bắt: lệch bản Dart (sai thẻ, mã tĩnh 11, thiếu QRIBFTTA) ⇒ chuyển sai người / sai tiền.
  const s = encodeVietQr({ bankBin: '970436', accountNo: '0123456789', amount: 360000, reference: 'WT7K3QX9R' })
  const body = s.slice(0, -4)
  assertEquals(body, '000201010212385400' + '10A000000727' + '01240006970436' + '01100123456789' + '0208QRIBFTTA' + '5303704' + '5406360000' + '5802VN' + '62130809WT7K3QX9R' + '6304')
  assertEquals(s.slice(-4), crc16Ccitt(body).toString(16).toUpperCase().padStart(4, '0'))
})
Deno.test('VietQR: dữ liệu đơn hỏng ⇒ ném, không dựng mã sai', () => {
  // Bắt: BIN thiếu số / tiền 0 vẫn ra mã — người ta chuyển vào hư không.
  assertThrows(() => encodeVietQr({ bankBin: '97043', accountNo: '1', amount: 1, reference: 'WT0000000' }))
  assertThrows(() => encodeVietQr({ bankBin: '970436', accountNo: '1', amount: 0, reference: 'WT0000000' }))
  assertThrows(() => encodeVietQr({ bankBin: '970436', accountNo: '1', amount: 1.5, reference: 'WT0000000' }))
})
Deno.test('mã chuyển khoản: ký tự kiểm đúng luật _shop_ref_check', () => {
  // Bắt: web dựng QR cho mã máy chủ không ghép được.
  const body = '7K3QX9'
  const ref = `WT${body}${paymentRefCheckChar(body)}`
  assert(isValidPaymentRef(ref))
  assertEquals(isValidPaymentRef(ref.slice(0, 8) + (ref[8] === '0' ? '1' : '0')), false)
  assertEquals(isValidPaymentRef('WTO000000'), false)
})

// ---------- EXIF ----------
function jpegWithExif(opts: { dt?: string; off?: string; lat?: [number, number, number]; latRef?: string; lon?: [number, number, number] } = {}): ArrayBuffer {
  const t = new Uint8Array(198)
  const v = new DataView(t.buffer)
  t.set([0x49, 0x49, 42, 0, 8, 0, 0, 0])
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    v.setUint16(at, tag, true); v.setUint16(at + 2, type, true); v.setUint32(at + 4, count, true); v.setUint32(at + 8, value, true)
  }
  v.setUint16(8, 2, true); entry(10, 0x8769, 4, 1, 38); entry(22, 0x8825, 4, 1, 68)
  v.setUint16(38, 2, true); entry(40, 0x9003, 2, 20, 122); entry(52, 0x9011, 2, 7, 142)
  v.setUint16(68, 4, true)
  entry(70, 0x0001, 2, 2, (opts.latRef ?? 'N').charCodeAt(0)); entry(82, 0x0002, 5, 3, 150)
  entry(94, 0x0003, 2, 2, 'E'.charCodeAt(0)); entry(106, 0x0004, 5, 3, 174)
  const ascii = (at: number, s: string) => t.set(new TextEncoder().encode(s), at)
  ascii(122, opts.dt ?? '2026:09:05 09:17:00'); ascii(142, opts.off ?? '+07:00')
  const rat = (at: number, vals: number[]) => vals.forEach((x, i) => { v.setUint32(at + i * 8, Math.round(x * 100), true); v.setUint32(at + i * 8 + 4, 100, true) })
  rat(150, opts.lat ?? [21, 34, 12.34]); rat(174, opts.lon ?? [104, 18, 36])
  const app1 = new Uint8Array(4 + 6 + t.length)
  const a = new DataView(app1.buffer)
  a.setUint16(0, 0xffe1); a.setUint16(2, 2 + 6 + t.length)
  app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); app1.set(t, 10)
  const out = new Uint8Array(2 + app1.length + 2)
  out.set([0xff, 0xd8]); out.set(app1, 2); out.set([0xff, 0xd9], 2 + app1.length)
  return out.buffer
}
const NOW = new Date('2026-12-09T00:00:00Z')
Deno.test('EXIF: giờ + OffsetTimeOriginal quy đúng về UTC; GPS độ-phút-giây', () => {
  // Bắt: coi giờ EXIF là UTC (ảnh lệch 7 giờ ⇒ engine xếp sai chương / sai chỗ trên track).
  const e = normalizeExif(readExif(jpegWithExif()), NOW)
  assertEquals(e.capturedAt?.toISOString(), '2026-09-05T02:17:00.000Z')
  assertAlmostEquals(e.lat!, 21 + 34 / 60 + 12.34 / 3600, 1e-9)
  assertAlmostEquals(e.lon!, 104 + 18 / 60 + 36 / 3600, 1e-9)
})
Deno.test('EXIF: vĩ độ Nam âm; (0,0) và giờ trước 2000 / sau mai bị bỏ', () => {
  // Bắt: tin EXIF rác (máy chưa bắt GPS ghi 0,0; đồng hồ hỏng) — luật PhotoExif.normalize của app.
  assert(normalizeExif(readExif(jpegWithExif({ latRef: 'S' })), NOW).lat! < 0)
  const z = normalizeExif(readExif(jpegWithExif({ lat: [0, 0, 0], lon: [0, 0, 0] })), NOW)
  assertEquals([z.lat, z.lon], [null, null])
  assertEquals(normalizeExif(readExif(jpegWithExif({ dt: '1999:12:31 23:00:00' })), NOW).capturedAt, null)
  assertEquals(normalizeExif(readExif(jpegWithExif({ dt: '2026:12:11 00:00:00' })), NOW).capturedAt, null)
})
Deno.test('EXIF: không phải JPEG / không có APP1 ⇒ rỗng, không ném', () => {
  // Bắt: một tệp PNG làm hỏng cả lượt thêm ảnh.
  assertEquals(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer).dateTimeOriginal, null)
  assertEquals(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer).lat, null)
})

// ---------- hình học + độ nét ----------
Deno.test('dpi: CÙNG công thức _shop_album_validate (cover rồi × zoom)', () => {
  // Bắt: web báo "đủ nét" mà máy chủ từ chối bad_album:lowres (hoặc ngược lại).
  assertAlmostEquals(dpiOf(720, 720, 86, 84), 25.4 / Math.max(86 / 720, 84 / 720), 1e-9)
  assertAlmostEquals(dpiOf(800, 800, 200, 200), 101.6, 1e-9)
  assertAlmostEquals(dpiOf(800, 800, 86, 84, 2), dpiOf(800, 800, 86, 84) / 2, 1e-9)
})
Deno.test('khung cắt: phủ kín ô đúng tỉ lệ, kéo không chạy ra ngoài ảnh', () => {
  // Bắt: ô in ra có dải trống / ảnh méo.
  const [x, y, w, h] = cropViewBox(1600, 900, 84, 84, { cx: 0.5, cy: 0.5, zoom: 1 })
  assertAlmostEquals(w / h, 1, 1e-9)
  assertEquals([x, y, h], [350, 0, 900])
  const c = panCrop(1600, 900, 84, 84, { cx: 0.5, cy: 0.5, zoom: 1 }, -1000, 0)
  const [x2, , w2] = cropViewBox(1600, 900, 84, 84, c)
  assertAlmostEquals(x2 + w2, 1600, 1e-6)
})

// ---------- thao tác máy móc ----------
// Đổi kiểu trang + ứng viên: khoá bằng bộ ca chung (cases_test.ts).
Deno.test('kéo ô sang ô có ảnh = đổi chỗ; trang đôi thêm/xoá/đổi thứ tự', () => {
  // Bắt: kéo thả làm mất ảnh ở ô đích; thêm trang đôi không đúng mẫu ["grid4","grid4"].
  let L = layoutOf([{ id: 'a', pages: ['pair', 'pair'], frames: [{ slot: 'L.a', photo: 'x' }, { slot: 'R.a', photo: 'y' }] }])
  L = moveFrame(L, { spread: 0, slot: 'L.a' }, { spread: 0, slot: 'R.a' })
  assertEquals(new Map(L.spreads[0].frames!.map((f) => [f.slot, f.photo])), new Map([['L.a', 'y'], ['R.a', 'x']]))
  assert(L.spreads[0].frames!.every((f) => f.crop?.zoom === 1), 'đổi ô ⇒ khung cắt về mặc định')
  L = addSpread(L, 0, 'b')
  assertEquals(L.spreads[1], { id: 'b', pages: ['grid4', 'grid4'], frames: [] })
  assertEquals(moveSpread(L, 1, 0).spreads.map((s) => s.id), ['b', 'a'])
  assertEquals(deleteSpread(L, 0).spreads.map((s) => s.id), ['b'])
  assertEquals(slotsOf(BODY, L.spreads[1]).length, 8)
})
Deno.test('sẵn sàng đặt: đếm ảnh KHÁC nhau, ảnh nhỏ chưa "Vẫn dùng" chặn, đã chấp nhận thì qua', () => {
  // Bắt: 5 lần cùng một ảnh lọt ngưỡng 5 ảnh (D10); nút đặt bật khi máy chủ sẽ từ chối lowres.
  let L = layoutOf([{ id: 'a', pages: ['full', 'grid4'], frames: [{ slot: 'L.a', photo: 'a' }, ...['R.a', 'R.b', 'R.c', 'R.d'].map((slot) => ({ slot, photo: 'b' }))] }])
  L = placePhoto(L, 0, 'R.b', 'c')
  const P = pool([['a', 800, 800], ['b', 800, 800], ['c', 800, 800]])
  const r = readiness(BODY, L, P, 5, null, null)
  assertEquals(r.distinctPhotos, 3)
  assertEquals(r.missingPhotos, 2)
  assertEquals(r.lowRes.map((x) => x.slot), ['L.a'])
  assertEquals(lowResFrames(BODY, setLowresAck(L, 'a', true), P), [])
})
Deno.test('chữ: bỏ ký tự điều khiển, cắt theo trần; "Về mặc định" lấy bản engine', () => {
  // Bắt: máy chủ từ chối bad_album:caption/title vì ký tự điều khiển dán vào.
  assertEquals(cleanText('a\u0007b\nc', 60), 'a b c')
  assertEquals(Array.from(cleanText('Ạ'.repeat(70), 60)).length, 60)
  const L = setCoverLine(BODY, layoutOf([]), 'title', 'KHÁC')
  assertEquals(resetCover(L).cover.title, 'KY QUAN SAN')
})
Deno.test('hoàn tác: ≤ 50 bước, làm lại sau hoàn tác, bước mới xoá nhánh làm lại', () => {
  // Bắt: hoàn tác vô hạn ăn bộ nhớ; làm lại trả về bản cũ sai.
  let h = historyOf(0)
  for (let i = 1; i <= 60; i++) h = push(h, i)
  assertEquals(h.past.length, HISTORY_LIMIT)
  h = undo(undo(h))
  assertEquals(h.present, 58)
  assertEquals(redo(h).present, 59)
  assertEquals(push(h, 100).future, [])
})

// ---------- bản đồ ----------
Deno.test('chiếu bản đồ: khung track_bbox nằm giữa khung, giữ lề; đoạn chương giữ ranh giới đoạn', () => {
  // Bắt: track lệch khỏi khung / nối hai đoạn rời (bịa lối đi — luật MultiLineString).
  const pr = projection([104, 21, 104.02, 21.04], { x: 0, y: 0, w: 200, h: 200 }, 0.1)
  const [x0, y0] = pr.project(104, 21.04), [x1, y1] = pr.project(104.02, 21)
  assertAlmostEquals((x0 + x1) / 2, 100, 1e-6)
  assertAlmostEquals((y0 + y1) / 2, 100, 1e-6)
  assertAlmostEquals(Math.max(x1 - x0, y1 - y0), 160, 1e-6)
  const segs = segmentsOf({ type: 'MultiLineString', coordinates: [[[0, 0], [0, 0.01], [0, 0.02]], [[1, 0], [1, 0.01], [1, 0.02]]] })
  assertEquals(sliceByFrac(segs, 0, 1).length, 2)
  assertThrows(() => segmentsOf({ type: 'Point', coordinates: [] } as never))
})

// ---------- trang in ----------
function payload(over: Record<string, unknown> = {}) {
  return { layout_body: BODY, layout: layoutOf([{ id: 'a', pages: ['full', 'map'], frames: [{ slot: 'L.a', photo: 'k1' }] }]), photos: [{ key: 'k1', url: 'https://x/k1.jpg', width: 3000, height: 3000 }], back_quote: 'Q', terrain: null, mode: 'pages', bleed_mm: 3, ...over }
}
Deno.test('trang in: khổ 203 × 206 / 406 × 206 / bìa có gáy theo bảng hình học', () => {
  // Bắt: PDF sai khổ ⇒ xưởng cắt lệch, gáy sai bề dày.
  assertEquals(sheetSize(parsePrintPayload(payload())), { w: 203, h: 206, spine: 6 })
  assertEquals(sheetSize(parsePrintPayload(payload({ mode: 'spreads' }))).w, 406)
  assertEquals(sheetSize(parsePrintPayload(payload({ mode: 'cover' }))).w, 412)
})
Deno.test('trang in: thiếu ảnh / sai version / mode lạ ⇒ ném rõ lý do (không vẽ bừa)', () => {
  // Bắt: bộ dựng ra PDF thiếu ảnh mà không ai biết.
  assertThrows(() => parsePrintPayload(payload({ photos: [] })), Error, 'thiếu ảnh k1')
  assertThrows(() => parsePrintPayload(payload({ mode: 'book' })), Error, 'mode')
  assertThrows(() => parsePrintPayload(payload({ layout: { ...layoutOf([]), layout_version: 2 } })), Error, 'layout_version')
  assertThrows(() => parsePrintPayload(payload({ terrain: { bbox: [1, 2], href: 'x' } })), Error, 'terrain')
})

// ---------- đường dẫn + đơn ----------
Deno.test('đường dẫn /album: danh sách, trình sửa (uuid), đơn, in', () => {
  // Bắt: /album/print mở nhầm trình sửa (kéo supabase-js vào trang in).
  assertEquals(parseAlbumPath('/album'), { kind: 'list' })
  assertEquals(parseAlbumPath('/album/3C1A7D2E-5B6F-4A8E-9C0D-1E2F3A4B5C6D/'), { kind: 'editor', recordingId: '3c1a7d2e-5b6f-4a8e-9c0d-1e2f3a4b5c6d' })
  assertEquals(parseAlbumPath('/album/order/3c1a7d2e-5b6f-4a8e-9c0d-1e2f3a4b5c6d').kind, 'order')
  assertEquals(parseAlbumPath('/album/print').kind, 'print')
  assertEquals(parseAlbumPath('/album/xyz').kind, 'not_found')
})
Deno.test('đơn: trạng thái hiển thị + lỗi máy chủ thành câu ngắn', () => {
  // Bắt: đơn hết hạn hiện "Đã huỷ"; lỗi bad_album:lowres:<key> rơi về câu chung.
  assertEquals(phaseOf({ status: 'awaiting_payment', claimed_paid_at: 'x', cancel_reason: null }), 'checking')
  assertEquals(phaseOf({ status: 'cancelled', claimed_paid_at: null, cancel_reason: 'expired' }), 'expired')
  assertEquals(errorCode('bad_album:lowres:s_ab12cd'), 'bad_album:lowres:s_ab12cd')
  assertEquals(orderErrorText('bad_album:lowres:s_ab12cd'), 'Có ảnh nhỏ chưa xác nhận')
  for (const c of ['bad_album:min_photos', 'draft_conflict', 'too_many_pending', 'x']) assert(orderErrorText(c).split(' ').length <= 7)
})

// ---------- bảng hình học của chế độ thử = nguồn ----------
const SOURCE = new URL('../../../supabase/album/layouts/v1.json', import.meta.url)
const hasSource = await Deno.stat(SOURCE).then(() => true, () => false)
Deno.test({ name: 'bản chép layout-v1.mock.json = supabase/album/layouts/v1.json', ignore: !hasSource, fn: async () => {
  // Bắt: chế độ thử vẽ theo hình học cũ sau khi nguồn đổi (repo landing_web tách riêng thì bỏ qua).
  assertEquals(JSON.parse(await Deno.readTextFile(SOURCE)), BODY)
} })

Deno.test('làm tươi nền: lấy số liệu engine, GIỮ trang đôi + chú thích + "Vẫn dùng" + chữ bìa người dùng', () => {
  // Bắt: mở lại nháp ở máy khác, autolayout force:false về sau và đè mất việc người dùng vừa làm.
  const meta = (caption: string, ack: boolean) => ({ time: '08:06', day: '04.12', km: 1, frac: 0.1, elev: 1100, lat: 22.5, lon: 103.6, caption, lowres_ack: ack })
  const mine = setCoverLine(BODY, layoutOf([{ id: 'u', pages: ['grid4', 'grid4'], frames: [{ slot: 'L.a', photo: 's_a' }] }]), 'title', 'TÊN CỦA TÔI')
  mine.photos = { s_a: meta('của tôi', true) }
  const server = layoutOf([{ id: 'srv', pages: ['map', 'index'] }])
  server.stats = { ...server.stats, distance_km: '13,0' }
  server.cover.auto = { title: 'KY QUAN SAN (MỚI)', line2: 'x', line3: 'y' }
  server.photos = { s_a: { ...meta('', false), elev: 1200 }, s_new: meta('', false) }
  const m = mergeComputed(mine, server)
  assertEquals(m.spreads, mine.spreads)
  assertEquals(m.cover.title, 'TÊN CỦA TÔI')
  assertEquals(m.cover.auto.title, 'KY QUAN SAN (MỚI)')
  assertEquals(m.stats.distance_km, '13,0')
  assertEquals([m.photos.s_a.caption, m.photos.s_a.lowres_ack, m.photos.s_a.elev], ['của tôi', true, 1200])
  assert('s_new' in m.photos)
})
