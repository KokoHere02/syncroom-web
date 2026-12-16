<script setup lang="ts">
import { ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useAccountStore } from '../auth/account'
import { useData, rows, object, str, num, date, options, spaceRequest, useMutation } from './api'

const props = defineProps<{ staff?: boolean }>()
const account = useAccountStore()
const status = ref('all')
const kind = ref('all')
const cursors = ref([''])
const fromDate = ref('')
const toDate = ref('')
watch([status, kind, fromDate, toDate], () => { cursors.value = [''] }, { flush: 'sync' })
const states: Record<string, string> = {
  open: '待领取',
  processing: '处理中',
  ending: '结束房间待回执',
  closed: '已处理',
  dismissed: '已驳回',
}
const reasons: Record<string, string> = {
  rights: '版权或授权',
  unsafe: '有害内容',
  abuse: '骚扰或不当行为',
  other: '其他',
}
const actions: Record<string, string> = {
  claim: '领取',
  resolve: '结案',
  dismiss: '驳回',
  block: '禁播该版本',
  takedown: '下架作品',
  end: '强制结束房间',
  transfer: '转交',
  duplicate: '关联重复举报',
}
const { data, error, loading, refresh } = useData(
  () => (props.staff ? '/admin' : '/me') + '/reports?status=' + (status.value === 'all' ? '' : status.value)
    + '&kind=' + (kind.value === 'all' ? '' : kind.value)
    + '&cursor=' + (cursors.value.at(-1) || '')
    + (fromDate.value ? '&from_ms=' + Date.parse(fromDate.value + 'T00:00:00+08:00') : '')
    + (toDate.value ? '&to_ms=' + (Date.parse(toDate.value + 'T00:00:00+08:00') + 86400000) : ''),
  v => rows(v).map(x => ({
    id: str(x, 'id'),
    kind: str(x, 'kind'),
    title: str(x, 'title'),
    reason: str(x, 'reason'),
    state: str(x, 'status'),
    outcome: str(x, 'outcome'),
    at: num(x, 'created_at_ms'),
    rev: num(x, 'revision'),
    position: props.staff ? num(x, 'position_ms') : 0,
    seq: props.staff ? num(x, 'event_seq') : 0,
    assignee: props.staff ? str(x, 'assignee') : '',
    detail: props.staff ? str(x, 'detail') : '',
    version: props.staff ? str(x, 'version_id') : '',
  })),
)
const target = ref('')
const revision = ref(0)
const action = ref('')
const outcome = ref('')
const note = ref('')
const transfer = ref('')
const detailId = ref('')
const { data: history, error: historyError, loading: historyLoading } = useData(
  () => detailId.value ? (props.staff ? '/admin' : '/me') + '/reports/' + detailId.value : '',
  v => rows(object(v).history).map(x => ({
    id: num(x, 'id'),
    action: str(x, 'action').split('.')[1] || '',
    at: num(x, 'at_ms'),
    note: typeof x.note === 'string' ? x.note : '',
  })),
)
const { busy, feedback, run } = useMutation()

function choose(id: string, rev: number, what: string) {
  target.value = id
  revision.value = rev
  action.value = what
  note.value = ''
  outcome.value = ''
  transfer.value = ''
  feedback.value = ''
}

function nextPage() {
  const last = data.value?.at(-1)
  if (last) cursors.value.push(last.at + '.' + last.id)
}

function submit() {
  void run(async () => {
    await spaceRequest('/admin/reports/' + target.value + '/actions', 'POST', {
      revision: revision.value,
      action: action.value,
      note: note.value,
      outcome: outcome.value,
      target: transfer.value,
    })
    action.value = ''
    detailId.value = ''
    refresh()
  }, '工单已更新')
}
</script>

