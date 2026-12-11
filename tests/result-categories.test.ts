import { describe, expect, it } from 'vitest'
import { createDefaultConfig, createScanner } from '../src/store/defaults'
import type { Scanner } from '../src/types/config'
import { buildSceneGeometry, type BarcodeGeometry, type BoxObstacle } from '../src/engine/geometry'
import {
  createSceneEvaluator,
  evaluatePair,
  evaluateScene,
  summarize,
} from '../src/engine/visibility'
import { missingSpecifications } from '../src/engine/calibration'
import {
  buildCoverageAnalysis,
  geometryVisualStatus,
  pairVisualStatus,
} from '../src/engine/coverageAnalysis'
import { createFixtureConfig } from './fixtures/scenes'

const criteria = createFixtureConfig().criteria
const label: BarcodeGeometry = {
  id: 'physical-code',
  containerId: 'owner',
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
  symbology: 'code128',
}
const scanner = (change: Partial<Scanner> = {}): Scanner => ({
  ...createScanner(0),
  position: { x: 0, y: 1, z: 1.5 },
  yaw: 0,
  pitch: 0,
  roll: 0,
  fovSource: 'angles',
  dataSource: 'datasheet',
  datasheetReference: 'test fixture for result categories',
  ...change,
})
const blocker: BoxObstacle = {
  id: 'container:owner',
  center: { x: 0, y: 1, z: 0.75 },
  size: { x: 1, y: 1, z: 0.1 },
  yaw: 15,
}

