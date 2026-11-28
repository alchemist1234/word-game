import type { DataSource } from 'typeorm'
import { AnnouncementService } from './announcement.service'

function makeService(): {
  service: AnnouncementService
  dataSource: { query: jest.Mock }
} {
  const dataSource = {
    query: jest.fn(async () => [
      {
        id: '1',
        title: '维护公告',
        body: '今晚维护',
        platforms: [],
        startAt: new Date('2026-11-01T00:00:00Z'),
        endAt: null,
      },
    ]),
  }
  return {
    service: new AnnouncementService(dataSource as unknown as DataSource),
    dataSource,
  }
}

describe('AnnouncementService', () => {
  it('returns active announcements for a platform', async () => {
    const { service, dataSource } = makeService()
    const list = await service.active('h5')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 1, title: '维护公告' })
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'published'"),
      ['h5'],
    )
  })

  it('normalizes empty platform to all platforms', async () => {
    const { service, dataSource } = makeService()
    await service.active('   ')
    const params = dataSource.query.mock.calls[0][1] as unknown[]
    expect(params[0]).toBe('')
  })
})
