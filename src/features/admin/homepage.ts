import { isCatalogWork, type CatalogWork } from '../discover/api'
import { num, object, rows, spaceRequest, str } from '../operations/api'

export interface HomepageSection {
  key: string
  title: string
  subtitle: string
  workType: string
  limit: number
  items: CatalogWork[]
}

export interface HomepageConfig {
  revision: number
  updatedAtMs: number
  heroes: CatalogWork[]
  sections: HomepageSection[]
}

export interface HomepageSavePayload {
  revision: number
  heroes: string[]
  sections: {
    key: string
    title: string
    subtitle: string
    items: string[]
  }[]
}

export interface HomepageSaved {
  revision: number
  updatedAtMs: number
}

function workList(value: unknown): CatalogWork[] {
  if (!Array.isArray(value) || !value.every(isCatalogWork)) throw new Error('首页作品数据格式有误')
  return value
}

export function parseHomepageConfig(value: unknown): HomepageConfig {
  const data = object(value)
  const sections = rows(data.sections).map((section) => {
    const limit = num(section, 'limit')
    if (limit < 1 || limit > 12) throw new Error('首页分区数量无效')
    return {
      key: str(section, 'key'),
      title: str(section, 'title'),
      subtitle: str(section, 'subtitle'),
      workType: str(section, 'work_type'),
      limit,
      items: workList(section.items),
    }
  })
  return {
    revision: num(data, 'revision'),
    updatedAtMs: num(data, 'updated_at_ms'),
    heroes: workList(data.heroes),
    sections,
  }
}

export async function loadHomepageConfig(signal?: AbortSignal): Promise<HomepageConfig> {
  return parseHomepageConfig(await spaceRequest('/admin/homepage-config', 'GET', undefined, signal))
}

export async function saveHomepageConfig(payload: HomepageSavePayload, signal?: AbortSignal): Promise<HomepageSaved> {
  const data = object(await spaceRequest('/admin/homepage-config', 'PUT', payload, signal))
  return {
    revision: num(data, 'revision'),
    updatedAtMs: num(data, 'updated_at_ms'),
  }
}
