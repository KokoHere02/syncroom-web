import { defineStore } from 'pinia'
import { ref } from 'vue'

export type ToastTone = 'error' | 'success' | 'info'

export interface ToastItem {
  id: number
  tone: ToastTone
  title: string
  message: string
  timeout: number
}

interface ToastInput {
  tone?: ToastTone
  title: string
  message?: string
  timeout?: number
}

export const useToastStore = defineStore('toast', () => {
  const items = ref<ToastItem[]>([])
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  let sequence = 0

  function dismiss(id: number) {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    items.value = items.value.filter(item => item.id !== id)
  }

  function push(input: ToastInput) {
    if (items.value.length >= 3) dismiss(items.value[0]!.id)
    const item: ToastItem = {
      id: ++sequence,
      tone: input.tone ?? 'info',
      title: input.title,
      message: input.message ?? '',
      timeout: input.timeout ?? 5500,
    }
    items.value.push(item)
    if (item.timeout > 0) {
      timers.set(item.id, setTimeout(() => dismiss(item.id), item.timeout))
    }
    return item.id
  }

  return { items, push, dismiss }
})
