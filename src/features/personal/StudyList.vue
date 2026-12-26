<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { timecode } from '../notes/api'
import { favorite, parsePage, spaceRequest, type Item } from './api'

const route = useRoute()
const router = useRouter()
const history = computed(() => route.name === 'study-history')
const query = ref('')
const from = ref('')
const to = ref('')
const items = ref<Item[]>([])
const next = ref('')
const loading = ref(false)
const removing = ref('')
const error = ref('')
let ctrl = new AbortController()
const sources: Record<string, string> = {
  live: '房间共看',
  archive: '归档回顾',
  note: '笔记回看',
  video: '视频详情',
  review: '个人回看',
}

async function load(more = false) {
  ctrl.abort()
  ctrl = new AbortController()
  const signal = ctrl.signal
  loading.value = true
  error.value = ''
  if (!more) {
    items.value = []
    next.value = ''
  }
  const params = new URLSearchParams()
  if (history.value) {
    if (query.value) params.set('q', query.value)
    for (const [key, value] of [['from_ms', from.value], ['to_ms', to.value]]) {
      if (!value) continue
      const day = new Date(value + 'T00:00:00')
      if (key === 'to_ms') day.setDate(day.getDate() + 1)
      params.set(key, String(day.getTime()))
    }
  }
  if (more) params.set('cursor', next.value)
  try {
    const page = parsePage(await spaceRequest('/me/' + (history.value ? 'history' : 'favorites') + '?' + params, 'GET', undefined, signal))
    if (!signal.aborted) {
      const existing = new Set(items.value.map(i => i.id))
      items.value.push(...page.items.filter(i => !existing.has(i.id)))
      next.value = page.next
    }
  } catch (e) {
    if (!signal.aborted) error.value = message(e)
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

function filter() {
  if (from.value && to.value && from.value > to.value) {
    error.value = '结束日期应在开始日期之后或同一天'
    return
  }
  const target = {
    q: query.value || undefined,
    from: from.value || undefined,
    to: to.value || undefined,
  }
  const unchanged = ['q', 'from', 'to'].every(key => (route.query[key] ?? '') === (target[key as keyof typeof target] ?? ''))
  if (unchanged) {
    void load()
    return
  }
  void router.replace({ query: target })
}

async function remove(id: string) {
  if (removing.value) return
  removing.value = id
  try {
    await favorite(id, 'DELETE', ctrl.signal)
    items.value = items.value.filter(i => i.id !== id)
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = message(e)
  } finally {
    removing.value = ''
  }
}

watch(() => route.fullPath, () => {
  query.value = typeof route.query.q === 'string' ? route.query.q : ''
  from.value = typeof route.query.from === 'string' ? route.query.from : ''
  to.value = typeof route.query.to === 'string' ? route.query.to : ''
  void load()
}, { immediate: true })

onUnmounted(() => ctrl.abort())
</script>

<template>
  <section class="study-view" :class="{ 'is-favorites': !history }" :aria-label="history ? '观看记录' : '我的收藏'">
    <form
      v-if="history"
      class="study-filters workspace-stagger-item"
      :style="{ '--stagger-index': 0 }"
      role="search"
      aria-label="筛选观看记录"
      @submit.prevent="filter"
    >
      <label class="filter-field filter-field--search">
        <span class="visually-hidden">视频名称</span>
        <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.7" cy="7.7" r="4.7"/><path d="m11.2 11.2 3.3 3.3"/></svg>
        <input
          v-model.trim="query"
          type="search"
          maxlength="200"
          placeholder="输入视频名称检索…"
          aria-label="视频名称"
        >
      </label>
      <div class="date-range">
        <label class="filter-field filter-field--date">
          <span class="visually-hidden">开始日期</span>
          <input v-model="from" type="date" aria-label="开始日期">
        </label>
        <span class="date-sep" aria-hidden="true">至</span>
        <label class="filter-field filter-field--date">
          <span class="visually-hidden">结束日期</span>
          <input v-model="to" type="date" aria-label="结束日期">
        </label>
      </div>
      <AppButton type="submit" class="filter-submit" :disabled="loading">查找</AppButton>
    </form>

    <div
      v-if="error"
      class="study-state study-state--error workspace-stagger-item"
      :style="{ '--stagger-index': history ? 1 : 0 }"
      role="alert"
    >
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="load(!!next)">重试</AppButton>
    </div>
    <div
      v-else-if="loading && !items.length"
      class="study-state workspace-stagger-item"
      :style="{ '--stagger-index': history ? 1 : 0 }"
      role="status"
    >
      正在读取{{ history ? '观看记录' : '收藏' }}…
    </div>
    <div
      v-else-if="!items.length"
      class="study-state study-state--empty workspace-stagger-item"
      :style="{ '--stagger-index': history ? 1 : 0 }"
    >
      <span class="study-empty-icon" aria-hidden="true">
        <svg v-if="history" viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M12 8v4.5l3 1.8"/></svg>
        <svg v-else viewBox="0 0 24 24"><path d="M6.5 4.5h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4v-15a1 1 0 0 1 1-1Z"/></svg>
      </span>
      <strong>{{ history ? '暂无符合条件的观看记录' : '还没有收藏视频' }}</strong>
      <p>{{ history ? '调整关键词或日期范围后再试试。' : '在片库或视频详情页收藏内容后，会统一归集在这里。' }}</p>
      <RouterLink v-if="!history" to="/library" class="app-button" data-variant="plain">去片库看看</RouterLink>
    </div>

    <ul v-if="items.length" class="study-list">
      <li
        v-for="(item, index) in items"
        :key="item.id"
        class="workspace-stagger-item"
        :style="{ '--stagger-index': Math.min(index + (history ? 1 : 0), 8) }"
      >
        <article class="study-card">
          <span class="study-icon" :class="{ 'is-favorite': !history }" aria-hidden="true">
            <svg v-if="history" viewBox="0 0 24 24">
              <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5"/>
              <path d="M4 4v4.5h4.5"/>
              <path d="M12 8v4.5l3 1.8"/>
            </svg>
            <svg v-else viewBox="0 0 24 24">
              <path d="M6.5 4.5h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4v-15a1 1 0 0 1 1-1Z"/>
            </svg>
          </span>
          <div class="study-copy">
            <div class="study-title-row">
              <strong>{{ item.title || '视频不可用' }}</strong>
              <span v-if="item.source" class="source-pill">{{ sources[item.source] || item.source }}</span>
            </div>
            <p class="study-meta">
              <span>{{ new Date(item.at_ms).toLocaleString() }}</span>
              <template v-if="history && item.title && !item.peer">
                <span class="meta-dot" aria-hidden="true">·</span>
                <span class="review-position">上次观看位置 <code>{{ timecode(item.position_ms) }}</code></span>
              </template>
            </p>
          </div>
          <div class="study-actions">
            <RouterLink
              v-if="item.peer && item.room_id"
              class="app-button study-action"
              data-variant="plain"
              :to="'/rooms/' + item.room_id"
            >回原房间</RouterLink>
            <RouterLink
              v-else-if="item.title"
              class="app-button study-action"
              :data-variant="history ? 'primary' : 'plain'"
              :to="history ? { name: 'study-review', params: { id: item.id }, query: route.query } : '/videos/' + item.id"
            >
              {{ history ? '继续观看' : '查看视频' }}
              <svg v-if="history" class="arrow-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3 8h9m-3.5-3.5L12 8l-3.5 3.5"/>
              </svg>
            </RouterLink>
            <AppButton
              v-if="!history"
              variant="plain"
              :busy="removing === item.id"
              :disabled="!!removing"
              @click="remove(item.id)"
            >取消收藏</AppButton>
          </div>
        </article>
      </li>
    </ul>

    <AppButton
      v-if="next"
      variant="plain"
      class="load-more"
      :busy="loading"
      @click="load(true)"
    >
      加载更多
    </AppButton>
  </section>
</template>

<style scoped>
.study-view {
  display: grid;
  gap: 13px;
  min-width: 0;
}

.study-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 16px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
}

.filter-field {
  display: flex;
  flex: 1 1 190px;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card-soft, transparent);
  transition: border-color 180ms ease, background-color 180ms ease;
}

