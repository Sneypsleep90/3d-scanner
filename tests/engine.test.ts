import { createFixtureConfig as createDefaultConfig } from './fixtures/scenes'
import { describe, expect, it } from 'vitest'
import {
  createScanner,
  createPreset,
  createLayout,
  createDefaultConfig as createWorkingConfig,
} from '../src/store/defaults'
import { buildSceneGeometry } from '../src/engine/geometry'
import { evaluateScene, evaluatePair, comparePresets, summarize } from '../src/engine/visibility'
import { intersectSegmentBox, scannerBasis, toCamera } from '../src/engine/math'
import { parseConfig, type SceneConfig } from '../src/types/config'
import type { BarcodeGeometry, BoxObstacle } from '../src/engine/geometry'

const barcode: BarcodeGeometry = {
  id: 'B1',
  containerId: 'C1',
  center: { x: 0, y: 1, z: 0 },
  normal: { x: 0, y: 0, z: 1 },
  corners: [
    { x: -0.08, y: 0.96, z: 0 },
    { x: 0.08, y: 0.96, z: 0 },
    { x: 0.08, y: 1.04, z: 0 },
    { x: -0.08, y: 1.04, z: 0 },
  ],
  width: 0.16,
  height: 0.08,
  moduleWidth: 0.001,
  inverted: false,
  surfaceFits: true,
}
const scanner = () => ({
  ...createScanner(0),
  position: { x: 0, y: 1, z: 1.5 },
  yaw: 0,
  pitch: 0,
  roll: 0,
  bracketOffset: { x: 0, y: 0, z: 0 },
  opticalOffset: { x: 0, y: 0, z: 0 },
  dataSource: 'datasheet' as const,
  datasheetReference: 'test fixture',
})
const criteria = createDefaultConfig().criteria

function verifiedConfig(): SceneConfig {
  const config = createDefaultConfig()
  config.scanners = config.scanners.map((item) => ({
    ...item,
    dataSource: 'datasheet',
    datasheetReference: 'test fixture',
  }))
  return config
}

it('projects in a consistent Y-up camera basis including scanner roll', () => {
  expect(toCamera({ x: 0, y: 1, z: 0 }, scanner())).toEqual({ x: 0, y: 0, z: 1.5 })
  const basis = scannerBasis({ ...scanner(), roll: 90 })
  expect(basis.right.y).toBeCloseTo(1)
})

it('accepts a fully visible, front-facing label and calculates image pixels', () => {
  const result = evaluatePair(scanner(), barcode, [], criteria)
  expect(result.status).toBe('visible')
  expect(result.distance).toBeCloseTo(1.5)
  expect(result.angle).toBeCloseTo(0)
  expect(result.pixelWidth).toBeGreaterThan(300)
  expect(result.pixelsPerModule).toBeGreaterThan(2)
  expect(result.eligible).toBe(true)
  expect(result.dataStatus).toBe('confirmed')
})

it('rejects a label outside the frustum, including behind the scanner', () => {
  expect(evaluatePair({ ...scanner(), yaw: 180 }, barcode, [], criteria).status).toBe('out_of_fov')
  expect(
    evaluatePair({ ...scanner(), position: { x: 4, y: 1, z: 1.5 } }, barcode, [], criteria).status,
  ).toBe('out_of_fov')
})

it('detects partial clipping even when the barcode centre is in view', () => {
  expect(evaluatePair({ ...scanner(), horizontalFov: 4 }, barcode, [], criteria).status).toBe(
    'partially_visible',
  )
})

it('detects polygon overlap even with all four corners outside the frustum', () => {
  expect(
    evaluatePair({ ...scanner(), horizontalFov: 2, verticalFov: 1 }, barcode, [], criteria).status,
  ).toBe('partially_visible')
})

it('checks the angle between the surface normal and the camera direction', () => {
  expect(
    evaluatePair(scanner(), { ...barcode, normal: { x: 0, y: 0, z: -1 } }, [], criteria).status,
  ).toBe('invalid_angle')
})

it('does not exempt the label owner from line-of-sight blockers', () => {
  const blocker: BoxObstacle = {
    id: 'container:C1',
    center: { x: 0, y: 1, z: 0.75 },
    size: { x: 1, y: 1, z: 0.2 },
    yaw: 25,
  }
  const result = evaluatePair(scanner(), barcode, [blocker], criteria)
  expect(result.status).toBe('occluded')
  expect(result.visibleSamples).toBe(0)
  expect(result.geometricPass).toBe(false)
  expect(result.eligible).toBe(false)
})

it('applies working distance to every corner, rather than only the centre', () => {
  expect(evaluatePair({ ...scanner(), maxDistance: 1 }, barcode, [], criteria).status).toBe(
    'out_of_distance',
  )
  expect(evaluatePair({ ...scanner(), maxDistance: 1.501 }, barcode, [], criteria).status).toBe(
    'out_of_distance',
  )
})

it('requires pixels across the barcode narrow module', () => {
  expect(evaluatePair({ ...scanner(), resolutionWidth: 80 }, barcode, [], criteria).status).toBe(
    'too_small',
  )
})

