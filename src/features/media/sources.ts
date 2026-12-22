import { csrfToken } from '../auth/account'
import { isPlaybackResource, read, record, type PlaybackDelivery, type PlaybackResource } from './api'
import { cmsCatalogSelection, type CatalogRoomSeed } from './catalog'

export type WorkPlaybackStatus = 'matched' | 'ambiguous' | 'unmatched' | 'unavailable'
export type SourceHealthStatus = 'unknown' | 'healthy' | 'unavailable'

export interface WorkPlaybackMatch {
  vod_id: string
  title: string
  type_name: string
  year: string
  cover_url: string
  remarks: string
  score: number
}

export interface WorkPlaybackSourceOption {
  source_id: string
  source_name: string
  priority: number
  health_status: SourceHealthStatus
  status: WorkPlaybackStatus
  message: string
  matched?: WorkPlaybackMatch
  candidates: WorkPlaybackMatch[]
  confirmed: boolean
}

export interface WorkPlaybackOptions {
  work_id: string
  sources: WorkPlaybackSourceOption[]
}

export function isUsableWorkSource(source: WorkPlaybackSourceOption): boolean {
  if (source.status === 'matched') return Boolean(source.matched)
  if (source.status === 'ambiguous') return source.candidates.length > 0
  return false
}

export interface WorkPlaybackSourceWork {
  id: string
  source_id: string
  source_name: string
  title: string
  cover_url: string
  description: string
  type_name: string
  year: string
  remarks: string
}

export interface WorkPlaybackEpisode {
  index: number
  name: string
  host: string
  delivery: PlaybackDelivery
}

export interface WorkPlaybackLine {
  name: string
  episode_count: number
  episodes: WorkPlaybackEpisode[]
}

export interface WorkPlaybackSourceDetail {
  source_id: string
  source_name: string
  vod_id: string
  work: WorkPlaybackSourceWork
  lines: WorkPlaybackLine[]
  episode_count: number
}

export interface DynamicPlaybackInput {
  source_id: string
  vod_id: string
  episode_index: number
  line_name: string
}

export interface DynamicPlaybackResult {
  resource: PlaybackResource
  source_id: string
  source_name: string
  line_name: string
  episode_index: number
  episode_name: string
}

const playbackStatuses: readonly string[] = ['matched', 'ambiguous', 'unmatched', 'unavailable']
const healthStatuses: readonly string[] = ['unknown', 'healthy', 'unavailable']

function invalid(label: string): never {
  throw new Error(label + '数据格式无效，请刷新后重试')
}

function stringValue(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') invalid('服务器返回的')
  return value
}

function optionalString(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') invalid('服务器返回的')
  return value
}

function safeInteger(row: Record<string, unknown>, key: string, minimum = 0): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid('服务器返回的数值')
  return value
}

function delivery(value: unknown): PlaybackDelivery {
  if (value === 'mp4' || value === 'hls') return value
  invalid('播放格式')
  return 'mp4'
}

function parseMatch(value: unknown): WorkPlaybackMatch {
  if (!record(value)) invalid('匹配片源')
  const score = value.score
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 1) invalid('匹配度')
  return {
    vod_id: stringValue(value, 'vod_id'),
    title: stringValue(value, 'title'),
    type_name: optionalString(value, 'type_name'),
    year: optionalString(value, 'year'),
    cover_url: optionalString(value, 'cover_url'),
    remarks: optionalString(value, 'remarks'),
    score,
  }
}

function parseSourceOption(value: unknown): WorkPlaybackSourceOption {
  if (!record(value)) invalid('播放数据源')
  const status = stringValue(value, 'status')
  const health = stringValue(value, 'health_status')
  if (!playbackStatuses.includes(status) || !healthStatuses.includes(health)) invalid('播放数据源状态')
  if (!Array.isArray(value.candidates)) invalid('候选片源列表')
  const matched = value.matched === undefined || value.matched === null ? undefined : parseMatch(value.matched)
  const confirmed = value.confirmed
  if (confirmed !== undefined && typeof confirmed !== 'boolean') invalid('确认状态')
  return {
    source_id: stringValue(value, 'source_id'),
    source_name: stringValue(value, 'source_name'),
    priority: safeInteger(value, 'priority', 1),
    health_status: health as SourceHealthStatus,
    status: status as WorkPlaybackStatus,
    message: optionalString(value, 'message'),
    matched,
    candidates: value.candidates.map(parseMatch),
    confirmed: confirmed === true,
  }
}

function parseOptions(value: unknown): WorkPlaybackOptions {
  if (!record(value) || !Array.isArray(value.sources)) invalid('可播放数据源列表')
  return {
    work_id: stringValue(value, 'work_id'),
    sources: value.sources.map(parseSourceOption),
  }
}

function parseSourceWork(value: unknown): WorkPlaybackSourceWork {
  if (!record(value)) invalid('数据源片源信息')
  return {
    id: stringValue(value, 'id'),
    source_id: stringValue(value, 'source_id'),
    source_name: stringValue(value, 'source_name'),
    title: stringValue(value, 'title'),
    cover_url: optionalString(value, 'cover_url'),
    description: optionalString(value, 'description'),
    type_name: optionalString(value, 'type_name'),
    year: optionalString(value, 'year'),
    remarks: optionalString(value, 'remarks'),
  }
}