.filter-field:focus-within {
  border-color: var(--link);
  background: var(--surface);
}

.filter-field svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.filter-field input {
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  line-height: 1.4;
}

.filter-field input::placeholder { color: var(--text-muted); }

.date-range {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.filter-field--date {
  flex: 0 1 152px;
  min-width: 126px;
}

.filter-field--date input {
  font-variant-numeric: tabular-nums;
}

.date-sep {
  flex: none;
  color: var(--text-muted);
  font-size: 11px;
}

.filter-submit {
  flex: none;
  padding-inline: 17px;
  font-size: 12px;
}

.study-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.study-list > li { min-width: 0; }

.study-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 15px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
  transition: border-color 180ms ease, box-shadow 220ms var(--ease);
}

.study-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  color: var(--link);
  background: color-mix(in srgb, var(--selection) 78%, transparent);
}

.study-icon.is-favorite {
  color: var(--caution-text);
  background: color-mix(in srgb, var(--caution-top) 76%, transparent);
}

.study-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.study-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.study-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}

.study-title-row strong {
  min-width: 0;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.source-pill {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 76%, transparent);
  color: var(--link);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.45;
}

.study-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 6px;
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}

.meta-dot {
  color: var(--text-muted);
  opacity: .65;
}

.review-position {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--link);
  font-weight: 550;
}

