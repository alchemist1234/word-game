import {
  CONFIG_NAMESPACES,
  CONFIG_NAMESPACE_META,
  configChecksum,
  isConfigNamespace,
  stableStringify,
  validateConfigPayload,
} from './config.namespaces'

describe('config namespaces', () => {
  it('accepts every default payload', () => {
    for (const namespace of CONFIG_NAMESPACES) {
      const payload = CONFIG_NAMESPACE_META[namespace].defaultPayload()
      expect(validateConfigPayload(namespace, payload)).toEqual([])
    }
  })

  it('recognises known namespaces only', () => {
    expect(isConfigNamespace('levels')).toBe(true)
    expect(isConfigNamespace('items')).toBe(true)
    expect(isConfigNamespace('shop')).toBe(false)
    expect(isConfigNamespace(undefined)).toBe(false)
  })

  it('rejects invalid level payloads', () => {
    const base = CONFIG_NAMESPACE_META.levels.defaultPayload() as Array<
      Record<string, unknown>
    >
    const duplicate = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    duplicate[1].id = duplicate[0].id
    expect(validateConfigPayload('levels', duplicate)[0]).toContain('id 重复')

    const badSize = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badSize[0].size = 7
    expect(validateConfigPayload('levels', badSize)[0]).toContain('size')

    const badStars = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badStars[0].stars = [3, 2, 1]
    expect(validateConfigPayload('levels', badStars)[0]).toContain('stars')

    expect(validateConfigPayload('levels', {}) [0]).toContain('非空数组')
  })

  it('validates level theme and capacity', () => {
    const base = CONFIG_NAMESPACE_META.levels.defaultPayload() as Array<
      Record<string, unknown>
    >

    const valid = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    valid[0].theme = { chars: ['春'], tags: ['自然'] }
    valid[0].capacity = { words: 8 }
    valid[0].boss = true
    expect(validateConfigPayload('levels', valid)).toEqual([])

    const badChar = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badChar[0].theme = { chars: ['春天'] }
    expect(validateConfigPayload('levels', badChar)[0]).toContain('theme.chars')

    const badTag = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badTag[0].theme = { tags: ['不存在的主题'] }
    expect(validateConfigPayload('levels', badTag)[0]).toContain('theme.tags')

    const badCapacity = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badCapacity[0].capacity = { idioms: 0 }
    expect(validateConfigPayload('levels', badCapacity)[0]).toContain('capacity.idioms')
  })

  it('rejects invalid item payloads', () => {
    const base = CONFIG_NAMESPACE_META.items.defaultPayload() as Array<
      Record<string, unknown>
    >
    const badMode = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badMode[0].allowedModes = ['unknown-mode']
    expect(validateConfigPayload('items', badMode)[0]).toContain('allowedModes')

    const badCost = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badCost[0].cost = 0
    expect(validateConfigPayload('items', badCost)[0]).toContain('cost')
  })

  it('requires objective subfields and id/chapter consistency', () => {
    const base = CONFIG_NAMESPACE_META.levels.defaultPayload() as Array<
      Record<string, unknown>
    >
    const missingTarget = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    missingTarget[0].objective = { type: 'score' }
    expect(validateConfigPayload('levels', missingTarget)[0]).toContain('objective.target')

    const missingChar = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    missingChar[0].objective = { type: 'specificWord', target: 1 }
    expect(validateConfigPayload('levels', missingChar)[0]).toContain('objective.char')

    const mismatchedId = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    mismatchedId[0].id = '9-9'
    expect(validateConfigPayload('levels', mismatchedId)[0]).toContain(
      'chapter-level',
    )
  })

  it('validates item effects, modes and bossOnly', () => {
    const base = CONFIG_NAMESPACE_META.items.defaultPayload() as Array<
      Record<string, unknown>
    >
    const badEffect = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badEffect[0].effect = 'teleport'
    expect(validateConfigPayload('items', badEffect)[0]).toContain('effect')

    const badBossOnly = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badBossOnly[0].bossOnly = 'false'
    expect(validateConfigPayload('items', badBossOnly)[0]).toContain('bossOnly')

    const badSeconds = JSON.parse(JSON.stringify(base)) as Array<
      Record<string, unknown>
    >
    badSeconds[0].params = { seconds: '10' }
    expect(validateConfigPayload('items', badSeconds)[0]).toContain('params.seconds')
  })

  it('rejects invalid achievement and AI payloads', () => {
    const achievements = CONFIG_NAMESPACE_META.achievements.defaultPayload() as Array<
      Record<string, unknown>
    >
    const badTrigger = JSON.parse(JSON.stringify(achievements)) as Array<
      Record<string, unknown>
    >
    badTrigger[0].trigger = 'unknown'
    expect(validateConfigPayload('achievements', badTrigger)[0]).toContain('trigger')

    const missingCondition = JSON.parse(JSON.stringify(achievements)) as Array<
      Record<string, unknown>
    >
    missingCondition[0].condition = {}
    expect(validateConfigPayload('achievements', missingCondition)[0]).toContain(
      'condition',
    )

    const badReward = JSON.parse(JSON.stringify(achievements)) as Array<
      Record<string, unknown>
    >
    badReward[0].reward = { coin: 10 }
    expect(validateConfigPayload('achievements', badReward)[0]).toContain(
      'reward.coin',
    )

    const ai = CONFIG_NAMESPACE_META.ai_levels.defaultPayload() as Array<
      Record<string, unknown>
    >
    const badRange = JSON.parse(JSON.stringify(ai)) as Array<
      Record<string, unknown>
    >
    badRange[0].minLen = 6
    badRange[0].maxLen = 2
    expect(validateConfigPayload('ai_levels', badRange)[0]).toContain('minLen')

    const badRarity = JSON.parse(JSON.stringify(ai)) as Array<
      Record<string, unknown>
    >
    badRarity[0].rarities = ['legendary']
    expect(validateConfigPayload('ai_levels', badRarity)[0]).toContain('rarities')

    const badMissRate = JSON.parse(JSON.stringify(ai)) as Array<
      Record<string, unknown>
    >
    badMissRate[0].missRateByRarity = { legendary: 0.5 }
    expect(validateConfigPayload('ai_levels', badMissRate)[0]).toContain(
      'missRateByRarity',
    )
  })
})

describe('config checksum', () => {
  it('is stable across object key order', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe(
      stableStringify({ a: [2, { c: 4, d: 3 }], b: 1 }),
    )
    expect(configChecksum({ a: 1, b: 2 })).toBe(configChecksum({ b: 2, a: 1 }))
  })

  it('changes when array order or values change', () => {
    expect(configChecksum([1, 2])).not.toBe(configChecksum([2, 1]))
    expect(configChecksum([1, 2])).not.toBe(configChecksum([1, 2, 3]))
  })
})
