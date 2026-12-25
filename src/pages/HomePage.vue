<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { loadHome, type CatalogWork, type Home, type HomeSection } from '../features/discover/api'

const router = useRouter()
const HERO_AUTOPLAY_MS = 2000
const RAIL_EDGE_TOLERANCE_PX = 2

interface RailEdges {
  overflow: boolean
  left: boolean
  right: boolean
}

const home = ref<Home | null>(null)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const featuredRail = ref<HTMLElement | null>(null)
const heroSlider = ref<HTMLElement | null>(null)
const featuredEdges = reactive({ left: false, right: false })
const posterEdges = reactive<Record<string, RailEdges>>({})
const posterRails = new Map<string, HTMLElement>()
const posterRailRefSetters = new Map<string, (element: unknown) => void>()
const heroIndex = ref(0)
const isHeroHovered = ref(false)
const isHeroFocused = ref(false)
const isPageHidden = ref(false)
const prefersReducedMotion = ref(false)
let heroMotionQuery: MediaQueryList | null = null
let heroAutoplayTimer: number | undefined

const genreLabels: Record<string, string> = {
  Action: '动作',
  Adventure: '冒险',
  Animation: '动画',
  Comedy: '喜剧',
  Crime: '犯罪',
  Documentary: '纪录片',
  Drama: '剧情',
  Family: '家庭',
  Fantasy: '奇幻',
  History: '历史',
  Horror: '恐怖',
  Music: '音乐',
  Mystery: '悬疑',
  Romance: '爱情',
  'Sci-Fi': '科幻',
  Thriller: '惊悚',
  War: '战争',
  Western: '西部',
  Supernatural: '奇幻',
  Psychological: '心理',
  Sports: '运动',
  School: '校园',
  Mecha: '机甲',
  Magic: '魔法',
  Military: '军事',
}

const posterSections = computed(() => (home.value?.sections ?? []).filter(section => section.Items.length > 0))
const featuredWorks = computed(() => {
  const sections = home.value?.sections ?? []
  const result: CatalogWork[] = []
  const seen = new Set<string>()
  const maxLength = Math.max(0, ...sections.map(section => section.Items.length))
  for (let index = 0; index < maxLength && result.length < 12; index++) {
    for (const section of sections) {
      const work = section.Items[index]
      if (!work || seen.has(work.id)) continue
      seen.add(work.id)
      result.push(work)
      if (result.length === 12) break
    }
  }
  return result
})
const heroCandidates = computed(() => {
  if (home.value?.heroes.length) return home.value.heroes.slice(0, 4)
  const result: CatalogWork[] = []
  const seen = new Set<string>()
  const addWork = (work: CatalogWork | undefined) => {
    if (!work?.id || seen.has(work.id) || result.length >= 4) return
    seen.add(work.id)
    result.push(work)
  }
  addWork(home.value?.hero)
  for (const work of featuredWorks.value) addWork(work)
  return result
})
const activeHero = computed(() => heroCandidates.value[heroIndex.value] ?? heroCandidates.value[0])
const activeHeroGenres = computed(() => genreList(activeHero.value?.genre_names))
const canAutoplayHero = computed(() => heroCandidates.value.length > 1 && !isHeroHovered.value && !isHeroFocused.value && !isPageHidden.value)

watch([retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  isLoading.value = true
  error.value = ''
  try {
    home.value = await loadHome(controller.signal)
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error && cause.message ? cause.message : '连接失败，请检查网络后重试'
  } finally {
    if (!controller.signal.aborted) isLoading.value = false
  }
}, { immediate: true })

watch(home, () => {
  heroIndex.value = 0
  void nextTick(syncHomeRailEdges)
})
watch(heroCandidates, candidates => {
  for (const work of candidates) {
    const source = work.backdrop_url || work.poster_url
    if (!source) continue
    const image = new Image()
    image.src = source
  }
})
watch([canAutoplayHero, heroCandidates, prefersReducedMotion], scheduleHeroAutoplay, { flush: 'post' })

function genreList(value: string | undefined) {
  const labels = (value ?? '').split(' ').map(name => {
    const translated = genreLabels[name]
    if (translated) return translated
    return /[\u4e00-\u9fff]/.test(name) ? name : ''
  }).filter(Boolean)
  return [...new Set(labels)].slice(0, 3)
}

