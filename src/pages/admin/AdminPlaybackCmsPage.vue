<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, type ComponentPublicInstance } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import { AdminApiError, adminErrorMessage, isRequestAborted } from '../../features/admin/api'
import { formatDateTime, type AdminTone } from '../../features/admin/format'
import {
  createAdminPlaybackCMSSource,
  fetchAdminPlaybackCMSSources,
  probeAdminPlaybackCMSSource,
  removeAdminPlaybackCMSSourceLearnedHost,
  setAdminPlaybackCMSSourceState,
  updateAdminPlaybackCMSSource,
  type AdminPlaybackCMSSource,
  type AdminPlaybackCMSSourceHealth,
  type AdminPlaybackCMSSourceInput,
} from '../../features/admin/playback'
import '../../styles/admin-aux.css'

interface CMSSourceFormState {
  name: string
  baseUrl: string
  mediaHosts: string
  autoLearnHosts: boolean
  priority: string
}

type CMSSourceField = 'name' | 'baseUrl' | 'mediaHosts' | 'priority'
type CMSSourceFieldErrors = Partial<Record<CMSSourceField, string>>

interface PendingCMSSourceToggle {
  source: AdminPlaybackCMSSource
  action: 'disable' | 'enable'
}

interface PendingLearnedHostRemoval {
  source: AdminPlaybackCMSSource
  host: string
}

const sources = ref<AdminPlaybackCMSSource[]>([])
const isLoading = ref(false)
const isRefreshing = ref(false)
const loadError = ref('')
const notice = ref('')
const actionError = ref('')
const busySourceId = ref('')
const busyAction = ref<'' | 'probe' | 'state' | 'remove-host'>('')
const busyHost = ref('')
const pendingToggle = ref<PendingCMSSourceToggle | null>(null)
const pendingLearnedRemoval = ref<PendingLearnedHostRemoval | null>(null)
const sourceRowElements = new Map<string, HTMLElement>()
const actionLifetime = new AbortController()
let loadController: AbortController | undefined
let loadSequence = 0

const formOpen = ref(false)
const editingSourceId = ref('')
const form = ref<CMSSourceFormState>(emptyForm())
const fieldErrors = ref<CMSSourceFieldErrors>({})
const formError = ref('')
const formSaving = ref(false)
const nameInput = ref<HTMLInputElement>()
const baseUrlInput = ref<HTMLInputElement>()
const mediaHostsInput = ref<HTMLTextAreaElement>()
const priorityInput = ref<HTMLInputElement>()

const sortedSources = computed(() => [...sources.value].sort((left, right) =>
  left.priority - right.priority || left.name.localeCompare(right.name, 'zh-CN')))
const enabledCount = computed(() => sources.value.filter(source => source.enabled).length)
const healthyCount = computed(() =>
  sources.value.filter(source => source.enabled && source.health_status === 'healthy').length)
const attentionCount = computed(() =>
  sources.value.filter(source => source.enabled && source.health_status !== 'healthy').length)
const formTitle = computed(() => editingSourceId.value ? '编辑 CMS 数据源' : '添加 CMS 数据源')
const formSubmitLabel = computed(() => editingSourceId.value ? '保存并重新检测' : '添加并立即检测')

function emptyForm(): CMSSourceFormState {
  return { name: '', baseUrl: '', mediaHosts: '', autoLearnHosts: false, priority: '100' }
}

function healthLabel(status: AdminPlaybackCMSSourceHealth) {
  if (status === 'healthy') return '接口正常'
  if (status === 'unavailable') return '接口不可用'
  return '待检测'
}

function sourceStateLabel(source: AdminPlaybackCMSSource) {
  if (!source.enabled) return '已停用'
  return healthLabel(source.health_status)
}

function sourceStateTone(source: AdminPlaybackCMSSource): AdminTone {
  if (!source.enabled) return 'muted'
  if (source.health_status === 'healthy') return 'green'
  if (source.health_status === 'unavailable') return 'danger'
  return 'warn'
}

function sourceIconTone(source: AdminPlaybackCMSSource): AdminTone {
  if (!source.enabled) return 'muted'
  if (source.health_status === 'healthy') return 'green'
  if (source.health_status === 'unavailable') return 'danger'
  return 'warn'
}

