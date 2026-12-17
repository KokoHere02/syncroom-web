<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useAccountStore } from '../../features/auth/account'
import { message } from '../../features/media/api'
import { date } from '../../features/operations/api'
import {
  decideAdminReport,
  getAdminReport,
  listAdminStaff,
  reportActions,
  reportHistoryLabels,
  reportReasons,
  reportStateTone,
  reportStates,
  type AdminReport,
  type AdminStaffMember,
} from '../../features/admin-content/reports'
import '../../styles/admin-aux.css'

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const report = ref<AdminReport>()
const loading = ref(true)
const error = ref('')
const notice = ref('')
const retry = ref(0)
const action = ref('')
const outcome = ref('')
const note = ref('')
const target = ref('')
const busy = ref(false)
const actionError = ref('')
const staff = ref<AdminStaffMember[]>([])
const staffLoading = ref(true)
const staffError = ref('')

const reportId = computed(() => typeof route.params.id === 'string' ? route.params.id : '')
const isMine = computed(() => !!report.value && report.value.assignee === account.user?.id)
const transferOptions = computed(() => staff.value
  .filter(member => member.id !== account.user?.id)
  .map(member => ({
    value: member.id,
    label: `${member.nickname || member.id} · ${member.role === 'admin' ? '平台管理员' : '运营人员'}`,
  })))
const canOperate = computed(() => isMine.value && ['processing', 'ending'].includes(report.value?.status ?? ''))
const availableActions = computed(() => {
  const current = report.value
  if (!current) return []
  if (current.status === 'open') return ['claim']
  if (!isMine.value) return []
  if (current.status === 'ending') return account.user?.role === 'admin' ? ['end'] : []
  if (current.status !== 'processing') return []
  const actions = ['resolve', 'dismiss', 'transfer', 'duplicate']
  if (current.kind === 'asset') actions.splice(2, 0, 'block', 'takedown')
  if (current.kind === 'room' && account.user?.role === 'admin') actions.push('end')
  return actions
})

const needsOutcome = computed(() => ['resolve', 'dismiss', 'block', 'takedown', 'end', 'duplicate'].includes(action.value))
const needsNote = computed(() => ['block', 'takedown', 'end'].includes(action.value))
const canSubmit = computed(() => {
  if (!action.value) return false
  if (action.value === 'transfer' && !transferOptions.value.some(option => option.value === target.value)) return false
  if (action.value === 'duplicate' && !target.value.trim()) return false
  if (needsOutcome.value && !outcome.value.trim()) return false
  if (needsNote.value && !note.value.trim()) return false
  return true
})

const actionDescription = computed(() => {
  switch (action.value) {
    case 'claim':
      return '领取后，该工单将由你处理，其他运营人员不会重复领取。'
    case 'resolve':
      return '结案后，处理结果会展示给举报人。'
    case 'dismiss':
      return '驳回后，该举报将以“已驳回”结束。'
    case 'block':
      return '禁播被举报版本，并关闭该工单。'
    case 'takedown':
      return '下架被举报作品，并关闭该工单。已签发的播放地址在有效期内仍可能可用。'
    case 'end':
      return '强制结束该房间，成员将转入只读回顾，并关闭工单。'
    case 'transfer':
      return '将工单转交给另一名运营人员或管理员。'
    case 'duplicate':
      return '将当前举报关联到已有主工单，并关闭当前工单。'
    default:
      return ''
  }
})

const evidenceItems = computed(() => {
  const current = report.value
  if (!current) return []
  const items = [
    { label: '举报原因', value: reportReasons[current.reason] || current.reason },
    { label: '对象标识', value: current.targetId || '—', mono: true },
  ]
  if (current.versionId) items.push({ label: '涉及版本', value: current.versionId, mono: true })
  if (current.positionMs > 0) items.push({ label: '视频时间点', value: Math.floor(current.positionMs / 1000) + ' 秒' })
  if (current.eventSeq > 0) items.push({ label: '房间事件序号', value: String(current.eventSeq) })
  return items
})

const targetLink = computed(() => {
  const current = report.value
  if (!current || !current.targetId) return ''
  if (current.kind === 'asset') return '/admin/content/assets/' + encodeURIComponent(current.targetId)
  if (current.kind === 'room' && account.user?.role === 'admin') return '/admin/rooms/' + encodeURIComponent(current.targetId)
  return ''
})

function choose(next: string) {
  actionError.value = ''
  outcome.value = ''
  note.value = ''
  target.value = ''
  action.value = next
}

async function loadStaff(signal: AbortSignal) {
  staffLoading.value = true
  staffError.value = ''
  try {
    const members = await listAdminStaff(signal)
    if (!signal.aborted) staff.value = members
  } catch (cause) {
    if (!signal.aborted) staffError.value = message(cause)
  } finally {
    if (!signal.aborted) staffLoading.value = false
  }
}

