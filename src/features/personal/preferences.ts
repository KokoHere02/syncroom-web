import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useAccountStore } from '../auth/account'
import { message, record } from '../media/api'
import { SpaceError, spaceRequest } from './api'

interface Settings { volume_percent: number; show_annotations: boolean; message_notifications: boolean }
interface Response extends Settings { revision: number }
const defaults: Settings = { volume_percent: 100, show_annotations: true, message_notifications: true }
function parse(v: unknown): Response {
  if (!record(v) || typeof v.volume_percent !== 'number' || v.volume_percent < 0 || v.volume_percent > 100
    || !Number.isInteger(v.volume_percent) || typeof v.show_annotations !== 'boolean'
    || typeof v.message_notifications !== 'boolean' || typeof v.revision !== 'number' || !Number.isSafeInteger(v.revision)) throw new Error('偏好设置格式无效')
  return { volume_percent: v.volume_percent, show_annotations: v.show_annotations,
    message_notifications: v.message_notifications, revision: v.revision }
}
export const usePreferences = defineStore('preferences', () => {
  const account = useAccountStore()
  const saved = ref<Response>({ ...defaults, revision: 0 })
  const pending = ref<Partial<Settings>>({})
  const settings = computed(() => ({ ...saved.value, ...pending.value }))
  const status = ref('')
  const ready = ref(false)
  let ctrl = new AbortController()
  let saving = false
  let timer: number | undefined

  async function load() {
    const signal = ctrl.signal
    try {
      const data = parse(await spaceRequest('/me/preferences','GET',undefined,signal))
      if (!signal.aborted && data.revision >= saved.value.revision) { saved.value = data; ready.value = true; status.value = '' }
    } catch (e) { if (!signal.aborted) status.value = message(e) }
  }
  async function save() {
    if (!account.user || saving) return
    const signal = ctrl.signal
    saving = true
    try {
      if (!ready.value) { await load(); if (!ready.value || signal.aborted) return }
      while (Object.keys(pending.value).length && !signal.aborted) {
        const change = { ...pending.value }
        let result: unknown
        try { result = await spaceRequest('/me/preferences','PATCH',{ ...change,revision:saved.value.revision },signal) }
        catch (e) {
          if (!(e instanceof SpaceError) || e.status !== 409) throw e
          const latest = parse(await spaceRequest('/me/preferences','GET',undefined,signal))
          result = await spaceRequest('/me/preferences','PATCH',{ ...change,revision:latest.revision },signal)
        }
        if (signal.aborted) return
        saved.value = parse(result)
        for (const key of ['volume_percent','show_annotations','message_notifications'] as const) {
          if (change[key] === pending.value[key]) delete pending.value[key]
        }
      }
      if (!signal.aborted) status.value = '偏好已保存'
    } catch (e) { if (!signal.aborted) status.value = '仅本次生效。' + message(e) }
    finally { if (!signal.aborted) saving = false }
  }
  function change(value: Partial<Settings>) {
    Object.assign(pending.value,value)
    status.value = '正在保存…'
    clearTimeout(timer)
    timer = window.setTimeout(save,300)
  }
  watch(() => account.user?.id, id => {
    ctrl.abort(); ctrl = new AbortController(); clearTimeout(timer)
    saving = false; ready.value = false; saved.value = { ...defaults, revision:0 }; pending.value = {}; status.value = ''
    if (id) void load()
  }, { immediate:true, flush:'sync' })
  async function retry() { if (Object.keys(pending.value).length) await save(); else await load() }
  function refresh() {
    if (account.user && ready.value && !saving && !Object.keys(pending.value).length) void load()
  }
  return { settings, ready, status, change, retry, refresh }
})
