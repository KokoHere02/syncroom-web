export type CatalogTermKind = 'category' | 'tag'

export interface CatalogTerm {
  id: number
  kind: CatalogTermKind
  name: string
  active: boolean
  sortOrder: number
  revision: number
}

export interface CatalogAsset {
  id: string
  title: string
  revision: number
  terms: number[]
}

export const MAX_TERM_NAME_LENGTH = 64
export const MAX_BINDING_TERMS = 20
