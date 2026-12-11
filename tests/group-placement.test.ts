import { expect, it } from 'vitest'
import { createDefaultConfig } from '../src/store/defaults'
import { createConfigurationScene } from '../src/store/configurations'
import { resolveScanner } from '../src/engine/mounts'
import { arrangeScannerGroup } from '../src/store/groupPlacement'

it('переносит выбранные сборки вместе со стойками и сохраняет углы и относительные позиции', () => {
  const config = createConfigurationScene(6)
  const ids = config.scanners.slice(0, 3).map((s) => s.id)
  const moved = arrangeScannerGroup(config, ids, {
    kind: 'shift',
    distance: 0,
    height: 0.2,
    horizontal: 0.3,
  })
  config.scanners.forEach((s, i) => {
    const before = resolveScanner(s, config.stands)
    const after = resolveScanner(moved.scanners[i]!, moved.stands)
    expect(after.position.x).toBeCloseTo(before.position.x)
    expect(after.position.y).toBeCloseTo(before.position.y + (ids.includes(s.id) ? 0.2 : 0))
    expect(after.position.z).toBeCloseTo(before.position.z + (ids.includes(s.id) ? 0.3 : 0))
    expect([after.yaw, after.pitch, after.roll]).toEqual([before.yaw, before.pitch, before.roll])
  })
  expect(config.stands).not.toEqual(moved.stands)
})

it('не меняет другой сканер на общей стойке при переносе одного', () => {
  const config = createDefaultConfig()
  const first = config.scanners[0]!,
    other = config.scanners[1]!
  other.mountId = first.mountId
  other.mountOffset = { ...first.mountOffset, y: first.mountOffset.y + 0.5 }
  const before = resolveScanner(other, config.stands)
  const moved = arrangeScannerGroup(config, [first.id], {
    kind: 'shift',
    distance: 0.2,
    height: 0.1,
    horizontal: 0,
  })
  expect(resolveScanner(moved.scanners[1]!, moved.stands).position).toEqual(before.position)
})

it('распределяет три уровня и направляет сканеры на соответствующие маркировки', () => {
  const config = createConfigurationScene(6)
  const ids = config.scanners.map((s) => s.id)
  const arranged = arrangeScannerGroup(config, ids, { kind: 'distribute' })
  expect(arranged.scanners.map((s) => s.id)).toEqual(ids)
  expect(arranged.stands.map((s) => s.id)).toEqual(config.stands.map((s) => s.id))
  expect(arranged.containers).toEqual(config.containers)
  expect(arranged.barcodes).toEqual(config.barcodes)
  const heights = arranged.scanners
    .map((s) => resolveScanner(s, arranged.stands).position.y)
    .sort((a, b) => a - b)
  expect(heights[0]).toBeCloseTo(0.6)
  expect(heights.at(-1)).toBeCloseTo(2.04)
})
