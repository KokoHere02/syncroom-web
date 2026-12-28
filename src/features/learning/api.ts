import { csrfToken } from '../auth/account'

export type LearningProvider = 'mit_learn' | 'oersi' | 'bilibili'

export interface LearningCatalogEpisode {
  id: string
  itemKey: string
  page: number
  title: string
}

export interface LearningCatalogItem {
  id: string
  collectionId: string
  provider: LearningProvider
  tags: string[]
  title: string
  description: string
  url: string
  imageUrl: string
  resourceType: string
  organization: string
  language: string
  freeStatus: string
  licenseCode: string
  licenseUrl: string
  videoStatus: string
  videoSampleCount: number
  videoSampleUrl: string
  videoEmbedUrl: string
  videoAccess: string
  topics: string[]
  fetchedAtMs: number
  episodeCount: number
  episodes: LearningCatalogEpisode[]
}

export interface LearningCatalogPage {
  items: LearningCatalogItem[]
  total: number
  page: number
  pageSize: number
  availableTags: string[]
}

export interface LearningCatalogFilters {
  q?: string
  tag?: string
  page?: number
  pageSize?: number
}

export class LearningApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export const learningProviderLabels: Record<LearningProvider, string> = {
  mit_learn: 'MIT Learn',
  oersi: 'OERSI',
  bilibili: '哔哩哔哩',
}

export const learningVideoStatusLabels: Record<string, string> = {
  available: '含视频材料',
  unknown: '视频待核实',
  none: '暂无视频材料',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(label: string): never {
  throw new Error(label + '数据格式无效，请刷新后重试')
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(label)
  return value
}

function requireString(row: Record<string, unknown>, key: string, label: string): string {
  const value = row[key]
  if (typeof value !== 'string') invalid(label)
  return value
}

function optionalString(row: Record<string, unknown>, key: string, label: string): string {
  const value = row[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') invalid(label)
  return value
}

function requireInteger(row: Record<string, unknown>, key: string, label: string, minimum = 0): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid(label)
  return value
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) invalid(label)
  const items: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') invalid(label)
    items.push(item)
  }
  return items
}

function parseProvider(value: unknown): LearningProvider {
  if (value === 'mit_learn' || value === 'oersi' || value === 'bilibili') return value
  invalid('学习资源来源')
  return 'mit_learn'
}

function parseResource(value: unknown): LearningCatalogItem {
  const row = requireRecord(value, '学习资源')
  if (!Array.isArray(row.episodes)) invalid('学习分集')
  const episodes = row.episodes.map(parseEpisode)
  const episodeCount = requireInteger(row, 'episode_count', '学习资源', 1)
  if (episodeCount !== episodes.length) invalid('学习资源')
  return {
    id: requireString(row, 'id', '学习资源'),
    collectionId: requireString(row, 'collection_id', '学习资源'),
    provider: parseProvider(row.provider),
    tags: requireStringArray(row.tags, '学习资源标签'),
    title: requireString(row, 'title', '学习资源'),
    description: optionalString(row, 'description', '学习资源'),
    url: requireString(row, 'url', '学习资源'),
    imageUrl: optionalString(row, 'image_url', '学习资源'),
    resourceType: optionalString(row, 'resource_type', '学习资源'),
    organization: optionalString(row, 'organization', '学习资源'),
    language: optionalString(row, 'language', '学习资源'),
    freeStatus: optionalString(row, 'free_status', '学习资源'),
    licenseCode: optionalString(row, 'license_code', '学习资源'),
    licenseUrl: optionalString(row, 'license_url', '学习资源'),
    videoStatus: optionalString(row, 'video_status', '学习资源'),
    videoSampleCount: requireInteger(row, 'video_sample_count', '学习资源'),
    videoSampleUrl: optionalString(row, 'video_sample_url', '学习资源'),
    videoEmbedUrl: optionalString(row, 'video_embed_url', '学习资源'),
    videoAccess: optionalString(row, 'video_access', '学习资源'),
    topics: requireStringArray(row.topics, '学习资源主题'),
    fetchedAtMs: requireInteger(row, 'fetched_at_ms', '学习资源'),
    episodeCount,
    episodes,
  }
}

