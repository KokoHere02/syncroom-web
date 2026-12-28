import {
  isMITOCWResourcePage,
  learningEpisodeLabel,
  learningProviderLabels,
  learningVideoStatusLabels,
  mp4URL,
  type LearningCatalogEpisode,
  type LearningCatalogItem,
} from './api'

export function learningHttpsUrl(value: string): string {
  return /^https:\/\//i.test(value) ? value : ''
}

export function learningProviderLabel(item: Pick<LearningCatalogItem, 'provider'>): string {
  return learningProviderLabels[item.provider]
}

export function learningCanPlayVideo(item: LearningCatalogItem): boolean {
  if (item.provider === 'bilibili') return true
  return Boolean(mp4URL(item.videoSampleUrl)) ||
    (item.provider === 'mit_learn' && isMITOCWResourcePage(item.videoSampleUrl))
}

export function learningVideoLabel(item: LearningCatalogItem): string {
  if (item.provider === 'bilibili') {
    return item.videoStatus === 'available' ? '哔哩哔哩视频' : '待播放验证'
  }
  if (learningCanPlayVideo(item)) return 'MP4 可房间播放'
  if (item.videoStatus === 'available') return '暂无 MP4 直链'
  return learningVideoStatusLabels[item.videoStatus] ?? '视频待核实'
}

export function learningFreeStatusLabel(value: string): string {
  if (value === 'yes') return '免费'
  if (value === 'no') return '非免费'
  return '费用待核实'
}

export function learningLanguageLabel(value: string): string {
  if (!value) return ''
  const normalized = value.toLowerCase()
  if (normalized === 'en' || normalized === 'en-us') return '英语'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return '中文'
  if (normalized === 'de' || normalized.startsWith('de-')) return '德语'
  return value
}

export function learningCourseMeta(item: LearningCatalogItem): string {
  return [
    item.organization,
    item.resourceType,
    learningLanguageLabel(item.language),
  ].filter(Boolean).join(' · ')
}

export function learningEpisodeTitle(episode: Pick<LearningCatalogEpisode, 'page' | 'title'>): string {
  const title = episode.title.trim()
  if (episode.page <= 0) return title
  const stripped = title.replace(/\s*·\s*P\d+\s*$/, '').trim()
  return stripped || title
}

export function learningEpisodeOptionLabel(episode: Pick<LearningCatalogEpisode, 'page' | 'title'>): string {
  if (episode.page <= 0) return learningEpisodeTitle(episode)
  const marker = learningEpisodeLabel(episode)
  const title = learningEpisodeTitle(episode)
  if (!title || title === marker) return marker
  return marker + ' · ' + title
}
