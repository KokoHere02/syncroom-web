import { adminRequest } from './api'

export type BilibiliDelivery = 'mp4' | 'hls'

export interface BilibiliPart {
  page: number
  title: string
  durationMs: number
}

export interface BilibiliEpisode {
  bvid: string
  page: number
  title: string
  videoTitle: string
  durationMs: number
  author: string
  coverUrl: string
}

export interface BilibiliSearchItem {
  bvid: string
  title: string
  description: string
  author: string
  coverUrl: string
  durationMs: number
  partCount: number
  parts: BilibiliPart[]
  index: number
  type: string
}

export interface BilibiliSearchPage {
  items: BilibiliSearchItem[]
  page: number
  hasMore: boolean
  total: number
}

export interface BilibiliEpisodeCatalog {
  bvid: string
  page: number
  title: string
  description: string
  author: string
  coverUrl: string
  durationMs: number
  parts: BilibiliPart[]
  collectionTitle: string
  episodes: BilibiliEpisode[]
}

export interface BilibiliPreview extends BilibiliEpisodeCatalog {
  delivery: BilibiliDelivery
  qualityLabel: string
  expiresAtMs: number
  playable: boolean
}

export interface BilibiliImportItem {
  bvid: string
  page: number
  title: string
  episodeTitle: string
  author: string
  durationMs: number
  description: string
  coverUrl: string
}

export interface BilibiliImportResult {
  requested: number
  created: number
  existing: number
  skipped: number
  messages: string[]
}

export interface BilibiliVerification {
  resourceId: string
  playable: boolean
  delivery: BilibiliDelivery
  durationMs: number
  qualityLabel: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(label: string): never {
  throw new Error(label + '数据格式无效，请刷新后重试')
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(label)
  return value
}

function text(row: Record<string, unknown>, key: string, label: string): string {
  const value = row[key]
  if (typeof value !== 'string') invalid(label)
  return value
}

function optionalText(row: Record<string, unknown>, key: string, label: string): string {
  const value = row[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') invalid(label)
  return value
}

function integer(row: Record<string, unknown>, key: string, label: string, minimum = 0): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid(label)
  return value
}

function boolean(row: Record<string, unknown>, key: string, label: string): boolean {
  const value = row[key]
  if (typeof value !== 'boolean') invalid(label)
  return value
}

function stringList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) invalid(label)
  return value.map((item) => {
    if (typeof item !== 'string') invalid(label)
    return item
  })
}

function delivery(value: unknown, label: string): BilibiliDelivery {
  if (value === 'mp4' || value === 'hls') return value
  invalid(label)
  return 'mp4'
}

function parsePart(value: unknown): BilibiliPart {
  const row = record(value, 'B 站分 P')
  return {
    page: integer(row, 'page', 'B 站分 P', 1),
    title: optionalText(row, 'title', 'B 站分 P'),
    durationMs: integer(row, 'duration_ms', 'B 站分 P'),
  }
}

function parseParts(value: unknown): BilibiliPart[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) invalid('B 站分 P')
  return value.map(parsePart)
}

function parseEpisode(value: unknown): BilibiliEpisode {
  const row = record(value, 'B 站分集')
  return {
    bvid: text(row, 'bvid', 'B 站分集'),
    page: integer(row, 'page', 'B 站分集', 1),
    title: optionalText(row, 'title', 'B 站分集'),
    videoTitle: optionalText(row, 'video_title', 'B 站分集'),
    durationMs: integer(row, 'duration_ms', 'B 站分集'),
    author: optionalText(row, 'author', 'B 站分集'),
    coverUrl: optionalText(row, 'cover_url', 'B 站分集'),
  }
}

function parseEpisodes(value: unknown): BilibiliEpisode[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) invalid('B 站分集')
  return value.map(parseEpisode)
}

function fallbackEpisodes(
  bvid: string,
  page: number,
  title: string,
  author: string,
  coverUrl: string,
  durationMs: number,
  parts: readonly BilibiliPart[],
): BilibiliEpisode[] {
  if (!parts.length) {
    return [{
      bvid,
      page,
      title,
      videoTitle: title,
      durationMs,
      author,
      coverUrl,
    }]
  }
  return parts.map(part => ({
    bvid,
    page: part.page,
    title: part.title,
    videoTitle: title,
    durationMs: part.durationMs || (part.page === page ? durationMs : 0),
    author,
    coverUrl,
  }))
}

function parseItem(value: unknown): BilibiliSearchItem {
  const row = record(value, 'B 站搜索结果')
  return {
    bvid: text(row, 'bvid', 'B 站搜索结果'),
    title: text(row, 'title', 'B 站搜索结果'),
    description: optionalText(row, 'description', 'B 站搜索结果'),
    author: optionalText(row, 'author', 'B 站搜索结果'),
    coverUrl: optionalText(row, 'cover_url', 'B 站搜索结果'),
    durationMs: integer(row, 'duration_ms', 'B 站搜索结果'),
    partCount: integer(row, 'part_count', 'B 站搜索结果'),
    parts: parseParts(row.parts),
    index: row.index === undefined ? 0 : integer(row, 'index', 'B 站搜索结果'),
    type: optionalText(row, 'type', 'B 站搜索结果'),
  }
}