function parseEpisode(value: unknown): LearningCatalogEpisode {
  const row = requireRecord(value, '学习分集')
  return {
    id: requireString(row, 'id', '学习分集'),
    itemKey: requireString(row, 'item_key', '学习分集'),
    page: requireInteger(row, 'page', '学习分集'),
    title: requireString(row, 'title', '学习分集'),
  }
}

export function learningEpisodeLabel(episode: Pick<LearningCatalogEpisode, 'page' | 'title'>): string {
  return episode.page > 0 ? 'P' + String(episode.page) : episode.title
}

export function mp4URL(value: string): string {
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' || !parsed.pathname.toLowerCase().endsWith('.mp4')) return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

export function isMITOCWResourcePage(value: string): boolean {
  try {
    const parsed = new URL(value)
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
    return parsed.protocol === 'https:' && (host === 'ocw.mit.edu' || host.endsWith('.ocw.mit.edu'))
  } catch {
    return false
  }
}

export async function listLearningResources(
  filters: LearningCatalogFilters,
  signal: AbortSignal,
): Promise<LearningCatalogPage> {
  const query = new URLSearchParams()
  if (filters.q?.trim()) query.set('q', filters.q.trim())
  if (filters.tag && filters.tag !== 'all') query.set('tag', filters.tag)
  if (filters.page && filters.page > 1) query.set('page', String(filters.page))
  if (filters.pageSize) query.set('page_size', String(filters.pageSize))
  const suffix = query.toString()
  const response = await fetch('/api/v1/learning-resources' + (suffix ? '?' + suffix : ''), {
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('学习资源服务暂时不可用，请稍后重试')
  const value: unknown = await response.json()
  const root = requireRecord(value, '学习资源列表')
  if (!Array.isArray(root.items)) invalid('学习资源列表')
  if (!Array.isArray(root.available_tags)) invalid('学习资源标签配置')
  return {
    items: root.items.map(parseResource),
    total: requireInteger(root, 'total', '学习资源列表'),
    page: requireInteger(root, 'page', '学习资源列表', 1),
    pageSize: requireInteger(root, 'page_size', '学习资源列表', 1),
    availableTags: requireStringArray(root.available_tags, '学习资源标签配置'),
  }
}

export async function enterLearningRoom(resourceId: string, signal: AbortSignal): Promise<string> {
  const token = await csrfToken(signal)
  let response: Response
  try {
    response = await fetch('/api/v1/learning-resources/' + encodeURIComponent(resourceId) + '/room', {
      method: 'POST',
      headers: new Headers({ 'X-CSRF-Token': token }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      cache: 'no-store',
    })
  } catch (cause) {
    if (signal.aborted) throw cause
    throw new LearningApiError('连接失败，请检查网络后重试', 0)
  }
  const value: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = isRecord(value) && typeof value.message === 'string' ? value.message : ''
    if (detail) throw new LearningApiError(detail, response.status)
    if (response.status === 404) throw new LearningApiError('观看房间服务未就绪，请稍后重试', 404)
    throw new LearningApiError('暂时无法进入观看房间，请稍后重试', response.status)
  }
  const root = requireRecord(value, '观看房间')
  const roomId = requireString(root, 'room_id', '观看房间')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(roomId)) {
    invalid('观看房间')
  }
  return roomId
}

export async function fetchLearningCollection(
  collectionId: string,
  signal: AbortSignal,
): Promise<LearningCatalogItem> {
  const response = await fetch(
    '/api/v1/learning-resources/collections/' + encodeURIComponent(collectionId),
    { signal, cache: 'no-store' },
  )
  if (!response.ok) {
    if (response.status === 404) throw new LearningApiError('该合集不存在或尚未通过人工复核', 404)
    if (response.status === 400) throw new LearningApiError('合集标识无效', 400)
    throw new LearningApiError('合集信息暂时不可用，请稍后重试', response.status)
  }
  const value: unknown = await response.json().then(
    result => result,
    () => invalid('合集信息'),
  )
  return parseResource(value)
}
