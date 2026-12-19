<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import AppButton from '../../components/ui/AppButton.vue'
import {
  adminErrorMessage,
  fetchCatalogSyncJobs,
  isRequestAborted,
  triggerCatalogSync,
  type CatalogSyncJob,
} from '../../features/admin/api'

const jobs = ref<CatalogSyncJob[]>([])
const pages = ref(1)
const isLoading = ref(false)
const isSubmitting = ref(false)
const error = ref('')
const notice = ref('')
const retryCount = ref(0)

const providerLabels: Record<string, string> = { tmdb: 'TMDB', anilist: 'AniList（旧数据）' }
const typeLabels: Record<string, string> = { movie: '电影', tv: '剧集', anime: '动漫' }
const statusLabels: Record<CatalogSyncJob['status'], string> = {
  running: '进行中',
  success: '成功',
  failed: '失败',
}
const canSubmit = computed(() => pages.value >= 1 && pages.value <= 500 && !isSubmitting.value)

async function load(signal: AbortSignal) {
  error.value = ''
  const result = await fetchCatalogSyncJobs(signal)
  jobs.value = result
}

watch([retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  notice.value = ''
  isLoading.value = true
  try {
    await load(controller.signal)
  } catch (cause) {
    if (!controller.signal.aborted) error.value = adminErrorMessage(cause)
  } finally {
    if (!controller.signal.aborted) isLoading.value = false
  }
}, { immediate: true })

async function sync(provider: 'tmdb' | 'anilist', type?: 'movie' | 'tv' | 'anime') {
  if (!canSubmit.value) return
  isSubmitting.value = true
  error.value = ''
  notice.value = '正在同步目录，请保持页面打开…'
  try {
    await triggerCatalogSync({ provider, type, pages: pages.value })
    notice.value = '同步完成。'
    await load(new AbortController().signal)
  } catch (cause) {
    if (!isRequestAborted(cause)) error.value = adminErrorMessage(cause)
    notice.value = ''
  } finally {
    isSubmitting.value = false
  }
}

function formatTime(valueMs: number) {
  if (!valueMs) return '—'
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(valueMs))
}
</script>
<template>
  <section class="catalog-sync">
  <AdminPageHeader title="目录同步" description="从 TMDB 更新电影、剧集和动漫的中文资料。" />

    <div class="sync-panel">
      <label>
        <span>同步页数</span>
        <input v-model.number="pages" type="number" min="1" max="500" step="1" aria-label="同步页数" />
      </label>
      <div class="actions">
        <AppButton :busy="isSubmitting" @click="sync('tmdb', 'movie')">同步电影</AppButton>
        <AppButton :busy="isSubmitting" @click="sync('tmdb', 'tv')">同步剧集</AppButton>
        <AppButton :busy="isSubmitting" @click="sync('tmdb', 'anime')">同步动漫</AppButton>
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
      <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="retryCount++">重试</AppButton></p>
    </div>

    <AdminStatePanel
      v-if="isLoading || error || !jobs.length"
      :state="isLoading ? 'loading' : error ? 'error' : 'empty'"
      title="目录同步记录"
      :description="error || undefined"
      :retryable="Boolean(error)"
      @retry="retryCount++"
    >
      <template v-if="!isLoading && !error">
        <p>还没有同步记录。先从上方选择一个数据源。</p>
      </template>
    </AdminStatePanel>
    <div v-else class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>来源</th>
            <th>类型</th>
            <th>状态</th>
            <th>页数</th>
            <th>导入</th>
            <th>开始时间</th>
            <th>结束时间</th>
            <th>错误</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="job in jobs" :key="job.id">
            <td>{{ providerLabels[job.provider] }}</td>
            <td>{{ typeLabels[job.workType] || job.workType }}</td>
            <td><AdminStatusPill :status="job.status === 'success' ? 'ok' : job.status === 'failed' ? 'error' : 'pending'" :label="statusLabels[job.status]" /></td>
            <td>{{ job.pagesDone }}</td>
            <td>{{ job.worksUpserted }}</td>
            <td>{{ formatTime(job.startedAtMs) }}</td>
            <td>{{ formatTime(job.finishedAtMs) }}</td>
            <td class="error-message">{{ job.errorMessage || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
<style scoped>
.catalog-sync { display: grid; gap: 22px; }
.sync-panel { display: grid; gap: 14px; padding: 20px; border: 1px solid var(--divider); border-radius: 15px; background: var(--surface); }
.sync-panel label { display: grid; gap: 7px; width: 190px; font-size: 13px; color: var(--text-muted); }
.sync-panel input { min-height: 38px; padding: 0 10px; border: 1px solid var(--divider); border-radius: 9px; background: var(--input-bg); color: var(--text); font-size: 15px; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.sync-panel p { margin: 0; font-size: 13px; }
.sync-panel [role=alert] { color: var(--error); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { padding: 11px 10px; border-bottom: 1px solid var(--divider); text-align: left; vertical-align: top; }
th { color: var(--text-muted); font-weight: 600; }
.error-message { max-width: 260px; overflow-wrap: anywhere; }
@media (max-width:700px) {
  .sync-panel { padding: 16px; }
  .sync-panel label { width: 100%; }
  .actions button { flex: 1; }
table { min-width: 760px; }
.table-wrap { overflow-x: auto; }
  table { min-width: 760px; }
}
</style>