function isSourceBusy(sourceId: string, action: 'probe' | 'state') {
  return busySourceId.value === sourceId && busyAction.value === action
}

function sourceHostsText(source: AdminPlaybackCMSSource) {
  return source.media_hosts.length ? source.media_hosts.join('、') : '仅接口域名'
}

function isRemovingLearnedHost(sourceId: string, host: string) {
  return busySourceId.value === sourceId && busyAction.value === 'remove-host' && busyHost.value === host
}

function lastProbeText(source: AdminPlaybackCMSSource) {
  return source.last_probe_at_ms > 0 ? formatDateTime(source.last_probe_at_ms) : '尚未检测'
}

function lastSuccessText(source: AdminPlaybackCMSSource) {
  return source.last_ok_at_ms > 0 ? formatDateTime(source.last_ok_at_ms) : '暂无成功记录'
}

function upsertSource(source: AdminPlaybackCMSSource) {
  sources.value = [
    ...sources.value.filter(item => item.id !== source.id),
    source,
  ]
}

function setSourceRowElement(sourceId: string, element: Element | ComponentPublicInstance | null) {
  if (element instanceof HTMLElement) sourceRowElements.set(sourceId, element)
  else sourceRowElements.delete(sourceId)
}

function focusLearnedHostFallback(sourceId: string) {
  const row = sourceRowElements.get(sourceId)
  const nextRemove = row?.querySelector<HTMLElement>('.learned-host-remove:not(:disabled)')
  const editButton = row?.querySelector<HTMLElement>('.source-edit-action:not(:disabled)')
  ;(nextRemove ?? editButton)?.focus()
}

function healthNotice(source: AdminPlaybackCMSSource, savedLabel: string) {
  if (source.health_status === 'healthy') {
    return savedLabel + '「' + source.name + '」，接口检测正常。'
  }
  if (source.health_status === 'unavailable') {
    const reason = source.last_error_message || '接口暂时无法访问'
    return savedLabel + '「' + source.name + '」，但接口检测未通过：' + reason
  }
  return savedLabel + '「' + source.name + '」，健康状态为待检测。'
}

async function loadSources(options: { silent?: boolean; manual?: boolean } = {}) {
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  const sequence = ++loadSequence
  if (!options.silent) isLoading.value = true
  if (options.manual) isRefreshing.value = true
  loadError.value = ''
  try {
    const items = await fetchAdminPlaybackCMSSources(controller.signal)
    if (controller.signal.aborted || sequence !== loadSequence) return
    sources.value = items
  } catch (cause) {
    if (controller.signal.aborted || sequence !== loadSequence || isRequestAborted(cause)) return
    loadError.value = adminErrorMessage(cause)
  } finally {
    if (sequence === loadSequence) {
      isLoading.value = false
      isRefreshing.value = false
      if (loadController === controller) loadController = undefined
    }
  }
}

function refreshSources() {
  if (isRefreshing.value || busySourceId.value || formSaving.value) return
  notice.value = ''
  actionError.value = ''
  void loadSources({ silent: true, manual: true })
}

function resetFieldErrors() {
  fieldErrors.value = {}
  formError.value = ''
}

function clearFieldError(field: CMSSourceField) {
  delete fieldErrors.value[field]
}

function focusFormField() {
  void nextTick(() => {
    if (fieldErrors.value.name) nameInput.value?.focus()
    else if (fieldErrors.value.baseUrl) baseUrlInput.value?.focus()
    else if (fieldErrors.value.mediaHosts) mediaHostsInput.value?.focus()
    else if (fieldErrors.value.priority) priorityInput.value?.focus()
    else nameInput.value?.focus()
  })
}

function openCreateForm() {
  if (formSaving.value) return
  editingSourceId.value = ''
  form.value = emptyForm()
  resetFieldErrors()
  formOpen.value = true
  notice.value = ''
  actionError.value = ''
  focusFormField()
}

function openEditForm(source: AdminPlaybackCMSSource) {
  if (formSaving.value) return
  editingSourceId.value = source.id
  form.value = {
    name: source.name,
    baseUrl: source.base_url,
    mediaHosts: source.media_hosts.join(', '),
    autoLearnHosts: source.auto_learn_hosts,
    priority: String(source.priority),
  }
  resetFieldErrors()
  formOpen.value = true
  notice.value = ''
  actionError.value = ''
  focusFormField()
}

