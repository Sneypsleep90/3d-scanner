import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultConfig, createScanner } from '../src/store/defaults'
import { parseConfig, serializeConfig, scannerProfileSchema } from '../src/types/config'
import { getMarking } from '../src/engine/marking'
import { calibrateScanner, interpolateFovTable } from '../src/engine/calibration'
import { evaluatePair, evaluateScene, aggregateContainerResults } from '../src/engine/visibility'
import { buildSceneGeometry } from '../src/engine/geometry'
import { useSceneStore } from '../src/store/sceneStore'
import { resolveScanner } from '../src/engine/mounts'

beforeEach(() => useSceneStore.getState().reset())

describe('исходная стопка и маркировка LEFT/RIGHT', () => {
  it('показывает три уровня 720 мм и два физических EAN-13 на каждом контейнере', () => {
    const config = createDefaultConfig()
    expect(config.barcodes).toHaveLength(6)
    expect(
      config.containers.items[1]!.position.y - config.containers.items[0]!.position.y,
    ).toBeCloseTo(0.72)
    for (const container of config.containers.items) {
      const labels = config.barcodes.filter((label) => label.containerId === container.id)
      expect(labels.map((label) => label.side)).toEqual(['left', 'right'])
      expect(new Set(labels.map((label) => label.value)).size).toBe(1)
      for (const label of labels) {
        expect(label.inverted).toBe(true)
        expect(getMarking(label)).toMatchObject({ valid: true, columns: 95 })
        expect(getMarking(label).symbolWidth).toBeCloseTo(0.08)
        expect(label.height).toBeCloseTo(0.035)
      }
    }
    expect(new Set(config.barcodes.map((label) => label.id)).size).toBe(6)
    expect(new Set(config.barcodes.map((label) => label.value)).size).toBe(3)
  })
  it('общий шаблон меняет выбранную сторону на всех трёх контейнерах', () => {
    const state = useSceneStore.getState()
    const labels = state.config.barcodes
    const individual = labels.find((label) => label.side === 'left')!
    state.updateBarcode(individual.id, { u: 0.123 })
    state.updateBarcodeTemplate('left', { u: -0.2, height: 0.04 })
    const after = useSceneStore.getState().config.barcodes
    expect(after.find((label) => label.id === individual.id)!.u).toBeCloseTo(-0.2)
    for (const old of labels) {
      const label = after.find((item) => item.id === old.id)!
      expect([label.id, label.value, label.containerId]).toEqual([
        old.id,
        old.value,
        old.containerId,
      ])
      if (label.side === 'right') expect(label).toEqual(old)
      else expect(label.u).toBeCloseTo(-0.2)
    }
  })
})

