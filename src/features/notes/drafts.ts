import { isAnchor, type Anchor, type Mutation } from './api'
import { record } from '../media/api'

export interface Draft {
  id: string
  revision: number
  title: string
  body: string
  anchor: Anchor | null
  mediaTitle: string
  needsAnchor: boolean
  frame?: string
  global?: boolean
  bindingChanged?: boolean
  pending?: Mutation
}
function isDraft(v: unknown): v is Draft {
  if (!record(v) || !['id','title','body','mediaTitle'].every(k => typeof v[k] === 'string')
    || !Number.isSafeInteger(v.revision) || typeof v.needsAnchor !== 'boolean' || !(v.anchor === null || isAnchor(v.anchor))) return false
  const p = v.pending
  return p === undefined || (record(p) && ['POST','PATCH','DELETE'].includes(String(p.method)) && p.id === v.id
    && typeof p.operation_id === 'string' && typeof p.title === 'string' && typeof p.body === 'string'
    && Number.isSafeInteger(p.base_revision) && (p.anchor === undefined || isAnchor(p.anchor)))
}
export const activeDrafts = new Set<string>()
let database: Promise<IDBDatabase> | undefined
function open() {
  database ??= new Promise<IDBDatabase>((resolve,reject) => {
    const req = indexedDB.open('syncroom-private-notes',1)
    req.onupgradeneeded = () => req.result.createObjectStore('drafts')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).catch(cause => { database = undefined; throw cause })
  return database
}
async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const tx = (await open()).transaction('drafts',mode)
  const req = action(tx.objectStore('drafts'))
  return new Promise<T>((resolve,reject) => {
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('草稿存储失败'))
  })
}
export async function loadDraft(key: string) {
  const data: unknown = await transact('readonly', s => s.get(key))
  if (data === undefined || isDraft(data)) return data
  throw new Error('草稿格式有误')
}
export function persistDraft(key: string, draft?: Draft) {
  const value: unknown = draft && JSON.parse(JSON.stringify(draft))
  return value ? transact('readwrite', s => s.put(value,key)) : transact('readwrite', s => s.delete(key))
}
function accountRange(id: string) { return IDBKeyRange.bound(id + '/',id + '/\uffff') }
export async function draftContexts(id: string) {
  const keys = await transact('readonly', s => s.getAllKeys(accountRange(id)))
  const entries = await Promise.all(keys.map(async key => {
    if (typeof key !== 'string') return
    const draft = await loadDraft(key)
    if (draft) return { context: key.slice(id.length + 1), label: draft.title || draft.body.slice(0,60) || '未保存的笔记' }
  }))
  return entries.filter(entry => entry !== undefined)
}
export function draftCount(id: string) { return transact('readonly', s => s.count(accountRange(id))) }
export function clearDrafts(id: string) { return transact('readwrite', s => s.delete(accountRange(id))) }
