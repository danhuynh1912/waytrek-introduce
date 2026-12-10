// Trạng thái màn sửa album: nháp (bố cục + rev + kho ảnh), hoàn tác, lưu có kiểm rev,
// thao tác máy chủ, thêm ảnh thư viện. Chủ ghi DUY NHẤT của bố cục đang sửa.
//
// Luồng lưu (spec/73 §6): thao tác máy móc làm tại chỗ ⇒ sau 0,8 s gọi
// `album_draft_save(base_rev)`; lệch rev ⇒ hỏi "Đã sửa ở máy khác" (không chọn hộ);
// mất mạng ⇒ giữ trong bộ nhớ + localStorage (bản nháp nhỏ) và thử lại.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { historyOf, push, redo as redoH, replacePresent, undo as undoH } from '../core/history.ts'
import type { History } from '../core/history.ts'
import { segmentsOf } from '../core/mapping.ts'
import { mergeComputed } from '../core/ops.ts'
import type { AlbumDraft, AlbumLayout, LayoutBody, PoolPhoto, ShopProduct } from '../core/types.ts'
import { AlbumError } from '../data/api.ts'
import type { AlbumApi, FnAction } from '../data/api.ts'
import { isImageFile, preparePhoto } from '../data/prepare.ts'

export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict'

export interface UploadItem {
  key: string | null
  name: string
  status: 'preparing' | 'uploading' | 'failed'
  previewUrl: string | null
  error?: string
}

const TZ = 'Asia/Ho_Chi_Minh'
const backupKey = (draftId: string) => `wt-album-backup:${draftId}`
const hintKey = 'wt-album-drafts'

/** Gợi ý cho danh sách /album: chuyến nào đã có nháp (máy chủ chưa có RPC liệt kê nháp). */
export function readDraftHints(): Record<string, { pages: number; photos: number; at: string }> {
  try {
    return JSON.parse(localStorage.getItem(hintKey) ?? '{}') as Record<string, { pages: number; photos: number; at: string }>
  } catch {
    return {}
  }
}

function writeDraftHint(recordingId: string, layout: AlbumLayout) {
  try {
    const all = readDraftHints()
    const photos = new Set(layout.spreads.flatMap((s) => (s.frames ?? []).map((f) => f.photo))).size
    all[recordingId] = { pages: 2 * layout.spreads.length, photos, at: new Date().toISOString() }
    localStorage.setItem(hintKey, JSON.stringify(all))
  } catch {
    /* chỉ là gợi ý */
  }
}

/** Cảnh báo của engine → một câu ngắn (≤ 7 chữ); chi tiết ra console. */
function fnNotice(unplaced: string[], warnings: string[]): string | null {
  if (warnings.length) console.info('album: cảnh báo engine —', warnings)
  const over = warnings.find((w) => w.startsWith('over_max_pages'))
  if (over) return `Đã đủ trang tối đa`
  if (unplaced.length) return `${unplaced.length} ảnh ở lại kho`
  const base = warnings.find((w) => w.startsWith('over_base_pages:'))
  if (base) return `Vượt ${base.split(':')[1]} trang so với gốc`
  return null
}