function closeForm() {
  if (formSaving.value) return
  formOpen.value = false
  editingSourceId.value = ''
  resetFieldErrors()
}

function validateForm(): { input: AdminPlaybackCMSSourceInput } | { errors: CMSSourceFieldErrors } {
  const errors: CMSSourceFieldErrors = {}
  const name = form.value.name.trim()
  const nameLength = Array.from(name).length
  if (nameLength < 1 || nameLength > 80) {
    errors.name = '名称需为 1 到 80 个字。'
  }

  const rawBaseUrl = form.value.baseUrl.trim()
  let normalizedBaseUrl = ''
  if (!rawBaseUrl || rawBaseUrl.length > 1024) {
    errors.baseUrl = '请填写有效的 HTTPS 接口地址。'
  } else {
    try {
      const parsed = new URL(rawBaseUrl)
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.hash) {
        errors.baseUrl = '接口地址必须使用 HTTPS，且不能包含账号、密码或片段。'
      } else {
        normalizedBaseUrl = parsed.toString()
      }
    } catch {
      errors.baseUrl = '接口地址格式无效，请填写完整的 HTTPS 地址。'
    }
  }

  const rawHosts = form.value.mediaHosts
    .split(/[,\uFF0C;\uFF1B\s]+/)
    .map(item => item.trim())
    .filter(Boolean)
  const hosts: string[] = []
  const seenHosts = new Set<string>()
  for (const raw of rawHosts) {
    let host = raw.toLowerCase()
    if (host.startsWith('*.')) host = host.slice(2)
    else if (host.startsWith('.')) host = host.slice(1)
    if (!host || /[*/?:@#\[\]\s]/.test(host)) {
      errors.mediaHosts = '媒体域名只填写域名本身，可使用 *.example.com 表示子域名，不要填写路径、端口或协议。'
      break
    }
    if (!seenHosts.has(host)) {
      seenHosts.add(host)
      hosts.push(host)
    }
  }
  if (!errors.mediaHosts && hosts.length > 32) {
    errors.mediaHosts = '媒体域名最多填写 32 个。'
  }
  if (!errors.mediaHosts && hosts.join(',').length > 1024) {
    errors.mediaHosts = '媒体域名列表过长。'
  }

  const rawPriority = form.value.priority.trim()
  const priority = Number(rawPriority)
  if (!/^\d+$/.test(rawPriority) || priority < 1 || priority > 10000) {
    errors.priority = '优先级需为 1 到 10000 的整数，数字越小越优先。'
  }

  if (Object.keys(errors).length) return { errors }
  return {
    input: {
      name,
      base_url: normalizedBaseUrl,
      media_hosts: hosts,
      auto_learn_hosts: form.value.autoLearnHosts,
      priority,
    },
  }
}

async function saveSource() {
  if (formSaving.value) return
  resetFieldErrors()
  notice.value = ''
  actionError.value = ''
  const validation = validateForm()
  if ('errors' in validation) {
    fieldErrors.value = validation.errors
    focusFormField()
    return
  }
  formSaving.value = true
  try {
    const saved = editingSourceId.value
      ? await updateAdminPlaybackCMSSource(editingSourceId.value, validation.input, actionLifetime.signal)
      : await createAdminPlaybackCMSSource(validation.input, actionLifetime.signal)
    if (actionLifetime.signal.aborted) return
    upsertSource(saved)
    notice.value = healthNotice(saved, editingSourceId.value ? '已更新数据源' : '已保存数据源')
    formOpen.value = false
    editingSourceId.value = ''
    resetFieldErrors()
  } catch (cause) {
    if (actionLifetime.signal.aborted || isRequestAborted(cause)) return
    formError.value = adminErrorMessage(cause)
    if (cause instanceof AdminApiError && cause.status >= 500) {
      await loadSources({ silent: true })
    }
  } finally {
    formSaving.value = false
  }
}