function typeLabel(value: string) {
  return value === 'movie' ? '电影' : value === 'tv' ? '剧集' : '动漫'
}

function statusLabel(value: string) {
  return value === 'airing' ? '连载中' : value === 'ended' ? '已完结' : value === 'upcoming' ? '即将播出' : ''
}

function workMeta(work: CatalogWork) {
  return [work.release_year || '—', work.region, statusLabel(work.air_status)].filter(Boolean).join(' · ')
}

function posterMeta(work: CatalogWork) {
  const category = genreList(work.genre_names)[0] || work.region
  return [work.release_year || '—', category, statusLabel(work.air_status)].filter(Boolean).join(' · ')
}

function sectionType(key: string) {
  const value = key.replace(/^popular_/, '')
  return ['movie', 'tv', 'anime'].includes(value) ? value : undefined
}

function openWork(work: CatalogWork) {
  if (work.id) void router.push({ name: 'catalog-work', params: { id: work.id } })
}

function readRailEdges(rail: HTMLElement): RailEdges {
  const maxScrollLeft = Math.max(0, rail.scrollWidth - rail.clientWidth)
  return {
    overflow: maxScrollLeft > RAIL_EDGE_TOLERANCE_PX,
    left: rail.scrollLeft > RAIL_EDGE_TOLERANCE_PX,
    right: rail.scrollLeft < maxScrollLeft - RAIL_EDGE_TOLERANCE_PX,
  }
}

function syncFeaturedEdges() {
  const rail = featuredRail.value
  if (!rail) return
  const edges = readRailEdges(rail)
  featuredEdges.left = edges.left
  featuredEdges.right = edges.right
}

function syncPosterEdges(key: string) {
  const rail = posterRails.get(key)
  if (!rail) return
  const edges = readRailEdges(rail)
  const current = posterEdges[key]
  if (current && current.overflow === edges.overflow && current.left === edges.left && current.right === edges.right) return
  posterEdges[key] = edges
  void nextTick(() => restorePosterRailFocus(rail))
}

function restorePosterRailFocus(rail: HTMLElement) {
  const controls = rail.previousElementSibling
  if (!(controls instanceof HTMLElement)) return
  const active = document.activeElement
  if (!(active instanceof HTMLButtonElement) || !controls.contains(active) || !active.disabled) return
  const focusTarget = Array.from(controls.querySelectorAll<HTMLButtonElement>('button')).find(button => !button.disabled)
  focusTarget?.focus({ preventScroll: true })
}

function syncPosterEdgesAll() {
  for (const key of posterRails.keys()) syncPosterEdges(key)
}

function syncHomeRailEdges() {
  syncFeaturedEdges()
  syncPosterEdgesAll()
}

function posterRailRef(key: string) {
  const existing = posterRailRefSetters.get(key)
  if (existing) return existing
  const setter = (element: unknown) => {
    if (element instanceof HTMLElement) {
      posterRails.set(key, element)
      syncPosterEdges(key)
      return
    }
    posterRails.delete(key)
    delete posterEdges[key]
  }
  posterRailRefSetters.set(key, setter)
  return setter
}

function railBatchStep(rail: HTMLElement) {
  const first = rail.firstElementChild
  if (!(first instanceof HTMLElement)) return rail.clientWidth
  const styles = window.getComputedStyle(rail)
  const gap = Number.parseFloat(styles.columnGap) || Number.parseFloat(styles.gap) || 0
  const itemWidth = first.getBoundingClientRect().width
  if (itemWidth <= 0) return rail.clientWidth
  const pitch = itemWidth + gap
  const visibleCount = Math.max(1, Math.round((rail.clientWidth + gap) / pitch))
  return visibleCount * pitch
}

function scrollRail(rail: HTMLElement, direction: -1 | 1) {
  rail.scrollBy({
    left: direction * railBatchStep(rail),
    behavior: prefersReducedMotion.value ? 'auto' : 'smooth',
  })
}

function scrollFeatured(direction: -1 | 1) {
  const rail = featuredRail.value
  if (!rail) return
  scrollRail(rail, direction)
}

function scrollPoster(key: string, direction: -1 | 1) {
  const rail = posterRails.get(key)
  if (!rail) return
  scrollRail(rail, direction)
}

