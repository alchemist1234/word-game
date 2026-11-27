import type { AdminRequestMeta } from './admin-principal'

export interface AdminRequestAuditMeta {
  ip: string | null
  userAgent: string | null
}

/** 统一提取审计所需请求信息（不记录任何凭据） */
export function requestAuditMeta(request: AdminRequestMeta): AdminRequestAuditMeta {
  const rawAgent = request.headers?.['user-agent']
  const agent = Array.isArray(rawAgent) ? rawAgent[0] : rawAgent
  return {
    ip: typeof request.ip === 'string' && request.ip.length > 0 ? request.ip : null,
    userAgent:
      typeof agent === 'string' && agent.length > 0 ? agent.slice(0, 255) : null,
  }
}
