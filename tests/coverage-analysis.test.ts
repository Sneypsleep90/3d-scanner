import { describe, expect, it } from 'vitest'
import { createFixtureConfig } from './fixtures/scenes'
import {
  buildCoverageAnalysis,
  geometryVisualStatus,
  pairVisualStatus,
} from '../src/engine/coverageAnalysis'
import { evaluatePair, evaluateScene, type PairResult } from '../src/engine/visibility'
import type { BarcodeGeometry } from '../src/engine/geometry'

const configWithOneBarcode = () => {
  const config = createFixtureConfig()
  config.containers.items = [config.containers.items[0]!]
  config.barcodes = [
    config.barcodes.find((barcode) => barcode.containerId === config.containers.items[0]!.id)!,
  ]
  config.scanners = [
    {
      ...config.scanners[0]!,
      dataSource: 'datasheet',
      datasheetReference: 'test fixture for coverage aggregation',
    },
  ]
  return config
}

describe('coverage analysis', () => {
  it('filters inactive scanners and leaves selected mode empty without a valid selection', () => {
    const config = configWithOneBarcode()
    config.scanners[0]!.enabled = false
    const pairs = evaluateScene(config)
    const all = buildCoverageAnalysis(config, pairs, 'all', null)
    const selected = buildCoverageAnalysis(config, pairs, 'selected', config.scanners[0]!.id)
    expect(all.results).toHaveLength(0)
    expect(selected.results).toHaveLength(0)
    expect(selected.verdict).toBe('fail')
  })

  it('uses the calculated verdict for pass, marginal pass, unknown, failure and unavailable', () => {
    const pair = evaluateScene(configWithOneBarcode())[0]!
    expect(pairVisualStatus(undefined)).toBe('unavailable')
    expect(
      pairVisualStatus({
        ...pair,
        eligible: true,
        verdict: 'PASS',
        status: 'visible',
        marginal: false,
      }),
    ).toBe('pass')
    expect(
      pairVisualStatus({
        ...pair,
        eligible: true,
        verdict: 'PASS',
        status: 'visible',
        marginal: true,
      }),
    ).toBe('pass')
    expect(
      pairVisualStatus({ ...pair, eligible: false, verdict: 'FAIL', status: 'unknown_optics' }),
    ).toBe('fail')
    expect(pairVisualStatus({ ...pair, verdict: 'UNKNOWN', status: 'unknown_optics' })).toBe(
      'review',
    )
    const outside = {
      ...pair,
      eligible: false,
      verdict: 'FAIL' as const,
      status: 'out_of_fov' as const,
      geometry: { status: 'OUT_OF_FOV' as const, reason: 'test outside plane' },
    }
    expect(pairVisualStatus(outside)).toBe('outside')
    expect(geometryVisualStatus(outside)).toBe('outside')
    expect(pairVisualStatus({ ...pair, verdict: 'FAIL', status: 'disabled' })).toBe('unavailable')
  })

  it('marks geometric unknown coverage for review and empty label coverage as failure', () => {
    const config = configWithOneBarcode()
    const evaluated = evaluateScene(config)
    const unknown: PairResult[] = evaluated.map((pair) => ({
      ...pair,
      geometry: { status: 'VISIBLE', reason: 'test visible plane' },
      optical: { status: 'UNKNOWN', reasons: ['Порог PPM не подтверждён'] },
      geometricPass: true,
      eligible: false,
      verdict: 'UNKNOWN',
      status: 'visible',
      reason: 'Порог PPM не подтверждён',
    }))
    const review = buildCoverageAnalysis(config, unknown, 'all', null)
    expect(review.verdict).toBe('review')
    expect(review.eligibleLabelCount).toBe(0)
    expect(review.containerVerdicts.get(config.containers.items[0]!.id)).toBe('review')
    expect(review.recommendations.join(' ')).toContain('PPM')

    config.barcodes = []
    const empty = buildCoverageAnalysis(config, [], 'all', null)
    expect(empty.verdict).toBe('fail')
    expect(empty.containerVerdicts.get(config.containers.items[0]!.id)).toBe('fail')
  })

  it('prefers a stable eligible result over a marginal one and emits a measured FOV recommendation', () => {
    const config = configWithOneBarcode()
    config.scanners.push({ ...config.scanners[0]!, id: 'other', name: 'Other scanner' })
    const evaluated = evaluateScene(config)
    const [base] = evaluated
    if (!base) throw new Error('fixture must contain a pair')
    const marginal = {
      ...base,
      scannerId: 'other',
      eligible: true,
      verdict: 'PASS' as const,
      marginal: true,
    }
    const stable = { ...base, eligible: true, verdict: 'PASS' as const, marginal: false }
    const analysis = buildCoverageAnalysis(config, [marginal, stable], 'all', null)
    expect(analysis.bestByBarcode.get(base.barcodeId)?.scannerId).toBe(stable.scannerId)

    const outside = {
      ...base,
      eligible: false,
      verdict: 'FAIL' as const,
      status: 'out_of_fov' as const,
      geometry: { status: 'OUT_OF_FOV' as const, reason: 'test outside plane' },
      inFrame: false,
    }
    const withOutside = buildCoverageAnalysis(config, [outside], 'all', null)
    expect(withOutside.recommendations.join(' ')).toContain('поле зрения')
  })

  it('requires independent scanner IDs for two-side coverage and reviews only a positive unknown alternative', () => {
    const config = configWithOneBarcode()
    const left = { ...config.barcodes[0]!, side: 'left' as const }
    const right = { ...left, id: 'right-label', side: 'right' as const }
    config.barcodes = [left, right]
    config.scanners.push({ ...config.scanners[0]!, id: 'scanner-b', name: 'Scanner B' })
    config.criteria.coverageMode = 'two_sides'
    const base = evaluateScene(config)
    const leftPass: PairResult = {
      ...base.find(
        (pair) => pair.scannerId === config.scanners[0]!.id && pair.barcodeId === left.id,
      )!,
      eligible: true,
      geometricPass: true,
      geometry: { status: 'VISIBLE', reason: 'test left coverage plane' },
      optical: { status: 'PASS', reasons: [] },
      compatibility: { status: 'PASS', reasons: [] },
      verdict: 'PASS' as const,
    }
    const rightUnknown: PairResult = {
      ...base.find((pair) => pair.scannerId === 'scanner-b' && pair.barcodeId === right.id)!,
      eligible: false,
      geometricPass: true,
      geometry: { status: 'VISIBLE', reason: 'test right coverage plane' },
      optical: { status: 'UNKNOWN', reasons: ['test missing optical threshold'] },
      compatibility: { status: 'PASS', reasons: [] },
      verdict: 'UNKNOWN' as const,
    }
    expect(buildCoverageAnalysis(config, [leftPass, rightUnknown], 'all', null).verdict).toBe(
      'review',
    )

    const rightFail: PairResult = {
      ...rightUnknown,
      optical: { status: 'FAIL', reasons: ['test optical threshold failure'] },
      verdict: 'FAIL',
    }
    expect(buildCoverageAnalysis(config, [leftPass, rightFail], 'all', null).verdict).toBe('fail')

    const rightPass: PairResult = {
      ...rightUnknown,
      optical: { status: 'PASS', reasons: [] },
      eligible: true,
      verdict: 'PASS',
    }
    expect(buildCoverageAnalysis(config, [leftPass, rightPass], 'all', null).verdict).toBe('pass')
    expect(
      buildCoverageAnalysis(config, [leftPass, rightPass], 'selected', config.scanners[0]!.id)
        .verdict,
    ).toBe('fail')

    const onlyA = configWithOneBarcode()
    onlyA.barcodes[0]!.side = 'left'
    onlyA.criteria.coverageMode = 'two_sides'
    const onlyAPair = {
      ...evaluateScene(onlyA)[0]!,
      eligible: true,
      geometricPass: true,
      geometry: { status: 'VISIBLE' as const, reason: 'test left coverage plane' },
      optical: { status: 'PASS' as const, reasons: [] },
      compatibility: { status: 'PASS' as const, reasons: [] },
      verdict: 'PASS' as const,
    }
    const missingSide = buildCoverageAnalysis(onlyA, [onlyAPair], 'all', null)
    expect(missingSide.recommendations.join(' ')).toContain('этикетку справа')
  })

  it('projects a polygon clipped across the camera plane into bounded frame pixels', () => {
    const config = configWithOneBarcode()
    const scanner = {
      ...config.scanners[0]!,
      position: { x: 0, y: 1, z: 1.5 },
      yaw: 0,
      pitch: 0,
      roll: 0,
      mountId: null,
      bracketYaw: 0,
      bracketPitch: 0,
      bracketOffset: { x: 0, y: 0, z: 0 },
      opticalOffset: { x: 0, y: 0, z: 0 },
    }
    const crossing: BarcodeGeometry = {
      id: 'crossing',
      containerId: config.containers.items[0]!.id,
      center: { x: 0, y: scanner.position.y, z: scanner.position.z },
      normal: { x: 0, y: 0, z: -1 },
      corners: [
        { x: -0.001, y: scanner.position.y - 0.001, z: scanner.position.z - 0.01 },
        { x: 0.001, y: scanner.position.y - 0.001, z: scanner.position.z + 0.01 },
        { x: 0.001, y: scanner.position.y + 0.001, z: scanner.position.z + 0.01 },
        { x: -0.001, y: scanner.position.y + 0.001, z: scanner.position.z - 0.01 },
      ],
      width: 0.002,
      height: 0.002,
      moduleWidth: 0.001,
      inverted: false,
      surfaceFits: true,
    }
    const result = evaluatePair(scanner, crossing, [], config.criteria)
    expect(result.inFrame).toBe(true)
    expect(result.projectedCorners).toHaveLength(0)
    expect(result.projectedFramePolygon?.length).toBeGreaterThanOrEqual(3)
    for (const point of result.projectedFramePolygon ?? []) {
      expect(point.x).toBeGreaterThanOrEqual(0)
      expect(point.x).toBeLessThanOrEqual(scanner.resolutionWidth!)
      expect(point.y).toBeGreaterThanOrEqual(0)
      expect(point.y).toBeLessThanOrEqual(scanner.resolutionHeight!)
    }
  })
})
