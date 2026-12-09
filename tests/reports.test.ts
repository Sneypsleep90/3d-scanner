import { createFixtureConfig as createDefaultConfig } from './fixtures/scenes'
import { expect, it } from 'vitest'
import { evaluateScene } from '../src/engine/visibility'
import { createCsv, createHtmlReport } from '../src/reports/export'
import { useSceneStore } from '../src/store/sceneStore'

it('exports every pair, protects CSV formulas and quotes cells', () => {
  const config = createDefaultConfig()
  config.scanners[0]!.name = '=HYPERLINK("bad")'
  const csv = createCsv(config, evaluateScene(config))
  expect(csv).toContain("'=HYPERLINK")
  expect(csv.split('\r\n')).toHaveLength(7)
  expect(csv).toContain('px/модуль')
})

it('creates an escaped standalone report with the embedded scene and full configuration', () => {
  const config = createDefaultConfig()
  config.name = '<script>alert(1)</script>'
  const report = createHtmlReport(config, evaluateScene(config), 'data:image/png;base64,abc')
  expect(report).toContain('&lt;script&gt;')
  expect(report).not.toContain('<script>')
  expect(report).toContain('data:image/png;base64,abc')
  expect(report).toContain('minPixelsPerModule')
  expect(report).toContain('redundancyTarget')
})

it('adds, duplicates and deletes scanners without ID collisions and resets safely', () => {
  const store = useSceneStore.getState()
  store.load(createDefaultConfig())
  store.removeScanner('S01')
  store.addScanner()
  store.duplicateScanner('S02')
  const scanners = useSceneStore.getState().config.scanners
  expect(scanners).toHaveLength(3)
  expect(new Set(scanners.map((scanner) => scanner.id)).size).toBe(3)
  store.setLayout({ count: 29, layout: 'opposite', distance: 1.75 })
  expect(useSceneStore.getState().config.scanners).toHaveLength(29)
  expect(useSceneStore.getState().config.stands).toHaveLength(29)
  store.load(createDefaultConfig())
  expect(useSceneStore.getState().config.scanners).toHaveLength(2)
})

it('rejects invalid scene edits without corrupting the last valid configuration', () => {
  const store = useSceneStore.getState()
  store.load(createDefaultConfig())
  const before = useSceneStore.getState().config
  store.updateContainers({ width: -1 })
  expect(useSceneStore.getState().config.containers.width).toBe(before.containers.width)
  expect(useSceneStore.getState().notice).toBeTruthy()
})

it('rejects moving a fixed-side label to another container without changing either pair', () => {
  const store = useSceneStore.getState()
  store.load(createDefaultConfig())
  const before = structuredClone(useSceneStore.getState().config.barcodes)
  store.updateBarcode('BC-1', { containerId: 'C2' })
  const barcodes = useSceneStore.getState().config.barcodes
  expect(barcodes).toEqual(before)
  expect(barcodes.find((barcode) => barcode.id === 'BC-1')?.containerId).toBe('C1')
  expect(barcodes.find((barcode) => barcode.id === 'BC-2')).toEqual(
    before.find((item) => item.id === 'BC-2'),
  )
  expect(barcodes.find((barcode) => barcode.id === 'BC-3')).toEqual(
    before.find((item) => item.id === 'BC-3'),
  )
  expect(barcodes.filter((barcode) => barcode.containerId === 'C2')).toHaveLength(2)
  expect(barcodes.filter((barcode) => barcode.containerId === 'C1')).toHaveLength(2)
})
