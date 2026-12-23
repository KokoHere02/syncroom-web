import { adminRequest, type AdminCursorPage } from './api'

export type AdminPlaybackKind = 'upload' | 'external' | 'peer'
export type AdminPlaybackResourceStatus = 'draft' | 'probing' | 'ready' | 'degraded' | 'unavailable' | 'blocked'
export type AdminPlaybackSourceStatus = 'candidate' | 'ready' | 'degraded' | 'unavailable' | 'blocked'
export type AdminPlaybackVisibility = 'public' | 'unlisted'
export type AdminPlaybackRightsStatus = 'pending' | 'verified' | 'restricted' | 'own'
export type AdminPlaybackDelivery = 'mp4' | 'hls'
export type AdminPlaybackCMSSourceHealth = 'unknown' | 'healthy' | 'unavailable'

export interface AdminPlaybackResource {
  id: string
  kind: AdminPlaybackKind
  title: string
  description: string
  cover_url: string
  duration_ms: number
  status: AdminPlaybackResourceStatus
  visibility: AdminPlaybackVisibility
  rights_status: AdminPlaybackRightsStatus
  license_code: string
  license_url: string
  attribution: string
  source_page_url: string
  provider: string
  delivery: AdminPlaybackDelivery | ''
  cms_source_id: string
  cms_source_name: string
  revision: number
  created_at_ms: number
  updated_at_ms: number
}

export interface AdminPlaybackSource {
  id: string
  provider: string
  delivery: AdminPlaybackDelivery
  variant_label: string
  width: number
  height: number
  bitrate_kbps: number
  duration_ms: number
  status: AdminPlaybackSourceStatus
  priority: number
  last_probe_at_ms: number
  last_ok_at_ms: number
  last_error_code: string
}

export interface AdminPlaybackResourceDetail extends AdminPlaybackResource {
  sources: AdminPlaybackSource[]
}

export interface AdminPlaybackResourceFilters {
  q?: string
  status?: string
  provider?: string
  cursor?: string
  limit?: number
}

export interface AdminPlaybackCMSSource {
  id: string
  name: string
  base_url: string
  media_hosts: string[]
  auto_learn_hosts: boolean
  learned_hosts: string[]
  priority: number
  enabled: boolean
  health_status: AdminPlaybackCMSSourceHealth
  last_probe_at_ms: number
  last_ok_at_ms: number
  last_error_code: string
  last_error_message: string
  consecutive_failures: number
  created_at_ms: number
  updated_at_ms: number
}

export interface AdminPlaybackCMSSourceInput {
  name: string
  base_url: string
  media_hosts: string[]
  auto_learn_hosts: boolean
  priority: number
}

export interface AdminCMSSourceFailure {
  source_id: string
  source_name: string
  code: string
  message: string
}