async function probeSource(source: AdminPlaybackCMSSource) {
  if (busySourceId.value) return
  busySourceId.value = source.id
  busyAction.value = 'probe'
  notice.value = ''
  actionError.value = ''
  try {
    const updated = await probeAdminPlaybackCMSSource(source.id, actionLifetime.signal)
    upsertSource(updated)
    notice.value = healthNotice(updated, '已完成检测：')
  } catch (cause) {
    if (!actionLifetime.signal.aborted && !isRequestAborted(cause)) {
      actionError.value = '检测失败：' + adminErrorMessage(cause) + ' 已刷新最新健康状态。'
      await loadSources({ silent: true })
    }
  } finally {
    busySourceId.value = ''
    busyAction.value = ''
  }
}

function requestToggle(source: AdminPlaybackCMSSource) {
  if (busySourceId.value) return
  pendingToggle.value = { source, action: source.enabled ? 'disable' : 'enable' }
  notice.value = ''
  actionError.value = ''
}

function closeToggleDialog() {
  if (busySourceId.value) return
  pendingToggle.value = null
}

async function confirmToggle() {
  const pending = pendingToggle.value
  if (!pending || busySourceId.value) return
  busySourceId.value = pending.source.id
  busyAction.value = 'state'
  notice.value = ''
  actionError.value = ''
  try {
    const updated = await setAdminPlaybackCMSSourceState(
      pending.source.id,
      pending.action,
      actionLifetime.signal,
    )
    upsertSource(updated)
    if (pending.action === 'enable') {
      notice.value = healthNotice(updated, '已启用数据源')
    } else {
      notice.value = '已停用「' + updated.name + '」，客户端将不再查询该数据源；历史播放资源不会被删除。'
    }
    pendingToggle.value = null
  } catch (cause) {
    if (!actionLifetime.signal.aborted && !isRequestAborted(cause)) {
      actionError.value = adminErrorMessage(cause)
      await loadSources({ silent: true })
    }
  } finally {
    busySourceId.value = ''
    busyAction.value = ''
  }
}

function requestRemoveLearnedHost(source: AdminPlaybackCMSSource, host: string) {
  if (busySourceId.value) return
  pendingLearnedRemoval.value = { source, host }
  notice.value = ''
  actionError.value = ''
}

function closeLearnedRemovalDialog() {
  if (busySourceId.value) return
  pendingLearnedRemoval.value = null
}

async function confirmRemoveLearnedHost() {
  const pending = pendingLearnedRemoval.value
  if (!pending || busySourceId.value) return
  busySourceId.value = pending.source.id
  busyAction.value = 'remove-host'
  busyHost.value = pending.host
  notice.value = ''
  actionError.value = ''
  let focusSourceId = ''
  try {
    const updated = await removeAdminPlaybackCMSSourceLearnedHost(
      pending.source.id,
      pending.host,
      actionLifetime.signal,
    )
    upsertSource(updated)
    notice.value = '已移除自动学习域名 ' + pending.host + '。'
    pendingLearnedRemoval.value = null
    focusSourceId = pending.source.id
  } catch (cause) {
    if (!actionLifetime.signal.aborted && !isRequestAborted(cause)) {
      actionError.value = adminErrorMessage(cause)
      await loadSources({ silent: true })
    }
  } finally {
    busySourceId.value = ''
    busyAction.value = ''
    busyHost.value = ''
    if (focusSourceId) {
      await nextTick()
      focusLearnedHostFallback(focusSourceId)
    }
  }
}

const toggleDialogTitle = computed(() =>
  pendingToggle.value?.action === 'disable' ? '停用 CMS 数据源' : '启用 CMS 数据源')
const toggleDialogDescription = computed(() => {
  const pending = pendingToggle.value
  if (!pending) return ''
  if (pending.action === 'disable') {
    return '停用「' + pending.source.name + '」后，客户端不会再查询它，也无法用它准备新的播放。已经生成的播放资源仍保留。'
  }
  return '启用「' + pending.source.name + '」后会立即检测接口。即使检测失败，数据源仍保持启用并显示为“接口不可用”，健康检查会继续重试。'
})

void loadSources()

onUnmounted(() => {
  actionLifetime.abort()
  loadController?.abort()
})
</script>

