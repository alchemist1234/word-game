import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { ElMessage } from 'element-plus'
import AdminLayout from '@/layouts/AdminLayout.vue'
import Login from '@/pages/Login.vue'
import Dashboard from '@/pages/Dashboard.vue'
import WordApplyList from '@/pages/WordApplyList.vue'
import WordApplyDetail from '@/pages/WordApplyDetail.vue'
import Dictionary from '@/pages/Dictionary.vue'
import SensitiveWords from '@/pages/SensitiveWords.vue'
import ConfigCenter from '@/pages/ConfigCenter.vue'
import Reports from '@/pages/Reports.vue'
import SupportTickets from '@/pages/SupportTickets.vue'
import Users from '@/pages/Users.vue'
import EconomyApprovals from '@/pages/EconomyApprovals.vue'
import Mail from '@/pages/Mail.vue'
import Announcements from '@/pages/Announcements.vue'
import AdminUsers from '@/pages/AdminUsers.vue'
import AuditLogs from '@/pages/AuditLogs.vue'
import Security from '@/pages/Security.vue'
import Forbidden from '@/pages/Forbidden.vue'
import { useAuthStore } from '@/stores/auth'
import {
  clearToken,
  setMfaRequiredHandler,
  setUnauthorizedHandler,
} from '@/api/client'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    permission?: string
    public?: boolean
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: Login,
    meta: { title: '登录', public: true },
  },
  {
    path: '/',
    component: AdminLayout,
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'dashboard',
        component: Dashboard,
        meta: { title: '看板', permission: 'dashboard.read' },
      },
      {
        path: 'word-applies',
        name: 'word-applies',
        component: WordApplyList,
        meta: { title: '收词审核', permission: 'word_apply.read' },
      },
      {
        path: 'word-applies/:word',
        name: 'word-apply-detail',
        component: WordApplyDetail,
        meta: { title: '收词详情', permission: 'word_apply.read' },
      },
      {
        path: 'dictionary',
        name: 'dictionary',
        component: Dictionary,
        meta: { title: '词库查询', permission: 'dictionary.read' },
      },
      {
        path: 'sensitive-words',
        name: 'sensitive-words',
        component: SensitiveWords,
        meta: { title: '敏感词', permission: 'sensitive_word.read' },
      },
      {
        path: 'configs',
        name: 'configs',
        component: ConfigCenter,
        meta: { title: '配置中心', permission: 'config.read' },
      },
      {
        path: 'users',
        name: 'users',
        component: Users,
        meta: { title: '用户管理', permission: 'user.read' },
      },
      {
        path: 'economy-approvals',
        name: 'economy-approvals',
        component: EconomyApprovals,
        meta: { title: '经济审批', permission: 'economy.read' },
      },
      {
        path: 'mail',
        name: 'mail',
        component: Mail,
        meta: { title: '游戏内邮件', permission: 'user.mail' },
      },
      {
        path: 'announcements',
        name: 'announcements',
        component: Announcements,
        meta: { title: '公告', permission: 'announcement.read' },
      },
      {
        path: 'reports',
        name: 'reports',
        component: Reports,
        meta: { title: '举报处理', permission: 'report.read' },
      },
      {
        path: 'support-tickets',
        name: 'support-tickets',
        component: SupportTickets,
        meta: { title: '客服工单', permission: 'ticket.read' },
      },
      {
        path: 'admins',
        name: 'admins',
        component: AdminUsers,
        meta: { title: '管理员', permission: 'admin.manage' },
      },
      {
        path: 'audit-logs',
        name: 'audit-logs',
        component: AuditLogs,
        meta: { title: '审计日志', permission: 'audit.read' },
      },
      {
        path: 'security',
        name: 'security',
        component: Security,
        meta: { title: '账号安全' },
      },
      {
        path: '403',
        name: 'forbidden',
        component: Forbidden,
        meta: { title: '无权限' },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
]

export const router = createRouter({
  history: createWebHistory('/admin/'),
  routes,
})

let handlingUnauthorized = false

setUnauthorizedHandler(() => {
  const auth = useAuthStore()
  auth.logout()
  // 首屏常并发多个请求，401 会连续触发：只提示/跳转一次
  if (handlingUnauthorized) return
  const current = router.currentRoute.value
  if (current.name === 'login') return
  handlingUnauthorized = true
  ElMessage.warning('登录状态已失效，请重新登录')
  const redirect = current.fullPath.startsWith('/login') ? undefined : current.fullPath
  void router
    .replace({ name: 'login', query: redirect ? { redirect } : {} })
    .finally(() => {
      handlingUnauthorized = false
    })
})

let handlingMfaRequired = false
setMfaRequiredHandler(() => {
  if (handlingMfaRequired) return
  if (router.currentRoute.value.name === 'security') return
  handlingMfaRequired = true
  ElMessage.warning('该账号需要先开启二次验证')
  void router.replace({ name: 'security' }).finally(() => {
    handlingMfaRequired = false
  })
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (to.meta.public) {
    if (to.name === 'login' && auth.isLoggedIn) {
      await auth.restore()
      if (auth.isLoggedIn) return { name: 'dashboard' }
    }
    return true
  }
  if (!auth.isLoggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (!auth.admin) {
    await auth.restore()
    if (!auth.isLoggedIn) {
      clearToken()
      return { name: 'login', query: { redirect: to.fullPath } }
    }
  }
  // 主体未加载（网络异常时 token 保留）不在前端判 403，交由接口权限兜底
  if (to.meta.permission && auth.admin && !auth.hasPermission(to.meta.permission)) {
    return { name: 'forbidden' }
  }
  return true
})

router.afterEach((to) => {
  document.title = to.meta.title
    ? `${to.meta.title} · 字海寻词运营管理端`
    : '字海寻词运营管理端'
})