export interface AdminCMSWork {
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

export interface AdminCMSEpisode {
  index: number
  name: string
  host: string
  delivery: AdminPlaybackDelivery
}

export interface AdminCMSLine {
  name: string
  episode_count: number
  episodes: AdminCMSEpisode[]
}

export interface AdminCMSItem {
  work: AdminCMSWork
  lines: AdminCMSLine[]
}

export interface AdminCMSSearchResult {
  configured: boolean
  label: string
  items: AdminCMSWork[]
  failed_sources: AdminCMSSourceFailure[]
  page: number
  page_count: number
  total: number
}

export interface AdminCMSImportFailure {
  episode_index: number
  episode_name: string
  message: string
}

export interface AdminCMSImportResult {
  items: AdminPlaybackResourceDetail[]
  failures: AdminCMSImportFailure[]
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

function requiredString(row: Record<string, unknown>, key: string): string {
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

function requiredIdentifier(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (typeof value === 'string' && value) return value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  invalid('服务器返回的标识')
  return ''
}

function requiredBoolean(row: Record<string, unknown>, key: string): boolean {
  const value = row[key]
  if (typeof value !== 'boolean') invalid('服务器返回的布尔值')
  return value
}

function requiredStringArray(row: Record<string, unknown>, key: string): string[] {
  const value = row[key]
  if (!Array.isArray(value)) invalid('服务器返回的字符串列表')
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') invalid('服务器返回的字符串列表')
    result.push(item)
  }
  return result
}

function safeInteger(row: Record<string, unknown>, key: string, minimum = 0): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid('服务器返回的数值')
  return value
}

function optionalSafeInteger(row: Record<string, unknown>, key: string, minimum = 0, fallback = 0): number {
  const value = row[key]
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid('服务器返回的数值')
  return value
}

function parseKind(value: unknown): AdminPlaybackKind {
  if (value === 'upload' || value === 'external' || value === 'peer') return value
  invalid('播放资源类型')
  return 'external'
}

function parseResourceStatus(value: unknown): AdminPlaybackResourceStatus {
  if (value === 'draft' || value === 'probing' || value === 'ready' || value === 'degraded' || value === 'unavailable' || value === 'blocked') return value
  invalid('播放资源状态')
  return 'draft'
}

function parseSourceStatus(value: unknown): AdminPlaybackSourceStatus {
  if (value === 'candidate' || value === 'ready' || value === 'degraded' || value === 'unavailable' || value === 'blocked') return value
  invalid('播放线路状态')
  return 'candidate'
}

function parseVisibility(value: unknown): AdminPlaybackVisibility {
  if (value === 'public' || value === 'unlisted') return value
  invalid('播放资源可见范围')
  return 'unlisted'
}

function parseRightsStatus(value: unknown): AdminPlaybackRightsStatus {
  if (value === 'pending' || value === 'verified' || value === 'restricted' || value === 'own') return value
  invalid('播放资源许可状态')
  return 'pending'
}

function parseDelivery(value: unknown): AdminPlaybackDelivery {
  if (value === 'mp4' || value === 'hls') return value
  invalid('播放线路格式')
  return 'mp4'
}

function parseOptionalResourceDelivery(value: unknown): AdminPlaybackDelivery | '' {
  if (value === undefined || value === null || value === '') return ''
  return parseDelivery(value)
}

function parseCMSSourceHealth(value: unknown): AdminPlaybackCMSSourceHealth {
  if (value === 'unknown' || value === 'healthy' || value === 'unavailable') return value
  invalid('CMS 数据源健康状态')
  return 'unknown'
}

function parseResource(row: Record<string, unknown>): AdminPlaybackResource {
  return {
    id: requiredIdentifier(row, 'id'),
    kind: parseKind(row.kind),
    title: requiredString(row, 'title'),
    description: optionalString(row, 'description'),
    cover_url: optionalString(row, 'cover_url'),
    duration_ms: safeInteger(row, 'duration_ms'),
    status: parseResourceStatus(row.status),
    visibility: parseVisibility(row.visibility),
    rights_status: parseRightsStatus(row.rights_status),
    license_code: optionalString(row, 'license_code'),
    license_url: optionalString(row, 'license_url'),
    attribution: optionalString(row, 'attribution'),
    source_page_url: optionalString(row, 'source_page_url'),
    provider: optionalString(row, 'provider'),
    delivery: parseOptionalResourceDelivery(row.delivery),
    cms_source_id: optionalString(row, 'cms_source_id'),
    cms_source_name: optionalString(row, 'cms_source_name'),
    revision: safeInteger(row, 'revision', 1),
    created_at_ms: optionalSafeInteger(row, 'created_at_ms'),
    updated_at_ms: optionalSafeInteger(row, 'updated_at_ms'),
  }
}

function parseSource(value: unknown): AdminPlaybackSource {
  const row = requireRecord(value, '播放线路')
  return {
    id: requiredIdentifier(row, 'id'),
    provider: requiredString(row, 'provider'),
    delivery: parseDelivery(row.delivery),
    variant_label: optionalString(row, 'variant_label'),
    width: optionalSafeInteger(row, 'width'),
    height: optionalSafeInteger(row, 'height'),
    bitrate_kbps: optionalSafeInteger(row, 'bitrate_kbps'),
    duration_ms: optionalSafeInteger(row, 'duration_ms'),
    status: parseSourceStatus(row.status),
    priority: optionalSafeInteger(row, 'priority', 0, 100),
    last_probe_at_ms: optionalSafeInteger(row, 'last_probe_at_ms'),
    last_ok_at_ms: optionalSafeInteger(row, 'last_ok_at_ms'),
    last_error_code: optionalString(row, 'last_error_code'),
  }
}

function parseResourceDetail(value: unknown): AdminPlaybackResourceDetail {
  const row = requireRecord(value, '播放资源详情')
  if (!Array.isArray(row.sources)) invalid('播放线路列表')
  return {
    ...parseResource(row),
    sources: row.sources.map(parseSource),
  }
}

function parseResourcePage(value: unknown): AdminCursorPage<AdminPlaybackResource> {
  const row = requireRecord(value, '播放资源列表')
  if (!Array.isArray(row.items)) invalid('播放资源列表')
  const next = row.next_cursor
  if (next !== undefined && next !== null && typeof next !== 'string') invalid('分页游标')
  return {
    items: row.items.map(item => parseResource(requireRecord(item, '播放资源'))),
    nextCursor: typeof next === 'string' ? next : '',
  }
}

function parseCMSSource(value: unknown): AdminPlaybackCMSSource {
  const row = requireRecord(value, 'CMS 数据源')
  const priority = safeInteger(row, 'priority', 1)
  if (priority > 10000) invalid('CMS 数据源优先级')
  return {
    id: requiredIdentifier(row, 'id'),
    name: requiredString(row, 'name'),
    base_url: requiredString(row, 'base_url'),
    media_hosts: requiredStringArray(row, 'media_hosts'),
    auto_learn_hosts: requiredBoolean(row, 'auto_learn_hosts'),
    learned_hosts: requiredStringArray(row, 'learned_hosts'),
    priority,
    enabled: requiredBoolean(row, 'enabled'),
    health_status: parseCMSSourceHealth(row.health_status),
    last_probe_at_ms: optionalSafeInteger(row, 'last_probe_at_ms'),
    last_ok_at_ms: optionalSafeInteger(row, 'last_ok_at_ms'),
    last_error_code: optionalString(row, 'last_error_code'),
    last_error_message: optionalString(row, 'last_error_message'),
    consecutive_failures: optionalSafeInteger(row, 'consecutive_failures'),
    created_at_ms: optionalSafeInteger(row, 'created_at_ms'),
    updated_at_ms: optionalSafeInteger(row, 'updated_at_ms'),
  }
}

function parseCMSSourceList(value: unknown): AdminPlaybackCMSSource[] {
  const row = requireRecord(value, 'CMS 数据源列表')
  if (!Array.isArray(row.items)) invalid('CMS 数据源列表')
  return row.items.map(parseCMSSource)
}

function parseCMSSourceFailure(value: unknown): AdminCMSSourceFailure {
  const row = requireRecord(value, 'CMS 数据源失败项')
  return {
    source_id: requiredIdentifier(row, 'source_id'),
    source_name: requiredString(row, 'source_name'),
    code: requiredString(row, 'code'),
    message: requiredString(row, 'message'),
  }
}

function parseCMSWork(value: unknown): AdminCMSWork {
  const row = requireRecord(value, 'CMS 片源')
  return {
    id: requiredIdentifier(row, 'id'),
    source_id: requiredIdentifier(row, 'source_id'),
    source_name: requiredString(row, 'source_name'),
    title: requiredString(row, 'title'),
    cover_url: optionalString(row, 'cover_url'),
    description: optionalString(row, 'description'),
    type_name: optionalString(row, 'type_name'),
    year: optionalString(row, 'year'),
    remarks: optionalString(row, 'remarks'),
  }
}

function parseCMSEpisode(value: unknown): AdminCMSEpisode {
  const row = requireRecord(value, 'CMS 剧集')
  return {
    index: safeInteger(row, 'index'),
    name: requiredString(row, 'name'),
    host: optionalString(row, 'host'),
    delivery: parseDelivery(row.delivery),
  }
}

function parseCMSLine(value: unknown): AdminCMSLine {
  const row = requireRecord(value, 'CMS 播放线路')
  if (!Array.isArray(row.episodes)) invalid('CMS 剧集列表')
  return {
    name: requiredString(row, 'name'),
    episode_count: safeInteger(row, 'episode_count'),
    episodes: row.episodes.map(parseCMSEpisode),
  }
}

function parseCMSSearchResult(value: unknown): AdminCMSSearchResult {
  const row = requireRecord(value, 'CMS 搜索结果')
  if (!Array.isArray(row.items) || !Array.isArray(row.failed_sources) || typeof row.configured !== 'boolean') invalid('CMS 搜索结果')
  return {
    configured: row.configured,
    label: optionalString(row, 'label'),
    items: row.items.map(parseCMSWork),
    failed_sources: row.failed_sources.map(parseCMSSourceFailure),
    page: optionalSafeInteger(row, 'page'),
    page_count: optionalSafeInteger(row, 'page_count'),
    total: optionalSafeInteger(row, 'total'),
  }
}

function parseCMSItem(value: unknown): AdminCMSItem {
  const row = requireRecord(value, 'CMS 片源详情')
  if (!Array.isArray(row.lines)) invalid('CMS 播放线路')
  return {
    work: parseCMSWork(row.work),
    lines: row.lines.map(parseCMSLine),
  }
}

function parseCMSImportFailure(value: unknown): AdminCMSImportFailure {
  const row = requireRecord(value, 'CMS 导入失败项')
  return {
    episode_index: safeInteger(row, 'episode_index'),
    episode_name: optionalString(row, 'episode_name'),
    message: requiredString(row, 'message'),
  }
}

function parseCMSImportResult(value: unknown): AdminCMSImportResult {
  const row = requireRecord(value, 'CMS 导入结果')
  if (!Array.isArray(row.items) || !Array.isArray(row.failures)) invalid('CMS 导入结果')
  return {
    items: row.items.map(parseResourceDetail),
    failures: row.failures.map(parseCMSImportFailure),
  }
}

function queryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  for (const key of Object.keys(params)) {
    const value = params[key]
    if (value === undefined || value === '') continue
    query.set(key, String(value))
  }
  const result = query.toString()
  return result ? '?' + result : ''
}

