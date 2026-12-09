import { expect, it } from 'vitest'
import { createDefaultConfig, createScanner } from '../src/store/defaults'
import { buildSceneGeometry } from '../src/engine/geometry'
import { evaluatePair, evaluateScene } from '../src/engine/visibility'
import { add, rotateY, sub } from '../src/engine/math'
import { compareConfigurations, equipmentCost, formatCost } from '../src/engine/comparison'
import { parseConfig, parseWorkspace, serializeConfig, type SceneConfig } from '../src/types/config'

const opticalScanner = () => ({
  ...createScanner(0),
  bracketOffset: { x: 0, y: 0, z: 0 },
  opticalOffset: { x: 0, y: 0, z: 0 },
})

/** Preserve the original EAN module dimensions on an abstract front plane. */
const frontLabel = (config: SceneConfig) => {
  config.barcodes[0]!.side = 'front'
  return buildSceneGeometry(config).barcodes[0]!
}

it('checks depth of field along the optical axis independently of Euclidean working distance', () => {
  const config = createDefaultConfig()
  const original = frontLabel(config)
  const barcode = {
    ...original,
    center: { x: 0.5, y: 1, z: 0 },
    corners: [
      { x: 0.1, y: 0.95, z: 0 },
      { x: 0.9, y: 0.95, z: 0 },
      { x: 0.9, y: 1.05, z: 0 },
      { x: 0.1, y: 1.05, z: 0 },
    ] as typeof original.corners,
    width: 0.8,
    height: 0.1,
    moduleWidth: 0.001,
    marking: undefined,
    inverted: false,
  }
  const scanner = {
    ...opticalScanner(),
    position: { x: 0, y: 1, z: 1.5 },
    horizontalFov: 80,
    verticalFov: 60,
    resolutionWidth: 5120,
    resolutionHeight: 5120,
    yaw: 0,
    pitch: 0,
    roll: 0,
    depthOfFieldNear: 1.49,
    depthOfFieldFar: 1.51,
    dataSource: 'datasheet' as const,
    datasheetReference: 'Test fixture only',
  }
  expect(evaluatePair(scanner, barcode, [], config.criteria).eligible).toBe(true)
})

