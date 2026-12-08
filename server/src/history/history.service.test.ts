import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'
import { GameHistoryEntity } from './game-history.entity'
import { HISTORY_VISIBLE_LIMIT, HistoryService } from './history.service'

function createService(repo: Partial<Repository<GameHistoryEntity>>): HistoryService {
  return new HistoryService(
    repo as unknown as Repository<GameHistoryEntity>,
  )
}

describe('HistoryService', () => {
  it('limits the player list to the latest 20 rows', async () => {
    const find = jest.fn(async () => [
      {
        id: '12',
        userId: 7,
        kind: 'pvp_1v1',
        sourceId: 'match-1',
        score: 88,
        outcome: 'win',
        rank: 1,
        stars: null,
        foundCount: 20,
        summary: {
          title: '1v1 · 小满',
          subtitle: '休闲',
          opponent: { nickname: '小满', score: 66 },
        },
        endedAt: new Date('2026-03-05T10:00:00Z'),
        createdAt: new Date('2026-03-05T10:00:00Z'),
      },
    ])
    const service = createService({ find })

    const result = await service.list(7)

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ take: HISTORY_VISIBLE_LIMIT }),
    )
    expect(result.limited).toBe(false)
    expect(result.items[0]).toMatchObject({
      id: '12',
      title: '1v1 · 小满',
      outcome: 'win',
      opponent: { nickname: '小满', score: 66 },
    })
  })

  it('writes a row with a JSON summary and trims the user history', async () => {
    const query = jest.fn(async () => undefined)
    const service = createService({
      query: query as unknown as Repository<GameHistoryEntity>['query'],
    })

    await service.record({
      userId: 7,
      kind: 'level',
      sourceId: 'session-1',
      score: 42,
      outcome: 'stars',
      stars: 3,
      foundCount: 12,
      summary: { title: '1-1 初识字海' },
    })

    expect(query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('INSERT INTO game_history'),
      expect.arrayContaining([7, 'level', 'session-1', 42, 'stars']),
    )
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('DELETE FROM game_history'),
      [7, 30],
    )
  })
})
