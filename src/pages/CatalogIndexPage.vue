<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { listWorks, type CatalogWork } from '../features/discover/api'

const route = useRoute()
const router = useRouter()
const items = ref<CatalogWork[]>([])
const more = ref(false)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const keyword = ref('')
const type = computed(() => allowedText(route.query.type, ['all', 'movie', 'tv', 'anime'], 'all'))
const genre = computed(() => text(route.query.genre))
const region = computed(() => allowedText(route.query.region, ['', '日本', '美国', '中国大陆', '韩国', '英国'], ''))
const status = computed(() => allowedText(route.query.status, ['', 'airing', 'ended', 'upcoming'], ''))
const sort = computed(() => allowedText(route.query.sort, ['popularity', 'rating', 'release_year', 'updated_at', 'title'], 'popularity'))
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const year = computed(() => text(route.query.year))
const genres = ['科幻', '悬疑', '动作', '奇幻', '剧情', '冒险', '治愈', '热血', '犯罪', '喜剧', '爱情']
const regions = ['日本', '美国', '中国大陆', '韩国', '英国']
const years = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2010年代', '更早']
const statuses = [{ id: 'airing', name: '连载中' }, { id: 'ended', name: '已完结' }, { id: 'upcoming', name: '即将播出' }]
const sortOptions = [
  { id: 'popularity', name: '综合热度' },
  { id: 'rating', name: '最高评分' },
  { id: 'release_year', name: '最新年份' },
  { id: 'updated_at', name: '最近更新' },
  { id: 'title', name: '片名 A-Z' },
]

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function allowedText(value: unknown, allowed: string[], fallback: string) {
  const result = text(value)
  return allowed.includes(result) ? result : fallback
}

function browse(change: Record<string, string | undefined>, nextPage = 1) {
  const query: Record<string, string> = {}
  if (type.value !== 'all') query.type = type.value
  if (keyword.value.trim()) query.q = keyword.value.trim()
  if (genre.value) query.genre = genre.value
  if (region.value) query.region = region.value
  if (status.value) query.status = status.value
  if (sort.value !== 'popularity') query.sort = sort.value
  if (year.value) query.year = year.value
  if (nextPage > 1) query.page = String(nextPage)
  void router.push({ name: 'library', query: { ...query, ...change } })
}

function yearRange(value: string) {
  if (value === '2010年代') return { yearFrom: 2010, yearTo: 2019 }
  if (value === '更早') return { yearFrom: 1800, yearTo: 2009 }
  const parsedYear = Number(value)
  return Number.isInteger(parsedYear) ? { yearFrom: parsedYear, yearTo: parsedYear } : { yearFrom: undefined, yearTo: undefined }
}

watch(() => route.query.q, value => { keyword.value = text(value) }, { immediate: true })
watch([() => route.fullPath, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  isLoading.value = true
  error.value = ''
  const range = yearRange(year.value)
  try {
    const result = await listWorks({
      type: type.value === 'all' ? undefined : type.value,
      keyword: keyword.value.trim(), genre: genre.value, region: region.value,
      yearFrom: range.yearFrom, yearTo: range.yearTo, status: status.value,
      sort: sort.value, page: page.value,
    }, controller.signal)
    if (!controller.signal.aborted) {
      items.value = result.items
      more.value = result.more
    }
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error && cause.message ? cause.message : '连接失败，请检查网络后重试'
  } finally {
    if (!controller.signal.aborted) isLoading.value = false
  }
}, { immediate: true })
</script>
<template>
  <main class="catalog-index">
    <header>
      <form class="search" role="search" @submit.prevent="browse({})">
        <AppButton variant="bare" type="submit" aria-label="执行搜索">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
        </AppButton>
        <input v-model="keyword" type="search" maxlength="256" enterkeyhint="search" placeholder="搜索标题、原名或别名…" aria-label="搜索作品" />
      </form>
    </header>

    <div class="type-tabs" role="group" aria-label="作品类型">
      <button v-for="item in [{ id: 'all', name: '全部' }, { id: 'movie', name: '电影' }, { id: 'tv', name: '剧集' }, { id: 'anime', name: '动漫' }]" :key="item.id" type="button" :aria-pressed="type === item.id" @click="browse({ type: item.id === 'all' ? undefined : item.id, page: undefined })">{{ item.name }}</button>
    </div>

    <section class="filters">
      <div><span>题材</span><button type="button" :aria-pressed="!genre" @click="browse({ genre: undefined, page: undefined })">全部</button><button v-for="item in genres" :key="item" type="button" :aria-pressed="genre === item" @click="browse({ genre: item, page: undefined })">{{ item }}</button></div>
      <div><span>地区</span><button type="button" :aria-pressed="!region" @click="browse({ region: undefined, page: undefined })">全部</button><button v-for="item in regions" :key="item" type="button" :aria-pressed="region === item" @click="browse({ region: item, page: undefined })">{{ item }}</button></div>
      <div><span>年份</span><button type="button" :aria-pressed="!year" @click="browse({ year: undefined, page: undefined })">全部</button><button v-for="item in years" :key="item" type="button" :aria-pressed="year === item" @click="browse({ year: item, page: undefined })">{{ item }}</button></div>
      <div><span>状态</span><button type="button" :aria-pressed="!status" @click="browse({ status: undefined, page: undefined })">全部</button><button v-for="item in statuses" :key="item.id" type="button" :aria-pressed="status === item.id" @click="browse({ status: item.id, page: undefined })">{{ item.name }}</button></div>
    </section>

    <div class="toolbar">
      <div role="group" aria-label="排序">
        <button v-for="item in sortOptions" :key="item.id" type="button" :aria-pressed="sort === item.id" @click="browse({ sort: item.id === 'popularity' ? undefined : item.id, page: undefined })">{{ item.name }}</button>
      </div>
      <span>{{ items.length }} 部作品</span>
    </div>

    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="retryCount++">重试</AppButton></p>
    <p v-else-if="isLoading" role="status">正在读取片库…</p>
    <p v-else-if="!items.length" role="status">没有匹配的作品，请调整筛选条件。</p>
    <ul v-else class="grid">
      <li v-for="work in items" :key="work.id">
        <router-link :to="{ name: 'catalog-work', params: { id: work.id } }">
          <span class="poster">
            <img v-if="work.poster_url" :src="work.poster_url" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <span v-else aria-hidden="true">★</span>
            <strong v-if="work.rating">★ {{ work.rating.toFixed(1) }}</strong>
          </span>
          <span class="caption"><b>{{ work.title }}</b><small>{{ [work.release_year || '—', work.region, work.air_status === 'airing' ? '连载中' : work.air_status === 'ended' ? '已完结' : work.air_status === 'upcoming' ? '即将播出' : ''].filter(Boolean).join(' · ') }}</small></span>
        </router-link>
      </li>
    </ul>

    <nav v-if="page > 1 || more" aria-label="片库分页">
      <AppButton variant="plain" :disabled="page <= 1" @click="browse({}, page - 1)">上一页</AppButton>
      <span>第 {{ page }} 页</span>
      <AppButton variant="plain" :disabled="!more" @click="browse({}, page + 1)">下一页</AppButton>
    </nav>
  </main>
