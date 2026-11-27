import { isIP } from 'net'
import type { AdminRequestMeta } from './admin-principal'

export interface AdminRequestAuditMeta {
  ip: string | null
  userAgent: string | null
}

/** 统一提取审计所需请求信息（不记录任何凭据） */
export function requestAuditMeta(request: AdminRequestMeta): AdminRequestAuditMeta {
  const rawAgent = request.headers?.['user-agent']
  const agent = Array.isArray(rawAgent) ? rawAgent[0] : rawAgent
  const ip = typeof request.ip === 'string' ? request.ip.trim() : ''
  return {
    // trust proxy 下 req.ip 来自 X-Forwarded-For，属于客户端可控输入：
    // 必须校验并按列宽截断，否则审计 INSERT 失败会回滚同事务的业务变更
    ip: ip.length > 0 && isIP(ip) !== 0 ? ip.slice(0, 64) : null,
    userAgent:
      typeof agent === 'string' && agent.length > 0 ? agent.slice(0, 255) : null,
  }
}
