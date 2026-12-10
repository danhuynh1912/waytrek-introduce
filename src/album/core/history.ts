// Hoàn tác / làm lại trong bộ nhớ (spec/73 §5.2: ≤ 50 bước, mỗi thao tác một bước).

export interface History<T> {
  past: T[]
  present: T
  future: T[]
}

export const HISTORY_LIMIT = 50

export const historyOf = <T>(present: T): History<T> => ({ past: [], present, future: [] })

export function push<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h
  const past = [...h.past, h.present]
  return { past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past, present: next, future: [] }
}

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
}

/** Thay bản hiện tại mà KHÔNG thêm bước (vd bản máy chủ trả sau khi lưu). */
export const replacePresent = <T>(h: History<T>, present: T): History<T> => ({ ...h, present })
