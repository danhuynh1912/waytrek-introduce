import { lazy } from 'react'

/** Điểm vào /album, tải lười — trang chủ không kéo trình sửa album / supabase-js theo. */
export const AlbumAppLazy = lazy(() => import('./ui/AlbumApp.tsx'))

/** Trang in cho bộ dựng PDF — tách riêng để không tải trình sửa / supabase-js. */
export const AlbumPrintLazy = lazy(() => import('./ui/PrintPage.tsx'))
