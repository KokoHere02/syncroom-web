<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { useAccountStore } from '../features/auth/account'
import {
  enterLearningRoom,
  fetchLearningCollection,
  LearningApiError,
  learningEpisodeLabel,
  type LearningCatalogEpisode,
  type LearningCatalogItem,
} from '../features/learning/api'
import {
  learningCanPlayVideo,
  learningCourseMeta,
  learningEpisodeTitle,
  learningFreeStatusLabel,
  learningHttpsUrl,
  learningProviderLabel,
  learningVideoLabel,
} from '../features/learning/display'

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const collection = ref<LearningCatalogItem | null>(null)
const isLoading = ref(true)
const error = ref('')
const retryCount = ref(0)
const openingId = ref('')
const openError = ref('')
const brokenCover = ref(false)
let roomRequest: AbortController | undefined

const collectionId = computed(() => String(route.params.id ?? ''))
const coverUrl = computed(() => (
  collection.value && !brokenCover.value ? learningHttpsUrl(collection.value.imageUrl) : ''
))
const canPlay = computed(() => (
  collection.value ? learningCanPlayVideo(collection.value) : false
))
const episodesTitle = computed(() => (
  (collection.value?.episodeCount ?? 0) > 1 ? '选择要学习的分集' : '开始学习'
))
const playLabel = computed(() => (
  collection.value?.provider === 'bilibili' ? '播放本集' : '播放视频'
))

function episodeBadge(episode: LearningCatalogEpisode) {
  return episode.page > 0 ? learningEpisodeLabel(episode) : '单集'
}

async function openEpisode(episode: LearningCatalogEpisode) {
  if (openingId.value || !canPlay.value) return
  openError.value = ''
  if (!account.user) {
    await router.push({ name: 'login', query: { redirect: route.fullPath } })
    return
  }
  openingId.value = episode.id
  const controller = new AbortController()
  roomRequest?.abort()
  roomRequest = controller
  try {
    const roomId = await enterLearningRoom(episode.id, controller.signal)
    if (controller.signal.aborted) return
    await router.push({ name: 'room', params: { id: roomId } })
  } catch (cause) {
    if (controller.signal.aborted) return
    if (cause instanceof LearningApiError && cause.status === 401) {
      await router.push({ name: 'login', query: { redirect: route.fullPath } })
      return
    }
    openError.value = cause instanceof Error && cause.message
      ? cause.message
      : '暂时无法进入观看房间，请稍后重试'
  } finally {
    if (roomRequest === controller) {
      roomRequest = undefined
      openingId.value = ''
    }
  }
}

watch([collectionId, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  roomRequest?.abort()
  roomRequest = undefined
  openingId.value = ''
  openError.value = ''
  collection.value = null
  brokenCover.value = false
  error.value = ''
  const requestedId = collectionId.value
  if (!requestedId) {
    error.value = '合集标识无效'
    isLoading.value = false
    return
  }
  isLoading.value = true
  try {
    const result = await fetchLearningCollection(requestedId, controller.signal)
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      collection.value = result
    }
  } catch (cause) {
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      error.value = cause instanceof Error && cause.message
        ? cause.message
        : '连接失败，请检查网络后重试'
    }
  } finally {
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      isLoading.value = false
    }
  }
}, { immediate: true })

onBeforeUnmount(() => {
  roomRequest?.abort()
})
</script>