<template>
  <div class="ax-page">
    <AdminPageHeader
      title="片源数据源"
      eyebrow="播放配置"
      lead="维护 CMS 数据源和媒体域名策略。客户端按作品名称按需匹配，用户确认数据源、线路和集数后，服务端再校验地址并探测可用线路。"
    >
      <template #meta>
        <p class="page-note">不需要逐部作品或逐集人工导入；数据源失效时会显示在健康状态中，并在播放准备时返回具体原因。</p>
      </template>
      <template #actions>
        <AppButton variant="plain" :busy="isRefreshing" :disabled="formSaving" @click="refreshSources">刷新状态</AppButton>
        <AppButton variant="primary" :disabled="formSaving" @click="openCreateForm">添加数据源</AppButton>
      </template>
    </AdminPageHeader>

    <dl class="ax-metrics source-metrics" aria-label="数据源概况">
      <div class="ax-metric">
        <dt>已配置</dt>
        <dd>{{ sources.length }}<small>个</small></dd>
      </div>
      <div class="ax-metric">
        <dt>已启用</dt>
        <dd>{{ enabledCount }}<small>个</small></dd>
      </div>
      <div class="ax-metric">
        <dt>接口正常</dt>
        <dd>{{ healthyCount }}<small>个</small></dd>
      </div>
      <div class="ax-metric">
        <dt>需要关注</dt>
        <dd>{{ attentionCount }}<small>个</small></dd>
      </div>
    </dl>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>
    <p v-if="actionError" class="ax-notice is-error" role="alert">{{ actionError }}</p>
    <p v-if="loadError && sources.length" class="ax-notice is-error" role="alert">
      刷新数据源状态失败：{{ loadError }}
    </p>

    <section v-if="formOpen" class="ax-panel source-form-panel" aria-labelledby="cms-source-form-title">
      <div class="ax-panel-head">
        <div>
          <h2 id="cms-source-form-title">{{ formTitle }}</h2>
          <p>接口需要兼容 MacCMS 的 videolist JSON 返回格式。保存后会自动检测一次接口。</p>
        </div>
        <AppButton variant="plain" :disabled="formSaving" @click="closeForm">取消</AppButton>
      </div>
      <form class="ax-form-grid" novalidate @submit.prevent="saveSource">
        <label class="ax-field">
          <span>数据源名称</span>
          <input
            ref="nameInput"
            v-model="form.name"
            maxlength="80"
            autocomplete="off"
            placeholder="例如：动漫备用源"
            :aria-invalid="Boolean(fieldErrors.name)"
            :aria-describedby="fieldErrors.name ? 'cms-name-error' : undefined"
            @input="clearFieldError('name')"
          />
          <small v-if="fieldErrors.name" id="cms-name-error" class="field-error">{{ fieldErrors.name }}</small>
        </label>
        <label class="ax-field">
          <span>优先级</span>
          <input
            ref="priorityInput"
            v-model="form.priority"
            inputmode="numeric"
            autocomplete="off"
            placeholder="100"
            :aria-invalid="Boolean(fieldErrors.priority)"
            :aria-describedby="fieldErrors.priority ? 'cms-priority-error' : 'cms-priority-hint'"
            @input="clearFieldError('priority')"
          />
          <small v-if="fieldErrors.priority" id="cms-priority-error" class="field-error">{{ fieldErrors.priority }}</small>
          <small v-else id="cms-priority-hint" class="field-hint">1 到 10000，数字越小越靠前。</small>
        </label>
        <label class="ax-field is-wide">
          <span>MacCMS 接口地址</span>
          <input
            ref="baseUrlInput"
            v-model="form.baseUrl"
            type="url"
            inputmode="url"
            autocomplete="off"
            placeholder="https://example.com/api.php/provide/vod/"
            :aria-invalid="Boolean(fieldErrors.baseUrl)"
            :aria-describedby="fieldErrors.baseUrl ? 'cms-base-error' : 'cms-base-hint'"
            @input="clearFieldError('baseUrl')"
          />
          <small v-if="fieldErrors.baseUrl" id="cms-base-error" class="field-error">{{ fieldErrors.baseUrl }}</small>
          <small v-else id="cms-base-hint" class="field-hint">仅允许 HTTPS。服务端会拼接 ac=videolist 等查询参数。</small>
        </label>
        <label class="ax-field is-wide">
          <span>媒体域名白名单</span>
          <textarea
            ref="mediaHostsInput"
            v-model="form.mediaHosts"
            rows="3"
            placeholder="cdn.example.com, *.video.example.net"
            :aria-invalid="Boolean(fieldErrors.mediaHosts)"
            :aria-describedby="fieldErrors.mediaHosts ? 'cms-hosts-error' : 'cms-hosts-hint'"
            @input="clearFieldError('mediaHosts')"
          />
          <small v-if="fieldErrors.mediaHosts" id="cms-hosts-error" class="field-error">{{ fieldErrors.mediaHosts }}</small>
          <small v-else id="cms-hosts-hint" class="field-hint">
            可用逗号、分号或换行分隔。子域名会自动包含；接口域名默认允许，无需重复填写。只写入播放地址所在域名，不接收第三方页面内容。
          </small>
        </label>
        <label class="source-toggle is-wide">
          <span class="source-toggle-line">
            <input v-model="form.autoLearnHosts" type="checkbox" :disabled="formSaving">
            <span>自动学习媒体域名</span>
          </span>
          <small class="field-hint">
            开启后，线路、跳转和 HLS 分片首次出现的公网媒体域名会自动记录并放行；关闭后只允许接口域名和上方手动白名单。
          </small>
        </label>
        <p v-if="formError" class="form-error is-wide" role="alert">{{ formError }}</p>
        <div class="source-form-actions is-wide">
          <AppButton variant="plain" :disabled="formSaving" @click="closeForm">取消</AppButton>
          <AppButton type="submit" variant="primary" :busy="formSaving">{{ formSubmitLabel }}</AppButton>
        </div>
      </form>
    </section>

    <section class="ax-panel" aria-labelledby="cms-source-list-title">
      <div class="ax-panel-head">
        <div>
          <h2 id="cms-source-list-title">数据源健康状态</h2>
          <p>接口正常不代表每个视频都能播放；媒体地址仍会在用户首次观看时逐条校验和探测。</p>
        </div>
        <span class="ax-pill ax-pill--blue">{{ sortedSources.length }} 个数据源</span>
      </div>

      <AdminStatePanel
        v-if="isLoading && !sources.length"
        state="loading"
        title="正在读取 CMS 数据源…"
        description="请稍候，正在获取配置与最近一次检测结果。"
      />
      <AdminStatePanel
        v-else-if="loadError && !sources.length"
        state="error"
        title="无法读取数据源配置"
        :description="loadError"
        @retry="refreshSources"
      />
      <AdminStatePanel
        v-else-if="!sources.length"
        state="empty"
        title="还没有配置 CMS 数据源"
        description="添加一个兼容 MacCMS 的接口地址后，可维护手动白名单或开启自动学习媒体域名。"
      >
        <AppButton variant="primary" @click="openCreateForm">添加第一个数据源</AppButton>
      </AdminStatePanel>
      <ul v-else class="ax-list">
        <li
          v-for="source in sortedSources"
          :key="source.id"
          :ref="element => setSourceRowElement(source.id, element)"
          class="ax-row source-row"
        >
          <div class="ax-row-main">
            <span class="ax-row-icon" :class="'is-' + sourceIconTone(source)" aria-hidden="true">
              {{ source.enabled ? '源' : '停' }}
            </span>
            <div class="ax-row-copy source-copy">
              <div class="source-title-row">
                <strong class="ax-row-title">{{ source.name }}</strong>
                <AdminStatusPill :label="sourceStateLabel(source)" :tone="sourceStateTone(source)" />
                <span class="ax-pill">优先级 {{ source.priority }}</span>
                <span class="ax-pill" :class="{ 'ax-pill--blue': source.auto_learn_hosts }">
                  {{ source.auto_learn_hosts ? '自动学习媒体域名' : '严格白名单' }}
                </span>
                <span v-if="source.enabled && source.consecutive_failures > 0" class="ax-pill ax-pill--warn">
                  连续失败 {{ source.consecutive_failures }} 次
                </span>
              </div>
              <div class="ax-row-meta">
                <span>接口</span><code>{{ source.base_url }}</code>
              </div>
              <div class="ax-row-meta">
                <span>媒体域名</span><span>{{ sourceHostsText(source) }}</span>
              </div>
              <div v-if="source.learned_hosts.length" class="learned-hosts-row">
                <span class="learned-hosts-label">已学习域名</span>
                <ul class="learned-host-list">
                  <li v-for="host in source.learned_hosts" :key="host" class="learned-host">
                    <code>{{ host }}</code>
                    <AppButton
                      variant="plain"
                      class="learned-host-remove"
                      :aria-label="'移除自动学习域名 ' + host"
                      :busy="isRemovingLearnedHost(source.id, host)"
                      :disabled="Boolean(busySourceId) || formSaving"
                      @click="requestRemoveLearnedHost(source, host)"
                    >
                      移除
                    </AppButton>
                  </li>
                </ul>
              </div>
              <p v-else-if="source.auto_learn_hosts" class="source-health-note">尚未自动学习到新域名。</p>
              <p v-if="source.learned_hosts.length && !source.auto_learn_hosts" class="source-health-note">
                当前为严格白名单模式，自动学习域名暂不放行；重新开启自动学习后会恢复生效。
              </p>
              <div class="ax-row-meta">
                <span>最近检测 {{ lastProbeText(source) }}</span>
                <span>最近成功 {{ lastSuccessText(source) }}</span>
              </div>
              <p v-if="source.last_error_message" class="source-health-error">
                {{ source.last_error_code ? '[' + source.last_error_code + '] ' : '' }}{{ source.last_error_message }}
              </p>
              <p v-else-if="!source.enabled" class="source-health-note">停用后客户端不会查询此数据源。</p>
              <p v-else-if="source.health_status === 'unknown'" class="source-health-note">尚未完成接口检测，可点击“检测”立即验证。</p>
            </div>
          </div>
          <div class="ax-row-actions source-actions">
            <AppButton
              variant="plain"
              :busy="isSourceBusy(source.id, 'probe')"
              :disabled="Boolean(busySourceId) || formSaving"
              @click="probeSource(source)"
            >
              检测
            </AppButton>
            <AppButton
              variant="plain"
              class="source-edit-action"
              :disabled="Boolean(busySourceId) || formSaving"
              @click="openEditForm(source)"
            >
              编辑
            </AppButton>
            <AppButton
              :variant="source.enabled ? 'plain' : 'primary'"
              :busy="isSourceBusy(source.id, 'state')"
              :disabled="Boolean(busySourceId) || formSaving"
              @click="requestToggle(source)"
            >
              {{ source.enabled ? '停用' : '启用' }}
            </AppButton>
          </div>
        </li>
      </ul>
    </section>

    <section class="ax-panel ax-panel-flat explain-panel" aria-labelledby="source-rules-title">
      <div class="ax-panel-head">
        <div>
          <h2 id="source-rules-title">使用说明</h2>
          <p>后台不保存或展示第三方网页、广告脚本和站点 HTML。</p>
        </div>
      </div>
      <ul class="rule-list">
        <li><strong>客户端按需匹配：</strong>进入作品详情后，服务端使用标题、原名和别名查询已启用数据源，并展示匹配状态与候选片名。</li>
        <li><strong>自动学习媒体域名：</strong>对信任的数据源开启后，首次出现的公网媒体域名会随播放探测自动加入允许列表，并记录在数据源下方；私有地址、IP 字面量和非 HTTPS 地址仍会被拒绝。</li>
        <li><strong>首次播放才探测：</strong>用户选定数据源、线路和集数后，服务端校验媒体域名、HTTPS、MP4/HLS 类型、点播属性和时长一致性，失败线路不会签发播放会话。</li>
        <li><strong>失败自动切换：</strong>播放会话会携带已探测通过的备用线路；播放器遇到致命错误时切换下一条，并上报失败。连续失败会让对应线路从可用列表中移除。</li>
        <li><strong>健康检查：</strong>后台会定期检测数据源接口；接口失败会标记为“接口不可用”，但保留启用以便在修复后自动恢复。</li>
      </ul>
    </section>

    <ConfirmDialog
      :open="Boolean(pendingToggle)"
      :title="toggleDialogTitle"
      :description="toggleDialogDescription"
      :busy="busyAction === 'state'"
      :confirm-label="pendingToggle?.action === 'disable' ? '确认停用' : '启用并检测'"
      :variant="pendingToggle?.action === 'disable' ? 'danger' : 'primary'"
      @update:open="value => { if (!value) closeToggleDialog() }"
      @confirm="confirmToggle"
    />

    <ConfirmDialog
      :open="Boolean(pendingLearnedRemoval)"
      title="移除自动学习域名"
      :description="pendingLearnedRemoval ? '移除「' + pendingLearnedRemoval.host + '」后，该域名不会被当前数据源放行，除非你把它加入手动白名单或重新自动学习。' : ''"
      :busy="busyAction === 'remove-host'"
      confirm-label="移除域名"
      variant="danger"
      @update:open="value => { if (!value) closeLearnedRemovalDialog() }"
      @confirm="confirmRemoveLearnedHost"
    />
  </div>
