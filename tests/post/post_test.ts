// Trang /p/<id> (WayTrek spec/37 §6): đọc id từ link app tạo, nút mở app, vẽ tuyến.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { postAndroidIntent, postIdFromPath, postSchemeLink, routeSegments } from '../../src/lib/post.ts'

const ID = 'c45c4b09-85fb-4f5f-9b66-0ad67bc5b438'

Deno.test('id từ đúng link app tạo (PostLink.build), chữ hoa và / cuối vẫn nhận', () => {
  // Bắt: link app chia sẻ ra rơi vào trang 404 (lỗi 10/12).
  assertEquals(postIdFromPath(`/p/${ID}`), ID)
  assertEquals(postIdFromPath(`/p/${ID.toUpperCase()}/`), ID)
})

Deno.test('path không phải uuid ⇒ null, không ném', () => {
  assertEquals(postIdFromPath('/p/abc'), null)
  assertEquals(postIdFromPath('/p/%E0%A4%A'), null)
  assertEquals(postIdFromPath(`/p/${ID}/x`), null)
})

Deno.test('nút mở app trỏ đúng route app nghe (waytrek://p/<id>)', () => {
  assertEquals(postSchemeLink(ID), `waytrek://p/${ID}`)
  assertEquals(postAndroidIntent(ID).startsWith(`intent://p/${ID}#Intent;scheme=waytrek;package=com.trek.way_trek;`), true)
})

Deno.test('MultiLineString giữ ranh giới đoạn (không nối hai đoạn rời)', () => {
  // Bắt: chỉ đọc LineString ⇒ chuyến có tạm dừng không có tuyến; hoặc gộp phẳng ⇒ bịa lối đi.
  const g = { type: 'MultiLineString', coordinates: [[[103.9, 22.1], [103.91, 22.11]], [[103.92, 22.12], [103.93, 22.13]]] }
  const segs = routeSegments(g, 340, 220)
  assertEquals(segs.length, 2)
  assertEquals(segs.every((s) => s.length === 2), true)
  for (const [x, y] of segs.flat()) {
    assertEquals(x >= 0 && x <= 340 && y >= 0 && y <= 220, true)
  }
})

Deno.test('hình học lạ ⇒ [] (không vẽ), không ném', () => {
  assertEquals(routeSegments(null, 340, 220), [])
  assertEquals(routeSegments({ type: 'Point', coordinates: [1, 2] }, 340, 220), [])
})

// ── spec/76 T20: bài status / bài đơn vị trên /p/ ──
import { extraPostView, publicObjectUrl } from '../../src/lib/post.ts'

const BASE = 'https://x.supabase.co'
const row = (o: Record<string, unknown>) => ({
  id: ID, kind: 'status', author_name: 'Pal', author_avatar_url: null, caption: 'Mai lên Tà Xùa', visibility: 'public',
  created_at: '2026-12-10T03:00:00Z', react_count: 0, comment_count: 0, provider: null, media: [], track: null, program: null, ...o,
} as Parameters<typeof extraPostView>[0])

Deno.test('status công khai hiện chữ + tác giả; status chỉ bạn bè thì KHÔNG hiện', () => {
  // Bắt: trang công khai lộ status "bạn bè" cho người lạ cầm link (máy chủ trả bài cho chính người xem đã đăng nhập).
  assertEquals(extraPostView(row({}), BASE)?.caption, 'Mai lên Tà Xùa')
  assertEquals(extraPostView(row({ visibility: 'friends' }), BASE), null)
  assertEquals(extraPostView(row({ kind: 'trip' }), BASE), null)
})

Deno.test('bài đơn vị đứng TÊN đơn vị, ảnh là bản thu nhỏ công khai, tối đa 4 ô', () => {
  // Bắt: hiện tên người đăng thay cho đơn vị (C4); dùng `path` gốc (video 50 MB tải về trình duyệt);
  // lưới 10 ảnh tràn thẻ.
  const media = Array.from({ length: 6 }, (_, i) => ({ kind: i === 0 ? 'video' : 'photo', path: `p/${i}.mp4`, thumb_path: `pv/${ID}/${i}_t.jpg` }))
  const v = extraPostView(row({ kind: 'provider', visibility: 'public', provider: { id: 'pv', name: 'Leo Núi Việt', logo_path: 'pv/logo.jpg' }, media }), BASE)!
  assertEquals(v.name, 'Leo Núi Việt')
  assertEquals(v.photos.length, 4)
  assertEquals(v.morePhotos, 2)
  assertEquals(v.photos[0].video, true)
  assertEquals(v.photos.every((p) => p.url.includes('/object/public/provider-post-media/') && p.url.endsWith('_t.jpg')), true)
  assertEquals(v.avatar, `${BASE}/storage/v1/object/public/findtrek-media/pv/logo.jpg`)
})

Deno.test('đường dẫn ảnh lạ (URL ngoài, ..) bị bỏ, không thành <img src>', () => {
  // Bắt: máy chủ / dữ liệu hỏng nhét URL bên thứ ba vào thẻ ⇒ trang tải ảnh từ host lạ.
  assertEquals(publicObjectUrl(BASE, 'b', 'https://evil.example/x.jpg'), null)
  assertEquals(publicObjectUrl(BASE, 'b', 'a/../../x.jpg'), null)
  assertEquals(extraPostView(row({ kind: 'provider', provider: { name: 'A' }, media: [{ kind: 'photo', thumb_path: '//evil/x' }] }), BASE)?.photos.length, 0)
})