<template>
  <main class="collection-page">
    <div class="collection-frame">
      <nav class="collection-nav" aria-label="返回学习资源">
        <RouterLink class="back-link" :to="{ name: 'learning' }">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m14 6-6 6 6 6" />
          </svg>
          返回学习资源
        </RouterLink>
      </nav>

      <div v-if="error" class="state-panel state-panel--error" role="alert">
        <span class="state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 8v5" />
            <circle cx="12" cy="16.5" r=".8" />
            <path d="M10.2 4.2 2.8 17a2 2 0 0 0 1.8 3h14.8a2 2 0 0 0 1.8-3L13.8 4.2a2 2 0 0 0-3.6 0Z" />
          </svg>
        </span>
        <p>暂时无法读取这个合集</p>
        <small>{{ error }}</small>
        <div class="state-actions">
          <AppButton variant="bare" class="state-link" @click="retryCount++">重新加载</AppButton>
          <RouterLink class="state-link" :to="{ name: 'learning' }">返回学习资源</RouterLink>
        </div>
      </div>

      <div v-else-if="isLoading && !collection" class="collection-skeleton" role="status">
        <p class="sr-only">正在读取合集信息…</p>
        <div class="skeleton-cover" aria-hidden="true"></div>
        <div class="skeleton-copy" aria-hidden="true">
          <span class="skeleton-line skeleton-line--short"></span>
          <span class="skeleton-line skeleton-line--title"></span>
          <span class="skeleton-line"></span>
          <span class="skeleton-line skeleton-line--long"></span>
        </div>
      </div>

      <template v-else-if="collection">
        <article class="collection-hero">
          <div class="hero-cover">
            <img
              v-if="coverUrl"
              :src="coverUrl"
              alt=""
              referrerpolicy="no-referrer"
              @error="brokenCover = true"
            >
            <span v-else class="cover-fallback" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8v10.5a2.5 2.5 0 0 0-2.5-2.5H4V5.5Z" />
                <path d="M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v10.5a2.5 2.5 0 0 1 2.5-2.5H20V5.5Z" />
              </svg>
            </span>
            <span
              class="source-pill"
              :class="{
                'is-oersi': collection.provider === 'oersi',
                'is-bilibili': collection.provider === 'bilibili',
              }"
            >{{ learningProviderLabel(collection) }}</span>
            <span class="cover-count">共 {{ collection.episodeCount }} 集</span>
          </div>

          <div class="hero-copy">
            <p v-if="learningCourseMeta(collection)" class="hero-meta">{{ learningCourseMeta(collection) }}</p>
            <h1>{{ collection.title }}</h1>
            <p class="hero-description">{{ collection.description || '该合集暂未提供简介。' }}</p>

            <div class="hero-tags" aria-label="课程信息">
              <span class="tag is-count">共 {{ collection.episodeCount }} 集</span>
              <span class="tag">{{ learningVideoLabel(collection) }}</span>
              <span class="tag">{{ learningFreeStatusLabel(collection.freeStatus) }}</span>
              <span class="tag">{{ collection.licenseCode || '许可以来源页为准' }}</span>
            </div>

            <div v-if="collection.tags.length" class="hero-topics" aria-label="学习资源标签">
              <span v-for="itemTag in collection.tags" :key="itemTag">#{{ itemTag }}</span>
            </div>

            <div class="hero-links">
              <a
                v-if="learningHttpsUrl(collection.url)"
                class="secondary-link"
                :href="learningHttpsUrl(collection.url)"
                target="_blank"
                rel="noopener noreferrer"
              >{{ collection.provider === 'bilibili' ? '在 B 站打开原视频' : '打开来源课程' }}</a>
              <a
                v-if="learningHttpsUrl(collection.licenseUrl)"
                class="secondary-link"
                :href="learningHttpsUrl(collection.licenseUrl)"
                target="_blank"
                rel="noopener noreferrer"
              >许可说明</a>
            </div>
          </div>
        </article>

        <section class="episodes" aria-labelledby="episodes-title">
          <header class="episodes-head">
            <div>
              <p class="eyebrow">{{ collection.provider === 'bilibili' ? '合集分集' : '课程内容' }}</p>
              <h2 id="episodes-title">{{ episodesTitle }}</h2>
            </div>
            <span class="episodes-count">仅显示人工复核通过的 {{ collection.episodeCount }} 集</span>
          </header>

          <p v-if="!canPlay" class="playback-note" role="note">
            该课程暂未提供可直接在房间播放的视频，可以通过来源页面学习。
          </p>
          <p v-if="openError" class="open-error" role="alert">{{ openError }}</p>

          <ol class="episode-list">
            <li v-for="episode in collection.episodes" :key="episode.id">
              <article class="episode-row" :class="{ 'is-opening': openingId === episode.id }">
                <span class="episode-badge" aria-hidden="true">{{ episodeBadge(episode) }}</span>
                <div class="episode-copy">
                  <h3>{{ learningEpisodeTitle(episode) }}</h3>
                  <p>
                    <template v-if="episode.page > 0">第 {{ episode.page }} 分 P</template>
                    <template v-else>{{ collection.provider === 'bilibili' ? '哔哩哔哩视频' : '已审核课程' }}</template>
                    <span aria-hidden="true"> · </span>人工复核通过
                  </p>
                </div>
                <div class="episode-action">
                  <AppButton
                    v-if="canPlay"
                    variant="plain"
                    class="episode-play"
                    :busy="openingId === episode.id"
                    :disabled="Boolean(openingId) && openingId !== episode.id"
                    :aria-label="playLabel + '：' + episodeBadge(episode) + ' ' + learningEpisodeTitle(episode)"
                    @click="openEpisode(episode)"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m9 7 8 5-8 5V7Z" />
                    </svg>
                    {{ openingId === episode.id ? '正在进入观看房间…' : playLabel }}
                  </AppButton>
                  <a
                    v-else-if="learningHttpsUrl(collection.url)"
                    class="secondary-link"
                    :href="learningHttpsUrl(collection.url)"
                    target="_blank"
                    rel="noopener noreferrer"
                  >前往来源学习</a>
                  <span v-else class="episode-unavailable">暂无可播放视频</span>
                </div>
              </article>
            </li>
          </ol>
        </section>
      </template>
    </div>
  </main>