describe('independent geometry and optics', () => {
  it.each(['resolutionWidth', 'resolutionHeight', 'minDistance', 'maxDistance'] as const)(
    'retains full geometry when %s is unknown',
    (field) => {
      const result = evaluatePair(scanner({ [field]: null }), label, [], criteria)
      expect(result.geometry.status).toBe('VISIBLE')
      expect(result.geometricPass).toBe(true)
      expect(result.optical.status).toBe('UNKNOWN')
      expect(result.verdict).toBe('UNKNOWN')
      expect(result.eligible).toBe(false)
      expect(summarize([result], [{ id: label.containerId }]).geometricCovered).toBe(1)
    },
  )

  it('accepts explicit angles without duplicated sensor and focal data', () => {
    const source = scanner({ sensorWidth: null, sensorHeight: null, focalLength: null })
    const result = evaluatePair(source, label, [], criteria)
    expect(missingSpecifications(source)).toEqual([])
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('PASS')
    expect(result.compatibility.status).toBe('PASS')
    expect(result.eligible).toBe(true)
  })

  it('accepts complete declared datasheet inputs without an optional price or reference link', () => {
    const source = scanner({ dataSource: 'datasheet', datasheetReference: '', price: null })
    expect(evaluatePair(source, label, [], criteria)).toMatchObject({
      verdict: 'PASS',
      eligible: true,
    })
  })

  it('does not let price or documentary provenance alter geometric or optical results', () => {
    const confirmed = evaluatePair(scanner(), label, [], criteria)
    const demo = evaluatePair(
      scanner({ price: null, dataSource: 'demo', datasheetReference: '' }),
      label,
      [],
      criteria,
    )
    expect(demo.geometry).toEqual(confirmed.geometry)
    expect(demo.optical).toEqual(confirmed.optical)
    expect(demo.geometricPass).toBe(true)
    expect(demo.eligible).toBe(false)
    expect(demo.verdict).toBe('UNKNOWN')
  })

  it('reports known range failures even with another range bound and resolution missing', () => {
    const result = evaluatePair(
      scanner({ minDistance: null, maxDistance: 1, resolutionWidth: null }),
      label,
      [],
      criteria,
    )
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('FAIL')
    expect(result.optical.reasons.join('; ')).toMatch(/далеко|максимальн|дистанц/i)
    expect(result.verdict).toBe('FAIL')
  })

  it.each([
    { minDistance: 2, maxDistance: null },
    { depthOfFieldNear: 2, depthOfFieldFar: null },
    { depthOfFieldNear: null, depthOfFieldFar: 1 },
    { minModuleWidth: 0.002 },
    { resolutionWidth: 80 },
  ])('keeps known optical failure with unrelated unknown data: %s', (change) => {
    const result = evaluatePair(scanner({ ...change, maxReadAngle: null }), label, [], criteria)
    expect(result.optical.status).toBe('FAIL')
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.verdict).toBe('FAIL')
  })

  it('keeps a provable horizontal PPM failure when vertical resolution is unknown', () => {
    const result = evaluatePair(
      scanner({ resolutionWidth: 1, resolutionHeight: null }),
      label,
      [],
      criteria,
    )
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('FAIL')
    expect(result.optical.reasons.join('; ')).toMatch(/px\/модуль/)
    expect(result.verdict).toBe('FAIL')
    expect(result.dataStatus).toBe('incomplete')
  })

  it('keeps a provable linear-code image height failure when horizontal resolution is unknown', () => {
    const result = evaluatePair(
      scanner({ resolutionWidth: null, resolutionHeight: 1 }),
      label,
      [],
      criteria,
    )
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('FAIL')
    expect(result.optical.reasons.join('; ')).toMatch(/высот/i)
    expect(result.verdict).toBe('FAIL')
  })

  it.each(['qr', 'datamatrix'] as const)(
    'keeps known-axis %s module failures with the other resolution axis unknown',
    (symbology) => {
      for (const resolution of [
        { resolutionWidth: 1, resolutionHeight: null },
        { resolutionWidth: null, resolutionHeight: 1 },
      ]) {
        const result = evaluatePair(scanner(resolution), { ...label, symbology }, [], {
          ...criteria,
          minPixelHeight: 0,
        })
        expect(result.geometry.status).toBe('VISIBLE')
        expect(result.optical.status).toBe('FAIL')
        expect(result.optical.reasons.join('; ')).toMatch(/px\/модуль/)
        expect(result.verdict).toBe('FAIL')
      }
    },
  )

  it('does not turn a known-axis projection into a failure that unknown resolution can rescue', () => {
    const rotated = {
      ...label,
      corners: label.corners.map((point) => ({
        x: -(point.y - label.center.y),
        y: label.center.y + point.x,
        z: point.z,
      })) as BarcodeGeometry['corners'],
    }
    const result = evaluatePair(
      scanner({ resolutionWidth: 1, resolutionHeight: null }),
      rotated,
      [],
      { ...criteria, minPixelHeight: 0 },
    )
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('UNKNOWN')
    expect(result.verdict).toBe('UNKNOWN')
  })

  it('keeps invalid marking as an optical failure without calibrated resolution', () => {
    const result = evaluatePair(
      scanner({ resolutionWidth: null }),
      {
        ...label,
        marking: { valid: false, error: 'test invalid payload' } as BarcodeGeometry['marking'],
      },
      [],
      criteria,
    )
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('FAIL')
    expect(result.verdict).toBe('FAIL')
  })

  it('uses the entire polygon for partial FOV even with unavailable resolution', () => {
    const result = evaluatePair(
      scanner({ horizontalFov: 2, verticalFov: 1, resolutionWidth: null }),
      label,
      [],
      criteria,
    )
    expect(result.geometry.status).toBe('PARTIALLY_VISIBLE')
    expect(result.inFrame).toBe(true)
    expect(result.verdict).toBe('FAIL')
  })

  it('still finds back facing and full occlusion without FOV', () => {
    const source = scanner({ horizontalFov: null, verticalFov: null })
    expect(evaluatePair(source, label, [], criteria).geometry.status).toBe('UNKNOWN')
    expect(
      evaluatePair(source, { ...label, normal: { x: 0, y: 0, z: -1 } }, [], criteria).geometry
        .status,
    ).toBe('BACK_FACING')
    const blocked = evaluatePair(source, label, [blocker], criteria)
    expect(blocked.geometry.status).toBe('OCCLUDED')
    expect(blocked.visibleSamples).toBe(0)
    expect(blocked.verdict).toBe('FAIL')
  })

  it('retains the owner container in occlusion checks', () => {
    const result = evaluatePair(scanner({ maxDistance: null }), label, [blocker], criteria)
    expect(result.geometry.status).toBe('OCCLUDED')
    expect(result.geometricPass).toBe(false)
  })

  it('does not make the real own bracket transparent after turning the scanner into it', () => {
    const config = createDefaultConfig()
    const source = scanner({
      id: 'turned-into-arm',
      position: { x: 0, y: 1, z: 0 },
      yaw: 180,
      bracketOffset: { x: 0, y: 0, z: -0.18 },
      opticalOffset: { x: -0.012, y: 0, z: -0.092 },
      minDistance: 0.01,
      depthOfFieldNear: 0.01,
    })
    config.scanners = [source]
    config.stands = []
    const arm = buildSceneGeometry(config).obstacles.filter(
      (obstacle) => obstacle.id === `bracket:${source.id}`,
    )
    expect(arm).toHaveLength(1)
    const oppositeLabel: BarcodeGeometry = {
      ...label,
      center: { ...label.center, z: 1 },
      normal: { x: 0, y: 0, z: -1 },
      corners: label.corners.map((point) => ({ ...point, z: 1 })) as BarcodeGeometry['corners'],
    }
    const own = evaluatePair(source, oppositeLabel, arm, criteria)
    const other = evaluatePair(
      source,
      oppositeLabel,
      arm.map((obstacle) => ({ ...obstacle, id: 'bracket:other-scanner' })),
      criteria,
    )
    expect(other.geometry.status).toBe('OCCLUDED')
    expect(own.geometry.status).toBe(other.geometry.status)
    expect(own.visibleSamples).toBe(0)
    expect(own.eligible).toBe(false)
  })

  it.each(['mount:self', 'stand:own-stand', 'stand-base:own-stand'])(
    'retains its own %s obstacle in physical occlusion checks',
    (id) => {
      const source = scanner({ id: 'self', mountId: 'own-stand' })
      const result = evaluatePair(source, label, [{ ...blocker, id }], criteria)
      expect(result.geometry.status).toBe('OCCLUDED')
      expect(result.visibleSamples).toBe(0)
      expect(result.verdict).toBe('FAIL')
    },
  )

  it('keeps normal default brackets behind the optical centers without losing geometry coverage', () => {
    const config = createDefaultConfig()
    const summary = summarize(evaluateScene(config), config.containers.items)
    expect(summary.geometricCovered).toBe(3)
  })

  it('uses table FOV and module data without sensor, focal length, or a reference distance', () => {
    const source = scanner({
      fovSource: 'table',
      sensorWidth: null,
      sensorHeight: null,
      focalLength: null,
      fovReferenceDistance: null,
      minModuleWidth: null,
      fovTable: [
        { distance: 1, width: 0.6, height: 0.4, minModule: 0.0001 },
        { distance: 2, width: 1.2, height: 0.8, minModule: 0.0001 },
      ],
    })
    const result = evaluatePair(source, label, [], criteria)
    expect(result.geometry.status).toBe('VISIBLE')
    expect(result.optical.status).toBe('PASS')
    expect(result.eligible).toBe(true)
  })

  it('requires table module thresholds only over the physical depth of the label', () => {
    const result = evaluatePair(
      scanner({
        fovSource: 'table',
        minModuleWidth: null,
        fovTable: [
          { distance: 0.5, width: 0.3, height: 0.2, minModule: null },
          { distance: 1, width: 0.6, height: 0.4, minModule: 0.0001 },
          { distance: 2, width: 1.2, height: 0.8, minModule: 0.0001 },
        ],
      }),
      label,
      [],
      criteria,
    )
    expect(result.optical.status).toBe('PASS')
    expect(result.eligible).toBe(true)
  })

  it('keeps a visible outline green for unknown or failed optical criteria', () => {
    const unknown = evaluatePair(scanner({ resolutionWidth: null }), label, [], criteria)
    const tooSmall = evaluatePair(scanner({ resolutionWidth: 80 }), label, [], criteria)
    const occluded = evaluatePair(scanner(), label, [blocker], criteria)
    expect(geometryVisualStatus(unknown)).toBe('pass')
    expect(geometryVisualStatus(tooSmall)).toBe('pass')
    expect(geometryVisualStatus(occluded)).toBe('fail')
    expect(geometryVisualStatus(undefined)).toBe('unavailable')
  })

  it('uses the calculated verdict for the read indicator and geometry for the outline', () => {
    const outside = evaluatePair(scanner({ yaw: 180 }), label, [], criteria)
    expect(geometryVisualStatus(outside)).toBe('outside')
    expect(pairVisualStatus(outside)).toBe('outside')
  })

  it('aggregates fixed left/right labels through independent eligible scanner IDs', () => {
    const left = evaluatePair(scanner(), { ...label, side: 'left' }, [], criteria)
    const right = evaluatePair(
      scanner({ id: 'independent' }),
      { ...label, id: 'right-code', side: 'right' },
      [],
      criteria,
    )
    expect(summarize([left, right], [{ id: label.containerId }], 2, 'two_sides').passed).toBe(true)
    expect(
      summarize(
        [left, { ...right, scannerId: left.scannerId }],
        [{ id: label.containerId }],
        2,
        'two_sides',
      ).passed,
    ).toBe(false)
  })

  it('chooses a complete geometry outline independently of a better optical candidate', () => {
    const config = createFixtureConfig()
    config.scanners = [scanner({ resolutionWidth: 80 }), scanner({ id: 'partial' })]
    const visibleFailure = evaluatePair(config.scanners[0]!, label, [], criteria)
    const partial = evaluatePair({ ...config.scanners[1]!, horizontalFov: 4 }, label, [], criteria)
    const analysis = buildCoverageAnalysis(config, [partial, visibleFailure], 'all', null)
    expect(analysis.bestGeometryByBarcode.get(label.id)?.geometry.status).toBe('VISIBLE')
  })

  it('keeps an unresolved alternative visible in the read result when another scanner fails', () => {
    const config = createFixtureConfig()
    config.scanners = [
      scanner({ resolutionWidth: 80 }),
      scanner({ id: 'unresolved', horizontalFov: null, verticalFov: null }),
    ]
    const results = config.scanners.map((source) => evaluatePair(source, label, [], criteria))
    const analysis = buildCoverageAnalysis(config, results, 'all', null)
    expect(analysis.bestByBarcode.get(label.id)?.verdict).toBe('UNKNOWN')
    expect(analysis.bestGeometryByBarcode.get(label.id)?.geometry.status).toBe('VISIBLE')
  })
})

