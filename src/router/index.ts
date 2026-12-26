import { createRouter, createWebHistory, type RouterScrollBehavior } from 'vue-router'
import { clientRoutes } from './client'
import { adminRoutes } from './admin'
import { registerGuards } from './guards'
import {
  cancelPendingScrollRestore,
  installScrollPositionPersistence,
  restoreScrollAfterContent,
  waitForPageTransition,
} from './pageScroll'

installScrollPositionPersistence()
let scrollNavigation = 0

const scrollBehavior: RouterScrollBehavior = (to, from, savedPosition) => {
  cancelPendingScrollRestore()
  const navigation = ++scrollNavigation
  const afterTransition = () => waitForPageTransition().then(() => navigation === scrollNavigation)
  if (savedPosition) {
    return afterTransition().then(isCurrent => {
      if (!isCurrent) return false
      restoreScrollAfterContent(savedPosition)
      return savedPosition
    })
  }
  if (to.hash) {
    if (to.path === from.path) return { el: to.hash }
    return afterTransition().then(isCurrent => isCurrent ? { el: to.hash } : false)
  }
  if (to.path === from.path) return false
  return afterTransition().then(isCurrent => isCurrent ? { left: 0, top: 0 } : false)
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [...clientRoutes, ...adminRoutes],
  scrollBehavior,
})

registerGuards(router)