function clearHeroAutoplay() {
  if (heroAutoplayTimer === undefined) return
  window.clearTimeout(heroAutoplayTimer)
  heroAutoplayTimer = undefined
}

function scheduleHeroAutoplay() {
  clearHeroAutoplay()
  if (!canAutoplayHero.value || prefersReducedMotion.value) return
  heroAutoplayTimer = window.setTimeout(() => {
    heroAutoplayTimer = undefined
    if (!canAutoplayHero.value || prefersReducedMotion.value) return
    const count = heroCandidates.value.length
    if (count > 1) heroIndex.value = (heroIndex.value + 1) % count
    scheduleHeroAutoplay()
  }, HERO_AUTOPLAY_MS)
}

function selectHero(index: number) {
  if (index < 0 || index >= heroCandidates.value.length) return
  heroIndex.value = index
  scheduleHeroAutoplay()
}

function enterHero() {
  isHeroHovered.value = true
}

function leaveHero() {
  isHeroHovered.value = false
}

function focusHero() {
  isHeroFocused.value = true
}

function blurHero(event: FocusEvent) {
  const next = event.relatedTarget
  if (next instanceof Node && heroSlider.value?.contains(next)) return
  isHeroFocused.value = false
}

function handlePageVisibility() {
  isPageHidden.value = document.hidden
  if (document.hidden) clearHeroAutoplay()
}

function handleHeroMotionPreference(event: MediaQueryListEvent) {
  prefersReducedMotion.value = event.matches
}

onMounted(() => {
  window.addEventListener('resize', syncHomeRailEdges)
  document.addEventListener('visibilitychange', handlePageVisibility)
  isPageHidden.value = document.hidden
  if (typeof window.matchMedia === 'function') {
    heroMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    prefersReducedMotion.value = heroMotionQuery.matches
    heroMotionQuery.addEventListener('change', handleHeroMotionPreference)
  }
  scheduleHeroAutoplay()
})

onUnmounted(() => {
  window.removeEventListener('resize', syncHomeRailEdges)
  document.removeEventListener('visibilitychange', handlePageVisibility)
  heroMotionQuery?.removeEventListener('change', handleHeroMotionPreference)
  clearHeroAutoplay()
  posterRails.clear()
  posterRailRefSetters.clear()
})
</script>