</template>
<style scoped>
.catalog-index { max-width: 1540px; margin: auto; padding: 40px 24px 64px; }
header, .search, .toolbar, nav { display: flex; align-items: center; }
header { justify-content: flex-end; gap: 18px; }
.search { width: clamp(230px,20vw,320px); min-height: 40px; gap: 0; padding: 0 10px 0 3px; border: 1px solid var(--divider); border-radius: 13px; background: var(--input-bg); }
.search:focus-within { border-color: var(--link); outline: 1px solid var(--link); outline-offset: -2px; }
.search button { width: 34px; min-height: 34px; padding: 0; display: grid; place-items: center; }
.search svg { width: 16px; }
.search input { min-width: 0; flex: 1; align-self: stretch; border: 0; padding: 0; background: transparent; color: var(--text); font-size: 14px; }
.type-tabs, .filters > div, .toolbar > div { display: flex; flex-wrap: wrap; gap: 6px; }
.type-tabs { margin: 26px 0 16px; }
.type-tabs button, .filters button, .toolbar button { min-height: 32px; padding: 0 13px; border: 1px solid transparent; border-radius: 999px; background: var(--input-bg); color: var(--text-muted); font-size: 12px; cursor: pointer; }
button[aria-pressed=true] { background: var(--selection)!important; color: var(--link)!important; font-weight: 650; }
.filters { display: grid; gap: 12px; padding: 18px; border: 1px solid var(--divider); border-radius: 17px; background: var(--surface); }
.filters > div { align-items: center; }
.filters span { width: 40px; color: var(--text-muted); font-size: 12px; }
.toolbar { justify-content: space-between; margin: 18px 0; color: var(--text-muted); font-size: 13px; }
.grid { display: grid; grid-template-columns: repeat(6,minmax(0,1fr)); gap: 28px 18px; margin: 0; padding: 0; list-style: none; }
.grid a { display: grid; gap: 9px; color: var(--text); text-decoration: none; overflow-wrap: anywhere; }
.poster { position: relative; display: grid; aspect-ratio: 2/3; overflow: hidden; border-radius: 14px; background: var(--input-bg); color: var(--text-muted); place-items: center; }
.poster img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.poster strong { position: absolute; top: 9px; right: 9px; padding: 2px 7px; border-radius: 7px; background: #0a0d13d9; color: #ffd166; font-size: 10px; }
.caption b { display: block; font-size: 13px; line-height: 1.45; }
.caption small { color: var(--text-muted); font-size: 11px; }
nav { gap: 16px; margin-top: 30px; }
[role=alert] { color: var(--error); }
[role=status] { color: var(--text-muted); }
@media (prefers-reduced-motion: no-preference) { .grid { animation: appear 180ms ease; } @keyframes appear { from { opacity: 0; } } }
@media (max-width:1200px) { .grid { grid-template-columns: repeat(5,minmax(0,1fr)); } }
@media (max-width:1000px) { .grid { grid-template-columns: repeat(4,minmax(0,1fr)); } }
@media (max-width:760px) { .grid { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 22px 13px; } }
@media (max-width:560px) {
  .catalog-index { padding: 32px 16px 40px; }
  header { align-items: stretch; flex-direction: column; }
  .search { width: 100%; }
  .filters { padding: 14px; }
  .filters span { width: 100%; }
  .grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .toolbar { align-items: start; flex-direction: column; gap: 10px; }
}
</style>
