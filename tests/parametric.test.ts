import { createFixtureConfig as createDefaultConfig } from './fixtures/scenes'
import { describe, expect, it } from 'vitest'
import { createScanner, createBarcode, createLayout } from '../src/store/defaults'
import { parseConfig, parseVariants } from '../src/types/config'
import { evaluateScene, summarize, aggregateContainerResults } from '../src/engine/visibility'
import { resolveScanner, resolveScanners } from '../src/engine/mounts'
import { equipmentCost, compareConfigurations } from '../src/engine/comparison'
import { getMarking } from '../src/engine/marking'
import { useSceneStore } from '../src/store/sceneStore'

function confirmedConfig() {
  const config = createDefaultConfig()
  config.scanners = config.scanners.map((scanner) => ({
    ...scanner,
    dataSource: 'datasheet' as const,
    datasheetReference: 'Test fixture specification',
  }))
  return config
}

describe('unrestricted entities and container aggregation', () => {
  it('accepts zero codes and more than 24 scanners without fixed business limits', () => {
    const config = createDefaultConfig()
    config.barcodes = []
    config.scanners = Array.from({ length: 31 }, (_, index) => createScanner(index))
    expect(parseConfig(config).scanners).toHaveLength(31)
    expect(
      summarize(evaluateScene(config), config.containers.items, config.criteria.redundancyTarget)
        .covered,
    ).toBe(0)
  })
  it('allows repeating code contents on the same container but rejects duplicate instance IDs', () => {
    const config = createDefaultConfig()
    const label = config.barcodes[0]!
    config.barcodes.push({ ...label, id: 'replica-label' })
    expect(parseConfig(config).barcodes).toHaveLength(6)
    config.barcodes.push({ ...label })
    expect(() => parseConfig(config)).toThrow()
  })
  it('checks every scanner × barcode pair and unions results by physical container', () => {
    const config = confirmedConfig()
    config.barcodes.push({
      ...config.barcodes[0]!,
      id: 'replica-label',
      value: config.barcodes[0]!.value,
    })
    const results = evaluateScene(config)
    expect(results).toHaveLength(config.scanners.length * config.barcodes.length)
    const summary = summarize(results, config.containers.items, 2)
    expect(summary.covered).toBe(3)
    expect(summary.total).toBe(3)
  })
  it('counts unique scanners for redundancy, not duplicate labels', () => {
    const config = confirmedConfig()
    config.containers.items = [config.containers.items[0]!]
    config.barcodes = [config.barcodes[0]!, { ...config.barcodes[0]!, id: 'copy' }]
    config.scanners = [config.scanners[0]!]
    const one = aggregateContainerResults(config, evaluateScene(config))[0]!
    expect(one.covered).toBe(true)
    expect(one.scannerIds).toHaveLength(1)
    expect(one.redundant).toBe(false)
    const world = { position: config.scanners[0]!.position }
    config.scanners.push({
      ...config.scanners[0]!,
      id: 'second-scanner',
      mountId: null,
      position: { ...world.position, x: world.position.x - 0.3 },
    })
    expect(aggregateContainerResults(config, evaluateScene(config))[0]!.redundant).toBe(true)
  })
  it('leaves a container with no labels uncovered even if other containers have many labels', () => {
    const config = confirmedConfig()
    config.barcodes = [config.barcodes[0]!, { ...config.barcodes[0]!, id: 'replica' }]
    expect(summarize(evaluateScene(config), config.containers.items, 2).covered).toBe(1)
  })
  it('never counts demo profiles or missing optical specifications as a verified pass', () => {
    const config = createDefaultConfig()
    expect(summarize(evaluateScene(config), config.containers.items, 2).covered).toBe(0)
    expect(evaluateScene(config).some((result) => result.geometricPass)).toBe(true)
    config.scanners[0]!.dataSource = 'datasheet'
    config.scanners[0]!.datasheetReference = 'fixture'
    config.scanners[0]!.resolutionWidth = null
    expect(
      evaluateScene(config)
        .filter((result) => result.scannerId === config.scanners[0]!.id)
        .every((result) => !result.eligible),
    ).toBe(true)
  })
})

describe('mounting and free templates', () => {
  it('moves attached scanners with a stand while leaving free devices independent', () => {
    const config = createDefaultConfig()
    const scanner = config.scanners[0]!
    const stand = config.stands.find((item) => item.id === scanner.mountId)!
    const before = resolveScanner(scanner, config.stands)
    stand.position.x += 1
    stand.height += 0.4
    const after = resolveScanner(scanner, config.stands)
    expect(after.position.x - before.position.x).toBeCloseTo(1)
    expect(after.position.y - before.position.y).toBeCloseTo(0.4)
    expect(resolveScanners(config)).toHaveLength(config.scanners.length)
  })
  it('creates any requested count on adjacent and opposite sides', () => {
    const config = createDefaultConfig()
    expect(
      createLayout(config, { count: 7, layout: 'adjacent', distance: 1.75 }).scanners,
    ).toHaveLength(7)
    expect(
      createLayout(config, { count: 9, layout: 'opposite', distance: 1.75 }).stands,
    ).toHaveLength(9)
  })
  it('attaches and detaches without changing the world pose', () => {
    const store = useSceneStore.getState()
    store.load(createDefaultConfig())
    const initial = useSceneStore.getState().config
    const scanner = initial.scanners[0]!
    const before = resolveScanner(scanner, initial.stands).position
    store.attachScanner(scanner.id, null)
    const detached = useSceneStore.getState().config
    const detachedPose = resolveScanner(detached.scanners[0]!, detached.stands).position
    for (const axis of ['x', 'y', 'z'] as const)
      expect(detachedPose[axis]).toBeCloseTo(before[axis], 10)
    store.attachScanner(scanner.id, initial.stands[0]!.id)
    expect(
      resolveScanner(useSceneStore.getState().config.scanners[0]!, initial.stands).position,
    ).toEqual(before)
  })
})