export function useAlbumEditor(api: AlbumApi, recordingId: string, product: ShopProduct) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [body, setBody] = useState<LayoutBody | null>(null)
  const [hist, setHist] = useState<History<AlbumLayout> | null>(null)
  const [pool, setPool] = useState<PoolPhoto[]>([])
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map())
  const [views, setViews] = useState<Map<string, string>>(new Map())
  const [track, setTrack] = useState<number[][][]>([])
  const [save, setSave] = useState<SaveState>('saved')
  const [conflict, setConflict] = useState<AlbumDraft | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [uploads, setUploads] = useState<UploadItem[]>([])

  const draftId = useRef<string>('')
  const rev = useRef(0)
  const lastSaved = useRef<AlbumLayout | null>(null)
  const present = useRef<AlbumLayout | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  const retryTimer = useRef<number | null>(null)
  const retries = useRef(0)
  const conflictRef = useRef<AlbumDraft | null>(null)
  useLayoutEffect(() => {
    present.current = hist?.present ?? null
    conflictRef.current = conflict
  })

  const say = useCallback((msg: string) => {
    setNotice(msg)
    window.setTimeout(() => setNotice((m) => (m === msg ? null : m)), 4000)
  }, [])

  const loadUrls = useCallback(
    async (photos: PoolPhoto[]) => {
      try {
        const [t, v] = await Promise.all([api.photoUrls(photos, 'thumb'), api.photoUrls(photos, 'view')])
        setThumbs((old) => new Map([...old, ...t]))
        setViews((old) => new Map([...old, ...v]))
      } catch (e) {
        console.error('album: ký URL ảnh hỏng —', e)
        say('Chưa tải được ảnh, thử lại')
      }
    },
    [api, say],
  )

  const adopt = useCallback(
    (d: AlbumDraft, mode: 'reset' | 'step') => {
      draftId.current = d.id
      rev.current = d.rev
      lastSaved.current = d.layout
      setPool(d.photos)
      setHist((h) => (mode === 'reset' || !h ? historyOf(d.layout) : push(h, d.layout)))
      writeDraftHint(recordingId, d.layout)
    },
    [recordingId],
  )

  /**
   * Mở lại nháp cũ: một lượt `autolayout` force:false ở nền — engine giữ trang đôi, chỉ đồng bộ
   * snapshot / ảnh bài mới vào kho và làm tươi số liệu. Người dùng chưa sửa gì ⇒ lấy nguyên bản
   * mới; đã sửa ⇒ gộp phần engine tính vào bản đang sửa và lấy rev mới làm gốc (lần lưu sau ghi
   * đè bản refresh bằng bản đã gộp — không mất việc của ai). Hỏng thì chỉ ghi console: đây là
   * làm tươi, nháp đang mở vẫn dùng được.
   */
  const refreshInBackground = useCallback(
    async (id: string, startRev: number, alive: () => boolean) => {
      try {
        const res = await api.run({ action: 'autolayout', recording_id: recordingId, product_id: product.id, tz: TZ, draft_id: id, force: false })
        if (inFlight.current) await inFlight.current
        const nd = res.draft
        if (!alive() || nd.id !== draftId.current) return
        setPool(nd.photos)
        void loadUrls(nd.photos)
        if (nd.rev <= rev.current) return
        if (rev.current !== startRev) {
          console.warn('album: làm tươi nền về sau một lần lưu — bỏ, lần lưu kế tiếp sẽ báo nếu lệch')
          return
        }
        const untouched = present.current === lastSaved.current
        rev.current = nd.rev
        if (untouched) {
          lastSaved.current = nd.layout
          setHist((h) => (h ? replacePresent(h, nd.layout) : h))
        } else {
          lastSaved.current = nd.layout
          setHist((h) => (h ? replacePresent(h, mergeComputed(h.present, nd.layout)) : h))
        }
        writeDraftHint(recordingId, nd.layout)
      } catch (e) {
        console.warn('album: làm tươi nháp ở nền hỏng —', e instanceof AlbumError ? e.code : e)
      }
    },
    [api, recordingId, product.id, loadUrls],
  )

  // Mở màn: nháp có sẵn, hoặc tự xếp lần đầu (Edge Function `album.autolayout`).
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        let d = await api.getDraft(recordingId, product.id)
        const existed = !!d?.layout?.spreads?.length
        if (!d || !existed) {
          d = (await api.run({ action: 'autolayout', recording_id: recordingId, product_id: product.id, tz: TZ, draft_id: d?.id ?? crypto.randomUUID() })).draft
        }
        const [b, g] = await Promise.all([api.layoutBody(d.layout.layout_version), api.track(recordingId).catch((e) => {
          console.warn('album: không đọc được track, bản đồ không có đường đi —', e)
          return null
        })])
        if (!alive) return
        setBody(b)
        try {
          setTrack(segmentsOf(g))
        } catch (e) {
          console.error(e)
        }
        adopt(d, 'reset')
        // Bản chưa lưu từ lần trước (mất mạng / đóng tab) cùng rev ⇒ lấy lại, đánh dấu chưa lưu.
        try {
          const raw = localStorage.getItem(backupKey(d.id))
          if (raw) {
            const bk = JSON.parse(raw) as { rev: number; layout: AlbumLayout }
            if (bk.rev === d.rev && JSON.stringify(bk.layout) !== JSON.stringify(d.layout)) {
              setHist(historyOf(bk.layout))
              setSave('dirty')
              say('Đã lấy lại thay đổi chưa lưu')
            } else localStorage.removeItem(backupKey(d.id))
          }
        } catch {
          /* bản dự phòng hỏng: bỏ */
        }
        setPhase('ready')
        void loadUrls(d.photos)
        if (existed) void refreshInBackground(d.id, d.rev, () => alive)
      } catch (e) {
        if (!alive) return
        const err = e instanceof AlbumError ? e : new AlbumError('unknown', String(e))
        console.error('album: mở nháp hỏng —', err.code, err.message)
        setLoadError(err.code)
        setPhase('error')
      }
    })()
    return () => {
      alive = false
    }
  }, [api, recordingId, product.id, adopt, loadUrls, say, refreshInBackground])

  const doSave = useCallback(async function save(): Promise<void> {
    if (inFlight.current) {
      await inFlight.current
      if (present.current === lastSaved.current) return
    }
    const layout = present.current
    if (!layout || layout === lastSaved.current || !draftId.current || conflictRef.current) return
    const run = (async () => {
      setSave('saving')
      try {
        const res = await api.saveDraft({ id: draftId.current, recording_id: recordingId, product_id: product.id, layout, base_rev: rev.current })
        if (res.conflict) {
          setConflict(res.draft)
          setSave('conflict')
          return
        }
        rev.current = res.draft.rev
        lastSaved.current = layout
        setPool(res.draft.photos)
        retries.current = 0
        try {
          localStorage.removeItem(backupKey(draftId.current))
        } catch {
          /* */
        }
        writeDraftHint(recordingId, layout)
        setSave(present.current === layout ? 'saved' : 'dirty')
      } catch (e) {
        const err = e instanceof AlbumError ? e : new AlbumError('unknown', String(e))
        console.warn('album: lưu nháp hỏng —', err.code, err.message)
        try {
          localStorage.setItem(backupKey(draftId.current), JSON.stringify({ rev: rev.current, layout }))
        } catch {
          /* đầy: vẫn còn trong bộ nhớ */
        }
        setSave('offline')
        const wait = [5000, 15000, 30000][Math.min(2, retries.current++)]
        if (retryTimer.current) window.clearTimeout(retryTimer.current)
        retryTimer.current = window.setTimeout(() => void save(), wait)
      }
    })()
    inFlight.current = run
    try {
      await run
    } finally {
      inFlight.current = null
    }
  }, [api, recordingId, product.id])

  // Lưu sau 0,8 s kể từ thay đổi cuối.
  useEffect(() => {
    if (!hist || phase !== 'ready' || hist.present === lastSaved.current || conflictRef.current) return
    setSave((s) => (s === 'saving' ? s : 'dirty'))
    const t = window.setTimeout(() => void doSave(), 800)
    return () => window.clearTimeout(t)
  }, [hist, phase, doSave])

  useEffect(() => {
    const online = () => void doSave()
    window.addEventListener('online', online)
    const leave = (e: BeforeUnloadEvent) => {
      if (present.current !== lastSaved.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', leave)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('beforeunload', leave)
      if (retryTimer.current) window.clearTimeout(retryTimer.current)
    }
  }, [doSave])

  /** Chờ mọi thay đổi lên máy chủ (trước thao tác máy chủ / đặt in). false = chưa lên được. */
  const flush = useCallback(async (): Promise<boolean> => {
    await doSave()
    return present.current === lastSaved.current && !conflictRef.current
  }, [doSave])

  const apply = useCallback((f: (l: AlbumLayout) => AlbumLayout) => {
    setHist((h) => (h ? push(h, f(h.present)) : h))
  }, [])

  const undo = useCallback(() => setHist((h) => (h ? undoH(h) : h)), [])
  const redo = useCallback(() => setHist((h) => (h ? redoH(h) : h)), [])

  const resolveConflict = useCallback(
    (keep: boolean) => {
      const server = conflict
      if (!server) return
      conflictRef.current = null
      setConflict(null)
      if (keep) {
        // Ghi đè có chủ đích: lấy rev mới nhất của máy chủ làm gốc rồi lưu bản này.
        rev.current = server.rev
        lastSaved.current = server.layout
        setPool(server.photos)
        setSave('dirty')
        void doSave()
      } else {
        adopt(server, 'reset')
        setSave('saved')
      }
    },
    [conflict, adopt, doSave],
  )

  /** Thao tác cần máy chủ (Edge Function `album`). */
  const runServer = useCallback(
    async (label: string, req: (draftId: string) => FnAction): Promise<AlbumError | null> => {
      setBusy(label)
      try {
        if (!(await flush())) {
          say('Chưa lưu được, thử lại')
          return new AlbumError('not_saved', 'Chưa lưu được')
        }
        const res = await api.run(req(draftId.current))
        const d = res.draft
        adopt(d, 'step')
        setSave('saved')
        void loadUrls(d.photos)
        const note = fnNotice(res.unplaced ?? [], res.warnings ?? [])
        if (note) say(note)
        return null
      } catch (e) {
        const err = e instanceof AlbumError ? e : new AlbumError('unknown', String(e))
        console.error(`album.${label}:`, err.code, err.message)
        if (err.code === 'draft_conflict' && err.draft) {
          setConflict(err.draft)
          setSave('conflict')
        } else if (err.code === 'network') say('Cần mạng để làm việc này')
        else if (err.code !== 'pages_too_few') say('Chưa làm được, thử lại')
        return err
      } finally {
        setBusy(null)
      }
    },
    [api, flush, adopt, loadUrls, say],
  )

  /** Thêm ảnh từ máy tính: EXIF + thu nhỏ ⇒ `album_photo_add` ⇒ tải lên ⇒ `album_photo_uploaded` ⇒ `insert_photos`. */
  const addFiles = useCallback(
    async (files: File[]) => {
      const imgs = files.filter(isImageFile)
      if (imgs.length < files.length) say('Bỏ qua tệp không phải ảnh')
      if (!imgs.length || !draftId.current) return
      const items: UploadItem[] = imgs.map((f) => ({ key: null, name: f.name, status: 'preparing', previewUrl: null }))
      setUploads((u) => [...u, ...items])
      const update = (it: UploadItem, patch: Partial<UploadItem>) => {
        Object.assign(it, patch)
        setUploads((u) => u.slice())
      }
      const done: string[] = []
      const gps: Record<string, [number, number]> = {}
      const newViews = new Map<string, string>()
      // Hai ảnh một lúc: đủ nhanh, không làm nghẽn mạng yếu.
      let next = 0
      const worker = async () => {
        while (next < imgs.length) {
          const i = next++
          const it = items[i]
          try {
            const p = await preparePhoto(imgs[i])
            update(it, { key: p.key, previewUrl: p.previewUrl, status: 'uploading' })
            await api.addLibraryPhoto(draftId.current, p)
            done.push(p.key)
            newViews.set(p.key, p.previewUrl)
            if (p.lat != null && p.lon != null) gps[p.key] = [p.lat, p.lon]
            setUploads((u) => u.filter((x) => x !== it))
          } catch (e) {
            const err = e instanceof AlbumError ? e : new AlbumError('unknown', e instanceof Error ? e.message : String(e))
            console.error('album: thêm ảnh hỏng —', imgs[i].name, err.code, err.message)
            update(it, { status: 'failed', error: err.code === 'network' ? 'Mất mạng' : 'Chưa tải được' })
          }
        }
      }
      await Promise.all([worker(), worker()])
      if (!done.length) return
      // Ảnh vừa tải: xem bằng bản nhỏ trên máy (khỏi tải lại từ máy chủ).
      setThumbs((old) => new Map([...old, ...newViews]))
      setViews((old) => new Map([...old, ...newViews]))
      await runServer('insert_photos', (id) => ({ action: 'insert_photos', draft_id: id, keys: done, ...(Object.keys(gps).length ? { gps } : {}) }))
    },
    [api, runServer, say],
  )

  const removePoolPhoto = useCallback(
    async (key: string) => {
      try {
        await api.removePhoto(draftId.current, key)
        setPool((p) => p.filter((x) => x.key !== key))
      } catch (e) {
        console.error('album: bỏ ảnh khỏi kho hỏng —', e)
        say('Chưa bỏ được ảnh')
      }
    },
    [api, say],
  )

  const dismissUpload = useCallback((it: UploadItem) => setUploads((u) => u.filter((x) => x !== it)), [])

  const poolMap = useMemo(() => new Map(pool.map((p) => [p.key, p])), [pool])

  return {
    phase, loadError, body, layout: hist?.present ?? null, canUndo: !!hist?.past.length, canRedo: !!hist?.future.length,
    pool, poolMap, thumbs, views, track, save, conflict, busy, notice, uploads,
    draftId: () => draftId.current, rev: () => rev.current,
    apply, undo, redo, flush, resolveConflict, runServer, addFiles, removePoolPhoto, dismissUpload, say,
    /** Bố cục tạm (kéo khung cắt) — không thành bước hoàn tác cho tới khi thả tay. */
    setTransient: (l: AlbumLayout) => setHist((h) => (h ? replacePresent(h, l) : h)),
    commitFrom: (before: AlbumLayout) => setHist((h) => (h && h.present !== before ? { past: [...h.past, before].slice(-50), present: h.present, future: [] } : h)),
  }
}

export type AlbumEditorState = ReturnType<typeof useAlbumEditor>
