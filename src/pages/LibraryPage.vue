<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import CollectionView from '../features/operations/CollectionView.vue'
import AppButton from '../components/ui/AppButton.vue'
import SlidingSegmented from '../components/ui/SlidingSegmented.vue'
import CreateRoomDialog from '../features/rooms/CreateRoomDialog.vue'
import { useAccountStore } from '../features/auth/account'
import { message, publicationLabels } from '../features/media/api'
import { catalog, duration, type CatalogItem } from '../features/media/library'

const ReviewOverview = defineAsyncComponent(() => import('../features/media/ReviewOverview.vue'))
const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const review = computed(() => route.name === 'review')
const tabs = computed(() => review.value
  ? [{ id: 'pending', name: '待审核' }, { id: 'published', name: '已发布' }, { id: 'rejected', name: '已退回' }, { id: 'offline', name: '已下架' }]
  : [{ id: 'all', name: '全部' }, { id: 'public', name: '公开' }, { id: 'private', name: '私有' }, { id: 'collection', name: '合集' }])
const scope = computed(() => tabs.value.find(tab => tab.id === route.query.scope)?.id ?? (review.value ? 'pending' : 'collection'))
const tabOptions = computed(() => tabs.value.map(tab => ({ value: tab.id, label: tab.name })))
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const text = (v: unknown) => typeof v === 'string' ? v : ''
const keyword = ref('')
const category = computed(() => text(route.query.category))
const items = ref<CatalogItem[]>([])
const more = ref(false)
const loading = ref(false)
const error = ref('')
const retry = ref(0)
watch(() => route.query.q, () => {
  keyword.value = text(route.query.q)
}, { immediate: true })
function browse(next: string, number = 1) {
  const query = { scope: next, q: keyword.value.trim() || undefined, category: category.value.trim() || undefined, page: number > 1 ? String(number) : undefined }
  void router.push({ name: review.value ? 'review' : 'library', query })
}
watch([() => route.fullPath, () => account.user?.id, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  items.value = []
  more.value = false
  error.value = ''
  loading.value = false
  if (scope.value === 'collection') return
  loading.value = true
  try {
    const params = new URLSearchParams({ scope: scope.value, q: text(route.query.q), category: text(route.query.category), page: String(page.value) })
    if (review.value) params.set('review', '1')
    const result = await catalog(params, controller.signal)
    if (!controller.signal.aborted) { items.value = result.items; more.value = result.more }
  } catch (cause) { if (!controller.signal.aborted) error.value = message(cause) }
  finally { if (!controller.signal.aborted) loading.value = false }
}, { immediate: true })
</script>
<template>
  <main class="shelf" :class="{ review }">
    <p v-if="review" class="breadcrumb">管理后台 / 运营工作区</p>
    <header class="shelf-head">
      <div>
        <h1>{{ review ? '内容审核' : '片库' }}</h1>
        <p v-if="review">公共片库 · 投稿处理队列</p>
      </div>
      <form class="tools" role="search" @submit.prevent="browse(scope)">
        <div class="search">
          <AppButton class="search-submit" variant="bare" type="submit" aria-label="执行搜索">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
          </AppButton>
          <input v-model="keyword" type="search" aria-label="搜索标题、分类或标签" maxlength="256" enterkeyhint="search" placeholder="搜索标题、分类或标签…" />
        </div>
        <RouterLink v-if="!review" class="app-button upload" to="/me/videos">上传视频</RouterLink>
        <CreateRoomDialog v-if="!review" />
      </form>
    </header>
    <ReviewOverview v-if="review" @filter="browse" />
    <h2 v-if="review">处理队列</h2>
    <div class="filters">
      <div class="tabs">
        <SlidingSegmented
          :model-value="scope"
          :options="tabOptions"
          label="筛选片源"
          variant="plain"
          layout="auto"
          mode="toggle"
          wrap
          @update:model-value="browse"
        />
      </div>
      <RouterLink v-if="category && scope !== 'collection'" class="category-chip" :to="{ query: { ...route.query, category: undefined, page: undefined } }" :aria-label="'清除分类筛选：' + category">{{ category }} <span aria-hidden="true">×</span></RouterLink>
    </div>
    <CollectionView v-if="scope==='collection'" :keyword="text(route.query.q)" :category="category"/>
    <p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="retry++">重试</AppButton></p>
    <p v-else-if="loading" role="status">正在读取片源…</p>
    <p v-else-if="!items.length" class="empty" role="status">{{ scope === 'collection' ? '暂无合集。' : review ? '当前队列为空。' : '没有匹配的片源。' }} <RouterLink v-if="!review" :to="{ name: 'library', query: { scope: 'all' } }">查看全部片源</RouterLink></p>
    <ul v-else class="grid" :key="route.fullPath">
      <li v-for="item in items" :key="item.id">
        <RouterLink v-if="!review && item.status === 'ready' && !item.playback_blocked" :to="{ name: 'video', params: { id: item.id }, query: { create: '1' } }" :aria-label="'用《' + item.title + '》建房共看'">
          <span class="cover"><img v-if="item.has_cover" :src="'/api/v1/media/' + item.id + '/cover'" alt="" loading="lazy" /><span v-else class="placeholder" aria-hidden="true">▶</span><span class="badge">{{ item.category || (item.publication_status === 'published' ? '公开' : '私有') }}</span></span>
        </RouterLink>
        <RouterLink :to="{ name: 'video', params: { id: item.id }, query: review ? { review: '1' } : {} }">
        <span v-if="review || item.status !== 'ready' || item.playback_blocked" class="cover"><img v-if="item.has_cover" :src="'/api/v1/media/' + item.id + '/cover' + (review ? '?review=1' : '')" alt="" loading="lazy" /><span v-else class="placeholder" aria-hidden="true">▶</span><span class="badge">{{ item.category || (item.publication_status === 'published' ? '公开' : '私有') }}</span></span>
        <span class="caption"><strong>{{ item.title }}</strong><small>{{ item.provider }} · {{ duration(item.duration_ms) }}</small></span>
        <span v-if="review" class="state" :data-state="item.publication_status">{{ publicationLabels[item.publication_status] }}</span>
        <span v-if="review" class="review-link">查看投稿 ›</span>
      </RouterLink></li>
    </ul>
    <nav v-if="page > 1 || more" aria-label="片库分页"><AppButton variant="plain" :disabled="page <= 1" @click="browse(scope, page - 1)">上一页</AppButton> 第 {{ page }} 页 <AppButton variant="plain" :disabled="!more" @click="browse(scope, page + 1)">下一页</AppButton></nav>
  </main>
