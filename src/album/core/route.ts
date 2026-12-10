// Đường dẫn /album (spec/73 §6). Không thư viện định tuyến: năm dạng.

export type AlbumRoute =
  | { kind: 'list' }
  | { kind: 'editor'; recordingId: string }
  | { kind: 'order'; orderId: string }
  | { kind: 'print' }
  | { kind: 'demo' }
  | { kind: 'not_found' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isAlbumPath = (path: string): boolean => path === '/album' || path.startsWith('/album/')

export function parseAlbumPath(path: string): AlbumRoute {
  const rest = path.replace(/^\/album\/?/, '').replace(/\/+$/, '')
  if (rest === '') return { kind: 'list' }
  if (rest === 'print' || rest.startsWith('print/')) return { kind: 'print' }
  if (rest === 'demo') return { kind: 'demo' }
  const order = /^order\/([^/]+)$/.exec(rest)
  if (order) return UUID.test(order[1]) ? { kind: 'order', orderId: order[1].toLowerCase() } : { kind: 'not_found' }
  if (UUID.test(rest)) return { kind: 'editor', recordingId: rest.toLowerCase() }
  return { kind: 'not_found' }
}