<template>
  <main class="home">
    <section v-if="error" class="status-card" role="alert">
      {{ error }}
      <AppButton variant="plain" @click="retryCount++">重试</AppButton>
    </section>
    <section v-else-if="isLoading" class="status-card" role="status">正在准备首页推荐…</section>
    <template v-else-if="home">
      <section
        v-if="activeHero?.id"
        ref="heroSlider"
        class="hero"
        aria-roledescription="carousel"
        aria-label="首页推荐"
        @mouseenter="enterHero"
        @mouseleave="leaveHero"
        @focusin="focusHero"
        @focusout="blurHero"
      >
        <Transition name="hero-slide">
          <div :key="activeHero.id" class="hero-slide" aria-live="off">
            <img class="hero-image" :src="activeHero.backdrop_url || activeHero.poster_url" alt="" referrerpolicy="no-referrer" />
            <div class="hero-inner">
              <div class="hero-copy">
                <p class="hero-label">{{ typeLabel(activeHero.type) }} · 同幕热播</p>
                <h1>{{ activeHero.title }}</h1>
                <p v-if="activeHero.original_title && activeHero.original_title !== activeHero.title" class="hero-original">{{ activeHero.original_title }}</p>
                <div class="hero-meta">
                  <span v-if="activeHero.rating" class="hero-rating">★ {{ activeHero.rating.toFixed(1) }}</span>
                  <span v-if="activeHero.release_year">{{ activeHero.release_year }}</span>
                  <span v-if="activeHero.region">{{ activeHero.region }}</span>
                  <span v-for="genre in activeHeroGenres" :key="genre">{{ genre }}</span>
                  <span v-if="activeHero.episode_count">共 {{ activeHero.episode_count }} 集</span>
                </div>
                <p class="hero-overview">{{ activeHero.overview || '暂无简介。' }}</p>
                <div class="hero-actions">
                  <AppButton @click="openWork(activeHero)">查看作品</AppButton>
                </div>
              </div>
            </div>
          </div>
        </Transition>
        <div v-if="heroCandidates.length > 1" class="hero-controls">
          <div class="hero-controls-inner">
            <div class="hero-thumbs" role="group" aria-label="首页推荐切换">
              <button
                v-for="(work, index) in heroCandidates"
                :key="work.id"
                type="button"
                class="hero-thumb"
                :class="{ active: index === heroIndex }"
                :aria-pressed="index === heroIndex"
                :aria-label="'切换到推荐：' + work.title"
                @click="selectHero(index)"
              >
                <img v-if="work.backdrop_url || work.poster_url" :src="work.backdrop_url || work.poster_url" alt="" loading="lazy" referrerpolicy="no-referrer" />
                <span>{{ work.title }}</span>
              </button>
            </div>
            <div class="hero-dots" aria-hidden="true">
              <i v-for="(work, index) in heroCandidates" :key="work.id" :class="{ active: index === heroIndex }"></i>
            </div>
          </div>
        </div>
      </section>

      <section v-if="featuredWorks.length" class="shelf-section">
        <header>
          <div class="section-heading">
            <h2>正在热映</h2>
            <p>电影、剧集与动漫精选</p>
          </div>
          <div class="rail-actions">
            <button type="button" :disabled="!featuredEdges.left" aria-label="向左翻页" @click="scrollFeatured(-1)">‹</button>
            <button type="button" :disabled="!featuredEdges.right" aria-label="向右翻页" @click="scrollFeatured(1)">›</button>
          </div>
        </header>
        <ul ref="featuredRail" class="wide-rail" @scroll.passive="syncFeaturedEdges">
          <li v-for="work in featuredWorks" :key="work.id">
            <button type="button" class="wide-card" @click="openWork(work)">
              <span class="wide-cover">
                <img v-if="work.backdrop_url || work.poster_url" :src="work.backdrop_url || work.poster_url" alt="" loading="lazy" referrerpolicy="no-referrer" />
                <span v-else class="empty-cover" aria-hidden="true">★</span>
                <span class="type-pill">{{ typeLabel(work.type) }}</span>
                <strong v-if="work.rating" class="rating-badge">★ {{ work.rating.toFixed(1) }}</strong>
                <span class="wide-overlay">
                  <strong>{{ work.title }}</strong>
                  <small>{{ work.overview || '暂无简介。' }}</small>
                </span>
              </span>
              <span class="wide-caption">
                <strong>{{ work.title }}</strong>
                <small>{{ workMeta(work) }}</small>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <section v-for="section in posterSections" :key="section.Key" class="shelf-section">
        <header>
          <div class="section-heading">
            <h2>{{ section.Title }}</h2>
            <p>{{ section.Subtitle }}</p>
          </div>
          <RouterLink class="view-all" :to="{ name: 'library', query: { type: sectionType(section.Key) } }">查看全部 ›</RouterLink>
        </header>
        <div class="poster-rail-shell">
          <div
            v-if="posterEdges[section.Key]?.overflow"
            class="poster-rail-controls"
            role="group"
            :aria-label="`${section.Title}翻页`"
          >
            <AppButton
              variant="bare"
              class="poster-rail-button"
              :disabled="!posterEdges[section.Key]?.left"
              :aria-label="`${section.Title}上一批`"
              @click="scrollPoster(section.Key, -1)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m14.5 6-6 6 6 6" />
              </svg>
            </AppButton>
            <AppButton
              variant="bare"
              class="poster-rail-button"
              :disabled="!posterEdges[section.Key]?.right"
              :aria-label="`${section.Title}下一批`"
              @click="scrollPoster(section.Key, 1)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m9.5 6 6 6-6 6" />
              </svg>
            </AppButton>
          </div>
          <ul
            :ref="posterRailRef(section.Key)"
            class="poster-rail"
            :aria-label="section.Title"
            @scroll.passive="syncPosterEdges(section.Key)"
          >
            <li v-for="work in section.Items" :key="work.id">
              <button type="button" class="poster-card" @click="openWork(work)">
                <span class="poster-cover">
                  <img v-if="work.poster_url" :src="work.poster_url" alt="" loading="lazy" referrerpolicy="no-referrer" />
                  <span v-else class="empty-cover" aria-hidden="true">★</span>
                  <strong v-if="work.rating" class="rating-badge">★ {{ work.rating.toFixed(1) }}</strong>
                </span>
                <span class="poster-copy">
                  <strong>{{ work.title }}</strong>
                  <small>{{ posterMeta(work) }}</small>
                </span>
              </button>
            </li>
          </ul>
        </div>
      </section>

      <section v-if="!featuredWorks.length && !posterSections.length" class="status-card" role="status">
        片库正在同步中，稍后再来看看吧。
      </section>
    </template>
  </main>