export async function fetchAdminPlaybackCMSSources(signal: AbortSignal): Promise<AdminPlaybackCMSSource[]> {
  return parseCMSSourceList(await adminRequest('/admin/playback-cms/sources', 'GET', undefined, signal, 35000))
}

export async function createAdminPlaybackCMSSource(
  input: AdminPlaybackCMSSourceInput,
  signal: AbortSignal,
): Promise<AdminPlaybackCMSSource> {
  return parseCMSSource(await adminRequest('/admin/playback-cms/sources', 'POST', input, signal, 35000))
}

export async function updateAdminPlaybackCMSSource(
  sourceId: string,
  input: AdminPlaybackCMSSourceInput,
  signal: AbortSignal,
): Promise<AdminPlaybackCMSSource> {
  const path = '/admin/playback-cms/sources/' + encodeURIComponent(sourceId)
  return parseCMSSource(await adminRequest(path, 'PATCH', input, signal, 35000))
}

export async function setAdminPlaybackCMSSourceState(
  sourceId: string,
  action: 'disable' | 'enable',
  signal: AbortSignal,
): Promise<AdminPlaybackCMSSource> {
  const path = '/admin/playback-cms/sources/' + encodeURIComponent(sourceId) + '/state'
  return parseCMSSource(await adminRequest(path, 'POST', { action }, signal, 35000))
}

