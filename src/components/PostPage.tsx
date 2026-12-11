import { useEffect, useState } from 'react'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/shared/config'
import { PLAY_URL, STORE_URL } from '@/shared/links'
import { distance, meters } from '@/shared/format'
import { detectPlatform } from '@/shared/platform'
import { durationText, extraPostView, postAndroidIntent, postSchemeLink, routeSegments, type ExtraPostRow, type ExtraPostView } from '@/lib/post'

// Trang /p/<id> — link chia sẻ một bài viết (WayTrek spec/37 §6). Hiện khi link
// KHÔNG mở thẳng được app (chưa cài, hoặc trình duyệt trong Messenger / Zalo /
// Instagram chặn Universal Link). Chỉ đọc bài CÔNG KHAI (get_trek_feed với khoá
// anon). Ảnh bài là ảnh riêng tư, người chưa đăng nhập không ký được — trang hiện
// đường đi + số đo, ảnh xem trong app.

type Post = {
  id: string
  author_name: string | null
  author_avatar_url: string | null
  trail_name: string | null
  caption: string | null
  visibility: string
  started_at: string | null
  distance_m: number | null
  elevation_gain_m: number | null
  max_elevation_m: number | null
  true_moving_seconds: number | null
  moving_seconds: number | null
  preview_geojson: unknown
  react_count: number | null
  comment_count: number | null
}

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; post: Post }
  | { kind: 'extra'; post: ExtraPostView }
  | { kind: 'gone' }
  | { kind: 'error' }

const rpcHeaders = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  'Content-Profile': 'waytrek',
  'Content-Type': 'application/json',
}

/** spec/76: bài status / bài đơn vị không nằm trong get_trek_feed — hỏi hàm của hai loại mới. */
async function fetchExtraPost(id: string, signal: AbortSignal): Promise<ExtraPostView | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_feed_extra_posts`, {
    method: 'POST',
    signal,
    headers: rpcHeaders,
    body: JSON.stringify({ p_post_id: id, p_limit: 1 }),
  })
  // Máy chủ chưa có hàm (migration chưa áp) ⇒ coi như không có bài, không báo lỗi giả.
  if (res.status === 404) {
    console.warn('WayTrek /p: chưa có get_feed_extra_posts')
    return null
  }
  if (!res.ok) throw new Error(`get_feed_extra_posts ${res.status}`)
  const rows = (await res.json()) as ExtraPostRow[]
  return extraPostView(rows.find((r) => r.id === id), SUPABASE_URL)
}

async function fetchPost(id: string, signal: AbortSignal): Promise<Post | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_trek_feed`, {
    method: 'POST',
    signal,
    headers: rpcHeaders,
    body: JSON.stringify({ p_post_id: id, p_limit: 1 }),
  })
  if (!res.ok) throw new Error(`get_trek_feed ${res.status}`)
  const rows = (await res.json()) as Post[]
  const p = rows.find((r) => r.id === id)
  return p && p.visibility === 'public' ? p : null
}

const W = 340
const H = 220

