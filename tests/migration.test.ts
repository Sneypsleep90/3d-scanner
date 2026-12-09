import { createFixtureConfig as createDefaultConfig } from './fixtures/scenes'
import { describe, expect, it } from 'vitest'
import v1Scene from './fixtures/v1-scene.json'
import { parseConfig, type SceneConfig, type Vec3 } from '../src/types/config'
import { buildSceneGeometry } from '../src/engine/geometry'
import { resolveScanner } from '../src/engine/mounts'
import { evaluateScene, summarize } from '../src/engine/visibility'
import { useSceneStore } from '../src/store/sceneStore'

function expectPoint(actual: Vec3, expected: Vec3) {
  expect(actual.x).toBeCloseTo(expected.x, 10)
  expect(actual.y).toBeCloseTo(expected.y, 10)
  expect(actual.z).toBeCloseTo(expected.z, 10)
}

describe('V1 migration', () => {
  it('preserves the world poses of the original containers, labels and scanners', () => {
    const config = parseConfig(v1Scene)
    const geometry = buildSceneGeometry(config)
    expect(config.version).toBe(2)
    expect(config.currency).toBe('RUB')
    for (const [index, y] of [0.5, 1.02, 1.54].entries()) {
      const container = geometry.containers[index]!
      expectPoint(container.center, { x: 0, y, z: 0 })
      expect(container.yaw).toBe(0)
      expect(container.size).toEqual({ x: 1.2, y: 0.52, z: 0.8 })
      expectPoint(geometry.barcodes[index]!.center, { x: 0, y, z: 0.403 })
      expectPoint(geometry.barcodes[index]!.normal, { x: 0, y: 0, z: 1 })
    }
    for (const [index, previous] of v1Scene.scanners.entries()) {
      const scanner = resolveScanner(config.scanners[index]!, config.stands)
      expectPoint(scanner.position, previous.position)
      expect([scanner.yaw, scanner.pitch, scanner.roll]).toEqual([
        previous.yaw,
        previous.pitch,
        previous.roll,
      ])
      expect(scanner.supportedCodes).toEqual({
        ean13: true,
        code128: true,
        qr: null,
        datamatrix: null,
      })
      expect(scanner.dataSource).toBe('demo')
    }
    expect(summarize(evaluateScene(config), config.containers.items).covered).toBe(0)
    expect(summarize(evaluateScene(config), config.containers.items).geometricCovered).toBe(3)
    expect(parseConfig(JSON.parse(JSON.stringify(config)))).toEqual(config)
  })

  it('preserves forklift transforms, stack gaps, local offsets and rotated label corners', () => {
    const previous = structuredClone(v1Scene)
    previous.forklift = { x: 2, z: -1, yaw: 90, forkHeight: 0.5 }
    previous.containers.gap = 0.1
    previous.containers.items[0]!.offset = { x: 0.1, y: 0.2, z: 0.3 }
    previous.containers.items[0]!.yaw = -90
    previous.barcodes[0] = {
      ...previous.barcodes[0]!,
      side: 'right',
      u: 0.05,
      v: 0.03,
      rotation: 90,
    }
    const config = parseConfig(previous)
    const geometry = buildSceneGeometry(config)
    expectPoint(geometry.containers[0]!.center, { x: 2.875, y: 0.96, z: -1.1 })
    expectPoint(geometry.containers[1]!.center, { x: 2.575, y: 1.38, z: -1 })
    expectPoint(geometry.containers[2]!.center, { x: 2.575, y: 2, z: -1 })
    expect(geometry.containers[0]!.yaw).toBe(0)
    const label = geometry.barcodes[0]!
    expectPoint(label.center, { x: 3.478, y: 0.99, z: -1.15 })
    expectPoint(label.normal, { x: 1, y: 0, z: 0 })
    const corners = [
      { x: 3.478, y: 0.91, z: -1.195 },
      { x: 3.478, y: 1.07, z: -1.195 },
      { x: 3.478, y: 1.07, z: -1.105 },
      { x: 3.478, y: 0.91, z: -1.105 },
    ]
    label.corners.forEach((point, index) => expectPoint(point, corners[index]!))
    expectPoint(
      resolveScanner(config.scanners[0]!, config.stands).position,
      previous.scanners[0]!.position,
    )
  })

  it('loads the legacy file through the store without treating its optics as passport data', () => {
    const store = useSceneStore.getState()
    store.load(createDefaultConfig())
    store.load(structuredClone(v1Scene))
    const config = useSceneStore.getState().config
    expect(config.version).toBe(2)
    expect(config.barcodes.map((label) => label.value)).toEqual(['C1', 'C2', 'C3'])
    expect(evaluateScene(config).every((result) => !result.eligible)).toBe(true)
    store.load(createDefaultConfig())
  })
})

describe('instance identity and references', () => {
  it.each([
    [
      'scanners',
      (config: SceneConfig) => {
        config.scanners.push(structuredClone(config.scanners[0]!))
      },
    ],
    [
      'containers',
      (config: SceneConfig) => {
        config.containers.items.push(structuredClone(config.containers.items[0]!))
      },
    ],
    [
      'labels',
      (config: SceneConfig) => {
        config.barcodes.push(structuredClone(config.barcodes[0]!))
      },
    ],
    [
      'stands',
      (config: SceneConfig) => {
        config.stands.push(structuredClone(config.stands[0]!))
      },
    ],
  ])('rejects duplicate %s instance IDs', (_, invalidate) => {
    const config = createDefaultConfig()
    invalidate(config)
    expect(() => parseConfig(config)).toThrow()
  })

  it('rejects dangling container and stand references, including after trimming IDs', () => {
    const config = createDefaultConfig()
    expect(() =>
      parseConfig({ ...config, barcodes: [{ ...config.barcodes[0]!, containerId: 'missing' }] }),
    ).toThrow()
    expect(() =>
      parseConfig({ ...config, scanners: [{ ...config.scanners[0]!, mountId: 'missing' }] }),
    ).toThrow()
    expect(() =>
      parseConfig({ ...config, barcodes: [{ ...config.barcodes[0]!, id: ' ' }] }),
    ).toThrow()
    expect(() =>
      parseConfig({ ...config, scanners: [{ ...config.scanners[0]!, id: ' ' }] }),
    ).toThrow()
    expect(() =>
      parseConfig({
        ...config,
        containers: { ...config.containers, items: [{ ...config.containers.items[0]!, id: ' ' }] },
      }),
    ).toThrow()
    expect(() => parseConfig({ ...config, stands: [{ ...config.stands[0]!, id: ' ' }] })).toThrow()
    expect(() =>
      parseConfig({
        ...config,
        barcodes: [
          config.barcodes[0]!,
          { ...config.barcodes[1]!, id: ` ${config.barcodes[0]!.id} ` },
        ],
      }),
    ).toThrow()
  })

  it('rejects invalid V1 identities before migration can conceal them', () => {
    const previous = structuredClone(v1Scene)
    previous.containers.items[1]!.id = previous.containers.items[0]!.id
    expect(() => parseConfig(previous)).toThrow()
    const duplicateScanner = structuredClone(v1Scene)
    duplicateScanner.scanners.push(structuredClone(duplicateScanner.scanners[0]!))
    expect(() => parseConfig(duplicateScanner)).toThrow()
    const missingContainer = structuredClone(v1Scene)
    missingContainer.barcodes[0]!.containerId = 'C4'
    expect(() => parseConfig(missingContainer)).toThrow()
  })
})
