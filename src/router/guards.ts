import type { LocationQuery, RouteLocationNormalized, RouteLocationRaw, Router } from 'vue-router'
import { useAccountStore } from '../features/auth/account'
import type { AdminRole, PlatformRole } from './meta'

interface SessionUser {
  id: string
  nickname: string
  role: string
}

const CLIENT_REDIRECT_BLOCKED = new Set<string>([
  'login',
  'register',
  'forgot-password',
  'reset-password',
  'client-not-found',
])

const ADMIN_REDIRECT_BLOCKED = new Set<string>([
  'admin-login',
  'admin-forbidden',
  'admin-not-found',
])

let activeRouter: Router | null = null

function isSafeInternalPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return false
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) return false
  try {
    const decoded = decodeURIComponent(value)
    return !decoded.startsWith('//') && !decoded.includes('\\')
  } catch {
    return false
  }
}

function isStaffRole(role: string | null | undefined): role is AdminRole {
  return role === 'operator' || role === 'admin'
}

function isReviewMode(value: unknown) {
  return value === '1' || (Array.isArray(value) && value.includes('1'))
}

function hasAllowedRole(role: string, allowedRoles: readonly PlatformRole[]) {
  return allowedRoles.some(allowedRole => allowedRole === role)
}

function withoutReviewQuery(query: LocationQuery): LocationQuery {
  const nextQuery: LocationQuery = { ...query }
  delete nextQuery.review
  return nextQuery
}

export function loginDestination(redirect: unknown): string {
  if (!activeRouter || !isSafeInternalPath(redirect)) return '/library'
  const resolved = activeRouter.resolve(redirect)
  if (
    !resolved.matched.length
    || resolved.matched.some(record => record.redirect || record.meta.realm !== 'client')
    || (typeof resolved.name === 'string' && CLIENT_REDIRECT_BLOCKED.has(resolved.name))
  ) {
    return '/library'
  }
  return resolved.fullPath
}

export function adminLoginDestination(redirect: unknown, role?: string): string {
  if (!isStaffRole(role)) return '/admin/forbidden'
  if (!activeRouter || !isSafeInternalPath(redirect)) return '/admin/overview'
  const resolved = activeRouter.resolve(redirect)
  if (
    !resolved.matched.length
    || resolved.matched.some(record => record.redirect || record.meta.realm !== 'admin')
    || (resolved.path !== '/admin' && !resolved.path.startsWith('/admin/'))
    || (typeof resolved.name === 'string' && ADMIN_REDIRECT_BLOCKED.has(resolved.name))
  ) {
    return '/admin/overview'
  }
  return resolved.fullPath
}

function resolveClientNavigation(
  targetRoute: RouteLocationNormalized,
  currentUser: SessionUser | null,
  verifiedUser: SessionUser | null,
): true | RouteLocationRaw {
  if (targetRoute.name === 'video' && isReviewMode(targetRoute.query.review)) {
    const videoId = typeof targetRoute.params.id === 'string' ? targetRoute.params.id : ''
    if (videoId && isStaffRole(verifiedUser?.role)) {
      return { name: 'admin-content-asset', params: { assetId: videoId } }
    }
    if (videoId) {
      return {
        name: 'video',
        params: { id: videoId },
        query: withoutReviewQuery(targetRoute.query),
        hash: targetRoute.hash,
        replace: true,
      }
    }
  }

  const needsLogin = targetRoute.meta.requiresAuth
    || targetRoute.meta.login
    || (targetRoute.name === 'video' && targetRoute.query.create === '1')
    || (targetRoute.name === 'library' && targetRoute.query.scope === 'private')

  if (needsLogin && !currentUser) {
    return { name: 'login', query: { redirect: targetRoute.fullPath } }
  }
  if (currentUser && (targetRoute.name === 'login' || targetRoute.name === 'register')) {
    return loginDestination(targetRoute.query.redirect)
  }
  return true
}

function resolveAdminNavigation(
  targetRoute: RouteLocationNormalized,
  verifiedUser: SessionUser | null,
): true | RouteLocationRaw {
  if (targetRoute.name === 'admin-login') {
    if (verifiedUser && isStaffRole(verifiedUser.role)) {
      return adminLoginDestination(targetRoute.query.redirect, verifiedUser.role)
    }
    return true
  }

  if (!targetRoute.meta.requiresAuth) return true
  if (!verifiedUser) {
    return { name: 'admin-login', query: { redirect: targetRoute.fullPath } }
  }
  if (targetRoute.meta.allowAnyAuthenticated) return true
  if (!hasAllowedRole(verifiedUser.role, targetRoute.meta.allowedRoles)) {
    return { name: 'admin-forbidden' }
  }
  return true
}

export function registerGuards(routerInstance: Router) {
  activeRouter = routerInstance

  routerInstance.beforeEach(async (targetRoute) => {
    const account = useAccountStore()
    let isVerified = false
    try {
      await account.restore()
      isVerified = true
    } catch {
      isVerified = false
    }

    const currentUser = account.user
    const verifiedUser = isVerified ? account.user : null
    if (targetRoute.meta.realm === 'client') {
      return resolveClientNavigation(targetRoute, currentUser, verifiedUser)
    }
    return resolveAdminNavigation(targetRoute, verifiedUser)
  })

  routerInstance.afterEach((targetRoute) => {
    if (typeof document === 'undefined') return
    document.title = targetRoute.meta.realm === 'admin'
      ? `${targetRoute.meta.title} · 同幕管理后台`
      : `${targetRoute.meta.title} · 同幕`
  })
}
