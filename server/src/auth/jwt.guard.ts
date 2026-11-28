import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { UserStateService } from '../user/user-state.service'

interface JwtPayload {
  userId: number
  platform: string
  ver?: number
}

/**
 * JWT 认证 Guard（对齐迭代4详细设计 §2.3）
 * 从 Authorization: Bearer {token} 验证，注入 req.user = { userId }
 * P1 用户运营：校验账号封禁状态与 tokenVersion（强制下线/封禁后旧 token 立即失效）
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly userState: UserStateService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest()
    const authHeader: string | undefined = req.headers?.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('未提供认证 token')
    }
    const token = authHeader.slice(7)
    let payload: JwtPayload
    try {
      payload = this.jwtService.verify<JwtPayload>(token)
    } catch {
      throw new UnauthorizedException('token 无效或已过期')
    }
    // bigint 列经 JWT 后 userId 是字符串：统一转数字（对齐 GameGateway Number() 处理，
    // 否则 Map 键类型不一致导致"同一人不在同一场对局"的判断失效，刷新后重复匹配出新对局）
    const userId = Number(payload.userId)
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new UnauthorizedException('token 无效或已过期')
    }

    const state = await this.userState.getState(userId)
    if (!state.exists) throw new UnauthorizedException('用户不存在')
    if (state.banned) {
      throw new ForbiddenException({
        code: 'USER_BANNED',
        message: '账号已被封禁，请联系客服',
        bannedUntil: state.bannedUntil,
      })
    }
    if (Number(payload.ver ?? 0) !== state.tokenVersion) {
      throw new UnauthorizedException('登录状态已失效，请重新登录')
    }
    req.user = { userId, platform: payload.platform }
    return true
  }
}
