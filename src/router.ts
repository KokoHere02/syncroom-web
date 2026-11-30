import { createRouter, createWebHistory } from 'vue-router'
import ServiceStatusPage from './pages/ServiceStatusPage.vue'
import { useAccountStore } from './features/auth/account'

const AccountPage = () => import('./pages/AccountPage.vue')

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', redirect: '/login' },
    { path: '/login', name: 'login', component: AccountPage },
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
  return '/status'
}

router.beforeEach(async (to) => {
  const account = useAccountStore()
  try {
    await account.restore()
  } catch {
    // The form provides an actionable error on submit if the API is offline.
    account.user = null
  }
  if (account.user && (to.name === 'login' || to.name === 'register')) return loginDestination(to.query.redirect)
})
