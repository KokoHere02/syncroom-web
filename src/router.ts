import { createRouter, createWebHistory } from 'vue-router'
import ServiceStatusPage from './pages/ServiceStatusPage.vue'
import { useAccountStore } from './features/auth/account'

const AccountPage = () => import('./pages/AccountPage.vue')
const PersonalWorkspacePage = () => import('./pages/PersonalWorkspacePage.vue')

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', redirect: '/library' },
    { path: '/me', redirect: '/me/rooms' },
    { path: '/collections/:id', name: 'collection', component: () => import('./pages/CollectionPage.vue') },
    { path: '/admin/operations', name:'operations', meta:{ login:true }, component: () => import('./pages/OperationsPage.vue') },
    { path: '/me/reports', name: 'my-reports', meta: { login: true, workspace: true }, component: PersonalWorkspacePage },
    { path: '/library', name: 'library', component: () => import('./pages/LibraryPage.vue') },
    { path: '/videos/:id', name: 'video', component: () => import('./pages/VideoDetailPage.vue') },
    { path: '/me/videos/:id', name: 'manage-video', component: () => import('./pages/VideoDetailPage.vue') },
    { path: '/admin/media', name: 'review', component: () => import('./pages/LibraryPage.vue') },
    { path: '/me/videos', name: 'my-videos', meta: { login: true, workspace: true }, component: PersonalWorkspacePage },
    { path: '/login', name: 'login', component: AccountPage },
    { path: '/forgot-password', name: 'forgot-password', component: () => import('./pages/RecoveryPage.vue') },
    { path: '/reset-password', name: 'reset-password', component: () => import('./pages/RecoveryPage.vue') },
    ...[
      ['/me/history', 'study-history'], ['/me/favorites', 'favorites'],
      ['/me/preferences', 'preferences'], ['/me/security', 'account-security'],
    ].map(([path, name]) => ({ path, name, meta: { login: true, workspace: true }, component: PersonalWorkspacePage })),
    { path: '/me/history/:id/review',name:'study-review',meta:{ login:true },component:() => import('./pages/StudyReviewPage.vue') },
    { path: '/rooms/:id', name: 'room', meta: { login: true }, component: () => import('./pages/RoomPage.vue') },
    { path: '/invites/:token', name: 'invite', component: () => import('./pages/InvitePage.vue') },
    { path: '/me/rooms', name: 'my-rooms', meta: { login: true, workspace: true }, component: PersonalWorkspacePage },
    { path: '/me/notes', name: 'notes', meta: { login: true, workspace: true }, component: PersonalWorkspacePage },
    { path: '/me/notes/:id/review', name: 'note-review', meta: { login: true }, component: () => import('./pages/NoteReviewPage.vue') },
    { path: '/admin/rooms', name: 'admin-rooms', meta: { login: true }, component: () => import('./pages/AdminRoomsPage.vue') },
    { path: '/register', name: 'register', component: AccountPage },
    { path: '/status', name: 'service-status', component: ServiceStatusPage },
  ],
})

export function loginDestination(redirect: unknown) {
  if (typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.includes('\\')) {
    const target = router.resolve(redirect)
    if (target.matched.length && !target.matched.some(record => record.redirect || record.name === 'login' || record.name === 'register')) {
      return target.fullPath
    }
  }
  return '/library'
}

router.beforeEach(async (to) => {
  const account = useAccountStore()
  try {
    await account.restore()
  } catch {
    // The form provides an actionable error on submit if the API is offline.
    account.user = null
  }
  if (!account.user && (to.meta.login || (to.name === 'video' && to.query.create === '1') || to.name === 'my-videos' || to.name === 'manage-video' || to.name === 'review' || (to.name === 'library' && to.query.scope === 'private'))) return { name: 'login', query: { redirect: to.fullPath } }
  if (to.name === 'admin-rooms' && account.user?.role !== 'admin') return '/library'
  if ((to.name === 'review' || to.name === 'operations') && account.user?.role === 'user') return '/library'
  if (account.user && (to.name === 'login' || to.name === 'register')) return loginDestination(to.query.redirect)
})
