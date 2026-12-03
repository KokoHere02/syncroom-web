import { computed, reactive, ref, watch } from 'vue'
import { message } from '../media/api'
import { roomWriter, type InviteRules } from './api'

type Field = keyof InviteRules
const fields = ['valid_hours', 'max_uses'] as const

function display(field: Field, value: number) {
  return field === 'max_uses' && value === 0 ? '' : String(value)
}

export function useInviteRules(props: { id: string; rules: InviteRules; seq: number }) {
  const path = '/rooms/' + props.id + '/invite-rules'
  const write = roomWriter()
  const draft = reactive({ valid_hours: '', max_uses: '' })
  const invalid = reactive({ valid_hours: false, max_uses: false })
  const changes: Partial<InviteRules> = {}
  const confirmed = { valid_hours: 0, max_uses: 0 }
  const saving = ref(false)
  const saveError = ref('')
  const valid = computed(() => !invalid.valid_hours && !invalid.max_uses)
  let pending: Promise<void> | undefined

  function sync() {
    for (const field of fields) {
      if (changes[field] === undefined && !invalid[field] && props.seq >= confirmed[field]) {
        draft[field] = display(field, props.rules[field])
      }
    }
  }
  watch(() => [props.rules, props.seq], sync, { immediate: true })

  async function drain() {
    saving.value = true
    saveError.value = ''
    try {
      while (Object.keys(changes).length) {
        const patch = { ...changes }
        const ack = await write(path, patch, AbortSignal.timeout(15000))
        for (const field of fields) {
          if (patch[field] === undefined) continue
          confirmed[field] = ack.seq
          if (changes[field] === patch[field]) delete changes[field]
        }
        sync()
      }
    } catch (cause) {
      saveError.value = message(cause)
      throw cause
    } finally {
      saving.value = false
    }
  }

  function flush() {
    if (!pending && Object.keys(changes).length) {
      pending = drain().finally(() => { pending = undefined })
    }
    return pending ?? Promise.resolve()
  }
  function retry() { void flush().catch(() => { /* The field group displays saveError. */ }) }
  function edit(field: Field, event: Event) {
    const input = event.currentTarget
    if (!(input instanceof HTMLInputElement)) return
    draft[field] = input.value
    invalid[field] = !input.validity.valid
    if (invalid[field]) {
      delete changes[field]
      return
    }
    changes[field] = Number(input.value)
    retry()
  }
  return { draft, invalid, valid, edit, retry, flush, saveError, saving }
}