</template>

<style scoped>
.page-note {
  margin: 7px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.source-metrics {
  margin: 0;
}

.ax-notice.is-error {
  border-color: color-mix(in srgb, var(--danger) 34%, var(--divider));
  background: var(--danger-bg);
  color: var(--danger);
}

.source-form-panel {
  scroll-margin-top: 76px;
}

.source-form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
}

.field-error,
.field-hint {
  font-size: 11px;
  font-weight: 450;
  line-height: 1.5;
}

.field-error {
  color: var(--danger);
}

.field-hint {
  color: var(--text-muted);
}

.source-toggle {
  display: grid;
  gap: 5px;
}

.source-toggle-line {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}

.source-toggle input {
  width: 16px;
  height: 16px;
  accent-color: var(--link);
}

.ax-field input[aria-invalid="true"],
.ax-field textarea[aria-invalid="true"] {
  border-color: var(--danger);
}

.form-error {
  margin: 0;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--danger) 34%, var(--divider));
  border-radius: 10px;
  background: var(--danger-bg);
  color: var(--danger);
  font-size: 12px;
  line-height: 1.55;
}

.source-row {
  align-items: start;
}

.source-copy {
  gap: 5px;
}

.source-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.source-copy .ax-row-meta code {
  max-width: min(720px, 100%);
}