<template>
  <section v-if="!staff" class="reports-workspace" aria-label="我的举报">
    <div class="reports-toolbar workspace-stagger-item" :style="{ '--stagger-index': 0 }">
      <div class="reports-filters">
        <div class="report-filter">
          <AppSelect
            label="工单状态"
            :options="options({ all: '全部状态', ...states })"
            :value="status"
            @select="status = $event"
          />
        </div>
        <div class="report-filter">
          <AppSelect
            label="举报对象"
            :options="options({ all: '全部对象', asset: '视频', room: '房间' })"
            :value="kind"
            @select="kind = $event"
          />
        </div>
      </div>
      <AppButton variant="plain" class="refresh-button" @click="refresh">刷新</AppButton>
    </div>

    <div v-if="loading" class="reports-state workspace-stagger-item" :style="{ '--stagger-index': 1 }" role="status">
      正在读取举报记录…
    </div>
    <div
      v-else-if="error"
      class="reports-state reports-state--error workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
      role="alert"
    >
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="refresh">重试</AppButton>
    </div>
    <div
      v-else-if="!data?.length"
      class="reports-state reports-state--empty workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
    >
      <span class="reports-empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M6 21V4"/><path d="M6 5h11l-2 4 2 4H6"/></svg>
      </span>
      <strong>{{ status !== 'all' || kind !== 'all' ? '没有符合条件的举报' : '暂无举报记录' }}</strong>
      <p>{{ status !== 'all' || kind !== 'all' ? '调整筛选条件后再试试。' : '提交举报后，可在这里查看受理进度与处理结果。' }}</p>
    </div>

    <ul v-else class="reports-list">
      <li
        v-for="(r, index) in data"
        :key="r.id"
        class="workspace-stagger-item"
        :style="{ '--stagger-index': Math.min(index + 1, 8) }"
      >
        <article class="report-card">
          <header class="report-head">
            <div class="report-title-wrap">
              <span class="report-kind">{{ r.kind === 'asset' ? '视频' : '房间' }}</span>
              <strong class="report-title">{{ r.title || '未命名对象' }}</strong>
            </div>
            <span class="report-state" :class="'is-' + r.state">{{ states[r.state] || r.state }}</span>
          </header>
          <p class="report-meta">
            <span>{{ date(r.at) }}</span>
            <span class="meta-dot" aria-hidden="true">·</span>
            <span>{{ reasons[r.reason] || r.reason }}</span>
            <span class="meta-dot" aria-hidden="true">·</span>
            <span>受理编号 <code>{{ r.id }}</code></span>
          </p>
          <p v-if="r.outcome" class="report-outcome">
            <span>处理结果</span>{{ r.outcome }}
          </p>
          <div class="report-actions">
            <AppButton
              variant="plain"
              class="history-toggle"
              :aria-expanded="detailId === r.id"
              @click="detailId = detailId === r.id ? '' : r.id"
            >
              {{ detailId === r.id ? '收起记录' : '处理记录' }}
              <svg class="chevron-icon" :class="{ 'is-open': detailId === r.id }" viewBox="0 0 16 16" aria-hidden="true">
                <path d="m4 6 4 4 4-4"/>
              </svg>
            </AppButton>
          </div>
          <Transition name="report-history">
            <div v-if="detailId === r.id" class="report-history">
              <p v-if="historyError" role="alert">{{ historyError }}</p>
              <p v-else-if="historyLoading && !history" class="history-loading">正在读取处理记录…</p>
              <ol v-else>
                <li><i aria-hidden="true"></i><span>{{ date(r.at) }} · 已提交</span></li>
                <li v-for="h in history" :key="h.id">
                  <i aria-hidden="true"></i>
                  <span>{{ date(h.at) }} · {{ actions[h.action] || '房间已结束' }} {{ h.note }}</span>
                </li>
              </ol>
            </div>
          </Transition>
        </article>
      </li>
    </ul>

    <div v-if="cursors.length > 1 || data?.length === 50" class="reports-pager">
      <AppButton v-if="cursors.length > 1" variant="plain" @click="cursors.pop()">上一页</AppButton>
      <AppButton v-if="data?.length === 50" variant="plain" @click="nextPage">下一页</AppButton>
    </div>
  </section>

  <section v-else class="ops-panel">
    <div class="ops-row">
      <AppSelect label="工单状态" :options="options({ all: '全部状态', ...states })" :value="status" @select="status = $event" />
      <AppSelect label="举报对象" :options="options({ all: '全部对象', asset: '视频', room: '房间' })" :value="kind" @select="kind = $event" />
      <label>起始日期<input v-model="fromDate" type="date"></label>
      <label>结束日期<input v-model="toDate" type="date"></label>
      <AppButton variant="plain" @click="refresh">刷新</AppButton>
    </div>
    <p v-if="loading" role="status">正在读取工单…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!data?.length">此页暂无举报。</p>
    <ul class="ops-list">
      <li v-for="r in data" :key="r.id">
        <strong>{{ r.title }} · {{ states[r.state] }}</strong>
        <p class="muted">{{ date(r.at) }} · {{ reasons[r.reason] }} · 受理编号 {{ r.id }}</p>
        <AppButton variant="plain" @click="detailId = detailId === r.id ? '' : r.id">处理记录</AppButton>
        <template v-if="detailId === r.id">
          <p v-if="historyError" role="alert">{{ historyError }}</p>
          <ol v-else>
            <li>{{ date(r.at) }} · 已提交</li>
            <li v-for="h in history" :key="h.id">{{ date(h.at) }} · {{ actions[h.action] || '房间已结束' }} {{ h.note }}</li>
          </ol>
        </template>
        <p>{{ r.detail }} <span v-if="r.position"> · {{ r.position / 1000 }} 秒</span><span v-if="r.seq"> · 房间事件 {{ r.seq }}</span></p>
        <p v-if="r.version" class="muted">举报版本 {{ r.version }}</p>
        <p v-if="r.outcome">处理结果 · {{ r.outcome }}</p>
        <AppButton v-if="r.state === 'open'" variant="plain" @click="choose(r.id, r.rev, 'claim')">领取</AppButton>
        <div v-if="r.assignee === account.user?.id && ['processing', 'ending'].includes(r.state)" class="ops-row">
          <template v-for="(label, key) in actions" :key="key">
            <AppButton
              v-if="key !== 'claim' && (r.state !== 'ending' || key === 'end') && (!['block', 'takedown'].includes(key) || r.kind === 'asset') && (key !== 'end' || r.kind === 'room' && account.user?.role === 'admin')"
              variant="plain"
              @click="choose(r.id, r.rev, key)"
            >{{ label }}</AppButton>
          </template>
        </div>
      </li>
    </ul>
    <div class="ops-row">
      <AppButton v-if="cursors.length > 1" variant="plain" @click="cursors.pop()">上一页</AppButton>
      <AppButton v-if="data?.length === 50" variant="plain" @click="nextPage">下一页</AppButton>
    </div>
    <p v-if="feedback && !action" role="status">{{ feedback }}</p>
    <ConfirmDialog
      :open="!!action"
      :title="actions[action] || '处理举报'"
      :description="'受理编号 ' + target"
      :busy="busy"
      :disabled="action === 'transfer' ? !transfer.trim() : action !== 'claim' && (!outcome.trim() || ['block', 'takedown', 'end'].includes(action) && !note.trim())"
      @update:open="action = $event ? action : ''"
      @confirm="submit"
    >
      <div class="ops-panel">
        <label v-if="action === 'transfer' || action === 'duplicate'">
          {{ action === 'duplicate' ? '主工单编号' : '接收人员账号 ID' }}
          <input v-model="transfer">
        </label>
        <label v-if="!['claim', 'transfer'].includes(action)">给举报人的处理结果<textarea v-model="outcome" maxlength="500" /></label>
        <label v-if="action !== 'claim'">内部处理说明<textarea v-model="note" maxlength="500" /></label>
        <p role="status">{{ feedback }}</p>
      </div>
    </ConfirmDialog>
  </section>
