<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import FormDialog from '../../components/ui/FormDialog.vue'
import { message } from '../media/api'
import { spaceRequest } from '../operations/api'
import {
  MAX_TERM_NAME_LENGTH,
  type CatalogTerm,
  type CatalogTermKind,
} from './catalogTerms'

interface TermForm {
  id: number
  kind: CatalogTermKind
  name: string
  active: boolean
  sortOrder: number | ''
  revision: number
}

const props = defineProps<{
  open: boolean
  term: CatalogTerm | null
  terms: readonly CatalogTerm[]
  usageCount: number
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: [payload: { message: string; created: boolean; kind: CatalogTermKind }]
}>()

const kindOptions = [
  { value: 'category', label: '分类' },
  { value: 'tag', label: '标签' },
] as const

const nameErrorId = useId()
const form = ref<TermForm>(blankForm())
const replacement = ref('none')
const busy = ref(false)
const nameError = ref('')
const actionError = ref('')
const nameInput = ref<HTMLInputElement | null>(null)
const sortInput = ref<HTMLInputElement | null>(null)
let activeController: AbortController | undefined

const isEditing = computed(() => form.value.id > 0)
const dialogTitle = computed(() => isEditing.value ? '编辑词条' : '新增词条')
const submitLabel = computed(() => isEditing.value ? '保存' : '创建')
const showMigration = computed(() => isEditing.value && !form.value.active && props.usageCount > 0)
const replacementOptions = computed(() => [
  { value: 'none', label: '保留原绑定' },
  ...props.terms
    .filter(term => term.active && term.kind === form.value.kind && term.id !== form.value.id)
    .map(term => ({ value: String(term.id), label: term.name })),
])

function blankForm(): TermForm {
  return {
    id: 0,
    kind: 'category',
    name: '',
    active: true,
    sortOrder: 0,
    revision: 0,
  }
}

function resetForm() {
  activeController?.abort()
  activeController = undefined
  busy.value = false
  nameError.value = ''
  actionError.value = ''
  replacement.value = 'none'
  const term = props.term
  form.value = term
    ? {
        id: term.id,
        kind: term.kind,
        name: term.name,
        active: term.active,
        sortOrder: term.sortOrder,
        revision: term.revision,
      }
    : blankForm()
}

function updateOpen(value: boolean) {
  if (busy.value) return
  emit('update:open', value)
}

function selectKind(value: string) {
  if (value === 'category' || value === 'tag') {
    form.value.kind = value
    actionError.value = ''
  }
}

watch(
  () => [props.open, props.term?.id] as const,
  ([open]) => {
    if (open) resetForm()
  },
)

watch(() => form.value.name, () => {
  if (nameError.value) nameError.value = ''
})

watch(() => form.value.active, () => {
  if (actionError.value) actionError.value = ''
})

onUnmounted(() => activeController?.abort())

async function submit() {
  if (busy.value) return
  nameError.value = ''
  actionError.value = ''
  const name = form.value.name.trim().replace(/\s+/g, ' ')
  if (!name) {
    nameError.value = '请填写词条名称'
    await nextTick()
    nameInput.value?.focus()
    return
  }
  if ([...name].length > MAX_TERM_NAME_LENGTH) {
    nameError.value = `词条名称不能超过 ${MAX_TERM_NAME_LENGTH} 个字符`
    await nextTick()
    nameInput.value?.focus()
    return
  }
  const sortOrder = form.value.sortOrder
  if (typeof sortOrder !== 'number' || !Number.isSafeInteger(sortOrder)) {
    actionError.value = '排序需为整数'
    await nextTick()
    sortInput.value?.focus()
    return
  }

  const editing = isEditing.value
  const payload = {
    id: form.value.id,
    kind: form.value.kind,
    name,
    active: form.value.active,
    revision: form.value.revision,
    sort_order: sortOrder,
    replacement_id: showMigration.value && replacement.value !== 'none'
      ? Number(replacement.value)
      : 0,
  }

  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  busy.value = true
  try {
    await spaceRequest('/admin/terms', 'POST', payload, controller.signal)
    if (controller.signal.aborted) return
    emit('update:open', false)
    emit('saved', {
      message: editing ? `“${name}”已保存` : `已创建“${name}”`,
      created: !editing,
      kind: form.value.kind,
    })
  } catch (cause) {
    if (!controller.signal.aborted) actionError.value = message(cause)
  } finally {
    if (activeController === controller) {
      busy.value = false
      activeController = undefined
    }
  }
}
</script>

