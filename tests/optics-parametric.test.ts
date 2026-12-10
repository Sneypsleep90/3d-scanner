import { createFixtureConfig as createDefaultConfig } from './fixtures/scenes'
import { describe, expect, it } from 'vitest'
import { createBarcode, createScanner } from '../src/store/defaults'
import { parseConfig, type SceneConfig, type Scanner } from '../src/types/config'
import { buildSceneGeometry, type BarcodeGeometry } from '../src/engine/geometry'
import { rotateVector, sub } from '../src/engine/math'
import { offsetFromWorld, resolveScanner } from '../src/engine/mounts'
import {
  aggregateContainerResults,
  evaluatePair,
  evaluateScene,
  summarize,
} from '../src/engine/visibility'

const criteria = createDefaultConfig().criteria
const label: BarcodeGeometry = {
  id: 'label',
  containerId: 'container',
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

function scanner(): Scanner {
  return {
    ...createScanner(0),
    position: { x: 0, y: 1, z: 1.5 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    bracketOffset: { x: 0, y: 0, z: 0 },
    opticalOffset: { x: 0, y: 0, z: 0 },
    dataSource: 'datasheet',
    datasheetReference: 'test fixture',
  }
}

function singleContainerScene(): SceneConfig {
  const config = createDefaultConfig()
  config.containers.items = [config.containers.items[0]!]
  config.barcodes = [config.barcodes[0]!]
  config.stands = []
  const opticalPosition = { x: 0, y: 0.5, z: 1.903 }
  const bracketOffset = { x: 0, y: 0, z: -0.18 }
  const opticalOffset = { x: -0.012, y: 0, z: -0.092 }
  config.scanners = [
    {
      ...scanner(),
      // Keep the original optical pose while moving the physical pivots behind the lens.
      position: sub(sub(opticalPosition, bracketOffset), opticalOffset),
      bracketOffset,
      opticalOffset,
    },
  ]
  return config
}

describe('nullable optical inputs and data provenance', () => {
  it.each(['resolutionWidth', 'resolutionHeight', 'minDistance', 'maxDistance'] as const)(
    'reports unknown optics when %s is unavailable',
    (field) => {
      const result = evaluatePair({ ...scanner(), [field]: null }, label, [], criteria)
      expect(result.status).toBe('unknown_optics')
      expect(result.dataStatus).toBe('incomplete')
      expect(result.geometry.status).toBe('VISIBLE')
      expect(result.geometricPass).toBe(true)
      expect(result.optical.status).toBe('UNKNOWN')
      expect(result.eligible).toBe(false)
      for (const value of [
        result.distance,
        result.angle,
        result.pixelWidth,
        result.pixelHeight,
        result.pixelsPerModuleX,
        result.pixelsPerModuleY,
      ]) {
        expect(Number.isFinite(value)).toBe(true)
      }
      if (field === 'resolutionWidth' || field === 'resolutionHeight') {
        expect(result.pixelWidth).toBe(0)
        expect(result.pixelsPerModule).toBe(0)
      } else {
        const complete = evaluatePair(scanner(), label, [], criteria)
        expect(result.pixelWidth).toBeCloseTo(complete.pixelWidth)
        expect(result.pixelsPerModule).toBeCloseTo(complete.pixelsPerModule)
      }
    },
  )

  it('derives missing FOV from sensor and focal length but preserves genuinely unknown optics', () => {
    const reference = evaluatePair(scanner(), label, [], criteria)
    const derived = evaluatePair(
      { ...scanner(), horizontalFov: null, fovSource: 'legacy', verticalFov: null },
      label,
      [],
      criteria,
    )
    expect(derived.status).toBe('visible')
    expect(derived.eligible).toBe(true)
    expect(derived.pixelsPerModule).toBeCloseTo(reference.pixelsPerModule, 10)
    const unknown = evaluatePair(
      { ...scanner(), horizontalFov: null, fovSource: 'legacy', sensorWidth: null },
      label,
      [],
      criteria,
    )
    expect(unknown.status).toBe('unknown_optics')
    expect(unknown.projectedCorners).toEqual([])
  })

  it.each([
    ['demo', ''],
    ['missing', ''],
    ['demo', 'Описание без паспортных характеристик'],
  ] as const)('keeps %s data with reference "%s" provisional', (dataSource, datasheetReference) => {
    const result = evaluatePair(
      { ...scanner(), dataSource, datasheetReference },
      label,
      [],
      criteria,
    )
    expect(result.status).toBe('visible')
    expect(result.geometricPass).toBe(true)
    expect(result.dataStatus).toBe('unverified')
    expect(result.eligible).toBe(false)
  })

  it('uses explicit FOV without requiring duplicated passport sensor data', () => {
    const result = evaluatePair({ ...scanner(), sensorWidth: null }, label, [], criteria)
    expect(result.geometricPass).toBe(true)
    expect(result.optical.status).toBe('PASS')
    expect(result.dataStatus).toBe('confirmed')
    expect(result.eligible).toBe(true)
  })

  it.each(['maxCodes', 'supportsMulticode', 'supportsInverse'] as const)(
    'does not require %s for a single normally printed code',
    (field) => {
      const config = singleContainerScene()
      config.scanners[0] = { ...config.scanners[0]!, [field]: null }
      const result = evaluateScene(config)[0]!
      expect(result.geometricPass).toBe(true)
      expect(result.compatibility.status).toBe('PASS')
      expect(result.dataStatus).toBe('confirmed')
      expect(result.eligible).toBe(true)
      expect(summarize([result], config.containers.items).covered).toBe(1)
    },
  )
})

describe.each(['qr', 'datamatrix'] as const)('%s matrix-code optics', (symbology) => {
  it.each([
    [160, 2048, 'x'],
    [2448, 160, 'y'],
  ] as const)(
    'rejects insufficient module sampling at resolution %s × %s on axis %s',
    (resolutionWidth, resolutionHeight, axis) => {
      const result = evaluatePair(
        { ...scanner(), resolutionWidth, resolutionHeight },
        { ...label, symbology },
        [],
        criteria,
      )
      const limiting = axis === 'x' ? result.pixelsPerModuleX : result.pixelsPerModuleY
      const other = axis === 'x' ? result.pixelsPerModuleY : result.pixelsPerModuleX
      expect(limiting).toBeLessThan(criteria.minPixelsPerModule)
      expect(other).toBeGreaterThan(criteria.minPixelsPerModule)
      expect(result.pixelHeight).toBeGreaterThan(criteria.minPixelHeight)
      expect(result.pixelsPerModule).toBe(limiting)
      expect(result.status).toBe('too_small')
      expect(result.geometry.status).toBe('VISIBLE')
      expect(result.optical.status).toBe('FAIL')
      expect(result.eligible).toBe(false)
    },
  )

  it.each([false, null] as const)(
    'requires explicit decoder support instead of 1D support (%s)',
    (support) => {
      const config = singleContainerScene()
      config.barcodes = [{ ...createBarcode('C1', 0, symbology), side: 'front' }]
      expect(evaluateScene(config)[0]!.eligible).toBe(true)
      config.scanners[0]!.supportedCodes[symbology] = support
      const result = evaluateScene(config)[0]!
      expect(result.symbology).toBe(symbology)
      expect(result.value).toBe(config.barcodes[0]!.value)
      expect(result.geometricPass).toBe(true)
      expect(result.eligible).toBe(false)
      config.scanners[0]!.supportedCodes[symbology] = true
      config.scanners[0]!.supportedCodes.code128 = false
      expect(evaluateScene(config)[0]!.eligible).toBe(true)
    },
  )
})

describe('conservative frame capacity and container coverage', () => {
  it.each([false, true])(
    'counts duplicate-value label instances against frame capacity (MultiCode %s)',
    (supportsMulticode) => {
      const config = singleContainerScene()
      config.barcodes[0]!.u = -0.15
      config.barcodes.push({ ...structuredClone(config.barcodes[0]!), id: 'copy', u: 0.15 })
      config.scanners[0]!.maxCodes = 1
      config.scanners[0]!.supportsMulticode = supportsMulticode
      const results = evaluateScene(config)
      expect(results).toHaveLength(2)
      expect(results.every((result) => result.geometricPass)).toBe(true)
      expect(results.every((result) => result.frameCount === 2)).toBe(true)
      expect(results.every((result) => !result.eligible)).toBe(true)
      expect(summarize(results, config.containers.items).covered).toBe(0)
      expect(summarize(results, config.containers.items).geometricCovered).toBe(1)
      config.scanners[0]!.supportsMulticode = true
      config.scanners[0]!.maxCodes = 2
      const accepted = aggregateContainerResults(config, evaluateScene(config))[0]!
      expect(accepted.barcodeCount).toBe(2)
      expect(accepted.uniqueValues).toEqual(['C1'])
      expect(accepted.covered).toBe(true)
      expect(accepted.scannerIds).toEqual([config.scanners[0]!.id])
      expect(accepted.redundant).toBe(false)
    },
  )

  it('includes a poorly resolved visible label in frame load but excludes a disabled label', () => {
    const config = singleContainerScene()
    config.barcodes[0]!.u = -0.15
    config.barcodes.push({
      ...structuredClone(config.barcodes[0]!),
      id: 'small-copy',
      u: 0.15,
      moduleWidth: 0.0003,
    })
    config.scanners[0]!.maxCodes = 1
    const crowded = evaluateScene(config)
    expect(crowded[1]!.status).toBe('too_small')
    expect(crowded[0]!.geometricPass).toBe(true)
    expect(crowded[0]!.frameCount).toBe(2)
    expect(crowded[0]!.eligible).toBe(false)
    config.barcodes[1]!.enabled = false
    const enabledOnly = evaluateScene(config)
    expect(enabledOnly).toHaveLength(2)
    expect(enabledOnly[0]!.frameCount).toBe(1)
    expect(enabledOnly[0]!.eligible).toBe(true)
    expect(enabledOnly[1]!.status).toBe('disabled')
    expect(enabledOnly[1]!.eligible).toBe(false)
  })

  it('does not turn absent labels, scanners or containers into a successful empty result', () => {
    const config = singleContainerScene()
    config.barcodes = []
    expect(() => parseConfig(config)).toThrow()
    expect(summarize(evaluateScene(config), config.containers.items)).toMatchObject({
      covered: 0,
      total: 1,
      passed: false,
      redundancyPassed: false,
    })
    expect(aggregateContainerResults(config, [])[0]).toMatchObject({
      barcodeCount: 0,
      covered: false,
    })
    config.containers.items = []
    expect(() => parseConfig(config)).toThrow()
    expect(summarize(evaluateScene(config), [])).toMatchObject({
      covered: 0,
      total: 0,
      passed: false,
      redundancyPassed: false,
    })
    const withoutScanners = singleContainerScene()
    withoutScanners.scanners = []
    expect(evaluateScene(withoutScanners)).toEqual([])
    expect(summarize([], withoutScanners.containers.items).covered).toBe(0)
  })

  it('retains the complete pair matrix for disabled devices, disabled labels and unknown optics', () => {
    const config = singleContainerScene()
    config.barcodes.push({
      ...structuredClone(config.barcodes[0]!),
      id: 'disabled-label',
      enabled: false,
    })
    config.scanners[0]!.enabled = false
    config.scanners.push({
      ...config.scanners[0]!,
      id: 'unknown-scanner',
      enabled: true,
      resolutionWidth: null,
    })
    // Disabled equipment remains opaque. Keep its body away from the active
    // scanner's optical center so this fixture isolates missing resolution.
    config.scanners[0] = {
      ...config.scanners[0]!,
      position: { ...config.scanners[0]!.position, x: 5 },
    }
    const results = evaluateScene(config)
    expect(results).toHaveLength(4)
    expect(new Set(results.map((result) => `${result.scannerId}/${result.barcodeId}`)).size).toBe(4)
    expect(
      results
        .filter((result) => result.scannerId === config.scanners[0]!.id)
        .every((result) => result.status === 'disabled'),
    ).toBe(true)
    const unknown = results.find(
      (result) =>
        result.scannerId === 'unknown-scanner' && result.barcodeId === config.barcodes[0]!.id,
    )!
    expect(unknown.status).toBe('unknown_optics')
    expect(unknown.geometry.status).toBe('VISIBLE')
    expect(unknown.optical.status).toBe('UNKNOWN')
    expect(results.every((result) => !result.eligible)).toBe(true)
    expect(summarize(results, config.containers.items).covered).toBe(0)
  })
})

it('evaluates a mounted scanner at its resolved world pose, independent of its stored position', () => {
  const config = singleContainerScene()
  config.scanners[0] = {
    ...config.scanners[0]!,
    position: { x: 10, y: 10, z: -10 },
    mountId: 'mount',
    mountOffset: { x: 0.2, y: 0.12, z: 0.1 },
    // The stand contributes +90°, so -90° locally preserves this test's
    // original world optical direction toward the front plane.
    yaw: -90,
  }
  config.stands = [
    {
      id: 'mount',
      name: 'Test stand',
      position: { x: 0, y: 0, z: 1.903 },
      height: 0.38,
      yaw: 90,
      price: null,
    },
  ]
  const mounted = config.scanners[0]!
  const opticalPosition = { x: 0.1, y: 0.5, z: 1.703 }
  const mountPosition = sub(
    sub(opticalPosition, rotateVector(mounted.bracketOffset, { yaw: 90, pitch: 0, roll: 0 })),
    mounted.opticalOffset,
  )
  mounted.mountOffset = offsetFromWorld(mountPosition, config.stands[0]!)
  const resolved = resolveScanner(mounted, config.stands)
  expect(resolved.position.x).toBeCloseTo(opticalPosition.x, 10)
  expect(resolved.position.y).toBeCloseTo(opticalPosition.y, 10)
  expect(resolved.position.z).toBeCloseTo(opticalPosition.z, 10)
  expect(buildSceneGeometry(config).barcodes[0]!.center.y).toBeCloseTo(0.5)
  const result = evaluateScene(config)[0]!
  expect(result.distance).toBeCloseTo(Math.hypot(0.1, 1.3), 10)
  expect(result.status).toBe('visible')
  expect(result.eligible).toBe(true)
  config.stands[0]!.position.x = 6
  expect(evaluateScene(config)[0]!.status).toBe('out_of_fov')
})