</template>
<style scoped>
.shelf { max-width: 1540px; padding: 40px 24px 64px; margin: auto; }
.shelf-head, .tools, .search, .filters, .tabs, nav { display: flex; align-items: center; }
.shelf-head, .filters { justify-content: space-between; gap: 16px; }
h1 { font-size: 26px; line-height: 1.25; letter-spacing: -.035em; margin: 0; }
header p, .empty, small { color: var(--text-muted); }
header p { font-size: 13px; margin: 5px 0 0; }
.tools { gap: 10px; --tool-height: 38px; }
.search { border: 1px solid var(--divider); border-radius: 13px; background: var(--input-bg); }
.search { width: clamp(210px,19vw,300px); min-height: var(--tool-height); padding: 0 10px 0 3px; }
.search:has(input:focus) { border-color: var(--link); outline: 1px solid var(--link); outline-offset: -2px; }
.search-submit { display:grid; place-items:center; flex:none; width:32px; min-height:32px; padding:0; }
.search-submit:focus-visible { outline-offset: -3px; }
.search svg { width: 16px; display: block; }
.search input { min-width: 0; flex: 1; align-self: stretch; border: 0; padding: 0; background: transparent; color: var(--text); font-size: 14px; }
.search input:focus { outline: none; }
.upload { display: inline-flex; align-items: center; justify-content: center; min-height: var(--tool-height); border-radius: 8px; padding: 0 16px; text-decoration: none; white-space: nowrap; }
.filters { flex-wrap: wrap; margin: 24px 0; }
.tabs { max-width:100%; flex-wrap:wrap; gap: 6px; width: fit-content; padding: 6px; border: 1px solid var(--divider); border-radius: 24px; background: var(--input-bg); }
.tabs { --segment-active-bg:var(--selection); --segment-active-text:var(--link); }
.tabs :deep(.sliding-segments) { gap: 6px; padding: 0; border: 0; background: transparent; }
.tabs :deep(.sliding-segments .segment-button) { line-height: 1; padding: 9px 19px; border-radius: 999px; font-size: 14px; }
.tabs :deep(.sliding-segments .segment-thumb) { border-color: transparent; border-radius: 999px; box-shadow: none; }
.category-chip { max-width: 100%; padding: 4px 10px; border: 1px solid var(--divider); border-radius: 999px; font-size: 13px; overflow-wrap: anywhere; text-decoration: none; }
.grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 28px 20px; padding: 0; margin: 0; list-style: none; }
.grid a { display: block; text-decoration: none; color: var(--text); overflow-wrap: anywhere; }
.cover { display: grid; position: relative; aspect-ratio: 16/9; border: 1px solid var(--divider); border-radius: 15px; overflow: hidden; background: var(--surface); }
.cover img { width: 100%; height: 100%; object-fit: cover; }
.placeholder { place-self: center; color: var(--text-muted); }
.badge { position: absolute; bottom: 8px; right: 8px; border-radius: 6px; background: #0a0d13c9; color: white; font-size: 10px; padding: 2px 8px; }
strong, small { display: block; }
strong { font-size: 14px; line-height: 1.55; margin: 9px 0 2px; }
small { font-size: 12px; }
nav { gap: 18px; margin-top: 28px; }
.review { max-width: 1280px; }
.breadcrumb { font-size: 12px; color: var(--text-muted); margin: 0 0 5px; }
.review h1 { font-size: 32px; } .review h2 { font-size: 18px; margin: 20px 0 0; }
.review .state { margin-left: auto; padding: 2px 7px; border-radius: 6px; white-space: nowrap; font-size: 12px; color: var(--review-label); background: var(--review-bg); }
.review [data-state=published] { color: var(--text-accent); background: var(--published-bg); }
.review [data-state=offline] { color: var(--error); background: var(--offline-bg); }
.review .grid { display: block; border-top: 1px solid var(--divider); }
.review li a { display: flex; align-items: center; gap: 16px; padding: 14px 0; border-bottom: 1px solid var(--divider); }
.review .cover { width: 96px; flex: none; border-radius: 8px; }
.review-link { white-space: nowrap; color: var(--link); font-size: 13px; }
@media (prefers-reduced-motion: no-preference) { .grid { animation: appear 180ms ease; } @keyframes appear { from { opacity: 0; } } }
@media (max-width:1000px) { .grid { grid-template-columns: repeat(3,minmax(0,1fr)); } }
@media (max-width:760px) { .grid { grid-template-columns: repeat(2,minmax(0,1fr)); gap:22px 13px; } .filters { margin: 18px 0; } }
@media (max-width:560px) {
  .shelf { padding: 35px 16px 40px; } .shelf-head { align-items: stretch; flex-direction: column; gap: 14px; }
  .tools { width: 100%; flex-wrap:wrap; --tool-height: 44px; } .search { width: auto; min-width: 110px; flex: 1; }
  .search input { font-size: 16px; } .search-submit { width: 38px; height: 38px; }
  .tabs { padding: 4px; } .tabs :deep(.sliding-segments) { gap: 4px; } .tabs :deep(.sliding-segments .segment-button) { padding: 8px 12px; }
  .review .cover { display: none; } .review li a { gap: 8px; } strong { font-size: 13px; }
}
</style>
