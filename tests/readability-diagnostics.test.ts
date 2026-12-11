import { describe, expect, it } from 'vitest'
import { createDefaultConfig, createScanner } from '../src/store/defaults'
import { createStarterConfigurations } from '../src/store/configurations'
import { evaluatePair, evaluateScene, summarize } from '../src/engine/visibility'
import type { BarcodeGeometry } from '../src/engine/geometry'
import { parseConfig, parseProfile, serializeConfig, type Scanner } from '../src/types/config'
import { configurationDiagnostics } from '../src/engine/diagnostics'
import { buildCoverageAnalysis } from '../src/engine/coverageAnalysis'
import { createCsv, createHtmlReport } from '../src/reports/export'
import { compareConfigurations } from '../src/engine/comparison'
import { readFileSync } from 'node:fs'

const config = createDefaultConfig()
const label: BarcodeGeometry = {
  id: 'label',
  containerId: 'owner',
  side: 'left',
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
  symbology: 'ean13',
}
const scanner = (patch: Partial<Scanner> = {}): Scanner => ({
  ...createScanner(0),
  position: { x: 0, y: 1, z: 1.5 },
  yaw: 0,
  pitch: 0,
  roll: 0,
  dataSource: 'datasheet',
  datasheetReference: 'Synthetic diagnostic fixture',
  ...patch,
})

