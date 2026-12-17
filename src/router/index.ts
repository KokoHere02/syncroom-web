import { createRouter, createWebHistory } from 'vue-router'
import { clientRoutes } from './client'
import { adminRoutes } from './admin'
import { registerGuards } from './guards'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [...clientRoutes, ...adminRoutes],
})

registerGuards(router)
