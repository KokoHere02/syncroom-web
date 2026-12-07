import { ref, watch, type WatchSource } from 'vue'
import { record, message } from '../media/api'
import { spaceRequest } from '../personal/api'

export type Row = Record<string, unknown>
export const object = (value: unknown): Row => {
  if (!record(value)) throw new Error('服务器返回了无效的数据')
  return value
}
export const rows = (value: unknown): Row[] => {
  if (!Array.isArray(value)) throw new Error('服务器返回了无效的列表')
  return value.map(object)
}
export function str(row: Row, key: string) {
  const value = row[key]
  if (typeof value !== 'string') throw new Error('服务器返回的文本无效')
  return value
}
export function num(row: Row, key: string) {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error('服务器返回的数值无效')
  return value
}
export function useData<T>(path: WatchSource<string>, parse: (value: unknown) => T) {
  const data = ref<T>()
  const error = ref('')
  const loading = ref(false)
  const revision = ref(0)
  watch([path, revision], async ([url], _, cleanup) => {
    const controller = new AbortController()
    cleanup(() => controller.abort())
    data.value = undefined
    error.value = ''
    loading.value = !!url
    if (!url) return
    try {
      const result = parse(await spaceRequest(url, 'GET', undefined, controller.signal))
      if (!controller.signal.aborted) data.value = result
    } catch (cause) { if (!controller.signal.aborted) error.value = message(cause) }
    finally { if (!controller.signal.aborted) loading.value = false }
  }, { immediate: true })
  return { data, error, loading, refresh: () => revision.value++ }
}
export function useMutation() {
  const busy = ref(false)
  const feedback = ref('')
  async function run(fn: () => Promise<void>, success = '已保存') {
    if (busy.value) return
    busy.value = true
    feedback.value = ''
    try { await fn(); feedback.value = success }
    catch (cause) { feedback.value = message(cause) }
    finally { busy.value = false }
  }
  return { busy, feedback, run }
}
export const bytes = (n: number) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MiB' : (n / 1073741824).toFixed(2) + ' GiB'
export const date = (n: number) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(n)
export const options = (map: Record<string,string>) => Object.entries(map).map(([value,label]) => ({ value,label }))
export { spaceRequest }
