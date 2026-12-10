// Mã QR vẽ bằng SVG (thư viện `qrcode-generator`, chỉ dùng để tính ô — không innerHTML).

import qrcode from 'qrcode-generator'
import { useMemo } from 'react'

export function QrCode({ text, label, size = 240 }: { text: string; label: string; size?: number }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text, 'Byte')
    q.make()
    const count = q.getModuleCount()
    let path = ''
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (q.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`
    return { n: count + 8, d: path }
  }, [text])
  return (
    <svg className="al-qr" viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}