async function submit() {
  if (!report.value || !action.value || busy.value || !canSubmit.value) return
  busy.value = true
  actionError.value = ''
  const currentAction = action.value
  try {
    await decideAdminReport(report.value.id, {
      revision: report.value.revision,
      action: currentAction,
      outcome: outcome.value.trim(),
      note: note.value.trim(),
      target: target.value.trim(),
    })
    action.value = ''
    notice.value = reportActions[currentAction] + '成功'
    retry.value++
  } catch (cause) {
    actionError.value = message(cause)
  } finally {
    busy.value = false
  }
}

watch([reportId, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  loading.value = true
  error.value = ''
  void loadStaff(controller.signal)
  try {
    if (!reportId.value) throw new Error('工单编号无效')
    report.value = await getAdminReport(reportId.value, controller.signal)
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <div class="report-back-row">
          <AppButton variant="plain" class="report-back" @click="router.push('/admin/reports')">返回举报队列</AppButton>
          <span aria-hidden="true">/</span>
          <code>{{ reportId }}</code>
        </div>
        <h1>{{ report?.title || '举报详情' }}</h1>
      </div>
      <div class="ax-toolbar" v-if="report">
        <span class="ax-pill" :class="reportStateTone(report.status)">
          {{ reportStates[report.status] || report.status }}
        </span>
        <AppButton variant="plain" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>

    <div v-if="loading" class="ax-state ax-state--center" role="status">正在读取工单详情…</div>
    <div v-else-if="error" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <template v-else-if="report">
      <div class="report-layout">
        <div class="report-main">
          <section class="ax-panel">
            <div class="ax-panel-head">
              <h2>举报内容</h2>
              <span class="ax-pill ax-pill--blue">{{ report.kind === 'asset' ? '内容举报' : '房间举报' }}</span>
            </div>
            <dl class="report-evidence">
              <div v-for="item in evidenceItems" :key="item.label">
                <dt>{{ item.label }}</dt>
                <dd :class="{ 'report-mono': item.mono }">{{ item.value }}</dd>
              </div>
            </dl>
            <div v-if="report.detail" class="report-detail">
              <span>举报说明</span>
              <p>{{ report.detail }}</p>
            </div>
            <div v-if="targetLink" class="report-target-link">
              <AppButton variant="plain" @click="router.push(targetLink)">查看被举报对象</AppButton>
            </div>
          </section>

          <section v-if="report.outcome" class="ax-panel">
            <div class="ax-panel-head">
              <h2>对外处理结果</h2>
            </div>
            <p class="report-result">{{ report.outcome }}</p>
          </section>
        </div>

        <aside class="report-side">
          <section class="ax-panel">
            <div class="ax-panel-head">
              <h2>工单状态</h2>
            </div>
            <dl class="report-summary">
              <div>
                <dt>受理编号</dt>
                <dd class="report-mono">{{ report.id }}</dd>
              </div>
              <div>
                <dt>提交时间</dt>
                <dd>{{ report.createdAtMs > 0 ? date(report.createdAtMs) : '—' }}</dd>
              </div>
              <div>
                <dt>处理人</dt>
                <dd>{{ report.assignee ? (isMine ? '由我处理' : '已分配') : '尚未领取' }}</dd>
              </div>
              <div v-if="report.closedAtMs > 0">
                <dt>结案时间</dt>
                <dd>{{ date(report.closedAtMs) }}</dd>
              </div>
            </dl>
            <div class="report-actions" v-if="availableActions.length">
              <AppButton
                v-for="key in availableActions"
                :key="key"
                :variant="key === 'claim' ? 'primary' : ['block', 'takedown', 'end'].includes(key) ? 'danger' : key === 'dismiss' || key === 'reject' ? 'caution' : 'plain'"
                :disabled="busy"
                @click="choose(key)"
              >{{ reportActions[key] || key }}</AppButton>
            </div>
            <p v-else-if="report.status === 'open'" class="report-hint">领取后可执行处置操作。</p>
            <p v-else-if="!isMine && ['processing', 'ending'].includes(report.status)" class="report-hint">该工单已由其他人员处理。</p>
          </section>

          <section class="ax-panel">
            <div class="ax-panel-head">
              <h2>处理时间线</h2>
            </div>
            <ol class="report-timeline">
              <li>
                <i aria-hidden="true"></i>
                <div>
                  <strong>收到举报</strong>
                  <small>{{ report.createdAtMs > 0 ? date(report.createdAtMs) : '' }}</small>
                </div>
              </li>
              <li v-for="entry in report.history" :key="entry.id">
                <i aria-hidden="true"></i>
                <div>
                  <strong>{{ reportHistoryLabels[entry.action] || entry.action }}</strong>
                  <small>
                    {{ entry.atMs > 0 ? date(entry.atMs) : '' }}
                    <template v-if="entry.actor"> · {{ entry.actor.slice(0, 8) }}</template>
                  </small>
                  <p v-if="entry.note">{{ entry.note }}</p>
                </div>
              </li>
            </ol>
          </section>
        </aside>
      </div>
    </template>

    <ConfirmDialog
      :open="!!action"
      :title="reportActions[action] || '处理举报'"
      :description="actionDescription"
      :busy="busy"
      :disabled="!canSubmit"
      :confirm-label="reportActions[action] || '确认'"
      :variant="['block', 'takedown', 'end'].includes(action) ? 'danger' : action === 'dismiss' ? 'caution' : 'primary'"
      @update:open="value => { if (!value && !busy) action = '' }"
      @confirm="submit"
    >
      <div class="report-dialog">
        <label v-if="action === 'transfer'" class="ax-field">
          接收人员
          <AppSelect
            :value="target"
            :options="transferOptions"
            label="选择接收人员"
            :disabled="busy || staffLoading || !transferOptions.length"
            @select="target = $event"
          />
          <small v-if="staffLoading" class="report-field-hint">正在读取活动员工目录…</small>
          <small v-else-if="staffError" class="report-field-error">{{ staffError }}，请刷新页面后重试。</small>
          <small v-else-if="!transferOptions.length" class="report-field-hint">当前没有可转交的其他活动员工。</small>
        </label>
        <label v-if="action === 'duplicate'" class="ax-field">
          主工单编号
          <input v-model="target" :disabled="busy" maxlength="80" autocomplete="off" placeholder="填写 UUID">
        </label>
        <label v-if="needsOutcome" class="ax-field">
          {{ action === 'duplicate' ? '关联说明' : '给举报人的处理结果' }}
          <textarea v-model="outcome" :disabled="busy" maxlength="500" rows="3" />
        </label>
        <label v-if="needsNote || action !== 'claim'" class="ax-field">
          内部处理说明{{ needsNote ? '（必填）' : '（选填）' }}
          <textarea v-model="note" :disabled="busy" maxlength="500" rows="3" />
        </label>
        <p v-if="actionError" class="report-dialog-error" role="alert">{{ actionError }}</p>
      </div>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.report-back-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-bottom: 3px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.report-back-row code {
  font: 550 10.5px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace;
}

.report-back {
  min-height: 28px;
  padding: 2px 0;
  color: var(--text-muted);
}

.report-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(260px, .8fr);
  align-items: start;
  gap: 16px;
}

.report-main,
.report-side {
  display: grid;
  gap: 16px;
  min-width: 0;
}

.report-evidence,
.report-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
}

.report-evidence div,
.report-summary div {
  min-width: 0;
  padding: 10px 11px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
}

.report-evidence dt,
.report-summary dt {
  color: var(--text-muted);
  font-size: 10.5px;
}

.report-evidence dd,
.report-summary dd {
  margin: 4px 0 0;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.report-mono {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 10.5px !important;
}

.report-detail {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--ax-surface-2, var(--selection));
}

.report-detail span {
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
}

.report-detail p,
.report-result {
  margin: 5px 0 0;
  color: var(--text);
  font-size: 12.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.report-target-link {
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--divider);
}

.report-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 14px;
  padding-top: 13px;
  border-top: 1px solid var(--divider);
}

.report-actions :deep(.app-button) {
  min-height: 34px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 11.5px;
}

.report-hint {
  margin: 11px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.report-timeline {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.report-timeline li {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.report-timeline i {
  flex: none;
  width: 7px;
  height: 7px;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 14%, transparent);
}

.report-timeline li:first-child i {
  background: var(--text-muted);
  box-shadow: none;
}

.report-timeline div {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.report-timeline strong {
  font-size: 12px;
}

.report-timeline small {
  color: var(--text-muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.report-timeline p {
  margin: 3px 0 0;
  color: var(--text);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.report-dialog {
  display: grid;
  gap: 10px;
}

.report-dialog-error {
  margin: 0;
  color: var(--error);
  font-size: 12px;
}

.report-field-hint,
.report-field-error {
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 500;
}

.report-field-error {
  color: var(--error);
}

@media (max-width: 900px) {
  .report-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 520px) {
  .report-evidence,
  .report-summary {
    grid-template-columns: minmax(0, 1fr);
  }

  .report-actions :deep(.app-button) {
    flex: 1 1 130px;
  }
}
</style>