describe('общие профили, независимые установки и снимки', () => {
  it('добавляет экземпляр вне существующих стоек и сохраняет имя выбранного профиля', () => {
    const state = useSceneStore.getState()
    const id = state.duplicateProfile(state.config.scanners[0]!.profileId)!
    state.updateProfile(id, { name: 'Моя рабочая оптика' })
    state.addScanner(id)
    const config = useSceneStore.getState().config
    const scanner = config.scanners.at(-1)!
    expect(
      evaluateScene(config)
        .filter((pair) => pair.scannerId === scanner.id)
        .some((pair) => pair.geometricPass),
    ).toBe(true)
    expect(config.scannerProfiles.find((profile) => profile.id === id)!.name).toBe(
      'Моя рабочая оптика',
    )
  })
  it('синхронизирует характеристики одного профиля и сохраняет позы всех экземпляров', () => {
    const state = useSceneStore.getState()
    const first = state.config.scanners[0]!
    state.duplicateScanner(first.id)
    const before = useSceneStore.getState().config
    const positions = before.scanners.map(
      (scanner) => resolveScanner(scanner, before.stands).position,
    )
    state.updateProfile(first.profileId, {
      manufacturer: 'Тестовый производитель',
      resolutionWidth: 5120,
    })
    const config = useSceneStore.getState().config
    expect(config.scanners.every((scanner) => scanner.resolutionWidth === 5120)).toBe(true)
    expect(
      config.scanners.map((scanner) => resolveScanner(scanner, config.stands).position),
    ).toEqual(positions)
    expect(useSceneStore.getState().transformMode).toBe('translate')
    state.forkScannerProfile(first.id)
    state.updateScanner(first.id, { resolutionWidth: 2048 })
    const after = useSceneStore.getState().config.scanners
    expect(after.find((scanner) => scanner.id === first.id)!.resolutionWidth).toBe(2048)
    expect(
      after
        .filter((scanner) => scanner.id !== first.id)
        .every((scanner) => scanner.resolutionWidth === 5120),
    ).toBe(true)
  })
  it('обновляет связанные профили независимых снимков и экспортирует только ссылку из экземпляра', () => {
    const state = useSceneStore.getState()
    const scanner = state.config.scanners[0]!
    state.saveVariant('Проверка снимка')
    const savedBefore = useSceneStore.getState().variants.at(-1)!
    state.updateProfile(scanner.profileId, { focalLength: 35 })
    const current = useSceneStore.getState()
    const variant = current.variants.at(-1)!
    expect(variant.config.scanners[0]!.focalLength).toBe(35)
    expect(savedBefore.config.scanners[0]!.focalLength).not.toBe(35)
    expect(variant.config.stands).toEqual(savedBefore.config.stands)
    const json = serializeConfig(current.config)
    expect(json.scannerProfiles.length).toBeGreaterThan(0)
    expect(json.scanners[0]).not.toHaveProperty('focalLength')
    expect(parseConfig(JSON.parse(JSON.stringify(json)))).toEqual(current.config)
    const bad = structuredClone(json)
    bad.scanners[0]!.profileId = 'несуществующий-профиль'
    expect(() => state.load(bad)).toThrow()
    expect(useSceneStore.getState().config).toBe(current.config)
  })
  it('открывает сохранённый вариант с актуальной версией связанного профиля', () => {
    const state = useSceneStore.getState(),
      id = state.config.scanners[0]!.profileId
    state.saveVariant('Старая оптика')
    const variant = useSceneStore.getState().variants.at(-1)!
    state.updateProfile(id, { focalLength: 37 })
    state.loadVariant(variant.id)
    expect(useSceneStore.getState().config.scanners[0]!.focalLength).toBe(37)
    state.assignProfile([state.config.scanners[0]!.id], id)
    expect(useSceneStore.getState().config.scanners[0]!.focalLength).toBe(37)
    expect(variant.config.scanners[0]!.focalLength).not.toBe(37)
  })
  it('не заменяет текущий профиль при указании отсутствующего ID модели', () => {
    const state = useSceneStore.getState(),
      before = state.config
    state.updateScanner(before.scanners[0]!.id, {
      profileId: 'absent-profile',
      model: 'Чужая модель',
      resolutionWidth: 1920,
    })
    expect(useSceneStore.getState().config).toBe(before)
  })
  it('отменяет целое перетаскивание одним действием и восстанавливает его повтором', () => {
    const state = useSceneStore.getState()
    const first = state.config.scanners[0]!
    const before = structuredClone(state.config)
    state.beginHistoryGroup()
    state.updateScanner(first.id, { yaw: 10 })
    state.updateScanner(first.id, { yaw: 20 })
    state.endHistoryGroup()
    expect(useSceneStore.getState().config.scanners[0]!.yaw).toBe(20)
    state.undo()
    expect(useSceneStore.getState().config).toEqual(before)
    state.redo()
    expect(useSceneStore.getState().config.scanners[0]!.yaw).toBe(20)
  })
  it('создаёт пустой профиль с неизвестными характеристиками и запрещает удаление используемого', () => {
    const state = useSceneStore.getState()
    const id = state.createProfile()
    const profile = useSceneStore.getState().catalog.find((item) => item.id === id)!
    expect(profile.resolutionWidth).toBeNull()
    expect(profile.supportsInverse).toBeNull()
    expect(profile.price).toBeNull()
    state.addScanner(id)
    state.removeProfile(id)
    expect(useSceneStore.getState().catalog.some((item) => item.id === id)).toBe(true)
    expect(() =>
      scannerProfileSchema.parse({
        ...profile,
        fovTable: [
          { distance: 1, width: 0.5, height: 0.5, minModule: null },
          { distance: 1, width: 0.6, height: 0.6, minModule: null },
        ],
      }),
    ).toThrow()
  })
  it('сохраняет модель для дальнейшего сравнения в каталоге', () => {
    const state = useSceneStore.getState()
    state.saveModel(state.config.scanners[0]!.id)
    const saved = useSceneStore.getState().savedModels.at(-1)!
    expect(useSceneStore.getState().catalog.some((profile) => profile.id === saved.id)).toBe(true)
  })
  it('сохраняет фиксированные три контейнера и две маркировки на каждом', () => {
    const state = useSceneStore.getState()
    const count = state.config.containers.items.length
    state.addContainer()
    const config = useSceneStore.getState().config
    expect(config.containers.items).toHaveLength(count)
    const labels = config.barcodes.filter(
      (barcode) => barcode.containerId === config.containers.items.at(-1)!.id,
    )
    expect(labels.map((label) => label.side)).toEqual(['left', 'right'])
    expect(labels.every((label) => label.templateLinked && getMarking(label).valid)).toBe(true)
  })
})