it('uses the worst passport module threshold inside a tilted label, including intermediate table rows', () => {
  const config = createDefaultConfig(),
    label = frontLabel(config)
  const tilted = {
    ...label,
    normal: rotateY(label.normal, 45),
    corners: label.corners.map((point) =>
      add(label.center, rotateY(sub(point, label.center), 45)),
    ) as typeof label.corners,
  }
  const scanner = {
    ...opticalScanner(),
    position: { ...label.center, z: label.center.z + 2 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    resolutionWidth: 10240,
    resolutionHeight: 10240,
    fovSource: 'table' as const,
    fovReferenceDistance: 2,
    fovTable: [1.8, 1.999, 2, 2.001, 2.2].map((distance) => ({
      distance,
      width: 0.8375 * distance,
      height: 0.8375 * distance,
      minModule: distance === 2 ? 0.002 : 0.0001,
    })),
    dataSource: 'datasheet' as const,
    datasheetReference: 'Test fixture only',
  }
  const result = evaluatePair(scanner, tilted, [], config.criteria)
  expect(result.geometry.status).toBe('VISIBLE')
  expect(result.optical.status).toBe('FAIL')
  expect(result.status).toBe('module_too_small')
  expect(result.verdict).toBe('FAIL')
})

it('never overstates PPM when a table becomes wider than its reference-distance cone', () => {
  const config = createDefaultConfig(),
    label = frontLabel(config)
  const scanner = {
    ...opticalScanner(),
    position: { ...label.center, z: label.center.z + 2 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    resolutionWidth: 5120,
    resolutionHeight: 5120,
    minPixelsPerModule: 3,
    fovSource: 'table' as const,
    fovReferenceDistance: 1,
    fovTable: [
      { distance: 1, width: 0.5, height: 0.5, minModule: 0.0001 },
      { distance: 2, width: 2, height: 2, minModule: 0.0001 },
      { distance: 3, width: 3, height: 3, minModule: 0.0001 },
    ],
    dataSource: 'datasheet' as const,
    datasheetReference: 'Test fixture only',
  }
  const result = evaluatePair(scanner, label, [], config.criteria)
  expect(result.pixelsPerModule).toBeCloseTo(2.155789, 5)
  expect(result.geometry.status).toBe('VISIBLE')
  expect(result.optical.status).toBe('FAIL')
  expect(result.verdict).toBe('FAIL')
})

it('preserves a known unsupported-decoder FAIL even if MultiCode is unknown', () => {
  const config = createDefaultConfig()
  config.scanners = [
    {
      ...config.scanners[0]!,
      supportedCodes: { ...config.scanners[0]!.supportedCodes, ean13: false },
      supportsMulticode: null,
      dataSource: 'datasheet',
      datasheetReference: 'Test fixture only',
    },
  ]
  const results = evaluateScene(config).filter((pair) => pair.geometricPass)
  expect(results.length).toBeGreaterThan(0)
  expect(
    results.every((pair) => pair.verdict === 'FAIL' && pair.reason.includes('не поддерживается')),
  ).toBe(true)
})

it('marks a provisional PPM threshold as an assumption and never confirms it', () => {
  const config = createDefaultConfig(),
    label = frontLabel(config)
  const scanner = {
    ...opticalScanner(),
    position: { ...label.center, z: label.center.z + 1.5 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    minPixelsPerModule: null,
    dataSource: 'datasheet' as const,
    datasheetReference: 'Test fixture only',
  }
  const result = evaluatePair(scanner, label, [], config.criteria)
  expect(result.geometricPass).toBe(true)
  expect(result.ppmThresholdAssumed).toBe(true)
  expect(result.verdict).toBe('UNKNOWN')
  const unsupported = evaluatePair(
    { ...scanner, sensorWidth: null, supportedCodes: { ...scanner.supportedCodes, ean13: false } },
    label,
    [],
    config.criteria,
  )
  expect(unsupported.verdict).toBe('FAIL')
})

it('keeps equipment subtotals in their own currencies without summing them', () => {
  const config = createDefaultConfig()
  config.scanners[0]!.price = 100
  config.scanners[0]!.priceCurrency = 'RUB'
  config.scanners[1]!.price = 200
  config.scanners[1]!.priceCurrency = 'EUR'
  config.stands.forEach((stand) => {
    stand.price = 10
  })
  const cost = equipmentCost(config)
  expect(cost.total).toBeNull()
  expect(cost.subtotals).toEqual({ RUB: 120, EUR: 200 })
  expect(formatCost(cost)).toContain('120 RUB + 200 EUR')
})

it('rejects duplicate catalog IDs before accepting a workspace and preserves old inline v2 input', () => {
  const config = createDefaultConfig(),
    canonical = serializeConfig(config)
  const profile = canonical.scannerProfiles[0]!
  expect(() =>
    parseWorkspace({
      kind: 'scanlab-workspace',
      version: 1,
      config: canonical,
      variants: [],
      catalog: [profile, profile],
    }),
  ).toThrow()
  expect(parseConfig(JSON.parse(JSON.stringify(config)))).toEqual(config)
})

it('keeps formerly valid empty inline profile IDs and long model names importable', () => {
  const config = createDefaultConfig()
  config.scanners[0]!.profileId = ''
  config.scanners[0]!.model = 'М'.repeat(160)
  const restored = parseConfig(serializeConfig(parseConfig(config)))
  expect(restored.scanners[0]!.model).toBe('М'.repeat(160))
  expect(
    restored.scannerProfiles.find((profile) => profile.id === restored.scanners[0]!.profileId)!.name
      .length,
  ).toBeLessThanOrEqual(120)
})

it('counts unknown decoder support in comparison as well as in the main summary', () => {
  const config = createDefaultConfig()
  config.scanners.forEach((scanner) => {
    scanner.dataSource = 'datasheet'
    scanner.datasheetReference = 'Test fixture only'
    scanner.supportedCodes.ean13 = null
  })
  expect(
    compareConfigurations([{ id: 'test', name: 'Test fixture', config }])[0]!.unknownSpecifications,
  ).toBeGreaterThan(0)
})