describe('контекстная диагностика считываемости', () => {
  it('показывает предварительный PASS учебного профиля отдельно от паспортного допуска', () => {
    const pair = evaluatePair(scanner({ dataSource: 'demo' }), label, [], config.criteria)
    expect(pair.optical.status).toBe('PASS')
    expect(pair.preliminaryVerdict).toBe('PASS')
    expect(pair.preliminaryEligible).toBe(true)
    expect(pair.eligible).toBe(false)
    expect(pair.verdict).toBe('UNKNOWN')
    expect(pair.assumptionBased).toBe(true)
  })

  it('сохраняет независимые результаты и фактические границы при неизвестной ГРИП', () => {
    const pair = evaluatePair(scanner({ depthOfFieldFar: null }), label, [], config.criteria)
    expect(pair.checks?.find((item) => item.id === 'distance')).toMatchObject({ status: 'PASS' })
    expect(pair.checks?.find((item) => item.id === 'distance')?.actual).toMatch(/1500/)
    expect(pair.checks?.find((item) => item.id === 'focus')).toMatchObject({
      status: 'UNKNOWN',
      missing: ['depthOfFieldFar'],
    })
    expect(pair.checks?.find((item) => item.id === 'ppm')?.status).toBe('PASS')
    expect(pair.checks?.find((item) => item.id === 'inverse')?.status).toBe('NOT_APPLICABLE')
    expect(pair.checks?.find((item) => item.id === 'multicode')?.status).toBe('NOT_APPLICABLE')
  })

  it('проверяет известный отказ раньше неизвестных полей и отличает допущение', () => {
    const pair = evaluatePair(
      scanner({
        dataSource: 'demo',
        maxDistance: 1,
        depthOfFieldFar: null,
      }),
      label,
      [],
      config.criteria,
    )
    expect(pair.verdict).toBe('FAIL')
    expect(pair.preliminaryVerdict).toBe('FAIL')
    expect(pair.reason).toMatch(/дистанц/i)
  })

  it('использует применимую карту чтения вместо отдельного порога PPM', () => {
    const source = scanner({
      fovSource: 'table',
      minPixelsPerModule: null,
      minModuleWidth: null,
      readingMapSymbologies: ['ean13'],
      fovTable: [
        { distance: 1, width: 0.6, height: 0.4, minModule: 0.0002 },
        { distance: 2, width: 1.2, height: 0.8, minModule: 0.0002 },
      ],
    })
    const pair = evaluatePair(source, label, [], config.criteria)
    expect(pair.optical.status).toBe('PASS')
    expect(pair.eligible).toBe(true)
    expect(pair.checks?.find((item) => item.id === 'ppm')?.status).toBe('NOT_APPLICABLE')
    expect(pair.checks?.find((item) => item.id === 'module')?.status).toBe('PASS')
    const wrongFormat = evaluatePair(source, { ...label, symbology: 'qr' }, [], config.criteria)
    expect(wrongFormat.optical.status).toBe('UNKNOWN')
    expect(wrongFormat.eligible).toBe(false)
    const outsideMap = evaluatePair(
      { ...source, position: { x: 0, y: 1, z: 2.5 } },
      label,
      [],
      config.criteria,
    )
    expect(outsideMap.eligible).toBe(false)
  })

  it('не применяет инженерный PPM сцены к паспортной карте и не требует лишний минимум штриха', () => {
    const pair = evaluatePair(scanner({ minModuleWidth: null }), label, [], config.criteria)
    expect(pair.optical.status).toBe('PASS')
    expect(pair.eligible).toBe(true)
  })

  it('не превращает допущение отдельного поля в паспортное подтверждение', () => {
    const pair = evaluatePair(
      scanner({
        specificationSources: {
          minPixelsPerModule: { kind: 'assumption', reference: 'Предварительный порог' },
        },
      }),
      label,
      [],
      config.criteria,
    )
    expect(pair.preliminaryEligible).toBe(true)
    expect(pair.eligible).toBe(false)
    expect(pair.assumptionBased).toBe(true)
    const irrelevant = evaluatePair(
      scanner({
        specificationSources: {
          sensorWidth: { kind: 'assumption', reference: 'Не участвует при FOV angles' },
          supportsInverse: { kind: 'unknown', reference: '' },
        },
      }),
      label,
      [],
      config.criteria,
    )
    expect(irrelevant.eligible).toBe(true)
  })

  it('считает уровни покрытия по уникальным контейнерам с достаточным набором данных', () => {
    const six = createStarterConfigurations()[2]!.config
    const results = evaluateScene(six)
    const summary = summarize(results, six.containers.items)
    expect(summary.geometricCovered).toBe(3)
    expect(summary.availableOpticsCovered).toBe(3)
    expect(summary.preliminaryCovered).toBe(3)
    expect(summary.covered).toBe(0)
    expect(summary.unconfirmed).toBe(3)
    expect(summary.failed).toBe(0)
    expect(summarize([], []).preliminaryCovered).toBe(0)
    expect(summarize([], [{ id: 'without-label' }]).failed).toBe(1)
  })

  it('объединяет контекстные пропуски шести экземпляров по одному профилю', () => {
    const six = createStarterConfigurations()[2]!.config
    six.scanners = six.scanners.map((source) => ({ ...source, minPixelsPerModule: null }))
    const groups = configurationDiagnostics(six, evaluateScene(six))
    expect(groups).toHaveLength(1)
    expect(groups[0]!.scannerIds).toHaveLength(6)
    expect(groups[0]!.missing).toEqual(['minPixelsPerModule'])
    expect(groups[0]!.needsProfileConfirmation).toBe(true)
    expect(groups[0]!.missing).not.toContain('supportsInverse')
  })

  it('не теряет независимый провал высоты и не помечает PPM проваленным из-за высоты', () => {
    const pair = evaluatePair(scanner(), label, [], { ...config.criteria, minPixelHeight: 10000 })
    expect(pair.checks?.find((item) => item.id === 'height')?.status).toBe('FAIL')
    expect(pair.checks?.find((item) => item.id === 'ppm')?.status).toBe('PASS')
  })

  it('сохраняет источники в JSON v2 и не повышает достоверность старой учебной сцены', () => {
    const scene = createDefaultConfig()
    const legacy = parseConfig(serializeConfig(scene))
    expect(legacy.scanners[0]!.dataSource).toBe('demo')
    expect(legacy.scanners[0]!.specificationSources).toEqual({})
    scene.scanners[0]!.specificationSources = {
      minDistance: { kind: 'measured', reference: 'Замер на стенде' },
    }
    const roundtrip = parseConfig(serializeConfig(scene))
    expect(roundtrip.scanners[0]!.specificationSources.minDistance?.kind).toBe('measured')
  })

  it('обновляет происхождение и версию общего профиля во всех конфигурациях атомарно', async () => {
    const { useSceneStore } = await import('../src/store/sceneStore')
    const before = useSceneStore.getState()
    before.saveVariant('Проверка источников')
    const id = before.config.scanners[0]!.profileId
    const old = before.config.scannerProfiles.find((profile) => profile.id === id)!
    const source = { kind: 'measured' as const, reference: 'Тестовый замер' }
    before.updateProfile(id, {
      minPixelsPerModule: 2.7,
      specificationSources: { minPixelsPerModule: source },
    })
    const after = useSceneStore.getState()
    const scenes = [
      after.config,
      ...after.starterConfigurations.map((item) => item.config),
      ...after.variants.map((item) => item.config),
    ]
    for (const scene of scenes) {
      for (const item of scene.scanners.filter((scanner) => scanner.profileId === id)) {
        expect(item.minPixelsPerModule).toBe(2.7)
        expect(item.specificationSources.minPixelsPerModule).toEqual(source)
        expect(item.revision).toBe(old.revision + 1)
      }
    }
    expect(old.minPixelsPerModule).not.toBe(2.7)
    const stable = after.config
    after.updateProfile(id, { minDistance: 3, maxDistance: 1 })
    expect(useSceneStore.getState().config).toBe(stable)
  })

  it('примеры пустого и предварительного профилей загружаются без выдуманного паспорта', () => {
    for (const name of ['scanner-profile-template', 'preliminary-diagnostics-profile']) {
      const profile = parseProfile(JSON.parse(readFileSync(`examples/${name}.json`, 'utf8')))
      expect(profile.dataSource).not.toBe('datasheet')
      expect(profile.price).toBeNull()
    }
  })

  it('предпочитает полный предварительный расчёт сканеру с большим PPM и неизвестной совместимостью', () => {
    const scene = createDefaultConfig()
    const complete = scanner({ dataSource: 'demo' })
    const incomplete = scanner({
      id: 'unknown-decoder',
      dataSource: 'demo',
      resolutionWidth: 10000,
      supportedCodes: { ean13: null, code128: true, qr: true, datamatrix: true },
    })
    scene.scanners = [complete, incomplete]
    const results = scene.scanners.map((source) => evaluatePair(source, label, [], scene.criteria))
    expect(
      buildCoverageAnalysis(scene, results, 'all', null).bestByBarcode.get(label.id)?.scannerId,
    ).toBe(complete.id)
  })

  it('известный выход из сечения карты приоритетнее неизвестных глубин карты', () => {
    const source = scanner({
      fovSource: 'table',
      fovTable: [
        { distance: 1.5, width: 0.02, height: 0.02, minModule: 0.0002 },
        { distance: 2, width: 0.03, height: 0.03, minModule: 0.0002 },
      ],
    })
    const tilted: BarcodeGeometry = {
      ...label,
      corners: [
        { x: -0.08, y: 0.96, z: 0.1 },
        { x: 0.08, y: 0.96, z: -0.1 },
        { x: 0.08, y: 1.04, z: -0.1 },
        { x: -0.08, y: 1.04, z: 0.1 },
      ],
    }
    const pair = evaluatePair(source, tilted, [], config.criteria)
    expect(pair.verdict).toBe('FAIL')
    expect(pair.checks?.find((item) => item.id === 'fov')?.status).toBe('FAIL')
  })

  it('известный выход маркировки за контейнер остаётся отказом при неизвестном FOV', () => {
    const pair = evaluatePair(
      scanner({ horizontalFov: null, verticalFov: null }),
      { ...label, surfaceFits: false },
      [],
      config.criteria,
    )
    expect(pair.checks?.find((item) => item.id === 'surface')?.status).toBe('FAIL')
    expect(pair.verdict).toBe('FAIL')
  })

  it('не подтверждает паспортную пригодность измерением или допущением возможностей декодера', () => {
    for (const kind of ['measured', 'assumption', 'unknown'] as const) {
      const pair = evaluatePair(
        scanner({
          specificationSources: {
            'supportedCodes.ean13': { kind, reference: 'Тестовое происхождение' },
          },
        }),
        label,
        [],
        config.criteria,
      )
      expect(pair.compatibility.status).toBe('PASS')
      expect(pair.preliminaryEligible).toBe(true)
      expect(pair.eligible).toBe(false)
    }
  })

  it('карта 2D-кода не скрывает пропуски и происхождение разрешения изображения', () => {
    const mapped = scanner({
      fovSource: 'table',
      minPixelsPerModule: null,
      readingMapSymbologies: ['qr'],
      fovTable: [
        { distance: 1, width: 0.6, height: 0.4, minModule: 0.0002 },
        { distance: 2, width: 1.2, height: 0.8, minModule: 0.0002 },
      ],
    })
    const noRaster = evaluatePair(
      { ...mapped, resolutionWidth: null, resolutionHeight: null },
      { ...label, symbology: 'qr' },
      [],
      config.criteria,
    )
    expect(noRaster.optical.status).toBe('UNKNOWN')
    expect(noRaster.checks?.flatMap((check) => check.missing)).toContain('resolutionWidth')
    const unverified = evaluatePair(
      {
        ...mapped,
        specificationSources: {
          resolutionWidth: { kind: 'assumption', reference: 'Предварительная матрица' },
        },
      },
      { ...label, symbology: 'qr' },
      [],
      config.criteria,
    )
    expect(unverified.eligible).toBe(false)
    expect(unverified.preliminaryEligible).toBe(true)
    expect(unverified.unverifiedSpecifications).toContain('resolutionWidth')
  })

  it('предварительный резерв двух сторон требует разных сканеров', () => {
    const a = evaluatePair(scanner({ dataSource: 'demo' }), label, [], config.criteria)
    const b = { ...a, side: 'right' as const, barcodeId: 'other-label' }
    expect(summarize([a, b], [{ id: label.containerId }], 2, 'two_sides').preliminaryCovered).toBe(
      0,
    )
    expect(
      summarize(
        [a, { ...b, scannerId: 'another-scanner' }],
        [{ id: label.containerId }],
        2,
        'two_sides',
      ).preliminaryCovered,
    ).toBe(1)
  })

  it('счётчики подтверждения, неопределённости и отказа учитывают выбранный режим сторон', () => {
    const left = evaluatePair(scanner(), label, [], config.criteria)
    const right = {
      ...left,
      side: 'right' as const,
      barcodeId: 'right-label',
      scannerId: 'another-scanner',
      eligible: false,
      verdict: 'UNKNOWN' as const,
      preliminaryEligible: false,
    }
    expect(summarize([left, right], [{ id: label.containerId }], 2, 'two_sides')).toMatchObject({
      covered: 0,
      unconfirmed: 1,
      failed: 0,
    })
    expect(summarize([left], [{ id: label.containerId }], 2, 'two_sides')).toMatchObject({
      covered: 0,
      unconfirmed: 0,
      failed: 1,
    })
    expect(summarize([left], [{ id: label.containerId }], 2, 'sufficient')).toMatchObject({
      covered: 1,
      unconfirmed: 0,
      failed: 0,
    })
  })

  it('карта вместо PPM не создаёт фиктивный отрицательный запас по порогу сцены', () => {
    const scene = createStarterConfigurations()[2]!.config
    scene.scanners = scene.scanners.map((source) => ({
      ...source,
      dataSource: 'datasheet',
      fovSource: 'table',
      minPixelsPerModule: null,
      readingMapSymbologies: ['ean13'],
      fovTable: [
        { distance: 0.3, width: 0.4, height: 0.4, minModule: 0.0001 },
        { distance: 4, width: 5.33, height: 5.33, minModule: 0.0001 },
      ],
    }))
    scene.criteria.minPixelsPerModule = 1000
    const result = compareConfigurations([
      { id: 'chart', name: 'Тестовая карта', config: scene },
    ])[0]!
    expect(result.covered).toBe(3)
    expect(result.opticalMargin).toBeNull()
    expect(result.results.filter((pair) => pair.eligible).every((pair) => !pair.marginal)).toBe(
      true,
    )
  })

  it('экспортирует фактический PPM при неизвестной ГРИП и сохраняет предварительный итог', () => {
    const scene = createDefaultConfig()
    scene.scanners = scene.scanners.map((source) => ({ ...source, depthOfFieldFar: null }))
    const results = evaluateScene(scene)
    const csv = createCsv(scene, results)
    const row = csv.split('\r\n')[1]!.split(';')
    expect(row[12]).toBe(`"${results[0]!.pixelsPerModule.toFixed(2)}"`)
    expect(csv).toContain('Предварительный итог')
    expect(createHtmlReport(scene, results)).toContain('Предварительно покрытые контейнеры')
  })
})
