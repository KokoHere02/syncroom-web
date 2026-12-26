import { nextTick, onMounted, onUnmounted, readonly, ref, watch, type Ref } from 'vue'

const ACTIVE_SELECTOR = '.nav-link.is-active'
const GROUP_SELECTOR = '.nav-group'

export function useSlidingNavIndicator(navRef: Ref<HTMLElement | null>) {
  const isReady = ref(false)
  const indicatorStyle = ref<Record<string, string>>({ opacity: '0' })
  let observer: ResizeObserver | undefined
  let measureFrame = 0
  let revealFrame = 0

  function cancelFrames() {
    if (measureFrame) {
      cancelAnimationFrame(measureFrame)
      measureFrame = 0
    }
    if (revealFrame) {
      cancelAnimationFrame(revealFrame)
      revealFrame = 0
    }
  }

  function observeGroups(nav: HTMLElement) {
    if (!observer) return
    observer.observe(nav)
    nav.querySelectorAll<HTMLElement>(GROUP_SELECTOR).forEach(group => observer?.observe(group))
  }

  function measure() {
    const nav = navRef.value
    if (!nav) return
    const activeLink = nav.querySelector<HTMLElement>(ACTIVE_SELECTOR)
    if (!activeLink || activeLink.offsetWidth === 0 || activeLink.offsetHeight === 0) {
      indicatorStyle.value = { ...indicatorStyle.value, opacity: '0' }
      return
    }
    const navRect = nav.getBoundingClientRect()
    const linkRect = activeLink.getBoundingClientRect()
    const left = linkRect.left - navRect.left - nav.clientLeft + nav.scrollLeft
    const top = linkRect.top - navRect.top - nav.clientTop + nav.scrollTop
    indicatorStyle.value = {
      width: `${linkRect.width}px`,
      height: `${linkRect.height}px`,
      transform: `translate3d(${left}px, ${top}px, 0)`,
      opacity: '1',
    }
  }

  function schedule() {
    if (measureFrame) cancelAnimationFrame(measureFrame)
    measureFrame = requestAnimationFrame(() => {
      measureFrame = 0
      const nav = navRef.value
      if (nav) observeGroups(nav)
      measure()
    })
  }

  function reset() {
    cancelFrames()
    observer?.disconnect()
    observer = undefined
    isReady.value = false
    indicatorStyle.value = { opacity: '0' }
  }

  function bind() {
    reset()
    const nav = navRef.value
    if (!nav) return
    observer = new ResizeObserver(schedule)
    observer.observe(nav)
    void nextTick(() => {
      if (navRef.value !== nav) return
      observeGroups(nav)
      measure()
      revealFrame = requestAnimationFrame(() => {
        revealFrame = 0
        if (navRef.value === nav) isReady.value = true
      })
    })
  }

  watch(navRef, bind, { immediate: true, flush: 'post' })

  onMounted(() => {
    window.addEventListener('resize', schedule)
    void document.fonts?.ready.then(schedule)
  })

  onUnmounted(() => {
    reset()
    window.removeEventListener('resize', schedule)
  })

  return {
    isReady: readonly(isReady),
    indicatorStyle: readonly(indicatorStyle),
    schedule,
  }
}
