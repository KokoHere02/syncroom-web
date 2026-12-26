const PAGE_TRANSITION_SELECTOR = '.page-leave-active, .admin-page-leave-active'
const PAGE_TRANSITION_FALLBACK_MS = 700
const SCROLL_RESTORE_TIMEOUT_MS = 3000
const SCROLL_SAVE_DELAY_MS = 80

let resolvePendingTransition: (() => void) | undefined
let fallbackTimer: ReturnType<typeof setTimeout> | undefined
let stopPendingScrollRestore: (() => void) | undefined
let isScrollPersistenceInstalled = false

interface ScrollCoordinates {
  left: number
  top: number
}

export function settlePageTransition() {
  if (fallbackTimer !== undefined) {
    clearTimeout(fallbackTimer)
    fallbackTimer = undefined
  }
  const resolve = resolvePendingTransition
  resolvePendingTransition = undefined
  resolve?.()
}

export function waitForPageTransition(): Promise<void> {
  settlePageTransition()
  return new Promise(resolve => {
    let frame = 0
    let isSettled = false
    const finish = () => {
      if (isSettled) return
      isSettled = true
      if (frame) cancelAnimationFrame(frame)
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer)
        fallbackTimer = undefined
      }
      if (resolvePendingTransition === finish) resolvePendingTransition = undefined
      resolve()
    }
    resolvePendingTransition = finish
    fallbackTimer = setTimeout(finish, PAGE_TRANSITION_FALLBACK_MS)
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!document.querySelector(PAGE_TRANSITION_SELECTOR)) finish()
      })
    })
  })
}

export function cancelPendingScrollRestore() {
  stopPendingScrollRestore?.()
}

export function installScrollPositionPersistence() {
  if (isScrollPersistenceInstalled || typeof window === 'undefined') return
  isScrollPersistenceInstalled = true
  let pendingSave: ReturnType<typeof setTimeout> | undefined

  const savePosition = () => {
    const state: unknown = window.history.state
    if (!state || typeof state !== 'object' || Array.isArray(state)) return
    window.history.replaceState(Object.assign({}, state, {
      scroll: { left: window.scrollX, top: window.scrollY },
    }), '')
  }

  const scheduleSave = () => {
    const href = window.location.href
    if (pendingSave !== undefined) clearTimeout(pendingSave)
    pendingSave = setTimeout(() => {
      pendingSave = undefined
      if (window.location.href === href) savePosition()
    }, SCROLL_SAVE_DELAY_MS)
  }

  const flushSave = () => {
    if (pendingSave !== undefined) {
      clearTimeout(pendingSave)
      pendingSave = undefined
    }
    savePosition()
  }

  window.addEventListener('scroll', scheduleSave, { passive: true })
  window.addEventListener('pagehide', flushSave)
}

export function restoreScrollAfterContent(position: ScrollCoordinates) {
  cancelPendingScrollRestore()
  if (!position.left && !position.top) return

  let observer: ResizeObserver | undefined
  let frame = 0
  let timeout: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    if (stopPendingScrollRestore === stop) stopPendingScrollRestore = undefined
    observer?.disconnect()
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
    if (timeout !== undefined) clearTimeout(timeout)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('pointerdown', stop)
    window.removeEventListener('keydown', onKeydown)
    window.removeEventListener('resize', stop)
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp', ' '].includes(event.key)) stop()
  }

  const apply = () => {
    const maxLeft = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    const maxTop = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    window.scrollTo({
      left: Math.min(position.left, maxLeft),
      top: Math.min(position.top, maxTop),
      behavior: 'auto',
    })
  }

  const scheduleApply = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      apply()
    })
  }

  stopPendingScrollRestore = stop
  observer = new ResizeObserver(scheduleApply)
  observer.observe(document.documentElement)
  timeout = setTimeout(stop, SCROLL_RESTORE_TIMEOUT_MS)
  window.addEventListener('wheel', stop, { passive: true })
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('pointerdown', stop, { passive: true })
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', stop)
  scheduleApply()
}
