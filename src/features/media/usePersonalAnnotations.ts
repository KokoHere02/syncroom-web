import { computed, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { isMark, type Drawing, type Mark } from '../rooms/useRoomAnnotations'

const databaseName = 'syncroom-watch-annotations'
const storeName = 'resources'
const historyLimit = 40

export interface PersonalAnnotationSource {
  actor: string
  resourceId: string
}

export interface PersonalAnnotations {
  key: ComputedRef<string>
  shown: Ref<boolean>
  marks: ShallowRef<Map<string, Mark>>
  loading: Ref<boolean>
  saving: Ref<boolean>
  error: Ref<string>
  canUndo: ComputedRef<boolean>
  canRedo: ComputedRef<boolean>
  create: (drawing: Drawing) => Promise<Mark>
  update: (id: string, drawing: Drawing) => Promise<Mark>
  remove: (id: string) => Promise<void>
  undo: () => Promise<void>
  redo: () => Promise<void>
  reload: () => Promise<void>
}

let database: Promise<IDBDatabase> | undefined

function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开本机批注存储'))
  }).catch(cause => {
    database = undefined
    throw cause
  })
  return database
}

function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  return openDatabase().then(db => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const request = action(tx.objectStore(storeName))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('本机批注存储失败'))
  }))
}

async function readMarks(key: string): Promise<Mark[]> {
  const stored: unknown = await transaction('readonly', store => store.get(key))
  if (stored === undefined) return []
  if (!Array.isArray(stored) || !stored.every(isMark)) throw new Error('本机批注数据格式有误')
  return stored
}

function writeMarks(key: string, marks: Mark[]) {
  return transaction('readwrite', store => store.put(marks, key))
}

function errorText(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

function newID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] ?? 0) & 15 | 64
  bytes[8] = (bytes[8] ?? 0) & 63 | 128
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20),
  ].join('-')
}

function snapshot(marks: ReadonlyMap<string, Mark>) {
  return [...marks.values()].map(cloneMark)
}

function toMap(items: Mark[]) {
  return new Map(items.map(mark => [mark.annotation_id, cloneMark(mark)]))
}

function cloneDrawing(drawing: Drawing): Drawing {
  return {
    kind: drawing.kind,
    color: drawing.color,
    paths: drawing.paths.map(path => [...path]),
    at_ms: drawing.at_ms,
    ...(drawing.end_ms !== undefined ? { end_ms: drawing.end_ms } : {}),
    ...(drawing.text !== undefined ? { text: drawing.text } : {}),
    ...(drawing.caption_color !== undefined ? { caption_color: drawing.caption_color } : {}),
    ...(drawing.caption_position !== undefined
      ? { caption_position: [...drawing.caption_position] }
      : {}),
  }
}

function cloneMark(mark: Mark): Mark {
  return {
    annotation_id: mark.annotation_id,
    author_id: mark.author_id,
    revision: mark.revision,
    ...(mark.drawing ? { drawing: cloneDrawing(mark.drawing) } : {}),
  }
}

export function usePersonalAnnotations(source: () => PersonalAnnotationSource): PersonalAnnotations {
  const shown = ref(true)
  const marks = shallowRef<Map<string, Mark>>(new Map())
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')
  const undoDepth = ref(0)
  const redoDepth = ref(0)
  const canUndo = computed(() => undoDepth.value > 0)
  const canRedo = computed(() => redoDepth.value > 0)
  const key = computed(() => {
    const current = source()
    return current.actor && current.resourceId ? current.actor + '/' + current.resourceId : ''
  })

  let undoStack: Mark[][] = []
  let redoStack: Mark[][] = []
  let generation = 0

  function historyChanged() {
    undoDepth.value = undoStack.length
    redoDepth.value = redoStack.length
  }

  function resetState() {
    marks.value = new Map()
    undoStack = []
    redoStack = []
    historyChanged()
    error.value = ''
  }

  async function load(currentKey = key.value) {
    const token = ++generation
    resetState()
    if (!currentKey) {
      loading.value = false
      return
    }
    loading.value = true
    try {
      const stored = await readMarks(currentKey)
      if (token !== generation || key.value !== currentKey) return
      marks.value = toMap(stored)
      error.value = ''
    } catch (cause) {
      if (token === generation && key.value === currentKey) {
        error.value = '无法读取本机批注：' + errorText(cause, '请刷新后重试')
      }
    } finally {
      if (token === generation) loading.value = false
    }
  }

  watch(key, current => {
    void load(current)
  }, { immediate: true })

  async function commit(resourceKey: string, next: Map<string, Mark>, recordHistory = true) {
    if (!resourceKey) throw new Error('请等待视频就绪')
    saving.value = true
    try {
      const payload = [...next.values()].map(cloneMark)
      await writeMarks(resourceKey, payload)
      if (key.value !== resourceKey) return
      if (recordHistory) {
        undoStack.push(snapshot(marks.value))
        if (undoStack.length > historyLimit) undoStack.shift()
        redoStack = []
      }
      marks.value = toMap(payload)
      error.value = ''
      historyChanged()
    } finally {
      if (key.value === resourceKey) saving.value = false
    }
  }

  async function create(drawing: Drawing) {
    const resourceKey = key.value
    if (!resourceKey) throw new Error('请等待视频就绪')
    const mark: Mark = {
      annotation_id: newID(),
      author_id: source().actor,
      revision: 1,
      drawing: cloneDrawing(drawing),
    }
    const next = new Map(marks.value)
    next.set(mark.annotation_id, mark)
    await commit(resourceKey, next)
    return mark
  }

  async function update(id: string, drawing: Drawing) {
    const resourceKey = key.value
    if (!resourceKey) throw new Error('请等待视频就绪')
    const current = marks.value.get(id)
    if (!current) throw new Error('这条批注已删除')
    const mark: Mark = {
      ...current,
      revision: current.revision + 1,
      drawing: cloneDrawing(drawing),
    }
    const next = new Map(marks.value)
    next.set(id, mark)
    await commit(resourceKey, next)
    return mark
  }

  async function remove(id: string) {
    const resourceKey = key.value
    if (!resourceKey || !marks.value.has(id)) return
    const next = new Map(marks.value)
    next.delete(id)
    await commit(resourceKey, next)
  }

  async function restore(direction: 'undo' | 'redo') {
    const resourceKey = key.value
    if (!resourceKey || loading.value || saving.value) return
    const from = direction === 'undo' ? undoStack : redoStack
    const to = direction === 'undo' ? redoStack : undoStack
    const target = from[from.length - 1]
    if (!target) return
    saving.value = true
    try {
      const payload = target.map(cloneMark)
      await writeMarks(resourceKey, payload)
      if (key.value !== resourceKey) return
      from.pop()
      to.push(snapshot(marks.value))
      if (to.length > historyLimit) to.shift()
      marks.value = toMap(payload)
      error.value = ''
      historyChanged()
    } catch (cause) {
      if (key.value === resourceKey) error.value = '无法保存批注：' + errorText(cause, '请重试')
      throw cause
    } finally {
      if (key.value === resourceKey) saving.value = false
    }
  }

  async function undo() {
    await restore('undo')
  }

  async function redo() {
    await restore('redo')
  }

  return {
    key,
    shown,
    marks,
    loading,
    saving,
    error,
    canUndo,
    canRedo,
    create,
    update,
    remove,
    undo,
    redo,
    reload: () => load(),
  }
}
