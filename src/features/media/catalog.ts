import { record } from './api'

export type CatalogProvider = 'cms' | 'learning'

export interface CatalogSelection {
  provider: CatalogProvider
  collection_id: string
  item_key: string
  line_key: string
}

export interface PlaybackSelection extends CatalogSelection {
  collection_title: string
  item_title: string
  line_title: string
}

export interface CatalogRoomSeed {
  workId: string
  workTitle: string
  selection: CatalogSelection
}

export interface CMSItemKeyParts {
  sourceId: string
  vodId: string
  episodeIndex: number
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isCatalogProvider(value: unknown): value is CatalogProvider {
  return value === 'cms' || value === 'learning'
}

export function isCatalogSelection(value: unknown): value is CatalogSelection {
  return record(value) && isCatalogProvider(value.provider)
    && nonEmptyString(value.collection_id)
    && nonEmptyString(value.item_key)
    && nonEmptyString(value.line_key)
}

export function isPlaybackSelection(value: unknown): value is PlaybackSelection {
  return isCatalogSelection(value) && record(value)
    && typeof value.collection_title === 'string'
    && typeof value.item_title === 'string'
    && typeof value.line_title === 'string'
}

export function cmsCatalogSelection(
  workId: string,
  sourceId: string,
  vodId: string,
  episodeIndex: number,
  lineName: string,
): CatalogSelection {
  return {
    provider: 'cms',
    collection_id: workId,
    item_key: sourceId + ':' + vodId + ':' + String(episodeIndex),
    line_key: lineName,
  }
}

export function selectionFromPlayback(selection: PlaybackSelection): CatalogSelection {
  return {
    provider: selection.provider,
    collection_id: selection.collection_id,
    item_key: selection.item_key,
    line_key: selection.line_key,
  }
}

export function sameCatalogSelection(
  left: CatalogSelection | undefined,
  right: CatalogSelection | undefined,
): boolean {
  return !!left && !!right
    && left.provider === right.provider
    && left.collection_id === right.collection_id
    && left.item_key === right.item_key
    && left.line_key === right.line_key
}

export function parseCMSItemKey(itemKey: string): CMSItemKeyParts | undefined {
  const parts = itemKey.split(':')
  if (parts.length !== 3) return undefined
  const [sourceId, vodId, rawIndex] = parts
  if (!sourceId || !vodId || !/^\d+$/.test(rawIndex)) return undefined
  const episodeIndex = Number(rawIndex)
  if (!Number.isSafeInteger(episodeIndex) || episodeIndex < 0) return undefined
  return { sourceId, vodId, episodeIndex }
}