describe('паспортная оптика и итоговый статус', () => {
  it('использует выбранный источник FOV и не восстанавливает очищенные ручные углы из сенсора', () => {
    const scanner = { ...createScanner(0), fovSource: 'angles' as const, horizontalFov: null }
    expect(calibrateScanner(scanner)).toBeNull()
    expect(calibrateScanner({ ...scanner, fovSource: 'sensor' })?.horizontalFov).toBeGreaterThan(0)
  })
  it('проверяет контрольный пример 1675 мм и 2,57 px/модуль', () => {
    const config = createDefaultConfig()
    config.containers.items = [config.containers.items[0]!]
    config.barcodes = [config.barcodes[0]!]
    config.barcodes[0]!.side = 'front'
    const barcode = buildSceneGeometry(config).barcodes[0]!
    const scanner = {
      ...createScanner(0),
      position: { x: barcode.center.x, y: barcode.center.y, z: barcode.center.z + 2 },
      yaw: 0,
      pitch: 0,
      roll: 0,
      mountId: null,
      resolutionWidth: 5120,
      resolutionHeight: 5120,
      fovSource: 'table' as const,
      fovReferenceDistance: 2,
      fovTable: [
        { distance: 1, width: 0.8375, height: 0.8375, minModule: 0.0002 },
        { distance: 3, width: 2.5125, height: 2.5125, minModule: 0.0006 },
      ],
    }
    const result = evaluatePair(scanner, barcode, [], config.criteria)
    expect(result.pixelsPerModule).toBeCloseTo(2.57408, 4)
    expect(calibrateScanner({ ...scanner, fovReferenceDistance: 4 })?.horizontalFov).toBe(
      calibrateScanner(scanner)?.horizontalFov,
    )
    expect(interpolateFovTable(scanner, 4)).toBeNull()
  })
  it('отклоняет недостаточную ГРИП и паспортный минимум модуля', () => {
    const config = createDefaultConfig()
    config.barcodes[0]!.side = 'front'
    const barcode = buildSceneGeometry(config).barcodes[0]!
    const scanner = {
      ...createScanner(0),
      position: { x: barcode.center.x, y: barcode.center.y, z: barcode.center.z + 1.5 },
      yaw: 0,
      pitch: 0,
      roll: 0,
      dataSource: 'datasheet' as const,
      datasheetReference: 'Тестовая фикстура',
      depthOfFieldNear: 0.4,
      depthOfFieldFar: 1,
      minModuleWidth: 0.002,
    }
    const result = evaluatePair(scanner, barcode, [], config.criteria)
    expect(result.eligible).toBe(false)
    expect(result.verdict).toBe('FAIL')
    expect(result.reason).toMatch(/резкости|штрих|модул/)
    const unknown = evaluatePair(
      { ...scanner, depthOfFieldFar: null, minModuleWidth: null },
      barcode,
      [],
      config.criteria,
    )
    expect(unknown.verdict).toBe('UNKNOWN')
  })
  it('не считает две этикетки у одного сканера резервом двух сторон', () => {
    const config = createDefaultConfig()
    const results = evaluateScene(config).map((pair) => ({
      ...pair,
      eligible: true,
      dataStatus: 'confirmed' as const,
      scannerId: 'один-сканер',
    }))
    const coverage = aggregateContainerResults(config, results)
    expect(coverage.every((item) => item.sideA && item.sideB)).toBe(true)
    expect(coverage.every((item) => !item.twoSideRedundant && !item.redundant)).toBe(true)
  })
})
