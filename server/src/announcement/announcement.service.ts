import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'

export interface ActiveAnnouncement {
  id: number
  title: string
  body: string
  platforms: string[]
  startAt: Date
  endAt: Date | null
}

/** 玩家侧生效公告（published + 时间窗 + 平台匹配；platforms 为空表示全平台） */
@Injectable()
export class AnnouncementService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async active(platform?: string): Promise<ActiveAnnouncement[]> {
    const normalized = typeof platform === 'string' ? platform.trim().slice(0, 32) : ''
    const rows = await this.dataSource.query<
      Array<{
        id: string
        title: string
        body: string
        platforms: string[]
        startAt: Date
        endAt: Date | null
      }>
    >(
      `SELECT id, title, body, platforms,
              start_at AS "startAt", end_at AS "endAt"
       FROM announcements
       WHERE status = 'published'
         AND start_at <= now()
         AND (end_at IS NULL OR end_at > now())
         AND (
           $1::text = '' OR platforms = '[]'::jsonb
           OR platforms @> to_jsonb(ARRAY[$1::text])
         )
       ORDER BY start_at DESC
       LIMIT 10`,
      [normalized],
    )
    return rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      body: row.body,
      platforms: row.platforms ?? [],
      startAt: row.startAt,
      endAt: row.endAt,
    }))
  }
}