export async function probeAdminPlaybackCMSSource(sourceId: string, signal: AbortSignal): Promise<AdminPlaybackCMSSource> {
  const path = '/admin/playback-cms/sources/' + encodeURIComponent(sourceId) + '/probe'
  return parseCMSSource(await adminRequest(path, 'POST', undefined, signal, 35000))
}

export async function removeAdminPlaybackCMSSourceLearnedHost(
  sourceId: string,
  host: string,
  signal: AbortSignal,
): Promise<AdminPlaybackCMSSource> {
  const path = '/admin/playback-cms/sources/' + encodeURIComponent(sourceId)
    + '/learned-hosts/' + encodeURIComponent(host)
  return parseCMSSource(await adminRequest(path, 'DELETE', undefined, signal, 35000))
}

export async function searchAdminPlaybackCMS(
  query: string,
  page: number,
  sourceId: string,
  signal: AbortSignal,
): Promise<AdminCMSSearchResult> {
  const params = queryString({ q: query.trim(), page: Math.max(1, page), source_id: sourceId })
  return parseCMSSearchResult(await adminRequest('/admin/playback-cms/search' + params, 'GET', undefined, signal, 35000))
}

export async function fetchAdminPlaybackCMSItem(
  vodId: string,
  sourceId: string,
  signal: AbortSignal,
): Promise<AdminCMSItem> {
  const query = queryString({ source_id: sourceId })
  return parseCMSItem(await adminRequest(
    '/admin/playback-cms/items/' + encodeURIComponent(vodId) + query,
    'GET',
    undefined,
    signal,
    35000,
  ))
}