</template>

<style scoped>
.reports-workspace {
  display: grid;
  gap: 13px;
  min-width: 0;
}

.reports-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 10px;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 16px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
}

.reports-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.report-filter {
  display: flex;
  min-width: 0;
}

.report-filter :deep(.select-control) {
  width: 100%;
  min-width: 132px;
  min-height: 36px;
  padding-inline: 12px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card-soft, transparent);
  color: var(--text);
  font-size: 12px;
}

.report-filter :deep(.chevron) { width: 7px; height: 7px; }

.refresh-button {
  flex: none;
  font-size: 12px;
}

.reports-state {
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

.reports-state--error {
  border-color: color-mix(in srgb, var(--error) 24%, var(--ws-border, var(--divider)));
  color: var(--error);
}

.reports-state :deep(.app-button) {
  flex: none;
  min-height: 30px;
  padding: 3px 10px;
  font-size: 11.5px;
}

.reports-state--empty {
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-height: 260px;
  padding: 36px 16px;
  border-style: dashed;
  background: color-mix(in srgb, var(--surface) 60%, transparent);
  text-align: center;
}

.reports-empty-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.reports-empty-icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.reports-state--empty strong {
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
}

.reports-state--empty p {
  max-width: 360px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.reports-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.reports-list > li { min-width: 0; }

.report-card {
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 15px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
  transition: border-color 180ms ease;
}

.report-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.report-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}

.report-kind {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 76%, transparent);
  color: var(--link);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.45;
}

