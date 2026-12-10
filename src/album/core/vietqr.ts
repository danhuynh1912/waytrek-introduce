// Chuỗi mã VietQR (chuẩn Napas, cấu trúc EMVCo) cho MỘT đơn — bản TypeScript của
// `way_trek/lib/features/shop/domain/viet_qr_payload.dart` (spec/70 §7.2). App là chủ:
// sửa ở đó trước rồi chép. Dữ liệu chỉ đến từ đơn (BIN + số tài khoản chụp lúc đặt,
// số tiền = `total`, nội dung = `payment_ref`) — web chỉ định dạng, không tính gì.
//
// | 00 `01` | 01 `12` (mã động) | 38 Napas: 00 GUID · 01 (00 BIN · 01 tài khoản) · 02 QRIBFTTA |
// | 53 `704` | 54 số tiền | 58 `VN` | 62 → 08 nội dung | 63 CRC16-CCITT-FALSE kể cả `6304` |

/** Mã chuyển khoản `WT` + 6 ký tự Crockford + 1 ký tự kiểm (`waytrek._shop_ref_check`). */
export const PAYMENT_REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function paymentRefCheckChar(body: string): string | null {
  if (body.length !== 6) return null
  let sum = 0
  for (let i = 0; i < 6; i++) {
    const v = PAYMENT_REF_ALPHABET.indexOf(body[i])
    if (v < 0) return null
    sum += v * (2 * (i + 1) - 1)
  }
  return PAYMENT_REF_ALPHABET[sum % 32]
}

/** Sai dạng ⇒ KHÔNG dựng QR (đơn hỏng phải nói ra, không cho chuyển vào nội dung máy chủ không ghép được). */
export const isValidPaymentRef = (ref: string): boolean =>
  ref.length === 9 && ref.startsWith('WT') && paymentRefCheckChar(ref.substring(2, 8)) === ref[8]

/** CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF): `crc16Ccitt('123456789') === 0x29B1`. */
export function crc16Ccitt(data: string): number {
  let crc = 0xffff
  for (let k = 0; k < data.length; k++) {
    crc ^= (data.charCodeAt(k) & 0xff) << 8
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
      crc &= 0xffff
    }
  }
  return crc
}

export interface VietQrInput {
  bankBin: string
  accountNo: string
  amount: number
  reference: string
}

const NAPAS_GUID = 'A000000727'
const SERVICE_TO_ACCOUNT = 'QRIBFTTA'

function tlv(id: string, value: string): string {
  if (value.length > 99) throw new RangeError(`VietQR ${id}: dài quá 99 ký tự`)
  return `${id}${String(value.length).padStart(2, '0')}${value}`
}

/** Ném khi dữ liệu đơn không dựng được một mã hợp lệ — thà không có mã còn hơn mã sai. */
export function encodeVietQr({ bankBin, accountNo, amount, reference }: VietQrInput): string {
  if (!/^\d{6}$/.test(bankBin)) throw new RangeError('VietQR: BIN phải 6 chữ số')
  if (!/^[0-9A-Za-z]{1,19}$/.test(accountNo)) throw new RangeError('VietQR: số tài khoản sai')
  if (!Number.isInteger(amount) || amount <= 0) throw new RangeError('VietQR: số tiền sai')
  if (!/^[\x20-\x7E]+$/.test(reference)) throw new RangeError('VietQR: nội dung sai')
  const beneficiary = tlv('00', bankBin) + tlv('01', accountNo)
  const merchant = tlv('00', NAPAS_GUID) + tlv('01', beneficiary) + tlv('02', SERVICE_TO_ACCOUNT)
  const body = [tlv('00', '01'), tlv('01', '12'), tlv('38', merchant), tlv('53', '704'), tlv('54', String(amount)), tlv('58', 'VN'), tlv('62', tlv('08', reference)), '6304'].join('')
  return body + crc16Ccitt(body).toString(16).toUpperCase().padStart(4, '0')
}
