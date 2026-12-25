import type { RouteMeta, RouteRecordRaw } from 'vue-router'
import AdminLayout from '../layouts/AdminLayout.vue'

const ADMIN_ROLES = ['operator', 'admin'] as const
const STAFF_ROLES = ['user', 'operator', 'admin'] as const

function adminMeta(
  title: string,
  allowedRoles: RouteMeta['allowedRoles'] = ADMIN_ROLES,
  options: Partial<RouteMeta> = {},
): RouteMeta {
  return {
    realm: 'admin',
    requiresAuth: true,
    allowedRoles,
    title,
    ...options,
  }
}

function legacyOperationsTarget(tab: unknown) {
  const requestedTab = typeof tab === 'string' ? tab : ''
  if (requestedTab === 'catalog' || requestedTab === 'terms') {
    return { name: 'admin-catalog-terms', query: {} }
  }
  if (requestedTab === 'reviews' || requestedTab === 'content') {
    return { name: 'admin-content', query: { status: 'pending', kind: 'version' } }
  }
  if (requestedTab === 'reports') return { name: 'admin-reports', query: {} }
  if (requestedTab === 'rules') return { name: 'admin-rules', query: {} }
  return { name: 'admin-overview', query: {} }
}

export const adminRoutes: RouteRecordRaw[] = [
  {
    path: '/admin/login',
    name: 'admin-login',
    component: () => import('../pages/admin/AdminLoginPage.vue'),
    meta: adminMeta('登录管理后台', STAFF_ROLES, { requiresAuth: false }),
  },
  {
    path: '/admin/forbidden',
    name: 'admin-forbidden',
    component: () => import('../pages/admin/AdminForbiddenPage.vue'),
    meta: adminMeta('无后台访问权限', STAFF_ROLES, { allowAnyAuthenticated: true }),
  },
  {
    path: '/admin/operations',
    name: 'operations',
    redirect: (target) => legacyOperationsTarget(target.query.tab),
    meta: adminMeta('运营后台'),
  },
  {
    path: '/admin/media',
    name: 'review',
    redirect: { name: 'admin-content', query: { status: 'pending' } },
    meta: adminMeta('内容审核'),
  },
  {
    path: '/admin',
    component: AdminLayout,
    meta: adminMeta('管理后台'),
    children: [
      { path: '', name: 'admin-home', redirect: '/admin/overview', meta: adminMeta('管理后台') },
      {
        path: 'overview',
        name: 'admin-overview',
        component: () => import('../pages/admin/AdminOverviewPage.vue'),
        meta: adminMeta('总览'),
      },
      {
        path: 'users',
        name: 'admin-users',
        component: () => import('../pages/admin/AdminUsersPage.vue'),
        meta: adminMeta('用户管理', ['admin']),
      },
      {
        path: 'users/:id',
        name: 'admin-user-detail',
        component: () => import('../pages/admin/AdminUserDetailPage.vue'),
        meta: adminMeta('用户详情', ['admin']),
      },
      {
        path: 'content',
        name: 'admin-content',
        component: () => import('../pages/admin/AdminContentPage.vue'),
        meta: adminMeta('公共内容'),
      },
      {
        path: 'learning',
        name: 'admin-learning',
        component: () => import('../pages/admin/AdminLearningResourcesPage.vue'),
        meta: adminMeta('学习资源'),
      },
      {
        path: 'playback-cms',
        name: 'admin-playback-cms',
        component: () => import('../pages/admin/AdminPlaybackCmsPage.vue'),
        meta: adminMeta('片源与线路'),
      },
      {
        path: 'content/assets/:assetId',
        name: 'admin-content-asset',
        component: () => import('../pages/admin/AdminContentAssetPage.vue'),
        meta: adminMeta('内容审核'),
      },
      {
        path: 'content/assets/:assetId/versions/:versionId',
        name: 'admin-content-version',
        component: () => import('../pages/admin/AdminContentVersionPage.vue'),
        meta: adminMeta('版本审核'),
      },
      {
        path: 'catalog',
        name: 'admin-catalog',
        redirect: '/admin/catalog/terms',
        meta: adminMeta('分类与合集'),
      },
      {
        path: 'catalog/terms',
        name: 'admin-catalog-terms',
        component: () => import('../pages/admin/AdminCatalogTermsPage.vue'),
        meta: adminMeta('分类与标签'),
      },
      {
        path: 'catalog/collections',
        name: 'admin-collections',
        component: () => import('../pages/admin/AdminCatalogCollectionsPage.vue'),
        meta: adminMeta('合集编排'),
      },
      {
        path: 'catalog/homepage',
        name: 'admin-homepage',
        component: () => import('../pages/admin/AdminHomepagePage.vue'),
        meta: adminMeta('首页编排'),
      },
      {
        path: 'catalog/sync',
        name: 'admin-catalog-sync',
        component: () => import('../pages/admin/AdminCatalogSyncPage.vue'),
        meta: adminMeta('目录同步'),
      },
      {
        path: 'catalog/collections/:id',
        name: 'admin-collection-editor',
        component: () => import('../pages/admin/AdminCollectionEditorPage.vue'),
        meta: adminMeta('合集编辑'),
      },
      {
        path: 'reports',
        name: 'admin-reports',
        component: () => import('../pages/admin/AdminReportsPage.vue'),
        meta: adminMeta('举报受理'),
      },
      {
        path: 'reports/:id',
        name: 'admin-report-detail',
        component: () => import('../pages/admin/AdminReportDetailPage.vue'),
        meta: adminMeta('举报详情'),
      },
      {
        path: 'statistics',
        name: 'admin-statistics',
        component: () => import('../pages/admin/AdminStatisticsPage.vue'),
        meta: adminMeta('平台统计'),
      },
      {
        path: 'rooms',
        name: 'admin-rooms',
        component: () => import('../pages/admin/AdminRoomsPage.vue'),
        meta: adminMeta('房间管理', ['admin']),
      },
      {
        path: 'rooms/:id',
        name: 'admin-room-detail',
        component: () => import('../pages/admin/AdminRoomDetailPage.vue'),
        meta: adminMeta('房间详情', ['admin']),
      },
      {
        path: 'rules',
        name: 'admin-rules',
        component: () => import('../pages/admin/AdminRulesPage.vue'),
        meta: adminMeta('规则与配额', ['admin']),
      },
      {
        path: 'audit',
        name: 'admin-audit',
        component: () => import('../pages/admin/AdminAuditPage.vue'),
        meta: adminMeta('操作审计', ['admin']),
      },
      {
        path: 'account',
        name: 'admin-account',
        component: () => import('../pages/admin/AdminAccountPage.vue'),
        meta: adminMeta('账号安全'),
      },
      {
        path: ':pathMatch(.*)*',
        name: 'admin-not-found',
        component: () => import('../pages/admin/AdminNotFoundPage.vue'),
        meta: adminMeta('页面不存在'),
      },
    ],
  },
]
