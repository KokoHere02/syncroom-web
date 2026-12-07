import { defineStore } from 'pinia'
import { ref } from 'vue'
import { clearDrafts } from '../notes/drafts'

export type LoginMethod = 'phone' | 'email' | 'username'
export interface Credentials {
  method: LoginMethod
  identifier: string
  password: string
  code?: string
}
interface User {
  id: string
  nickname: string
  role: string
}

function isUser(data: unknown): data is User {
  return typeof data === 'object' && data !== null
    && 'id' in data && typeof data.id === 'string'
    && 'nickname' in data && typeof data.nickname === 'string'
    && 'role' in data && typeof data.role === 'string'
}

export class ContactPasswordRequired extends Error {}
export class RegistrationRequired extends Error {}

async function readError(response: Response) {
  const data: unknown = await response.json().catch(() => null)
  if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') {
    if ('code' in data && data.code === 'CONTACT_PASSWORD_REQUIRED') return new ContactPasswordRequired(data.message)
    if ('code' in data && data.code === 'REGISTRATION_REQUIRED') return new RegistrationRequired(data.message)
    return new Error(data.message)
  }
  return new Error('账号服务暂时不可用，请稍后重试')
}

async function request(path: string, init: RequestInit = {}) {
  try {
    return await fetch('/api/v1' + path, {
      ...init, credentials: 'same-origin', cache: 'no-store',
      signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    })
  } catch {
    throw new Error('连接失败，请检查网络后重试')
  }
}

export async function csrfToken(signal?: AbortSignal) {
  const protection = await request('/auth/csrf', { signal })
  if (!protection.ok) throw await readError(protection)
  const data: unknown = await protection.json()
  if (typeof data !== 'object' || data === null || !('csrf_token' in data) || typeof data.csrf_token !== 'string') {
    throw new Error('无法验证会话，请刷新页面重试')
  }
  return data.csrf_token
}

async function submit(path: string, payload: unknown, signal?: AbortSignal) {
  const token = await csrfToken(signal)
  const response = await request(path, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw await readError(response)
  return response
}

export const useAccountStore = defineStore('account', () => {
  const user = ref<User | null>(null)

  async function remember(id: string | null) {
    try {
      const key = 'syncroom-last-account'
      const previous = localStorage.getItem(key)
      if (previous && previous !== id) await clearDrafts(previous)
      if (id) localStorage.setItem(key,id)
      else localStorage.removeItem(key)
    } catch { /* Storage can be unavailable in private browsing. */ }
  }
  let generation = 0
  async function restore() {
    const current = ++generation
    const response = await request('/me')
    if (current !== generation) return
    if (response.status === 401) {
      const expired = !!user.value
      user.value = null
      if (expired) window.dispatchEvent(new Event('syncroom-session-expired'))
      await remember(null)
      return
    }
    if (!response.ok) throw await readError(response)
    const data: unknown = await response.json()
    if (current !== generation) return
    if (!isUser(data)) throw new Error('无法读取当前账号')
    user.value = data
    await remember(data.id)
  }

  async function login(input: Credentials, signal: AbortSignal) {
    const response = await submit('/auth/login', input, signal)
    const data: unknown = await response.json()
    if (!isUser(data)) throw new Error('无法读取登录结果，请刷新重试')
    generation++
    user.value = data
    await remember(data.id)
  }

  async function register(input: Credentials, nickname: string, signal: AbortSignal) {
    await submit('/auth/register', { ...input, nickname }, signal)
  }

  async function sendCode(method: LoginMethod, identifier: string, purpose: 'register' | 'login', signal: AbortSignal) {
    await submit('/auth/code', { method, identifier, purpose }, signal)
  }

  async function logout() {
    await submit('/auth/logout', {})
    generation++
    user.value = null
  }

  return { user, restore, login, register, logout, sendCode }
})
