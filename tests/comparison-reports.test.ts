import { createFixtureConfig as createDefaultConfig } from './fixtures/scenes'
import { describe, expect, it } from 'vitest'
import { equipmentCost, formatCost } from '../src/engine/comparison'
import { evaluateScene, type PairResult } from '../src/engine/visibility'
import { createCsv, createHtmlReport } from '../src/reports/export'
import { applyScannerModel, parseComparisonCounts } from '../src/components/Dialogs'
import { buildScannerContainerMatrix } from '../src/components/ResultsTable'

describe('universal scene exports', () => {
  it('exports every label instance and its repeatable value with CSV formula protection', () => {
    const config = createDefaultConfig()
    const first = config.barcodes[0]!
    config.barcodes = [
      { ...first, value: '=HYPERLINK("bad")' },
      { ...first, id: 'another-label', value: '=HYPERLINK("bad")', u: 0.1 },
    ]
    config.scanners[0]!.name = '+scanner'
    const results = evaluateScene(config)
    const csv = createCsv(config, results)

    expect(csv.split('\r\n')).toHaveLength(results.length + 1)
    expect(csv).toContain('"Этикетка ID";"Значение";"Формат"')
    expect(csv).toContain('"another-label"')
    expect(csv.match(/'=HYPERLINK/g)).toHaveLength(results.length)
    expect(csv).toContain('"\'+scanner"')
    expect(csv).toContain('"Расчётный допуск"')
    expect(csv).toContain('"Геометрическая оценка"')
  })

  it('reports all containers even when there are no scanners or labels', () => {
    const config = createDefaultConfig()
    config.scanners = []
    config.stands = []
    config.barcodes = []
    config.containers.items.push({
      ...config.containers.items[0]!,
      id: 'empty-container',
      name: 'Пустой контейнер',
    })
    const report = createHtmlReport(config, [])

    expect(report).toContain('0 из 4 контейнеров')
    expect(report).toContain('Пустой контейнер')
    expect(report).toContain('Нет этикеток')
    expect(report).toContain('Нет сканеров')
    expect(report).not.toContain('6 сканеров')
    expect(report).not.toContain('штрихкодов проходят расчёт')
  })

  it('keeps provisional geometry separate from confirmed reading for demo data', () => {
    const config = createDefaultConfig()
    const results = evaluateScene(config)
    expect(results.some((pair) => pair.geometricPass)).toBe(true)
    expect(results.every((pair) => !pair.eligible)).toBe(true)
    const report = createHtmlReport(config, results)

    expect(report).toContain('0 из 3 контейнеров')
    expect(report).toContain('Геометрическая оценка')
    expect(report).toContain('Учебные данные')
    expect(report).not.toContain('class="summary summary-pass"')
  })

  it('includes containers with no labels and counts distinct scanners for redundancy', () => {
    const config = createDefaultConfig()
    const pair = evaluateScene(config)[0]!
    const results: PairResult[] = [
      { ...pair, eligible: true, dataStatus: 'confirmed', geometricPass: true },
      {
        ...pair,
        barcodeId: 'second-label',
        eligible: true,
        dataStatus: 'confirmed',
        geometricPass: true,
      },
      {
        ...pair,
        scannerId: config.scanners[1]!.id,
        containerId: 'C2',
        eligible: true,
        dataStatus: 'confirmed',
        geometricPass: true,
      },
    ]
    const report = createHtmlReport(config, results)

    expect(report).toContain('2 из 3 контейнеров')
    expect(report).toContain('0 из 3 контейнеров имеют резервирование')
    expect(report).toContain('Уникальные сканеры')
  })

  it('renders nullable optics and decoder data without inventing specification values', () => {
    const config = createDefaultConfig()
    Object.assign(config.scanners[0]!, {
      resolutionWidth: null,
      resolutionHeight: null,
      sensorWidth: null,
      sensorHeight: null,
      focalLength: null,
      horizontalFov: null,
      verticalFov: null,
      minDistance: null,
      maxDistance: null,
      maxCodes: null,
      supportsMulticode: null,
      supportsInverse: null,
      supportedCodes: { ean13: null, code128: null, qr: null, datamatrix: null },
      dataSource: 'missing',
      datasheetReference: '',
    })
    const report = createHtmlReport(config, evaluateScene(config))

    expect(report).toContain('Источник данных')
    expect(report).toContain('Не заданы')
    expect(report).toContain('Недостающие данные')
    expect(report).toContain('Разрешение по горизонтали')
    expect(report).toContain('Разрешение по вертикали')
    expect(report).toContain('поддержка QR')
    expect(report).not.toContain('null × null')
    expect(report).not.toContain('undefined')
  })

  it('shows incomplete equipment totals and includes every stand but only enabled scanners', () => {
    const config = createDefaultConfig()
    config.scanners[0]!.price = 100
    config.scanners[1]!.price = 999
    config.scanners[1]!.enabled = false
    config.stands[0]!.price = 20
    config.stands[1]!.price = null
    const cost = equipmentCost(config)

    expect(cost).toMatchObject({
      knownSubtotal: 120,
      unknownCount: 1,
      total: null,
      scannerCount: 1,
      standCount: 2,
    })
    const report = createHtmlReport(config, evaluateScene(config))
    expect(report).toContain('Стоимость оборудования')
    expect(report).toContain(formatCost(cost))
    expect(report).toContain('Полная стоимость неизвестна')
  })

  it('compares saved label placements and keeps costs in their declared currencies', () => {
    const config = createDefaultConfig()
    const saved = structuredClone(config)
    saved.currency = 'USD'
    saved.barcodes[0]!.side = 'left'
    saved.barcodes[0]!.u = 0.025
    saved.scanners.forEach((scanner) => {
      scanner.price = 10
    })
    saved.stands.forEach((stand) => {
      stand.price = 5
    })
    const report = createHtmlReport(config, evaluateScene(config), null, undefined, {
      variants: [{ id: 'saved', name: 'Боковая <схема>', config: saved }],
    })

    expect(report).toContain('Боковая &lt;схема&gt;')
    expect(report).toContain('USD')
    expect(report).toContain('RUB')
    expect(report).toContain('Размещение этикеток')
    expect(report).toContain('Отличается от текущей')
    expect(report).toContain('Валюты различаются')
  })

  it('compares the requested quantities and layout without adding fixed preset counts', () => {
    const config = createDefaultConfig()
    const report = createHtmlReport(config, evaluateScene(config), null, config.scanners[1], {
      counts: [1, 5],
      layout: 'opposite',
      distance: 2,
    })

    expect(report).toContain('Сканеров: 1 · Слева и справа')
    expect(report).toContain('Сканеров: 5 · Слева и справа')
    expect(report).not.toContain('6 сканеров')
  })

  it('escapes names, encoded values and references and embeds only a PNG data image', () => {
    const config = createDefaultConfig()
    config.name = '<script>alert(1)</script>'
    config.barcodes[0]!.value = '<img src=x onerror=alert(1)>'
    config.scanners[0]!.datasheetReference = '"><iframe src=x>'
    const report = createHtmlReport(config, evaluateScene(config), 'data:image/png;base64,abc')

    expect(report).toContain('&lt;script&gt;')
    expect(report).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(report).toContain('&lt;iframe src=x&gt;')
    expect(report).not.toContain('<script>')
    expect(report).not.toContain('<iframe')
    expect(report).toContain('src="data:image/png;base64,abc"')
    expect(createHtmlReport(config, [], 'https://example.test/image.png')).not.toContain(
      'src="https://',
    )
  })
})

describe('configuration comparison and result aggregation', () => {
  it('accepts arbitrary scanner quantities without silently clamping or rounding', () => {
    expect(parseComparisonCounts('0, 1; 7 23,7')).toEqual([0, 1, 7, 23])
    for (const invalid of ['', '-1,2', '1.5,2', '1e3', '2,x']) {
      expect(parseComparisonCounts(invalid)).toBeNull()
    }
  })

  it('applies custom optical and decoder data while preserving the complete installation', () => {
    const config = createDefaultConfig()
    const installed = { ...config.scanners[0]!, enabled: false, name: 'Installed', roll: 23 }
    const model = {
      ...config.scanners[1]!,
      model: 'Verified custom',
      profileId: 'custom',
      price: 250,
      dataSource: 'datasheet' as const,
      datasheetReference: 'Maker manual 2026',
      focalLength: null,
      supportedCodes: { ean13: false, code128: true, qr: null, datamatrix: true },
    }
    const applied = applyScannerModel(installed, model)

    expect(applied).toMatchObject({
      id: installed.id,
      name: installed.name,
      color: installed.color,
      enabled: false,
      position: installed.position,
      yaw: installed.yaw,
      pitch: installed.pitch,
      roll: 23,
      mountId: installed.mountId,
      mountOffset: installed.mountOffset,
      model: 'Verified custom',
      profileId: 'custom',
      price: 250,
      dataSource: 'datasheet',
      datasheetReference: 'Maker manual 2026',
      focalLength: null,
      supportedCodes: model.supportedCodes,
    })
    expect(applied.supportedCodes).not.toBe(model.supportedCodes)
    expect(installed.model).not.toBe('Verified custom')
  })

  it('does not inherit passport confirmation or price when a demo model is applied', () => {
    const config = createDefaultConfig()
    const installed = {
      ...config.scanners[0]!,
      dataSource: 'datasheet' as const,
      datasheetReference: 'Verified',
      price: 100,
    }
    const applied = applyScannerModel(installed, config.scanners[1]!)
    expect(applied).toMatchObject({ dataSource: 'demo', datasheetReference: '', price: null })
  })

  it('keeps label instances in matrix cells and counts unique scanners per container', () => {
    const config = createDefaultConfig()
    const first = config.barcodes[0]!
    config.barcodes = [first, { ...first, id: 'same-value-label' }]
    const pair = {
      ...evaluateScene(config)[0]!,
      eligible: true,
      dataStatus: 'confirmed' as const,
      geometricPass: true,
    }
    const matrix = buildScannerContainerMatrix(config, [
      pair,
      { ...pair, barcodeId: 'same-value-label' },
    ])

    expect(matrix).toHaveLength(config.containers.items.length)
    expect(matrix[0]).toMatchObject({
      barcodeCount: 2,
      scannerIds: [pair.scannerId],
      covered: true,
      redundant: false,
    })
    expect(matrix[0]!.cells[0]).toMatchObject({ confirmedCount: 2, verdict: 'confirmed' })
    expect(matrix[1]).toMatchObject({ barcodeCount: 0, covered: false })
    expect(matrix[1]!.cells.every((cell) => cell.verdict === 'empty')).toBe(true)
  })

  it('retains containers when there are no scanners and keeps empty scenes empty', () => {
    const config = createDefaultConfig()
    config.scanners = []
    const matrix = buildScannerContainerMatrix(config, [])
    expect(matrix).toHaveLength(3)
    expect(matrix.every((item) => !item.covered && item.cells.length === 0)).toBe(true)
    config.containers.items = []
    config.barcodes = []
    expect(buildScannerContainerMatrix(config, [])).toEqual([])
  })

  it('never promotes an unverified geometric pass to a confirmed matrix cell', () => {
    const config = createDefaultConfig()
    const pair = {
      ...evaluateScene(config)[0]!,
      eligible: true,
      dataStatus: 'unverified' as const,
      geometricPass: true,
    }
    const matrix = buildScannerContainerMatrix(config, [pair])
    expect(matrix[0]).toMatchObject({ covered: false, geometricCovered: true })
    expect(matrix[0]!.cells[0]).toMatchObject({ verdict: 'estimate', confirmedCount: 0 })
  })

  it('identifies switched-off labels without presenting their demo data as the cause', () => {
    const config = createDefaultConfig()
    config.barcodes[0]!.enabled = false
    const matrix = buildScannerContainerMatrix(config, evaluateScene(config))
    expect(matrix[0]!.cells.every((cell) => cell.verdict === 'disabled')).toBe(true)
    expect(matrix[0]!.covered).toBe(false)
  })
  it('shows a known decoder failure as a failure while retaining the geometric count', () => {
    const config = createDefaultConfig()
    config.scanners.forEach((scanner) => {
      scanner.dataSource = 'datasheet'
      scanner.datasheetReference = 'Test fixture only'
      scanner.supportedCodes.code128 = false
    })
    const matrix = buildScannerContainerMatrix(config, evaluateScene(config))
    expect(matrix[0]!.cells[0]).toMatchObject({
      verdict: 'failed',
      geometricCount: 1,
      confirmedCount: 0,
    })
  })
})