<template>
  <FormDialog
    :open="open"
    :title="dialogTitle"
    :busy="busy"
    :submit-label="submitLabel"
    @update:open="updateOpen"
    @submit="submit"
  >
    <div class="term-form">
      <label class="form-field">
        <span class="field-label">词条名称 <em aria-hidden="true">*</em></span>
        <input
          ref="nameInput"
          v-model="form.name"
          class="admin-input"
          type="text"
          :maxlength="MAX_TERM_NAME_LENGTH"
          autocomplete="off"
          :disabled="busy"
          :aria-invalid="nameError ? 'true' : undefined"
          :aria-describedby="nameError ? nameErrorId : undefined"
          :placeholder="form.kind === 'category' ? '例如：计算机科学' : '例如：考研复试'"
        />
      </label>
      <p v-if="nameError" :id="nameErrorId" class="field-error" role="alert">{{ nameError }}</p>

      <div class="term-form-grid">
        <div class="form-field">
          <span class="field-label">类型</span>
          <AppSelect
            label="词条类型"
            :value="form.kind"
            :options="kindOptions"
            :disabled="isEditing || busy"
            @select="selectKind"
          />
        </div>
        <label class="form-field">
          <span class="field-label">排序</span>
          <input
            ref="sortInput"
            v-model.number="form.sortOrder"
            class="admin-input"
            type="number"
            step="1"
            inputmode="numeric"
            :disabled="busy"
          />
        </label>
      </div>

      <label class="active-toggle">
        <input v-model="form.active" type="checkbox" :disabled="busy" />
        <span>启用词条</span>
      </label>

      <div v-if="showMigration" class="migration-box">
        <div class="form-field">
          <span class="field-label">
            停用后的引用
            <small>{{ usageCount }} 部作品</small>
          </span>
          <AppSelect
            label="停用后的引用"
            :value="replacement"
            :options="replacementOptions"
            :disabled="busy"
            @select="replacement = $event"
          />
        </div>
      </div>

      <p v-if="actionError" class="form-alert" role="alert">{{ actionError }}</p>
    </div>
  </FormDialog>
</template>

<style scoped>
.term-form {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.form-field {
  display: grid;
  gap: 6px;
  min-width: 0;
  color: var(--text-soft);
  font-size: 12px;
  font-weight: 650;
}

.field-label {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 5px;
  line-height: 1.45;
}

.field-label em {
  color: var(--danger);
  font-style: normal;
}

.field-label small {
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 500;
}

.term-form-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 132px;
  gap: 12px;
}

.term-form :deep(.select-control) {
  width: 100%;
  min-width: 0;
  min-height: 38px;
  padding: 0 11px;
  border-radius: 12px;
  background: var(--input-bg);
  font-size: 13px;
}

.active-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.active-toggle input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--link);
}

.migration-box {
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--warn) 28%, var(--divider));
  border-radius: 12px;
  background: color-mix(in srgb, var(--warn-bg) 55%, var(--surface));
}

.migration-box .field-label small {
  margin-left: auto;
  color: var(--warn);
  font-weight: 600;
}

.field-error,
.form-alert {
  margin: -7px 0 0;
  color: var(--danger);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.form-alert {
  margin: 0;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--danger) 32%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger-bg) 54%, var(--surface));
}

@media (max-width: 420px) {
  .term-form-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .term-form .admin-input,
  .term-form :deep(.select-control) {
    font-size: 16px;
  }
}

@media (pointer: coarse) {
  .term-form .admin-input,
  .term-form :deep(.select-control) {
    min-height: 44px;
  }

  .active-toggle input {
    width: 18px;
    height: 18px;
  }
}
</style>
