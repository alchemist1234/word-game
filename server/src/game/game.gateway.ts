import {
  WebSocketGateway,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets'
import { Logger, Injectable, Inject, forwardRef } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { isUUID } from 'class-validator'
import type { WebSocket } from 'ws'
import type { IncomingMessage } from 'http'
import { GameService } from './game.service'
import { MatchService } from '../match/match.service'
import { UserStateService } from '../user/user-state.service'
import type { CellPos } from '../grid-gen/types'
import {
  MAX_GRID_SIZE,
  MAX_PATH_CELLS,
  MAX_REQUEST_ID_LENGTH,
  MAX_WORD_LENGTH,
  MIN_WORD_LENGTH,
  WS_MATCH_JOIN_LIMIT,
  WS_RATE_WINDOW_MS,
  WS_SUBMIT_WORD_LIMIT,
} from '../common/validation'
/** client -> 身份映射（单实例，迭代6多实例时改 Redis） */
const clientData = new WeakMap<WebSocket, { userId: number; tokenVersion: number }>()

/**
 * WebSocket 网关（迭代5：划词判定优化 + 迭代6：对战广播/断线）
 * 用 ws 平台（@nestjs/platform-ws），非 socket.io（uni-app 跨端原生兼容）
 * 高频 submitWord + 对战事件；低频 API 仍走 HTTP
 */

@Injectable()
@WebSocketGateway({ path: '/api/game/ws' })
export class GameGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  private readonly logger = new Logger(GameGateway.name)
  private readonly wsLimits = new Map<
    number,
    Map<string, { windowStart: number; count: number }>
  >()

  constructor(
    private readonly gameService: GameService,
    private readonly jwtService: JwtService,
    @Inject(forwardRef(() => MatchService))
    private readonly matchService: MatchService,
    private readonly userState: UserStateService,
  ) {}

  afterInit(): void {
    this.logger.log('WebSocket Gateway initialized at /api/game/ws')
  }

  /** 连接时验 JWT（token 从 query 参数取），并校验封禁 / tokenVersion */
  async handleConnection(client: WebSocket, req?: IncomingMessage): Promise<void> {
    try {
      const url = new URL(req?.url ?? '', 'http://localhost')
      const token = url.searchParams.get('token')
      if (!token) {
        client.close(4001, 'no token')
        return
      }
      const payload = this.jwtService.verify<{
        userId: number
        platform: string
        ver?: number
      }>(token)
      // bigint 列经 JWT 为字符串，统一转数字（否则 Map key 类型不一致广播失配）
      const userId = Number(payload.userId)
      const state = await this.userState.getState(userId)
      if (!state.exists) {
        client.close(4001, 'invalid token')
        return
      }
      if (state.banned) {
        client.close(4003, 'banned')
        return
      }
      const tokenVersion = Number(payload.ver ?? 0)
      if (tokenVersion !== state.tokenVersion) {
        client.close(4001, 'stale token')
        return
      }
      clientData.set(client, { userId, tokenVersion })
      this.matchService.registerClient(userId, client)
      this.logger.log(`Client connected: userId=${payload.userId}`)
    } catch {
      client.close(4001, 'invalid token')
    }
  }

  handleDisconnect(client: WebSocket): void {
    const data = clientData.get(client)
    clientData.delete(client)
    if (data) {
      // 仅当还是该用户的当前连接时才注销 + 进入断线宽限；
      // 刷新/重连场景旧连接 close 晚到时不误伤新连接（否则重连后对局仍被 30s 判负/广播丢失）
      if (this.matchService.isCurrentClient(data.userId, client)) {
        this.matchService.unregisterClient(data.userId, client)
        this.wsLimits.delete(data.userId)
        // 对战中断线：通知 MatchService 启动 30s 宽限
        this.matchService.handleDisconnect(data.userId)
        this.logger.log(`Client disconnected: userId=${data.userId}`)
      } else {
        this.logger.log(`stale close ignored for userId=${data.userId}`)
      }
    }
  }

  /** 提词校验（高频，从 HTTP 迁移到 WebSocket） */
  @SubscribeMessage('submit_word')
  async handleSubmitWord(
    client: WebSocket,
    payload: unknown,
  ): Promise<{ event: string; data: unknown }> {
    const data = clientData.get(client)
    if (!data) {
      return { event: 'error', data: { message: 'unauthorized' } }
    }
    const state = await this.userState.getState(data.userId)
    if (state.banned) {
      client.close(4003, 'banned')
      return {
        event: 'error',
        data: { code: 'USER_BANNED', message: '账号已被封禁' },
      }
    }
    if (data.tokenVersion !== state.tokenVersion) {
      client.close(4001, 'stale token')
      return {
        event: 'error',
        data: { code: 'UNAUTHORIZED', message: '登录状态已失效，请重新登录' },
      }
    }
    const message = this.unwrapMessage<{
      sid: string
      word: string
      cells: number[][]
      requestId?: string
    }>(payload)
    if (!this.allowWsMessage(
      data.userId,
      'submit_word',
      WS_SUBMIT_WORD_LIMIT,
      WS_RATE_WINDOW_MS,
    )) {
      return {
        event: 'error',
        data: {
          code: 'RATE_LIMITED',
          message: '请求过于频繁，请稍后再试',
          requestId: message?.requestId,
        },
      }
    }
    let requestId: string | undefined
    try {
      requestId = message?.requestId
      if (
        !message ||
        typeof message.sid !== 'string' ||
        !isUUID(message.sid) ||
        typeof message.word !== 'string' ||
        message.word.length < MIN_WORD_LENGTH ||
        message.word.length > MAX_WORD_LENGTH ||
        !Array.isArray(message.cells) ||
        message.cells.length < 2 ||
        message.cells.length > MAX_PATH_CELLS ||
        message.cells.some(
          (cell) =>
            !Array.isArray(cell) ||
            cell.length !== 2 ||
            !Number.isInteger(cell[0]) ||
            !Number.isInteger(cell[1]) ||
            cell[0] < 0 ||
            cell[0] >= MAX_GRID_SIZE ||
            cell[1] < 0 ||
            cell[1] >= MAX_GRID_SIZE,
        ) ||
        (message.requestId !== undefined &&
          (typeof message.requestId !== 'string' ||
            message.requestId.length > MAX_REQUEST_ID_LENGTH))
      ) {
        // 回显 requestId 让客户端能清掉待匹配项；过长的 requestId 不回显，避免响应被放大
        const echoRequestId =
          typeof requestId === 'string' &&
          requestId.length <= MAX_REQUEST_ID_LENGTH
            ? requestId
            : undefined
        return {
          event: 'error',
          data: {
            code: 'INVALID_PAYLOAD',
            message: '划词数据无效，请重新划词',
            requestId: echoRequestId,
          },
        }
      }
      const cells: CellPos[] = message.cells.map(([row, col]) => ({
        row,
        col,
      }))
      const result = await this.gameService.submitWord(
        data.userId,
        message.sid,
        message.word,
        cells,
      )
      // 对战会话：提词成功后广播双方分数（增量 <1s 感知）
      if (result.valid && result.matchId) {
        void this.matchService.broadcastScore(result.matchId)
      }
      return {
        event: 'word_result',
        data: message.requestId ? { ...result, requestId: message.requestId } : result,
      }
    } catch (e) {
      return {
        event: 'error',
        data: { message: (e as Error).message, requestId },
      }
    }
  }

  /** 对局重连（断线 30s 内恢复房间） */
  @SubscribeMessage('match_join')
  async handleMatchJoin(
    client: WebSocket,
    payload: unknown,
  ): Promise<{ event: string; data: unknown }> {
    const data = clientData.get(client)
    if (!data) {
      return { event: 'error', data: { message: 'unauthorized' } }
    }
    if (!this.allowWsMessage(
      data.userId,
      'match_join',
      WS_MATCH_JOIN_LIMIT,
      WS_RATE_WINDOW_MS,
    )) {
      return {
        event: 'error',
        data: { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试' },
      }
    }
    const message = this.unwrapMessage<{ matchId: string }>(payload)
    if (!message?.matchId) {
      return { event: 'error', data: { message: 'missing matchId' } }
    }
    this.matchService.registerClient(data.userId, client)
    await this.matchService.handleJoin(data.userId, message.matchId)
    return { event: 'match_join_ack', data: { matchId: message.matchId } }
  }

  private allowWsMessage(
    userId: number,
    event: string,
    limit: number,
    windowMs: number,
  ): boolean {
    const now = Date.now()
    let buckets = this.wsLimits.get(userId)
    if (!buckets) {
      buckets = new Map()
      this.wsLimits.set(userId, buckets)
    }
    const current = buckets.get(event)
    if (!current || now - current.windowStart >= windowMs) {
      buckets.set(event, { windowStart: now, count: 1 })
      return true
    }
    if (current.count >= limit) return false
    current.count += 1
    return true
  }

  private unwrapMessage<T>(payload: unknown): T | null {
    if (!payload || typeof payload !== 'object') return null
    if ('data' in payload) {
      const data = (payload as { data?: unknown }).data
      return data && typeof data === 'object' ? (data as T) : null
    }
    return payload as T
  }

  /** 心跳 */
  @SubscribeMessage('ping')
  handlePing(): { event: string; data: unknown } {
    return { event: 'pong', data: null }
  }
}