describe('marking and independent configurations', () => {
  it('encodes EAN-13, Code 128, QR and Data Matrix and rejects invalid EAN contents', () => {
    for (const symbology of ['ean13', 'code128', 'qr', 'datamatrix'] as const) {
      const label = createBarcode('C1', 0, symbology)
      const symbol = getMarking(label)
      expect(symbol.valid).toBe(true)
      expect(symbol.columns).toBeGreaterThan(0)
    }
    expect(getMarking({ ...createBarcode('C1', 0, 'ean13'), value: 'bad' }).valid).toBe(false)
  })
  it('validates quiet zones and the physical fit of the encoded modules', () => {
    const label = createBarcode('C1', 0, 'qr')
    expect(
      getMarking({ ...label, quietZone: { left: 0, right: 0, top: 0, bottom: 0 } }).valid,
    ).toBe(false)
    expect(getMarking({ ...label, width: 0.01 }).valid).toBe(false)
  })
  it('does not silently exchange barcode owners when several labels share a container', () => {
    const store = useSceneStore.getState()
    store.load(createDefaultConfig())
    store.updateBarcode('BC-1', { containerId: 'C2' })
    const labels = useSceneStore.getState().config.barcodes
    expect(labels.filter((label) => label.containerId === 'C2')).toHaveLength(2)
  })
  it('duplicates configurations deeply and compares layout and known versus unknown cost', () => {
    const store = useSceneStore.getState()
    store.load(createDefaultConfig())
    store.saveVariant('Before')
    store.updateBarcode('BC-1', { u: 0.12 })
    const state = useSceneStore.getState()
    expect(state.variants[0]!.config.barcodes[0]!.u).toBe(0)
    expect(state.config.barcodes[0]!.u).toBe(0.12)
    const cost = equipmentCost(state.config)
    expect(cost.total).toBeNull()
    expect(cost.unknownCount).toBeGreaterThan(0)
    state.config.scanners.forEach((scanner) => {
      scanner.price = 100
    })
    state.config.stands.forEach((stand) => {
      stand.price = 20
    })
    expect(equipmentCost(state.config).total).toBe(240)
    const comparison = compareConfigurations([
      { id: 'now', name: 'Now', config: state.config },
      state.variants[0]!,
    ])
    expect(comparison).toHaveLength(2)
    expect(comparison[0]!.labelSignature).not.toBe(comparison[1]!.labelSignature)
  })
})

it('keeps long-name configuration and object copies valid and reloadable', () => {
  const store = useSceneStore.getState()
  store.load(createDefaultConfig())
  store.updateProject({ name: 'X'.repeat(160) })
  store.duplicateConfiguration()
  expect(() => parseConfig(useSceneStore.getState().config)).not.toThrow()
  const scanner = useSceneStore.getState().config.scanners[0]!
  store.updateScanner(scanner.id, { name: 'S'.repeat(120) })
  store.duplicateScanner(scanner.id)
  expect(useSceneStore.getState().config.scanners).toHaveLength(3)
  store.saveVariant('V'.repeat(200))
  expect(useSceneStore.getState().variants.at(-1)!.name.length).toBeLessThanOrEqual(160)
})

it('places a left template outside a yaw-rotated wide container', () => {
  const config = createDefaultConfig()
  config.containers.items = [{ ...config.containers.items[0]!, width: 4, depth: 0.2, yaw: 90 }]
  config.barcodes = [config.barcodes[0]!]
  const layout = createLayout(config, { count: 1, layout: 'left', distance: 0.2 })
  expect(resolveScanner(layout.scanners[0]!, layout.stands).position.x).toBeCloseTo(-0.3)
})

it('reports a disabled label as disabled even if scanner calibration is unknown', () => {
  const config = createDefaultConfig()
  config.barcodes[0]!.enabled = false
  config.scanners[0]!.resolutionWidth = null
  expect(
    evaluateScene(config).find(
      (pair) =>
        pair.scannerId === config.scanners[0]!.id && pair.barcodeId === config.barcodes[0]!.id,
    )?.status,
  ).toBe('disabled')
})

it('rejects duplicate saved-configuration IDs during workspace import', () => {
  const variant = { id: 'same-id', name: 'Snapshot', config: createDefaultConfig() }
  expect(() => parseVariants([variant, variant])).toThrow()
})
