import type { AdminRole, AdminUser, AdminUserStatus } from './api'

export interface AdminActor {
  id: string
  role: string
}

export interface AdminUserPermissions {
  isSelf: boolean
  isAdmin: boolean
  canDisable: boolean
  canRestore: boolean
  canChangeRole: boolean
  reason: string
}

export function userPermissions(user: AdminUser, actor: AdminActor | null): AdminUserPermissions {
  const isSelf = actor?.id === user.id
  const isAdmin = actor?.role === 'admin'
  if (!actor) {
    return {
      isSelf: false,
      isAdmin: false,
      canDisable: false,
      canRestore: false,
      canChangeRole: false,
      reason: '正在确认管理员身份，请稍后重试。',
    }
  }
  if (!isAdmin) {
    return {
      isSelf,
      isAdmin,
      canDisable: false,
      canRestore: false,
      canChangeRole: false,
      reason: '用户治理仅允许平台管理员操作。',
    }
  }
  if (isSelf) {
    return {
      isSelf,
      isAdmin,
      canDisable: false,
      canRestore: false,
      canChangeRole: false,
      reason: '不能停用自己或调整自己的角色。',
    }
  }
  if (user.status === 'deleted') {
    return {
      isSelf,
      isAdmin,
      canDisable: false,
      canRestore: false,
      canChangeRole: false,
      reason: '已注销账号仅保留脱敏记录与审计，不能恢复或调整角色。',
    }
  }
  return {
    isSelf,
    isAdmin,
    canDisable: user.status === 'active',
    canRestore: user.status === 'disabled',
    canChangeRole: user.status === 'active',
    reason: user.status === 'disabled' ? '恢复账号后才能继续调整角色。' : '',
  }
}

export function canForceEndRoom(status: string, actor: AdminActor | null): boolean {
  return actor?.role === 'admin' && status === 'active'
}

export function isAdminRole(role: string): role is AdminRole {
  return role === 'admin'
}

export function isActiveUserStatus(status: AdminUserStatus): boolean {
  return status === 'active'
}
