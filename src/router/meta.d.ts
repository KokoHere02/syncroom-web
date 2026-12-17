import 'vue-router'

export type AppRealm = 'client' | 'admin'
export type AdminRole = 'operator' | 'admin'
export type PlatformRole = 'user' | AdminRole

declare module 'vue-router' {
  interface RouteMeta {
    realm: AppRealm
    requiresAuth: boolean
    allowedRoles: readonly PlatformRole[]
    permission?: string
    title: string
    allowAnyAuthenticated?: boolean
    login?: boolean
    workspace?: boolean
  }
}
