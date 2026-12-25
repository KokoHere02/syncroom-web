import { isPlaybackResource, type PlaybackResource } from '../media/api'

export type WorkType = 'movie' | 'tv' | 'anime'

export interface CatalogWork {
  id: string
  type: WorkType
  title: string
  original_title: string
  overview: string
  release_year: number
  poster_url: string
  backdrop_url: string
  popularity: number
  rating: number
  genre_names: string
  source_url: string
  region: string
  air_status: string
  release_date: string
  episode_count: number
  alias_names: string
}

export interface CatalogSeason {
  id: string
  season_number: number
  title: string
}

export interface CatalogEpisode {
  id: string
  season_id: string
  episode_number: number
  title: string
  overview: string
  duration_ms: number
  air_date: string
  still_url: string
  playback_resources?: PlaybackResource[]
}

export interface CatalogWorkDetail {
  work: CatalogWork
  seasons: CatalogSeason[]
  episodes: CatalogEpisode[]
  recommendations: CatalogWork[]
  playback_resources: PlaybackResource[]
}

export interface FacetOption {
  value: string
  count: number
}

export interface CatalogFacets {
  genres: FacetOption[]
  regions: FacetOption[]
  years: FacetOption[]
  statuses: FacetOption[]
  total: number
}

interface WorkPage {
  items: CatalogWork[]
  more: boolean
  facets: CatalogFacets
}

export interface HomeSection {
  Key: string
  Title: string
  Subtitle: string
  Items: CatalogWork[]
}

export interface Home {
  hero: CatalogWork
  heroes: CatalogWork[]
  sections: HomeSection[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isCatalogWork(value: unknown): value is CatalogWork {
  return isRecord(value)
    && typeof value.id === 'string'
    && ['movie', 'tv', 'anime'].includes(String(value.type))
    && ['title', 'original_title', 'overview', 'poster_url', 'backdrop_url', 'genre_names', 'source_url'].every(key => typeof value[key] === 'string')
    && ['region', 'air_status', 'release_date', 'alias_names'].every(key => typeof value[key] === 'string')
    && typeof value.episode_count === 'number'
    && ['release_year', 'popularity', 'rating'].every(key => typeof value[key] === 'number')
}

function isSeason(value: unknown): value is CatalogSeason {
  return isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string' && typeof value.season_number === 'number'
}

function isEpisode(value: unknown): value is CatalogEpisode {
  return isRecord(value)
    && ['id', 'season_id', 'title', 'overview', 'air_date', 'still_url'].every(key => typeof value[key] === 'string')
    && ['episode_number', 'duration_ms'].every(key => typeof value[key] === 'number')
    && (value.playback_resources === undefined || (Array.isArray(value.playback_resources) && value.playback_resources.every(isPlaybackResource)))
}

function isFacetOptions(value: unknown): value is FacetOption[] {
  return Array.isArray(value) && value.every(option =>
    isRecord(option) && typeof option.value === 'string' && typeof option.count === 'number')
}

function isFacets(value: unknown): value is CatalogFacets {
  return isRecord(value)
    && isFacetOptions(value.genres)
    && isFacetOptions(value.regions)
    && isFacetOptions(value.years)
    && isFacetOptions(value.statuses)
    && typeof value.total === 'number'
}

function readWorks(value: unknown): WorkPage {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.every(isCatalogWork) ||
    typeof value.more !== 'boolean' || !isFacets(value.facets)) {
    throw new Error('无法读取作品数据')
  }
  return { items: value.items, more: value.more, facets: value.facets }
}

function emptyWork(): CatalogWork {
  return {
    id: '', type: 'movie', title: '', original_title: '', overview: '', release_year: 0,
    poster_url: '', backdrop_url: '', popularity: 0, rating: 0, genre_names: '', source_url: '',
    region: '', air_status: '', release_date: '', episode_count: 0, alias_names: '',
  }
}

function readHome(value: unknown): Home {
  if (!isRecord(value) || !Array.isArray(value.sections)) throw new Error('无法读取首页数据')
  const heroes = value.heroes === undefined ? [] : value.heroes
  if (!Array.isArray(heroes) || !heroes.every(isCatalogWork)) throw new Error('无法读取首页数据')
  if (!value.sections.every(section => {
    if (!isRecord(section)) return false
    return typeof section.Key === 'string' && typeof section.Title === 'string'
      && typeof section.Subtitle === 'string' && Array.isArray(section.Items)
      && section.Items.every(isCatalogWork)
  })) throw new Error('无法读取首页数据')
  return { hero: isCatalogWork(value.hero) ? value.hero : emptyWork(), heroes, sections: value.sections }
}

function readDetail(value: unknown): CatalogWorkDetail {
  if (!isRecord(value) || !isCatalogWork(value.work)) throw new Error('无法读取作品详情')
  if (!Array.isArray(value.seasons) || !value.seasons.every(isSeason)
    || !Array.isArray(value.episodes) || !value.episodes.every(isEpisode)
    || !Array.isArray(value.recommendations) || !value.recommendations.every(isCatalogWork)) {
    throw new Error('无法读取作品详情')
  }
  const resources = value.playback_resources === undefined ? [] : value.playback_resources
  if (!Array.isArray(resources) || !resources.every(isPlaybackResource)) throw new Error('无法读取作品详情')
  return { work: value.work, seasons: value.seasons, episodes: value.episodes, recommendations: value.recommendations, playback_resources: resources }
}

export interface WorkFilter {
  type?: string
  keyword?: string
  genre?: string
  region?: string
  yearFrom?: number
  yearTo?: number
  status?: string
  sort?: string
  page?: number
}

export async function listWorks(filter: WorkFilter, signal: AbortSignal): Promise<WorkPage> {
  const params = new URLSearchParams()
  if (filter.type) params.set('type', filter.type)
  if (filter.keyword) params.set('q', filter.keyword)
  if (filter.genre) params.set('genre', filter.genre)
  if (filter.region) params.set('region', filter.region)
  if (filter.yearFrom) params.set('year_from', String(filter.yearFrom))
  if (filter.yearTo) params.set('year_to', String(filter.yearTo))
  if (filter.status) params.set('status', filter.status)
  if (filter.sort) params.set('sort', filter.sort)
  if (filter.page && filter.page > 1) params.set('page', String(filter.page))
  const response = await fetch('/api/v1/catalog-works?' + params, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('目录服务暂时不可用，请稍后重试')
  return readWorks(await response.json())
}

export async function loadHome(signal: AbortSignal): Promise<Home> {
  const response = await fetch('/api/v1/home', { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('首页数据暂时不可用，请稍后重试')
  return readHome(await response.json())
}

export async function workDetail(id: string, signal: AbortSignal): Promise<CatalogWorkDetail> {
  const response = await fetch('/api/v1/catalog-works/' + encodeURIComponent(id), { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(response.status === 404 ? '作品不存在或暂未收录' : '目录服务暂时不可用，请稍后重试')
  return readDetail(await response.json())
}