</template>

<style scoped>
.home {
  width: 100%;
  padding: 0 0 60px;
  display: grid;
  gap: 34px;
}
.status-card { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 160px; margin: 0; color: var(--text-muted); font-size: 14px; }
.hero { position: relative; display: grid; overflow: hidden; background: #090b0f; isolation: isolate; }
.hero-slide { grid-area: 1 / 1; position: relative; display: grid; min-height: 400px; overflow: hidden; background: #090b0f; isolation: isolate; }
.hero-image { position: absolute; z-index: 0; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .62; }
.hero-slide::after { position: absolute; z-index: 1; inset: 0; content: ''; pointer-events: none; background: linear-gradient(90deg, rgba(7, 9, 13, .97) 0%, rgba(7, 9, 13, .86) 38%, rgba(7, 9, 13, .38) 74%, rgba(7, 9, 13, .72) 100%), linear-gradient(0deg, var(--page-bg) 0%, rgba(7, 9, 13, 0) 32%); }
.hero-inner { position: relative; z-index: 2; width: min(1480px, 100%); min-height: 400px; margin: 0 auto; padding: 36px clamp(16px, 3vw, 48px) 44px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(250px, 330px); align-items: center; column-gap: 28px; }
.hero-copy { max-width: 640px; color: #fff; }
.hero-label { margin: 0; font-size: 12px; letter-spacing: .08em; color: #cfe5ff; }
h1 { margin: 10px 0 0; font-size: clamp(32px, 4vw, 50px); line-height: 1.06; letter-spacing: -.045em; }
.hero-original { margin: 6px 0 0; color: rgba(226, 236, 248, .72); font-size: 13px; }
.hero-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 12px; margin: 14px 0 0; color: #eef4fb; font-size: 12px; }
.hero-rating { color: #ffd166; font-weight: 700; }
.hero-overview { display: -webkit-box; max-width: 600px; overflow: hidden; margin: 12px 0 0; color: rgba(238, 244, 251, .86); font-size: 14px; line-height: 1.7; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 18px; }
.hero :focus-visible { outline-color: #fff; }
.hero-controls { position: absolute; z-index: 3; left: 50%; bottom: 22px; width: min(1480px, 100%); transform: translateX(-50%); padding-inline: clamp(16px, 3vw, 48px); display: flex; justify-content: flex-end; pointer-events: none; }
.hero-controls-inner { width: min(330px, 38%); display: grid; gap: 7px; pointer-events: auto; }
.hero-thumbs { display: flex; justify-content: flex-end; gap: 8px; }
.hero-thumb { position: relative; flex: 1 1 0; min-width: 0; max-width: 88px; aspect-ratio: 16 / 10; overflow: hidden; padding: 0; border: 1px solid rgba(255, 255, 255, .16); border-radius: 9px; background: #11151c; color: #fff; cursor: pointer; opacity: .68; transition: opacity 180ms var(--ease), border-color 180ms var(--ease), transform 180ms var(--ease); }
.hero-thumb.active { border: 2px solid #fff; opacity: 1; transform: translateY(-2px); }
.hero-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.hero-thumb::after { position: absolute; inset: 0; content: ''; background: linear-gradient(180deg, transparent 25%, rgba(5, 7, 10, .88) 100%); }
.hero-thumb span { position: absolute; z-index: 1; right: 5px; bottom: 4px; left: 5px; overflow: hidden; font-size: 9px; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.hero-dots { display: flex; justify-content: flex-end; gap: 4px; }
.hero-dots i { width: 12px; height: 2px; background: rgba(255, 255, 255, .34); transition: width 180ms var(--ease), background 180ms var(--ease); }
.hero-dots i.active { width: 22px; background: #fff; }
.hero-slide-enter-active, .hero-slide-leave-active { transition: opacity 520ms var(--ease), transform 520ms var(--ease); }
.hero-slide-leave-active { pointer-events: none; }
.hero-slide-enter-from { opacity: 0; transform: scale(1.018); }
.hero-slide-leave-to { opacity: 0; transform: scale(.992); }
.shelf-section { width: min(1480px, 100%); min-width: 0; margin: 0 auto; padding-inline: clamp(16px, 3vw, 48px); }
.shelf-section > header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.section-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 5px 12px; min-width: 0; }
h2 { margin: 0; font-size: clamp(18px, 1.7vw, 21px); line-height: 1.25; letter-spacing: -.035em; }
header p { margin: 0; color: var(--text-muted); font-size: 13px; }
.rail-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.rail-actions button { width: 36px; height: 36px; display: grid; place-items: center; border: 1px solid var(--divider); border-radius: 50%; background: var(--input-bg); color: var(--text); font-size: 20px; line-height: 1; cursor: pointer; transition: border-color 180ms var(--ease), color 180ms var(--ease), opacity 180ms var(--ease); }
.rail-actions button:enabled:hover { border-color: var(--link); color: var(--link); }
.rail-actions button:disabled { opacity: .35; cursor: default; }
.view-all { flex: none; padding: 6px 0; color: var(--text-muted); font-size: 13px; text-decoration: none; transition: color 180ms var(--ease); }
.view-all:hover { color: var(--text); }
.poster-rail-shell { --poster-caption-height: 46px; position: relative; min-width: 0; }
.poster-rail-controls { position: absolute; z-index: 3; inset: 0 0 var(--poster-caption-height); display: flex; align-items: center; justify-content: space-between; padding-inline: 12px; pointer-events: none; }
.poster-rail-button { width: 40px; height: 40px; min-height: 40px; flex: none; display: grid; place-items: center; padding: 0; border: 1px solid rgba(255, 255, 255, .34); border-radius: 50%; background: rgba(10, 14, 20, .74); color: #f4f8ff; box-shadow: 0 4px 12px rgba(0, 0, 0, .24), inset 0 1px 0 rgba(255, 255, 255, .14); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); pointer-events: auto; transition: border-color 180ms var(--ease), background-color 180ms var(--ease), color 180ms var(--ease), transform 200ms var(--ease), box-shadow 220ms var(--ease); }
.poster-rail-button svg { width: 18px; height: 18px; }
.poster-rail-controls .poster-rail-button:focus-visible { outline: 2px solid #d6eaff; outline-offset: 3px; border-color: #a9d4ff; background: rgba(10, 14, 20, .92); color: #fff; }
.poster-rail-controls .poster-rail-button:disabled { opacity: 1; border-color: rgba(255, 255, 255, .18); background: rgba(10, 14, 20, .5); color: rgba(244, 248, 255, .52); box-shadow: none; }
.wide-rail, .poster-rail { display: grid; grid-auto-flow: column; gap: 16px; overflow-x: auto; overscroll-behavior-x: contain; margin: 0; padding: 0; list-style: none; scrollbar-width: none; }
.wide-rail::-webkit-scrollbar, .poster-rail::-webkit-scrollbar { display: none; }
.wide-rail { grid-auto-columns: calc((100% - 32px) / 3); scroll-snap-type: x mandatory; }
.poster-rail { grid-auto-columns: calc((100% - 80px) / 6); scroll-snap-type: x proximity; }
.wide-rail > li, .poster-rail > li { min-width: 0; scroll-snap-align: start; }
.wide-card, .poster-card { display: grid; width: 100%; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--text); text-align: left; cursor: pointer; }
.wide-card { gap: 9px; }
.poster-card { gap: 8px; }
.wide-cover, .poster-cover { position: relative; display: grid; overflow: hidden; place-items: center; background: var(--input-bg); color: var(--text-muted); }
.wide-cover { aspect-ratio: 16 / 8.8; border-radius: 14px; }
.poster-cover { aspect-ratio: 2 / 3; border-radius: 13px; }
.wide-cover img, .poster-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.wide-cover::after { position: absolute; inset: 0; content: ''; background: linear-gradient(180deg, transparent 24%, rgba(5, 7, 10, .18) 48%, rgba(5, 7, 10, .92) 100%); }
.empty-cover { display: grid; place-items: center; width: 100%; height: 100%; font-size: 24px; color: var(--text-muted); }
.type-pill, .rating-badge { position: absolute; z-index: 2; padding: 2px 7px; border-radius: 7px; font-size: 10px; line-height: 1.35; }
.type-pill { top: 10px; left: 10px; background: rgba(8, 12, 16, .72); color: #e8f2ff; }
.rating-badge { top: 10px; right: 10px; background: rgba(8, 12, 16, .72); color: #ffd166; font-weight: 650; }
.poster-cover .rating-badge { top: 8px; right: 8px; }
.wide-overlay { position: absolute; z-index: 1; right: 0; bottom: 0; left: 0; display: grid; gap: 3px; padding: 13px 14px 12px; color: #fff; }
.wide-overlay strong, .wide-overlay small { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-box-orient: vertical; }
.wide-overlay strong { font-size: 15px; line-height: 1.3; -webkit-line-clamp: 1; }
.wide-overlay small { color: rgba(238, 244, 251, .8); font-size: 11.5px; line-height: 1.45; -webkit-line-clamp: 1; }
.wide-caption { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; min-width: 0; }
.wide-caption strong { min-width: 0; overflow: hidden; font-size: 13px; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.wide-caption small { flex: none; color: var(--text-muted); font-size: 11.5px; }
.poster-copy { display: grid; min-width: 0; gap: 4px; }
.poster-copy strong { overflow: hidden; font-size: 12.5px; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
.poster-copy small { overflow: hidden; color: var(--text-muted); font-size: 10.5px; text-overflow: ellipsis; white-space: nowrap; }
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .wide-card:hover .wide-cover img, .poster-card:hover .poster-cover img { transform: scale(1.03); }
  .wide-cover img, .poster-cover img { transition: transform 320ms var(--ease); }
  .poster-rail-controls .poster-rail-button:enabled:hover { border-color: #8fc9ff; background: rgba(10, 17, 26, .9); color: #fff; transform: translateY(-1.5px); box-shadow: 0 7px 16px rgba(0, 0, 0, .3), inset 0 1px 0 rgba(255, 255, 255, .18); }
}
@media (prefers-reduced-motion: no-preference) {
  .poster-rail-controls .poster-rail-button:enabled:active { transform: translateY(1.5px) scale(.985); }
}
@media (max-width: 1280px) {
  .poster-rail { grid-auto-columns: calc((100% - 64px) / 5); }
}
@media (max-width: 1120px) {
  .hero-inner { grid-template-columns: minmax(0, 1fr); }
  .hero-controls { display: none; }
}
@media (max-width: 1024px) {
  .poster-rail { grid-auto-columns: calc((100% - 48px) / 4); }
}
@media (max-width: 820px) {
  .home { gap: 26px; }
  .hero-slide, .hero-inner { min-height: 350px; }
  .hero-inner { padding-top: 28px; padding-bottom: 36px; }
  .wide-rail { grid-auto-columns: calc((100% - 14px) / 2); gap: 14px; }
}
@media (max-width: 720px) {
  .poster-rail { grid-auto-columns: calc((100% - 28px) / 3); gap: 14px; }
}
@media (max-width: 580px) {
  .home { padding-bottom: 42px; gap: 24px; }
  .hero-slide, .hero-inner { min-height: 330px; }
  .hero-inner { padding: 24px 16px 28px; }
  .shelf-section { padding-inline: 16px; }
  h1 { font-size: 30px; }
  .hero-overview { -webkit-line-clamp: 2; }
  .shelf-section > header { align-items: center; }
  header p { display: none; }
  .wide-rail { grid-auto-columns: 100%; }
  .rail-actions button { width: 34px; height: 34px; }
  .poster-rail-controls { padding-inline: 10px; }
}
@media (max-width: 480px) {
  .poster-rail { grid-auto-columns: calc((100% - 12px) / 2); gap: 12px; }
}
@media (pointer: coarse) {
  .poster-rail-button { width: 44px; height: 44px; min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .rail-actions button, .view-all, .poster-rail-button, .hero-thumb, .hero-dots i, .hero-slide-enter-active, .hero-slide-leave-active { transition: none; }
}
</style>