describe('conditional decoder requirements', () => {
  it('checks only the used format and does not require inverse for normal printing', () => {
    const source = scanner({ supportsInverse: null, supportsMulticode: null, maxCodes: null })
    source.supportedCodes.qr = null
    source.supportedCodes.datamatrix = false
    const result = evaluatePair(source, label, [], criteria)
    expect(result.compatibility).toEqual({ status: 'PASS', reasons: [] })
    expect(result.eligible).toBe(true)
  })

  it('requires inverse support only for inverted codes', () => {
    const result = evaluatePair(
      scanner({ supportsInverse: null }),
      { ...label, inverted: true },
      [],
      criteria,
    )
    expect(result.compatibility.status).toBe('UNKNOWN')
    expect(result.compatibility.reasons.join('; ')).toMatch(/инверс/i)
    expect(result.geometry.status).toBe('VISIBLE')
  })

  it('retains a known decoder failure even with unknown optics', () => {
    const source = scanner({ resolutionWidth: null })
    source.supportedCodes.code128 = false
    const result = evaluatePair(source, label, [], criteria)
    expect(result.compatibility.status).toBe('FAIL')
    expect(result.optical.status).toBe('UNKNOWN')
    expect(result.verdict).toBe('FAIL')
  })

  const scene = () => {
    const config = createFixtureConfig()
    // A generic front plane is deliberate: this tests physical frame capacity,
    // independently of the fixed left/right production marking templates.
    config.barcodes = config.barcodes.map((barcode) => ({ ...barcode, side: 'front' }))
    config.scanners = [
      scanner({
        // Keep the intended optical center at (0, 1, 2.2), with real hardware
        // behind it rather than a zero-length bracket around the lens.
        position: { x: 0.012, y: 1, z: 2.472 },
        bracketOffset: { x: 0, y: 0, z: -0.18 },
        opticalOffset: { x: -0.012, y: 0, z: -0.092 },
        verticalFov: 80,
        supportsMulticode: null,
        maxCodes: null,
      }),
    ]
    config.stands = []
    return config
  }

  it('requires MultiCode for several actually visible physical codes', () => {
    const config = scene()
    const results = evaluateScene(config)
    expect(results.filter((pair) => pair.geometry.status === 'VISIBLE')).toHaveLength(3)
    expect(results.every((pair) => pair.compatibility.status === 'UNKNOWN')).toBe(true)
    expect(summarize(results, config.containers.items).covered).toBe(0)
    expect(summarize(results, config.containers.items).geometricCovered).toBe(3)
    expect(buildCoverageAnalysis(config, results, 'all', null).verdict).toBe('review')
  })

  it('fails a known frame limit even when MultiCode support is unknown', () => {
    const config = scene()
    config.scanners[0]!.maxCodes = 1
    const results = evaluateScene(config)
    expect(results.every((pair) => pair.compatibility.status === 'FAIL')).toBe(true)
    expect(results.every((pair) => pair.verdict === 'FAIL')).toBe(true)
    expect(results.every((pair) => pair.frameCount === 3)).toBe(true)
  })

  it('does not require MultiCode for one visible code plus disabled instances', () => {
    const config = scene()
    config.barcodes.slice(1).forEach((barcode) => (barcode.enabled = false))
    const results = evaluateScene(config)
    expect(results[0]!.frameCount).toBe(1)
    expect(results[0]!.compatibility.status).toBe('PASS')
    expect(results[0]!.eligible).toBe(true)
    expect(results.slice(1).every((pair) => !pair.eligible && pair.status === 'disabled')).toBe(
      true,
    )
  })

  it('does not leak frame compatibility from the cached calculation after disabling extra codes', () => {
    const config = scene()
    config.scanners[0]!.maxCodes = 1
    const evaluate = createSceneEvaluator()
    const crowded = evaluate(config)
    expect(crowded[0]!.compatibility.status).toBe('FAIL')
    const reduced = {
      ...config,
      barcodes: config.barcodes.map((barcode, index) => ({ ...barcode, enabled: index === 0 })),
    }
    const single = evaluate(reduced)
    expect(single[0]!.compatibility.status).toBe('PASS')
    expect(single[0]!.eligible).toBe(true)
    expect(crowded[0]!.compatibility.status).toBe('FAIL')
  })
})
