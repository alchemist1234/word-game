/** 关卡配置的共享类型（配置、服务、体检脚本保持一致）。 */
export interface LevelObjective {
  type: string
  target?: number
  score?: number
  char?: string
}

export interface LevelTheme {
  /** 主题字（单字），用于候选词软过滤 */
  chars?: string[]
  /** 受控主题标签（16 个主题之一） */
  tags?: string[]
}

export interface LevelCapacity {
  /** 词数关至少可形成的词数；缺省用 stars[2] */
  words?: number
  /** 成语关至少可形成的成语数；缺省用 stars[2] + 1 */
  idioms?: number
  /** 指定字关至少可形成的含字词数；缺省用 stars[2] + 1 */
  char?: number
}

export interface LevelConfig {
  id: string
  chapter: number
  level: number
  title: string
  size: number
  difficulty: string
  objective: LevelObjective
  stars: number[]
  duration: number
  boss?: boolean
  theme?: LevelTheme
  capacity?: LevelCapacity
}