</template>

<style scoped>
.collection-page {
  --learning-canvas: light-dark(#f8fafc, #090a0f);
  --learning-elevated: light-dark(#eef3f9, #111217);
  --learning-cover: light-dark(#e8eef5, #15191f);
  min-height: calc(100dvh - 65px);
  background: var(--learning-canvas);
  color: var(--text);
}

.collection-frame {
  width: 100%;
  max-width: 1180px;
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 48px) 72px;
}

.collection-nav {
  padding: 20px 0 14px;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 36px;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 550;
  text-decoration: none;
}

.back-link:hover {
  color: var(--link);
}

.back-link svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.collection-hero {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: clamp(20px, 3vw, 36px);
  align-items: start;
  padding: 6px 0 28px;
}

.hero-cover {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--learning-cover);
}

.hero-cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover-fallback {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  color: var(--text-muted);
  opacity: .46;
}

.cover-fallback svg {
  width: 38px;
  height: 38px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.source-pill,
.cover-count {
  position: absolute;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  min-height: 23px;
  padding: 2px 9px;
  border-radius: 999px;
  color: #f4f7fb;
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  backdrop-filter: blur(8px);
}

.source-pill {
  top: 10px;
  left: 10px;
  background: rgba(14, 82, 164, .84);
}

.source-pill.is-oersi {
  background: rgba(77, 52, 130, .86);
}

.source-pill.is-bilibili {
  background: rgba(158, 35, 69, .9);
}

.cover-count {
  right: 10px;
  bottom: 10px;
  background: rgba(9, 14, 22, .78);
}

.hero-copy {
  min-width: 0;
}

.hero-meta {
  margin: 0 0 6px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.hero-copy h1 {
  margin: 0;
  font-size: clamp(24px, 2.6vw, 34px);
  font-weight: 680;
  line-height: 1.3;
  letter-spacing: -.02em;
  overflow-wrap: anywhere;
}

.hero-description {
  margin: 12px 0 0;
  color: var(--text-soft);
  font-size: 13.5px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.hero-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}

.tag {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 620;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.tag.is-count {
  background: var(--selection);
  color: var(--text);
}

.hero-topics {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin-top: 10px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
}

.hero-topics span + span::before {
  margin-right: 6px;
  color: var(--text-faint);
  content: '·';
}

.hero-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 16px;
  font-size: 12.5px;
  line-height: 1.5;
}

.secondary-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  color: var(--text-muted);
  font-weight: 550;
  text-decoration: none;
}

.secondary-link:hover {
  color: var(--link);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.episodes {
  padding-top: 22px;
  border-top: 1px solid var(--divider);
}

.episodes-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-bottom: 14px;
}

.eyebrow {
  margin: 0;
  color: var(--link);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: .04em;
}

.episodes-head h2 {
  margin: 3px 0 0;
  font-size: clamp(19px, 1.8vw, 24px);
  font-weight: 660;
  line-height: 1.35;
  letter-spacing: -.015em;
}

.episodes-count {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.playback-note {
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.65;
}

.open-error {
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--error) 34%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--error) 8%, var(--surface));
  color: var(--error);
  font-size: 12.5px;
  line-height: 1.65;
}

