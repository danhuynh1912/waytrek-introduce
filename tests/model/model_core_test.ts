import { assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  isModelPath,
  modelArPage,
  modelCodeFromPath,
  modelSchemeLink,
  packageFile,
  parseModelInfo,
  startDateVn,
  summarizePackage,
} from '../../src/model/core.ts'

const BUILDER_SAMPLE = '../way_trek/test/fixtures/model_package_builder_v1.json'

Deno.test('mã từ /M/<MÃ>: QR viết hoa, gõ tay chữ thường; KHÔNG đổi chữ dễ nhầm', () => {
  // Bắt: QR trên đế (HTTPS://WAYTREK.SITE/M/…) không mở được trang; hoặc web tự đổi
  // O→0 rồi mở một mã máy chủ không có.
  assertEquals(modelCodeFromPath('/M/7K3QX9TM'), '7K3QX9TM')
  assertEquals(modelCodeFromPath('/m/7k3qx9tm/'), '7K3QX9TM')
  assertEquals(modelCodeFromPath('/M/7K3QX9T'), null)
  assertEquals(modelCodeFromPath('/M/7K3QX9TO'), null)
  assertEquals(modelCodeFromPath('/M/7K3QX9TM/x'), null)
  assertEquals(isModelPath('/M/abc'), true)
  assertEquals(isModelPath('/map'), false)
  assertEquals(isModelPath('/J/TCN0509'), false)
})

Deno.test('link mở app: đoạn đầu chữ thường (Dart hạ chữ thường host)', () => {
  assertEquals(modelSchemeLink('7K3QX9TM'), 'waytrek://model/7K3QX9TM')
  assertEquals(modelArPage('7K3QX9TM'), '/ar/model.html?code=7K3QX9TM')
})

Deno.test('hợp đồng model-package: chỉ ready mới có gói; lớp cá nhân có thì đọc', () => {
  // Bắt: trang coi "revoked" là lỗi mạng, hoặc ready thiếu gói mà vẫn dựng trang rỗng.
  assertEquals(parseModelInfo({ code: 'X', status: 'revoked' }, 200), { status: 'revoked' })
  assertEquals(parseModelInfo({ code: 'X', status: 'not_found' }, 404), { status: 'not_found' })
  assertThrows(() => parseModelInfo({ status: 'ready' }, 200))
  const ready = parseModelInfo(
    {
      status: 'ready',
      package_url: 'https://h/storage/v1/object/public/model-packages/7K3QX9TM/v1/',
      printed_name: 'Danh',
      photos: [{ id: 'a', lat: 21.5, lng: 104.3, captured_at: null, thumb: 't', medium: 'm' }, { id: 'b' }],
    },
    200,
  )
  assertEquals(ready.status, 'ready')
  if (ready.status === 'ready') {
    assertEquals(ready.printedName, 'Danh')
    assertEquals(ready.startAt, null)
    assertEquals(ready.photos.length, 1)
    assertEquals(packageFile(ready.packageUrl, 'model.json'), 'https://h/storage/v1/object/public/model-packages/7K3QX9TM/v1/model.json')
  }
  assertEquals(packageFile('https://h/p/v1', 'strip.png'), 'https://h/p/v1/strip.png')
})

// Gói mẫu nằm ở repo WayTrek (thư mục cha) — checkout riêng landing_web thì bỏ qua ca này.
const SAMPLE_URL = new URL(BUILDER_SAMPLE, new URL('../../', import.meta.url))
const hasSample = (() => {
  try {
    return Deno.statSync(SAMPLE_URL).isFile
  } catch {
    return false
  }
})()

Deno.test({ name: 'đọc được ĐÚNG gói do bộ dựng xuất', ignore: !hasSample }, async () => {
  // Bắt: bộ dựng đổi tên trường mà trang web vẫn đọc tên cũ (hiện trang trống).
  const pkg = JSON.parse(await Deno.readTextFile(SAMPLE_URL))
  const s = summarizePackage(pkg)
  assertEquals(s.trail, 'Núi Thử')
  assertEquals(s.peakM, 2800)
  assertEquals(s.distanceKm, 6.2)
  assertEquals(s.gainText, '1.250 m')
  assertEquals(s.pois.map((p) => p.name), ['Lán'])
  assertThrows(() => summarizePackage({ ...pkg, version: 2 }))
})

Deno.test('ngày bắt đầu theo giờ Việt Nam', () => {
  assertEquals(startDateVn('2026-09-04T18:30:00Z'), '5/9/2026')
  assertEquals(startDateVn(null), null)
  assertEquals(startDateVn('rác'), null)
})