export function PostPage({ id }: { id: string | null }) {
  const platform = detectPlatform(navigator.userAgent)
  const [state, setState] = useState<State>(id ? { kind: 'loading' } : { kind: 'gone' })

  useEffect(() => {
    document.title = 'Bài viết trên WayTrek'
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.appendChild(robots)
    if (!id) return () => robots.remove()
    // Android: thử mở app ngay; không có app thì intent tự sang CH Play.
    if (platform === 'android') window.location.href = postAndroidIntent(id)
    const ctl = new AbortController()
    const timer = window.setTimeout(() => ctl.abort(), 15000)
    fetchPost(id, ctl.signal)
      .then(async (p) => {
        if (p) {
          setState({ kind: 'ok', post: p })
          if (p.trail_name) document.title = `${p.trail_name} · WayTrek`
          return
        }
        const x = await fetchExtraPost(id, ctl.signal)
        setState(x ? { kind: 'extra', post: x } : { kind: 'gone' })
        if (x) document.title = `${x.name} · WayTrek`
      })
      .catch((e) => {
        console.error('WayTrek /p: không tải được bài', e)
        setState({ kind: 'error' })
      })
      .finally(() => window.clearTimeout(timer))
    return () => {
      ctl.abort()
      window.clearTimeout(timer)
      robots.remove()
    }
  }, [id, platform])

  const open = id ? (platform === 'android' ? postAndroidIntent(id) : postSchemeLink(id)) : null
  const actions = (
    <div className="join-actions">
      {open && platform !== 'other' && (
        <a className="join-primary" href={open} data-tip="Đã cài app thì mở thẳng bài này">Mở trong WayTrek</a>
      )}
      {platform !== 'android' && (
        <a className={platform === 'other' ? 'join-primary' : 'join-secondary'} href={STORE_URL} data-tip="Tải WayTrek cho iPhone">
          {platform === 'ios' ? 'Tải WayTrek' : 'App Store'}
        </a>
      )}
      {platform !== 'ios' && (
        <a className="join-secondary" href={PLAY_URL} data-tip="Tải WayTrek cho điện thoại Android">
          {platform === 'android' ? 'Tải WayTrek' : 'CH Play'}
        </a>
      )}
    </div>
  )

  if (state.kind === 'loading') {
    return (
      <main className="join post">
        <div className="post-card" aria-busy="true">
          <span className="post-skel post-skel-line" />
          <span className="post-skel post-skel-map" />
          <span className="post-skel post-skel-line short" />
        </div>
      </main>
    )
  }

  if (state.kind === 'extra') return <ExtraPostCard post={state.post} actions={actions} />

  if (state.kind !== 'ok') {
    return (
      <main className="join post">
        <p className="join-lead">
          {!id ? 'Link bài viết không đúng.' : state.kind === 'gone' ? 'Bài này không còn công khai.' : 'Chưa tải được bài. Thử lại sau.'}
        </p>
        {actions}
        <a className="post-home" href="/">Về waytrek.site</a>
      </main>
    )
  }

  const p = state.post
  const segs = routeSegments(p.preview_geojson, W, H)
  const time = durationText(p.true_moving_seconds ?? p.moving_seconds)
  const stats: [string, string][] = []
  if (p.distance_m) stats.push(['Quãng đường', distance(p.distance_m)])
  if (p.elevation_gain_m) stats.push(['Độ leo', `+${meters(p.elevation_gain_m)}`])
  if (p.max_elevation_m) stats.push(['Điểm cao nhất', meters(p.max_elevation_m)])
  if (time) stats.push(['Di chuyển', time])
  const date = p.started_at ? new Date(p.started_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : null

  return (
    <main className="join post">
      <article className="post-card">
        <header className="post-author">
          {p.author_avatar_url
            ? <img className="post-avatar" src={p.author_avatar_url} alt="" width={40} height={40} referrerPolicy="no-referrer" />
            : <span className="post-avatar" aria-hidden="true" />}
          <span className="post-author-text">
            <span className="post-author-name">{p.author_name ?? 'Người leo WayTrek'}</span>
            {date && <span className="post-date">{date}</span>}
          </span>
        </header>
        {p.trail_name && <h1 className="post-title">{p.trail_name}</h1>}
        {p.caption && <p className="post-caption">{p.caption}</p>}
        {segs.length > 0 && (
          <svg className="post-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Đường đi của chuyến">
            {segs.map((s, i) => (
              <polyline key={i} points={s.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ')} />
            ))}
          </svg>
        )}
        {stats.length > 0 && (
          <dl className="post-stats">
            {stats.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        )}
        <p className="post-more">Xem ảnh và bình luận trong app.</p>
      </article>
      {actions}
    </main>
  )
}

/** Thẻ web của bài status / bài đơn vị (spec/76 T20). Video, bình luận, tour: xem trong app. */
function ExtraPostCard({ post: x, actions }: { post: ExtraPostView; actions: React.ReactNode }) {
  const segs = routeSegments(x.geojson, W, H)
  const date = new Date(x.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  return (
    <main className="join post">
      <article className="post-card">
        <header className="post-author">
          {x.avatar
            ? <img className={x.kind === 'provider' ? 'post-avatar square' : 'post-avatar'} src={x.avatar} alt="" width={40} height={40} referrerPolicy="no-referrer" />
            : <span className="post-avatar" aria-hidden="true" />}
          <span className="post-author-text">
            <span className="post-author-name">{x.name}</span>
            <span className="post-date">{date}</span>
          </span>
        </header>
        {x.caption && <p className={x.kind === 'status' ? 'post-caption post-status' : 'post-caption'}>{x.caption}</p>}
        {x.photos.length > 0 && (
          <div className={`post-photos n${x.photos.length}`}>
            {x.photos.map((ph, i) => (
              <span key={ph.url} className="post-photo">
                <img src={ph.url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                {ph.video && <span className="post-photo-badge">Video</span>}
                {i === x.photos.length - 1 && x.morePhotos > 0 && <span className="post-photo-more">+{x.morePhotos}</span>}
              </span>
            ))}
          </div>
        )}
        {segs.length > 0 && (
          <svg className="post-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={x.trailName ? `Track ${x.trailName}` : 'Track'}>
            {segs.map((s, i) => (
              <polyline key={i} points={s.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ')} />
            ))}
          </svg>
        )}
        {x.programTitle && <p className="post-program">Tour: {x.programTitle}</p>}
        <p className="post-more">{x.kind === 'provider' ? 'Xem đầy đủ và bình luận trong app.' : 'Xem bình luận trong app.'}</p>
      </article>
      {actions}
    </main>
  )
}