.episode-list {
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--surface);
  list-style: none;
}

.episode-list > li + li {
  border-top: 1px solid var(--divider);
}

.episode-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  transition: background-color 160ms ease;
}

.episode-badge {
  display: grid;
  flex: none;
  place-items: center;
  min-width: 52px;
  height: 40px;
  padding: 0 8px;
  border-radius: 10px;
  background: var(--learning-elevated);
  color: var(--text);
  font-size: 13.5px;
  font-weight: 680;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.episode-copy {
  flex: 1;
  min-width: 0;
}

.episode-copy h3 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 620;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.episode-copy p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
}

.episode-action {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
}

.episode-play {
  min-height: 36px;
  padding: 5px 12px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 650;
  white-space: nowrap;
}

.episode-play svg {
  width: 13px;
  height: 13px;
  flex: none;
  fill: currentColor;
  stroke: none;
}

.episode-unavailable {
  color: var(--text-muted);
  font-size: 12px;
}

.state-panel {
  display: grid;
  justify-items: center;
  gap: 9px;
  padding: clamp(56px, 8vw, 96px) 12px;
  text-align: center;
}

.state-icon {
  display: grid;
  place-items: center;
  color: var(--error);
  opacity: .7;
}

.state-icon svg {
  width: 38px;
  height: 38px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.35;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.state-panel p {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  line-height: 1.6;
}

.state-panel small {
  margin-top: -3px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.state-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 18px;
}

.state-link {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 2px 0;
  border-bottom: 1px solid currentColor;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 550;
  line-height: 1.5;
  text-decoration: none;
}

.state-link:hover {
  color: var(--link);
}

.collection-skeleton {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: clamp(20px, 3vw, 36px);
  padding: 6px 0 28px;
}

.skeleton-cover {
  aspect-ratio: 16 / 9;
  border-radius: 16px;
}

.skeleton-copy {
  display: grid;
  align-content: start;
  gap: 12px;
  padding-top: 8px;
}

.skeleton-cover,
.skeleton-line {
  background-color: color-mix(in srgb, var(--selection) 70%, var(--learning-canvas));
  background-image: linear-gradient(
    100deg,
    transparent 30%,
    color-mix(in srgb, var(--text) 7%, transparent) 50%,
    transparent 70%
  );
  background-repeat: no-repeat;
  background-size: 220% 100%;
}

.skeleton-line {
  display: block;
  height: 12px;
  border-radius: 999px;
}

.skeleton-line--short {
  width: 32%;
}

.skeleton-line--title {
  width: 72%;
  height: 26px;
}

.skeleton-line--long {
  width: 58%;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (hover: hover) {
  .episode-row:hover {
    background: color-mix(in srgb, var(--selection) 40%, transparent);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .skeleton-cover,
  .skeleton-line {
    animation: collection-skeleton 1.3s linear infinite;
  }
}

@keyframes collection-skeleton {
  from { background-position: 120% 0; }
  to { background-position: -120% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .episode-row {
    transition: none;
  }
}

@media (max-width: 860px) {
  .collection-hero,
  .collection-skeleton {
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }

  .hero-cover {
    max-width: 100%;
  }
}

@media (max-width: 600px) {
  .collection-frame {
    padding: 0 16px 52px;
  }

  .collection-nav {
    padding: 14px 0 10px;
  }

  .collection-hero {
    padding-bottom: 22px;
  }

  .episodes {
    padding-top: 18px;
  }

  .episode-row {
    flex-wrap: wrap;
    gap: 10px 12px;
    padding: 13px 14px;
  }

  .episode-badge {
    min-width: 48px;
    height: 36px;
  }

  .episode-action {
    flex: 1 1 100%;
  }

  .episode-action :deep(.app-button) {
    width: 100%;
  }

  .episode-unavailable {
    display: inline-flex;
    min-height: 32px;
    align-items: center;
  }
}

@media (pointer: coarse) {
  .episode-play {
    min-height: 44px;
  }

  .secondary-link,
  .back-link {
    min-height: 44px;
  }
}
</style>