.learned-hosts-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 7px 0 2px;
  border-top: 1px solid var(--divider);
}

.learned-hosts-label {
  flex: 0 0 auto;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.7;
}

.learned-host-list {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.learned-host {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 3px 2px 8px;
  border: 1px solid var(--divider);
  border-radius: 8px;
  background: var(--surface-2);
}

.learned-host code {
  color: var(--text);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.learned-host-remove {
  flex: 0 0 auto;
  padding: 2px 6px;
  font-size: 11px;
  white-space: nowrap;
}

.source-health-error,
.source-health-note {
  margin: 2px 0 0;
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.source-health-error {
  color: var(--danger);
}

.source-health-note {
  color: var(--text-muted);
}

.source-actions {
  align-self: center;
}

.explain-panel {
  background: color-mix(in srgb, var(--surface-2) 36%, var(--surface));
}

.rule-list {
  display: grid;
  gap: 9px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rule-list li {
  position: relative;
  padding-left: 15px;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.65;
}

.rule-list li::before {
  content: "";
  position: absolute;
  top: .68em;
  left: 0;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--link);
}

.rule-list strong {
  color: var(--text);
  font-weight: 650;
}

@media (max-width: 720px) {
  .learned-hosts-row {
    flex-direction: column;
    gap: 4px;
  }

  .source-actions {
    width: 100%;
    justify-content: flex-start;
  }

  .source-actions .app-button {
    flex: 1 1 90px;
  }
}

@media (max-width: 460px) {
  .source-form-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .source-form-actions :deep(.app-button) {
    width: 100%;
  }

  .source-actions .app-button {
    flex: 1 1 100%;
  }
}

@media (pointer: coarse) {
  .learned-host-remove {
    min-height: 32px;
  }

  .source-actions :deep(.app-button),
  .source-form-actions :deep(.app-button) {
    min-height: 42px;
  }
}
</style>
