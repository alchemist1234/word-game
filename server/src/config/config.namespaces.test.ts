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

  it('rejects invalid achievement and AI payloads', () => {
    const achievements = CONFIG_NAMESPACE_META.achievements.defaultPayload() as Array<
      Record<string, unknown>
    >
    const badTrigger = JSON.parse(JSON.stringify(achievements)) as Array<
      Record<string, unknown>
    >
    badTrigger[0].trigger = 'unknown'
    expect(validateConfigPayload('achievements', badTrigger)[0]).toContain('trigger')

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