function parseEpisode(value: unknown): WorkPlaybackEpisode {
  if (!record(value)) invalid('数据源剧集')
  return {
    index: safeInteger(value, 'index'),
    name: stringValue(value, 'name'),
    host: optionalString(value, 'host'),
    delivery: delivery(value.delivery),
  }
}

function parseLine(value: unknown): WorkPlaybackLine {
  if (!record(value) || !Array.isArray(value.episodes)) invalid('数据源线路列表')
  return {
    name: stringValue(value, 'name'),
    episode_count: safeInteger(value, 'episode_count'),
    episodes: value.episodes.map(parseEpisode),
  }
}

function parseSourceDetail(value: unknown): WorkPlaybackSourceDetail {
  if (!record(value) || !Array.isArray(value.lines)) invalid('数据源片源详情')
  return {
    source_id: stringValue(value, 'source_id'),
    source_name: stringValue(value, 'source_name'),
    vod_id: stringValue(value, 'vod_id'),
    work: parseSourceWork(value.work),
    lines: value.lines.map(parseLine),
    episode_count: safeInteger(value, 'episode_count'),
  }
}

function parseDynamicResult(value: unknown): DynamicPlaybackResult {
  if (!record(value) || !isPlaybackResource(value.resource)) invalid('播放准备结果')
  return {
    resource: value.resource,
    source_id: stringValue(value, 'source_id'),
    source_name: stringValue(value, 'source_name'),
    line_name: stringValue(value, 'line_name'),
    episode_index: safeInteger(value, 'episode_index'),
    episode_name: stringValue(value, 'episode_name'),
  }
}

function requestSignal(signal: AbortSignal, timeoutMs: number) {
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
}

export async function loadWorkPlaybackSources(workId: string, signal: AbortSignal): Promise<WorkPlaybackOptions> {
  const response = await fetch('/api/v1/works/' + encodeURIComponent(workId) + '/playback-sources', {
    signal: requestSignal(signal, 20000),
    cache: 'no-store',
  })
  return parseOptions(await read(response))
}

export async function loadWorkPlaybackSourceDetail(
  workId: string,
  sourceId: string,
  vodId: string,
  signal: AbortSignal,
): Promise<WorkPlaybackSourceDetail> {
  const query = new URLSearchParams({ vod_id: vodId })
  const response = await fetch(
    '/api/v1/works/' + encodeURIComponent(workId)
      + '/playback-sources/' + encodeURIComponent(sourceId) + '?' + query,
    { signal: requestSignal(signal, 20000), cache: 'no-store' },
  )
  return parseSourceDetail(await read(response))
}

export async function resolveDefaultCatalogRoomSeed(
  workId: string,
  workTitle: string,
  signal: AbortSignal,
): Promise<CatalogRoomSeed> {
  const options = await loadWorkPlaybackSources(workId, signal)
  const sourceList = options.sources.filter(isUsableWorkSource)
  const source = sourceList.find(item => item.status === 'matched' && item.matched)
    ?? sourceList.find(item => item.status === 'ambiguous' && item.candidates.length > 0)
  const match = source?.status === 'matched' ? source.matched : source?.candidates[0]
  if (!source || !match) {
    throw new Error(options.sources.length
      ? '当前数据源中未找到匹配此作品的片源'
      : '服务端尚未配置可用的 CMS 数据源')
  }
  const detail = await loadWorkPlaybackSourceDetail(workId, source.source_id, match.vod_id, signal)
  const line = detail.lines[0]
  const episode = line?.episodes[0]
  if (!line || !episode) throw new Error('该片源暂无可播放的线路或剧集')
  return {
    workId,
    workTitle,
    selection: cmsCatalogSelection(workId, source.source_id, match.vod_id, episode.index, line.name),
  }
}

export async function confirmWorkPlaybackSource(
  workId: string,
  sourceId: string,
  vodId: string,
  signal: AbortSignal,
): Promise<WorkPlaybackMatch> {
  const response = await fetch(
    '/api/v1/works/' + encodeURIComponent(workId)
      + '/playback-sources/' + encodeURIComponent(sourceId) + '/confirm',
    {
      method: 'POST',
      headers: new Headers({
        'Content-Type': 'application/json',
        'X-CSRF-Token': await csrfToken(signal),
      }),
      body: JSON.stringify({ vod_id: vodId }),
      signal: requestSignal(signal, 20000),
      cache: 'no-store',
    },
  )
  return parseMatch(await read(response))
}

export async function resetWorkPlaybackSource(
  workId: string,
  sourceId: string,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(
    '/api/v1/works/' + encodeURIComponent(workId)
      + '/playback-sources/' + encodeURIComponent(sourceId) + '/confirm',
    {
      method: 'DELETE',
      headers: new Headers({ 'X-CSRF-Token': await csrfToken(signal) }),
      signal: requestSignal(signal, 15000),
      cache: 'no-store',
    },
  )
  await read(response)
}

export async function prepareWorkPlayback(
  workId: string,
  input: DynamicPlaybackInput,
  signal: AbortSignal,
): Promise<DynamicPlaybackResult> {
  const response = await fetch('/api/v1/works/' + encodeURIComponent(workId) + '/playback-items', {
    method: 'POST',
    headers: new Headers({
      'Content-Type': 'application/json',
      'X-CSRF-Token': await csrfToken(signal),
    }),
    body: JSON.stringify(input),
    signal: requestSignal(signal, 120000),
    cache: 'no-store',
  })
  return parseDynamicResult(await read(response))
}
