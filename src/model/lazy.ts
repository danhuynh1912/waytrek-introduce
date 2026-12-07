import { lazy } from 'react'

/** Điểm vào /M/<mã>, tải lười — trang chủ không kéo trang mô hình theo. */
export const ModelPageLazy = lazy(() => import('./ModelPage'))
