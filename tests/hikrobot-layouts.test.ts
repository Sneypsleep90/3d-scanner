import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { evaluateScene, summarize } from '../src/engine/visibility'
import { equipmentCost } from '../src/engine/comparison'
import { parseWorkspace, serializeConfig, parseConfig } from '../src/types/config'

const workspace = () =>
  parseWorkspace(JSON.parse(readFileSync('examples/hikrobot-workspace.json', 'utf8')))
const scene = (id: string) => {
  const found = workspace().variants.find((variant) => variant.id === id)
  if (!found) throw new Error(`Нет варианта ${id}`)
  return found.config
}
const geometry = (id: string) => {
  const config = scene(id)
  const pairs = evaluateScene(config)
  const visible = pairs.filter((pair) => pair.geometricPass)
  return {
    config,
    pairs,
    visible,
    summary: summarize(pairs, config.containers.items, 2, 'two_sides'),
    sides: ['left', 'right'].map(
      (side) =>
        new Set(visible.filter((pair) => pair.side === side).map((pair) => pair.containerId)).size,
    ),
  }
}

describe('геометрические кандидаты для трёх контейнеров', () => {
  it('поворот двух 20 Мп камер с кандидатом 12 мм открывает всю стопку с обеих сторон', () => {
    expect(geometry('hikrobot-5200-2-landscape').sides).toEqual([1, 1])
    const result = geometry('hikrobot-5200-2-portrait')
    expect(result.sides).toEqual([3, 3])
    expect(result.visible).toHaveLength(6)
    expect(Math.min(...result.visible.map((pair) => pair.pixelsPerModule))).toBeGreaterThan(2.3)
    expect(result.summary.covered).toBe(0)
    expect(result.pairs.every((pair) => !pair.eligible && !pair.preliminaryEligible)).toBe(true)
  })

  it('четыре ID3016 охватывают стопку в портретной установке, но имеют меньше 2 px/модуль', () => {
    expect(geometry('hikrobot-3016-4-standard').sides).toEqual([1, 1])
    const result = geometry('hikrobot-3016-4-portrait')
    expect(result.sides).toEqual([3, 3])
    expect(Math.min(...result.visible.map((pair) => pair.pixelsPerModule))).toBeLessThan(1.5)
    expect(result.summary.covered).toBe(0)
    expect(equipmentCost(result.config)).toMatchObject({
      knownSubtotal: 580000,
      unknownCount: 4,
      total: null,
    })
  })

  it('шесть ID3016 на 1,2 м дают обе стороны и больше 2 px/модуль, сохраняя неизвестный допуск', () => {
    const result = geometry('hikrobot-3016-6-close')
    expect(result.sides).toEqual([3, 3])
    expect(Math.min(...result.visible.map((pair) => pair.pixelsPerModule))).toBeGreaterThan(2.2)
    expect(result.summary.geometricCovered).toBe(3)
    expect(result.summary.covered).toBe(0)
    expect(equipmentCost(result.config)).toMatchObject({ knownSubtotal: 870000, total: null })
    expect(parseConfig(serializeConfig(result.config))).toEqual(result.config)
  })

  it('одна сторона требует меньше устройств и не создаёт резерва из парных значений', () => {
    for (const id of ['hikrobot-3016-3-left', 'hikrobot-5200-1-left']) {
      const result = geometry(id)
      expect(result.sides).toEqual([3, 0])
      expect(result.summary.redundant).toBe(0)
      expect(result.summary.covered).toBe(0)
    }
  })
})
