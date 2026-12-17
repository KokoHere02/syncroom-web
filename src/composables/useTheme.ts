import { readonly, ref } from 'vue'

const STORAGE_KEY = 'syncroom-theme'
const isDark = ref(false)

let isInitialized = false
let colorSchemeMedia: MediaQueryList | null = null
let memoryPreference: 'light' | 'dark' | null = null

function storedPreference() {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (value === 'dark' || value === 'light') {
      memoryPreference = value
      return value
    }
    memoryPreference = null
  } catch {
    return memoryPreference
  }
  return null
}

function applyTheme() {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
}

function syncWithSystem(event: MediaQueryListEvent) {
  if (storedPreference()) return
  isDark.value = event.matches
  applyTheme()
}

function syncFromStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY) return
  const preference = storedPreference()
  isDark.value = preference ? preference === 'dark' : Boolean(colorSchemeMedia?.matches)
  applyTheme()
}

function initializeTheme() {
  if (typeof window === 'undefined') return
  if (!colorSchemeMedia && typeof window.matchMedia === 'function') {
    colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)')
    colorSchemeMedia.addEventListener('change', syncWithSystem)
  }
  const preference = storedPreference()
  isDark.value = preference ? preference === 'dark' : Boolean(colorSchemeMedia?.matches)
  applyTheme()
  if (!isInitialized) {
    window.addEventListener('storage', syncFromStorage)
    isInitialized = true
  }
}

export function useTheme() {
  initializeTheme()

  function toggleTheme() {
    isDark.value = !isDark.value
    memoryPreference = isDark.value ? 'dark' : 'light'
    try {
      localStorage.setItem(STORAGE_KEY, isDark.value ? 'dark' : 'light')
    } catch {}
    applyTheme()
  }

  return {
    isDark: readonly(isDark),
    toggleTheme,
  }
}