it('intersects rotated blocker boxes and ignores blockers beyond the label', () => {
  const blocker: BoxObstacle = {
    id: 'blocker',
    center: { x: 0, y: 1, z: 0.75 },
    size: { x: 1, y: 1, z: 0.1 },
    yaw: 45,
  }
  expect(intersectSegmentBox(scanner().position, barcode.center, blocker)).toBe(true)
  expect(evaluatePair(scanner(), barcode, [blocker], criteria).status).toBe('occluded')
  expect(
    intersectSegmentBox(scanner().position, barcode.center, {
      ...blocker,
      center: { x: 0, y: 1, z: -2 },
    }),
  ).toBe(false)
})

it('reports a partial occlusion when only part of the rectangle is blocked', () => {
  const blocker: BoxObstacle = {
    id: 'blocker',
    center: { x: 0.04, y: 1, z: 0.75 },
    size: { x: 0.06, y: 1, z: 0.1 },
    yaw: 0,
  }
  expect(evaluatePair(scanner(), barcode, [blocker], criteria).status).toBe('partially_visible')
})

it('does not pass a code extending beyond its container surface', () => {
  expect(evaluatePair(scanner(), { ...barcode, surfaceFits: false }, [], criteria).status).toBe(
    'partially_visible',
  )
})

describe('scene geometry and configuration', () => {
  it('places three labels on the stacked containers and lifts them with the forks', () => {
    const config = createDefaultConfig()
    const geometry = buildSceneGeometry(config)
    expect(geometry.barcodes).toHaveLength(3)
    expect(geometry.barcodes[1]!.center.y - geometry.barcodes[0]!.center.y).toBeCloseTo(
      config.containers.height,
    )
    config.forklift.forkHeight += 0.5
    const lifted = buildSceneGeometry(config)
    expect(lifted.barcodes[0]!.center.y - geometry.barcodes[0]!.center.y).toBeCloseTo(0.5)
  })

  it('rotates all containers and labels with the forklift', () => {
    const config = createDefaultConfig()
    config.forklift.yaw = 90
    const geometry = buildSceneGeometry(config)
    expect(geometry.barcodes[0]!.normal.x).toBeCloseTo(1)
    expect(geometry.barcodes[0]!.normal.z).toBeCloseTo(0)
  })

  it('uses the same forklift collision geometry as the renderer', () => {
    const geometry = buildSceneGeometry(createDefaultConfig())
    expect(geometry.forkliftParts.some((part) => part.id.includes('mast'))).toBe(true)
    expect(geometry.obstacles.length).toBeGreaterThan(10)
  })

  it('produces every scanner × barcode pair and keeps demo coverage provisional', () => {
    const config = createDefaultConfig()
    const results = evaluateScene(config)
    expect(results).toHaveLength(6)
    const summary = summarize(results, config.containers.items, config.criteria.redundancyTarget)
    expect(summary.covered).toBe(0)
    expect(summary.geometricCovered).toBe(3)
    expect(summary.passed).toBe(false)
    expect(summarize(evaluateScene(verifiedConfig()), config.containers.items).covered).toBe(3)
  })

  it('separates optical visibility from decoder capacity and 1D/inverse support', () => {
    const config = createDefaultConfig()
    config.scanners = [
      {
        ...scanner(),
        // Preserve optical position (0,1,2.2) with the housing behind the lens.
        position: { x: 0.012, y: 1, z: 2.472 },
        bracketOffset: { x: 0, y: 0, z: -0.18 },
        opticalOffset: { x: -0.012, y: 0, z: -0.092 },
        verticalFov: 80,
        maxCodes: 1,
        supportsMulticode: false,
      },
    ]
    const results = evaluateScene(config)
    expect(results.some((result) => result.geometricPass)).toBe(true)
    expect(results.every((result) => !result.eligible)).toBe(true)
    expect(results.some((result) => result.reason.includes('кадр'))).toBe(true)
    config.scanners[0]!.supportsMulticode = true
    config.scanners[0]!.maxCodes = 8
    expect(evaluateScene(config).some((result) => result.eligible)).toBe(true)
    config.scanners[0]!.supportedCodes.code128 = false
    expect(evaluateScene(config).every((result) => !result.eligible)).toBe(true)
    config.scanners[0]!.supportedCodes.code128 = true
    config.barcodes[0]!.inverted = true
    config.scanners[0]!.supportsInverse = false
    expect(
      evaluateScene(config).find((result) => result.barcodeId === config.barcodes[0]!.id)?.eligible,
    ).toBe(false)
  })

  it('compares explicit unrestricted quantities with consistent optics and deterministic layout', () => {
    const config = createWorkingConfig()
    config.scanners.forEach((item) => {
      item.dataSource = 'datasheet'
      item.datasheetReference = 'test fixture'
    })
    const comparison = comparePresets(config, config.scanners[0]!, [0, 1, 7, 27], 'left')
    expect(comparison.map((item) => item.count)).toEqual([0, 1, 7, 27])
    expect(comparison[0]!.covered).toBe(0)
    expect(comparePresets(config).map((item) => item.count)).toEqual([2])
    expect(
      createPreset(config, 27, { ...config.scanners[0]!, resolutionWidth: 1234 }).every(
        (item) => item.resolutionWidth === 1234,
      ),
    ).toBe(true)
    const options = { count: 7, layout: 'opposite' as const, distance: 1.75 }
    expect(createLayout(config, options)).toEqual(createLayout(config, options))
    expect(comparePresets(config, config.scanners[0], [2], 'left')[0]!.covered).toBe(3)
  })

  it('validates v2 JSON, finite ranges and unique IDs while enforcing the fixed working scene', () => {
    const config = createWorkingConfig()
    expect(parseConfig(JSON.parse(JSON.stringify(config)))).toEqual(config)
    expect(() => parseConfig({ ...config, version: 99 })).toThrow()
    expect(() =>
      parseConfig({ ...config, containers: { ...config.containers, width: -1 } }),
    ).toThrow()
    expect(() =>
      parseConfig({ ...config, scanners: [config.scanners[0], config.scanners[0]] }),
    ).toThrow()
    expect(() => parseConfig({ ...config, barcodes: [] })).toThrow()
    expect(() =>
      parseConfig({ ...config, containers: { ...config.containers, items: [] } }),
    ).toThrow()
    expect(() => parseConfig({ ...config, forklift: { ...config.forklift, yaw: NaN } })).toThrow()
  })
})