export async function searchBilibili(
  keyword: string,
  page: number,
  signal?: AbortSignal,
): Promise<BilibiliSearchPage> {
  const query = new URLSearchParams({ q: keyword.trim(), page: String(page) })
  const value = await adminRequest('/admin/bilibili/search?' + query.toString(), 'GET', undefined, signal, 30_000)
  const root = record(value, 'B 站搜索结果')
  if (!Array.isArray(root.items)) invalid('B 站搜索结果')
  return {
    items: root.items.map(parseItem),
    page: integer(root, 'page', 'B 站搜索结果', 1),
    hasMore: boolean(root, 'has_more', 'B 站搜索结果'),
    total: integer(root, 'total', 'B 站搜索结果'),
  }
}

export async function previewBilibili(url: string, signal?: AbortSignal): Promise<BilibiliPreview> {
  const value = await adminRequest('/admin/bilibili/preview', 'POST', { url: url.trim() }, signal, 60_000)
  const row = record(value, 'B 站链接解析结果')
  return {
    ...parseEpisodeCatalog(row, 'B 站链接解析结果'),
    delivery: delivery(row.delivery, 'B 站链接解析结果'),
    qualityLabel: optionalText(row, 'quality_label', 'B 站链接解析结果'),
    expiresAtMs: integer(row, 'expires_at_ms', 'B 站链接解析结果'),
    playable: boolean(row, 'playable', 'B 站链接解析结果'),
  }
}

export async function fetchBilibiliEpisodes(
  bvid: string,
  page: number,
  signal?: AbortSignal,
): Promise<BilibiliEpisodeCatalog> {
  const value = await adminRequest(
    '/admin/bilibili/episodes',
    'POST',
    { bvid: bvid.trim(), page },
    signal,
    30_000,
  )
  return parseEpisodeCatalog(record(value, 'B 站视频分集'), 'B 站视频分集')
}

function parseEpisodeCatalog(row: Record<string, unknown>, label: string): BilibiliEpisodeCatalog {
  const bvid = text(row, 'bvid', label)
  const page = integer(row, 'page', label, 1)
  const title = optionalText(row, 'title', label)
  const author = optionalText(row, 'author', label)
  const coverUrl = optionalText(row, 'cover_url', label)
  const durationMs = integer(row, 'duration_ms', label)
  const parts = parseParts(row.parts)
  const episodes = parseEpisodes(row.episodes)
  return {
    bvid,
    page,
    title,
    description: optionalText(row, 'description', label),
    author,
    coverUrl,
    durationMs,
    parts,
    collectionTitle: optionalText(row, 'collection_title', label),
    episodes: episodes.length
      ? episodes
      : fallbackEpisodes(bvid, page, title, author, coverUrl, durationMs, parts),
  }
}

export async function importBilibili(
  tags: readonly string[],
  items: readonly BilibiliImportItem[],
  signal?: AbortSignal,
): Promise<BilibiliImportResult> {
  const value = await adminRequest(
    '/admin/learning-resources/import-bilibili',
    'POST',
    {
      tags: [...tags],
      items: items.map(item => ({
        bvid: item.bvid,
        page: item.page,
        title: item.title,
        episode_title: item.episodeTitle,
        author: item.author,
        duration_ms: item.durationMs,
        description: item.description,
        cover_url: item.coverUrl,
      })),
    },
    signal,
    45_000,
  )
  const root = record(value, 'B 站导入结果')
  return {
    requested: integer(root, 'requested', 'B 站导入结果'),
    created: integer(root, 'created', 'B 站导入结果'),
    existing: integer(root, 'existing', 'B 站导入结果'),
    skipped: integer(root, 'skipped', 'B 站导入结果'),
    messages: stringList(root.messages, 'B 站导入结果'),
  }
}

export async function verifyBilibiliPlayback(
  resourceId: string,
  signal?: AbortSignal,
): Promise<BilibiliVerification> {
  const value = await adminRequest(
    '/admin/learning-resources/' + encodeURIComponent(resourceId) + '/verify-playback',
    'POST',
    {},
    signal,
    60_000,
  )
  const row = record(value, 'B 站播放验证结果')
  return {
    resourceId: text(row, 'resource_id', 'B 站播放验证结果'),
    playable: boolean(row, 'playable', 'B 站播放验证结果'),
    delivery: delivery(row.delivery, 'B 站播放验证结果'),
    durationMs: integer(row, 'duration_ms', 'B 站播放验证结果'),
    qualityLabel: optionalText(row, 'quality_label', 'B 站播放验证结果'),
  }
}