export async function importAdminPlaybackCMS(
  input: { source_id: string; vod_id: string; line_name?: string; episode_indices: number[] },
  signal: AbortSignal,
): Promise<AdminCMSImportResult> {
  return parseCMSImportResult(await adminRequest(
    '/admin/playback-cms/import',
    'POST',
    input,
    signal,
    120000,
  ))
}

export async function fetchAdminPlaybackResources(
  filters: AdminPlaybackResourceFilters,
  signal: AbortSignal,
): Promise<AdminCursorPage<AdminPlaybackResource>> {
  const query = queryString({
    q: filters.q?.trim(),
    status: filters.status,
    provider: filters.provider,
    cursor: filters.cursor,
    limit: filters.limit ?? 24,
  })
  return parseResourcePage(await adminRequest('/admin/playback-resources' + query, 'GET', undefined, signal))
}

export async function fetchAdminPlaybackResourceDetail(resourceId: string, signal: AbortSignal): Promise<AdminPlaybackResourceDetail> {
  return parseResourceDetail(await adminRequest('/admin/playback-resources/' + encodeURIComponent(resourceId), 'GET', undefined, signal))
}

export async function probeAdminPlaybackSource(resourceId: string, sourceId: string, signal: AbortSignal): Promise<AdminPlaybackSource> {
  const path = '/admin/playback-resources/' + encodeURIComponent(resourceId) + '/sources/' + encodeURIComponent(sourceId) + '/probe'
  return parseSource(await adminRequest(path, 'POST', undefined, signal))
}

export async function setAdminPlaybackSourceState(
  resourceId: string,
  sourceId: string,
  action: 'disable' | 'enable',
  signal: AbortSignal,
): Promise<AdminPlaybackSource> {
  const path = '/admin/playback-resources/' + encodeURIComponent(resourceId) + '/sources/' + encodeURIComponent(sourceId) + '/state'
  return parseSource(await adminRequest(path, 'POST', { action }, signal))
}

export async function updateAdminPlaybackSourcePriority(
  resourceId: string,
  sourceId: string,
  priority: number,
  signal: AbortSignal,
): Promise<AdminPlaybackSource> {
  const path = '/admin/playback-resources/' + encodeURIComponent(resourceId) + '/sources/' + encodeURIComponent(sourceId)
  return parseSource(await adminRequest(path, 'PATCH', { priority }, signal))
}

export async function setAdminPlaybackResourceVisibility(
  resource: AdminPlaybackResource,
  visibility: AdminPlaybackVisibility,
  signal: AbortSignal,
): Promise<AdminPlaybackResourceDetail> {
  const rights: AdminPlaybackRightsStatus = visibility === 'public'
    ? 'verified'
    : resource.rights_status === 'pending' || resource.rights_status === 'verified' || resource.rights_status === 'restricted'
      ? resource.rights_status
      : 'verified'
  return parseResourceDetail(await adminRequest(
    '/admin/playback-resources/' + encodeURIComponent(resource.id),
    'PATCH',
    {
      title: resource.title,
      description: resource.description,
      cover_url: resource.cover_url,
      visibility,
      rights_status: rights,
      license_code: resource.license_code,
      license_url: resource.license_url,
      attribution: resource.attribution,
      source_page_url: resource.source_page_url,
      expected_revision: resource.revision,
    },
    signal,
  ))
}