it('rejects a label with its centre too close even when all corners exceed the minimum distance', () => {
  const closeScanner = {
    ...scanner(),
    position: { x: 0, y: 1, z: 0.39 },
    minDistance: 0.4,
    horizontalFov: 50,
    verticalFov: 40,
  }
  expect(evaluatePair(closeScanner, barcode, [], criteria).status).toBe('out_of_distance')
})

it('distinguishes left, right and opposite layouts using physical visibility of fixed label faces', () => {
  const config = createWorkingConfig()
  const template = {
    ...config.scanners[0]!,
    dataSource: 'datasheet' as const,
    datasheetReference: 'test fixture',
  }
  const visibleSides = (layout: 'left' | 'right' | 'opposite') => {
    const placement = createLayout(config, { count: 4, layout, distance: 1.75 }, template)
    const results = evaluateScene({ ...config, ...placement })
    expect(summarize(results, config.containers.items).covered).toBe(3)
    return [...new Set(results.filter((pair) => pair.eligible).map((pair) => pair.side))].sort()
  }
  expect(visibleSides('left')).toEqual(['left'])
  expect(visibleSides('right')).toEqual(['right'])
  expect(visibleSides('opposite')).toEqual(['left', 'right'])
})

it('uses the worst module scale under perspective instead of the average full-code width', () => {
  const config = createDefaultConfig()
  config.containers.width = 1.2
  config.containers.height = 0.52
  config.barcodes[0]!.width = 1
  config.barcodes[0]!.height = 0.09
  config.barcodes[0]!.moduleWidth = 0.003703909649
  const label = buildSceneGeometry(config).barcodes[0]!
  const camera = {
    ...scanner(),
    position: { x: 0.809016994, y: label.center.y, z: label.center.z + 0.587785252 },
    yaw: 54,
    horizontalFov: 100,
    verticalFov: 80,
    resolutionWidth: 1920,
    resolutionHeight: 1200,
    minDistance: 0.4,
  }
  const result = evaluatePair(camera, label, [], criteria)
  expect(result.pixelsPerModule).toBeLessThan(1)
  expect(result.geometry.status).toBe('VISIBLE')
  expect(result.optical.status).toBe('FAIL')
  expect(result.eligible).toBe(false)
})

it('does not count perspective shear along the bars as usable module resolution', () => {
  const config = createDefaultConfig()
  config.barcodes[0]!.rotation = 45
  config.barcodes[0]!.moduleWidth = 0.001880136
  const label = buildSceneGeometry(config).barcodes[0]!
  const angle = (54 * Math.PI) / 180
  const camera = {
    ...scanner(),
    position: {
      x: 1.5 * Math.sin(angle),
      y: label.center.y,
      z: label.center.z + 1.5 * Math.cos(angle),
    },
    yaw: 54,
    horizontalFov: 50,
    verticalFov: 50,
    resolutionWidth: 1920,
    resolutionHeight: 1920,
  }
  const result = evaluatePair(camera, label, [], criteria)
  expect(result.pixelsPerModule).toBeLessThan(2)
  expect(result.geometry.status).toBe('VISIBLE')
  expect(result.optical.status).toBe('FAIL')
  expect(result.eligible).toBe(false)
})

it('keeps generated scanner presets valid when the forklift reaches the coordinate boundary', () => {
  const config = createWorkingConfig()
  config.forklift.x = 20
  config.forklift.z = 20
  const scanners = createPreset(config, 6)
  expect(() => parseConfig({ ...config, scanners })).not.toThrow()
})