.report-title {
  min-width: 0;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.report-state {
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.5;
  white-space: nowrap;
}

.report-state.is-open {
  background: color-mix(in srgb, var(--review-bg) 88%, transparent);
  color: var(--review-label);
}

.report-state.is-processing,
.report-state.is-ending {
  background: color-mix(in srgb, var(--selection) 80%, transparent);
  color: var(--link);
}

.report-state.is-closed {
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
  color: var(--ink);
}

.report-state.is-dismissed {
  background: color-mix(in srgb, var(--offline-bg) 88%, transparent);
  color: var(--error);
}

.report-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 6px;
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}

.meta-dot { opacity: .6; }

.report-meta code {
  padding: 1px 5px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--selection) 70%, transparent);
  color: var(--text-muted);
  font: 550 10.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow-wrap: anywhere;
}

.report-outcome {
  margin: 9px 0 0;
  padding: 9px 11px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 11px;
  background: var(--ws-card-soft, transparent);
  color: var(--text);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.report-outcome span {
  margin-right: 7px;
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
}

.report-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 58%, transparent);
}

.history-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
}

.chevron-icon {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 180ms var(--ease);
}

.chevron-icon.is-open { transform: rotate(180deg); }

.report-history {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 58%, transparent);
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.report-history ol {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.report-history li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.report-history li i {
  flex: none;
  width: 5px;
  height: 5px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--link);
  opacity: .8;
}

.report-history li:first-child i { background: var(--text-muted); }
.report-history p { margin: 0; }
.report-history [role="alert"] { color: var(--error); }

.history-loading { padding: 3px 0; }

.reports-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.reports-pager :deep(.app-button) { font-size: 12px; }

.report-history-enter-active,
.report-history-leave-active {
  transition: opacity 180ms ease, transform 200ms cubic-bezier(.16, 1, .3, 1);
}

.report-history-enter-from,
.report-history-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (hover: hover) {
  .report-card:hover { border-color: var(--ws-border-strong, var(--divider)); }
}

@media (max-width: 560px) {
  .reports-toolbar { align-items: stretch; }
  .reports-filters { flex: 1 1 100%; }
  .report-filter { flex: 1 1 130px; }
  .report-filter :deep(.select-control) { width: 100%; }
  .refresh-button { flex: 1 1 auto; }
  .report-card { padding: 13px 14px; }
  .report-head { flex-wrap: wrap; }
}

@media (prefers-reduced-motion: reduce) {
  .report-card,
  .chevron-icon,
  .report-history-enter-active,
  .report-history-leave-active { transition: none; }
}
</style>
