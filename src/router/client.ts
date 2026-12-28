import type { RouteMeta, RouteRecordRaw } from 'vue-router'
import ClientLayout from '../layouts/ClientLayout.vue'

const CLIENT_ROLES = ['user', 'operator', 'admin'] as const

function clientMeta(title: string, options: Partial<RouteMeta> = {}): RouteMeta {
  return {
    realm: 'client',
    requiresAuth: false,
    allowedRoles: CLIENT_ROLES,
    title,
    ...options,
  }
}

function privateMeta(title: string, options: Partial<RouteMeta> = {}): RouteMeta {
  return clientMeta(title, { requiresAuth: true, ...options })
}

const AccountPage = () => import('../pages/AccountPage.vue')
const PersonalWorkspacePage = () => import('../pages/PersonalWorkspacePage.vue')

export const clientRoutes: RouteRecordRaw[] = [
  {
    path: '/',
    component: ClientLayout,
    meta: clientMeta('同幕'),
    children: [
      {
        path: '',
        name: 'home',
        component: () => import('../pages/HomePage.vue'),
        meta: clientMeta('同幕'),
      },
      { path: 'me', redirect: '/me/rooms', meta: clientMeta('我的空间') },
      {
        path: 'collections/:id',
        name: 'collection',
        component: () => import('../pages/CollectionPage.vue'),
        meta: clientMeta('合集'),
      },
      {
        path: 'me/reports',
        name: 'my-reports',
        component: PersonalWorkspacePage,
        meta: privateMeta('我的举报', { workspace: true, login: true }),
      },
      {
        path: 'library',
        name: 'library',
        component: () => import('../pages/CatalogIndexPage.vue'),
        meta: clientMeta('片库'),
      },
      {
        path: 'learning',
        name: 'learning',
        component: () => import('../pages/LearningResourcesPage.vue'),
        meta: clientMeta('学习资源'),
      },
      {
        path: 'learning/collections/:id',
        name: 'learning-collection',
        component: () => import('../pages/LearningCollectionPage.vue'),
        meta: clientMeta('学习合集'),
      },
      {
        path: 'works/:id',
        name: 'catalog-work',
        component: () => import('../pages/CatalogWorkPage.vue'),
        meta: clientMeta('作品资料'),
      },
      {
        path: 'works/:id/watch',
        name: 'work-watch',
        component: () => import('../pages/WorkWatchPage.vue'),
        meta: privateMeta('在线观看', { login: true }),
      },
      {
        path: 'videos/:id',
        name: 'video',
        component: () => import('../pages/VideoDetailPage.vue'),
        meta: clientMeta('作品详情'),
      },
      {
        path: 'me/videos/:id',
        name: 'manage-video',
        component: () => import('../pages/VideoDetailPage.vue'),
        meta: privateMeta('管理作品'),
      },
      {
        path: 'me/videos',
        name: 'my-videos',
        component: PersonalWorkspacePage,
        meta: privateMeta('我的视频', { workspace: true, login: true }),
      },
      {
        path: 'login',
        name: 'login',
        component: AccountPage,
        meta: clientMeta('登录'),
      },
      {
        path: 'forgot-password',
        name: 'forgot-password',
        component: () => import('../pages/RecoveryPage.vue'),
        meta: clientMeta('找回密码'),
      },
      {
        path: 'reset-password',
        name: 'reset-password',
        component: () => import('../pages/RecoveryPage.vue'),
        meta: clientMeta('重置密码'),
      },
      ...[
        ['/me/history', 'study-history', '观看记录'],
        ['/me/favorites', 'favorites', '我的收藏'],
        ['/me/preferences', 'preferences', '播放与提示'],
        ['/me/security', 'account-security', '账号安全'],
      ].map(([path, name, title]) => ({
        path: path.slice(1),
        name,
        component: PersonalWorkspacePage,
        meta: privateMeta(title, { workspace: true, login: true }),
      })),
      {
        path: 'me/history/:id/review',
        name: 'study-review',
        component: () => import('../pages/StudyReviewPage.vue'),
        meta: privateMeta('观看回顾', { login: true }),
      },
      {
        path: 'rooms/:id',
        name: 'room',
        component: () => import('../pages/RoomPage.vue'),
        meta: privateMeta('观看房间', { login: true }),
      },
      {
        path: 'invites/:token',
        name: 'invite',
        component: () => import('../pages/InvitePage.vue'),
        meta: clientMeta('房间邀请'),
      },
      {
        path: 'me/rooms',
        name: 'my-rooms',
        component: PersonalWorkspacePage,
        meta: privateMeta('我的房间', { workspace: true, login: true }),
      },
      {
        path: 'me/notes',
        name: 'notes',
        component: PersonalWorkspacePage,
        meta: privateMeta('私人笔记', { workspace: true, login: true }),
      },
      {
        path: 'me/notes/:id/review',
        name: 'note-review',
        component: () => import('../pages/NoteReviewPage.vue'),
        meta: privateMeta('笔记回顾', { login: true }),
      },
      {
        path: 'register',
        name: 'register',
        component: AccountPage,
        meta: clientMeta('注册'),
      },
      {
        path: 'status',
        name: 'service-status',
        component: () => import('../pages/ServiceStatusPage.vue'),
        meta: clientMeta('服务状态'),
      },
      {
        path: ':pathMatch(.*)*',
        name: 'client-not-found',
        component: () => import('../pages/ClientNotFoundPage.vue'),
        meta: clientMeta('页面不存在'),
      },
    ],
  },
]
