import { createDefaultConfig } from '../src/store/defaults'
import { describe, expect, it } from 'vitest'
import v1Scene from './fixtures/v1-scene.json'
import { parseConfig, serializeConfig, type SceneConfig, type Vec3 } from '../src/types/config'
import { buildSceneGeometry } from '../src/engine/geometry'
import { resolveScanner } from '../src/engine/mounts'
import { evaluateScene, summarize } from '../src/engine/visibility'
import { useSceneStore } from '../src/store/sceneStore'
import { scannerBasis } from '../src/engine/math'

function expectPoint(actual: Vec3, expected: Vec3) {
  expect(actual.x).toBeCloseTo(expected.x, 10)
  expect(actual.y).toBeCloseTo(expected.y, 10)
  expect(actual.z).toBeCloseTo(expected.z, 10)
}
function expectOrientation(
  actual: Parameters<typeof scannerBasis>[0],
  expected: Parameters<typeof scannerBasis>[0],
) {
  const a = scannerBasis(actual)
  const b = scannerBasis(expected)
  expectPoint(a.right, b.right)
  expectPoint(a.up, b.up)
  expectPoint(a.forward, b.forward)
}

describe('V1 migration', () => {
  it('preserves container and optical world poses while migrating front markings to LEFT/RIGHT', () => {
    const config = parseConfig(v1Scene)
    const geometry = buildSceneGeometry(config)
    expect(config.version).toBe(2)
    expect(config.modelRevision).toBe(3)
    expect(config.currency).toBe('RUB')
    expect(config.barcodes).toHaveLength(6)
    expect(new Set(config.barcodes.map((label) => label.id)).size).toBe(6)
    for (const [index, y] of [0.5, 1.02, 1.54].entries()) {
      const container = geometry.containers[index]!
      expectPoint(container.center, { x: 0, y, z: 0 })
      expect(container.yaw).toBe(0)
      expect(container.size).toEqual({ x: 1.2, y: 0.52, z: 0.8 })
      const labels = geometry.barcodes.filter((label) => label.containerId === container.id)
      const left = labels.find((label) => label.side === 'left')!
      const right = labels.find((label) => label.side === 'right')!
      expect(labels).toHaveLength(2)
      expect(left.id).toBe(v1Scene.barcodes[index]!.id)
      expectPoint(left.center, { x: -0.603, y, z: 0 })
      expectPoint(left.normal, { x: -1, y: 0, z: 0 })
      expectPoint(right.center, { x: 0.603, y, z: 0 })
      expectPoint(right.normal, { x: 1, y: 0, z: 0 })
      expect(
        config.barcodes
          .filter((label) => label.containerId === container.id)
          .map((label) => label.value),
      ).toEqual([container.id, container.id])
    }
    for (const [index, previous] of v1Scene.scanners.entries()) {
      const scanner = resolveScanner(config.scanners[index]!, config.stands)
      expectPoint(scanner.position, previous.position)
      expectOrientation(scanner, previous)
      expect(scanner.supportedCodes).toEqual({
        ean13: true,
        code128: true,
        qr: null,
        datamatrix: null,
      })
      expect(scanner.dataSource).toBe('demo')
    }
    expect(summarize(evaluateScene(config), config.containers.items).covered).toBe(0)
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
    const label = geometry.barcodes.find((label) => label.id === previous.barcodes[0]!.id)!
    expect(label.side).toBe('right')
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
    expect(config.barcodes.map((label) => label.value)).toEqual([
      'C1',
      'C1',
      'C2',
      'C2',
      'C3',
      'C3',
    ])
    expect(evaluateScene(config).every((result) => !result.eligible)).toBe(true)
    store.load(createDefaultConfig())
  })
})

describe('inline V2 mounting migration', () => {
  it('preserves optical position and the full basis with a rotated parent and local bracket', () => {
    const previous = createDefaultConfig()
    delete previous.modelRevision
    previous.stands[0] = {
      ...previous.stands[0]!,
      position: { x: 2, y: 0.2, z: 3 },
      height: 1,
      yaw: 90,
    }
    Object.assign(previous.scanners[0]!, {
      mountOffset: { x: 1, y: 0.25, z: 0 },
      bracketYaw: 90,
      bracketPitch: 0,
      yaw: 0,
      pitch: 30,
      roll: 0,
    })
    const legacy = {
      ...previous,
      scanners: previous.scanners.map(
        ({ bracketOffset: _bracketOffset, opticalOffset: _opticalOffset, ...scanner }) => scanner,
      ),
    }
    const migrated = parseConfig(legacy)
    const world = resolveScanner(migrated.scanners[0]!, migrated.stands)
    expectPoint(world.position, { x: 2, y: 1.45, z: 2 })
    const basis = scannerBasis(world)
    expectPoint(basis.right, { x: 0, y: 0, z: -1 })
    expectPoint(basis.up, { x: 0.5, y: Math.sqrt(3) / 2, z: 0 })
    expectPoint(basis.forward, { x: -Math.sqrt(3) / 2, y: 0.5, z: 0 })
    expect(migrated.scanners[0]!.bracketYaw).toBeCloseTo(0)
    expect(migrated.scanners[0]!.opticalOffset).not.toEqual({ x: 0, y: 0, z: 0 })
    expect(parseConfig(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated)
    const reloaded = parseConfig(JSON.parse(JSON.stringify(serializeConfig(migrated))))
    const reloadedWorld = resolveScanner(reloaded.scanners[0]!, reloaded.stands)
    expectPoint(reloadedWorld.position, world.position)
    expectOrientation(reloadedWorld, world)
    expect(reloaded.scanners).toEqual(migrated.scanners)
    expect(serializeConfig(reloaded)).toEqual(serializeConfig(migrated))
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

// Legacy placement can contain two physical labels on the same face.
it('preserves both label instance IDs and placements when moving a legacy right/right pair', () => {
  const config = createDefaultConfig()
  delete config.modelRevision
  const pair = config.barcodes.filter(
    (label) => label.containerId === config.containers.items[0]!.id,
  )
  pair[0]!.side = pair[1]!.side = 'right'
  pair[0]!.u = 0.03
  pair[1]!.u = -0.09
  const migrated = parseConfig(config)
  for (const original of pair)
    expect(migrated.barcodes.find((label) => label.id === original.id)?.u).toBe(original.u)
})