.review-position code {
  padding: 1px 5px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--selection) 76%, transparent);
  font: 600 10.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.study-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.study-actions :deep(.app-button),
.study-actions > .app-button {
  flex: none;
  font-size: 11.5px;
  white-space: nowrap;
}

.arrow-icon {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 180ms var(--ease);
}

.study-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 14px;
  background: var(--ws-card-soft, transparent);
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
}

.study-state--error {
  border-color: color-mix(in srgb, var(--error) 24%, var(--ws-border, var(--divider)));
  color: var(--error);
}

.study-state :deep(.app-button) {
  flex: none;
  min-height: 30px;
  padding: 3px 10px;
  font-size: 11.5px;
}

.study-state--empty {
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-height: 260px;
  padding: 36px 16px;
  border-style: dashed;
  background: color-mix(in srgb, var(--surface) 60%, transparent);
  text-align: center;
}

.study-empty-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.study-empty-icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.study-state--empty strong {
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
}

.study-state--empty p {
  max-width: 360px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.study-state--empty :deep(.app-button),
.study-state--empty > .app-button {
  margin-top: 7px;
  font-size: 12px;
}

.load-more {
  justify-self: center;
  font-size: 12px;
}

.visually-hidden {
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
  .study-card:hover {
    border-color: var(--ws-border-strong, var(--divider));
  }
  .study-action:hover .arrow-icon { transform: translateX(2px); }
}

@media (max-width: 700px) {
  .study-card {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
  }
  .study-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
    padding-left: 52px;
  }
}

@media (max-width: 560px) {
  .study-filters { padding: 7px; }
  .filter-field--search { flex-basis: 100%; }
  .date-range { flex: 1 1 100%; }
  .filter-field--date { flex: 1 1 0; min-width: 0; padding-inline: 10px; }
  .filter-field input { font-size: 13px; }
  .filter-submit { flex: 1 1 auto; }
  .study-card { padding: 13px 14px; gap: 12px; }
  .study-actions { padding-left: 0; }
}

@media (max-width: 390px) {
  .date-range { flex-wrap: wrap; }
  .date-sep { display: none; }
  .filter-field--date { flex-basis: 100%; }
}

@media (pointer: coarse) {
  .study-actions :deep(.app-button),
  .study-actions > .app-button { min-height: 40px; }
}

@media (prefers-reduced-motion: reduce) {
  .study-card,
  .filter-field,
  .arrow-icon { transition: none; }
}
</style>
