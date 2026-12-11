import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { JoinPage } from './components/JoinPage'
import { PostPage } from './components/PostPage'
import { isPostPath, postIdFromPath } from './lib/post'
import { inviteCodeFromPath, isInvitePath } from './lib/invite'
import { PlannerAppLazy } from './plan/lazy'
import { isModelPath, modelCodeFromPath } from './model/core'
import { isAlbumPath, parseAlbumPath } from './album/core/route'
import { AlbumAppLazy, AlbumPrintLazy } from './album/lazy'
import { ModelPageLazy } from './model/lazy'
import { isPlanPath } from './plan/ui/route'
import { I18nProvider } from './i18n/provider'
import { applyDocumentLocale } from './i18n/document'
import { splitLocale } from './i18n/locales'
import { loadMessages } from './i18n/load'
import { installTooltips } from './shared/tooltip'
import SiteApp from './site/SiteApp'
import './styles.css'

// /plan…: ứng dụng lên kế hoạch (WayTrek spec/43) — chunk tải lười, kéo theo bản
// đồ và Supabase; hai trang dưới không phải tải chúng.
// /j/<mã>: trang lời mời vào đoàn (WayTrek spec/32) — không dựng trang chủ
// nặng ảnh. Mọi đường dẫn còn lại là waytrek.site (src/site/).
const path = window.location.pathname
const isPlan = isPlanPath(path)
// Tooltip khi rê chuột lên nút / điểm bản đồ — một lần cho mọi trang.
installTooltips()

const root = createRoot(document.getElementById('root')!)

async function start(): Promise<void> {
  if (isPlan) {
    root.render(
      <StrictMode>
        <Suspense fallback={null}>
          <PlannerAppLazy />
        </Suspense>
      </StrictMode>,
    )
    return
  }
  // /album…: album ảnh chuyến đi (WayTrek spec/73) — chunk tải lười. /album/print là
  // trang in của bộ dựng PDF: chunk riêng, không kéo supabase-js.
  if (isAlbumPath(path)) {
    const Page = parseAlbumPath(path).kind === 'print' ? AlbumPrintLazy : AlbumAppLazy
    root.render(
      <StrictMode>
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      </StrictMode>,
    )
    return
  }
  // /M/<mã>: mô hình núi in 3D (WayTrek spec/70 §11) — QR in trên đế. Chunk tải lười.
  if (isModelPath(path)) {
    root.render(
      <StrictMode>
        <Suspense fallback={null}>
          <ModelPageLazy code={modelCodeFromPath(path)} />
        </Suspense>
      </StrictMode>,
    )
    return
  }
  // /p/<id>: link chia sẻ bài viết (WayTrek spec/37 §6) — trang nhẹ như lời mời.
  if (isPostPath(path)) {
    root.render(
      <StrictMode>
        <PostPage id={postIdFromPath(path)} />
      </StrictMode>,
    )
    return
  }
  if (isInvitePath(path)) {
    root.render(
      <StrictMode>
        <JoinPage code={inviteCodeFromPath(path)} />
      </StrictMode>,
    )
    return
  }
  // waytrek.site: ngôn ngữ do tiền tố đường dẫn quyết (`/ja/map`); câu chữ nạp
  // TRƯỚC khi dựng để người dùng không thấy tiếng Việt nháy lên rồi mới đổi.
  const { locale } = splitLocale(path)
  const messages = await loadMessages(locale)
  applyDocumentLocale(locale)
  root.render(
    <StrictMode>
      <I18nProvider locale={locale} messages={messages}>
        <SiteApp />
      </I18nProvider>
    </StrictMode>,
  )
}

void start()
