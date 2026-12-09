import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultConfig } from '../src/store/defaults'
import { parseConfig, serializeConfig } from '../src/types/config'
import { useSceneStore } from '../src/store/sceneStore'
import { buildSceneGeometry } from '../src/engine/geometry'
import { evaluateScene } from '../src/engine/visibility'
import { dot } from '../src/engine/math'
import { resolveScanner } from '../src/engine/mounts'

beforeEach(() => useSceneStore.getState().reset())
describe('фиксированные пары LEFT/RIGHT', () => {
  it('создаёт три одинаковых контейнера, шесть кодов и три значения', () => {
    const config = createDefaultConfig()
    expect(config.containers.items).toHaveLength(3)
    expect(config.barcodes).toHaveLength(6)
    expect(new Set(config.barcodes.map((label) => label.value)).size).toBe(3)
    for (const container of config.containers.items) {
      const labels = config.barcodes.filter((label) => label.containerId === container.id)
      expect(labels.map((label) => label.side).sort()).toEqual(['left', 'right'])
      expect(labels[0]!.value).toBe(labels[1]!.value)
    }
    const geometry = buildSceneGeometry(config)
    expect(dot(geometry.barcodes[0]!.normal, geometry.barcodes[1]!.normal)).toBeCloseTo(-1)
  })
  it('сохраняет стороны при общих изменениях и меняет содержимое обеих этикеток пары', () => {
    const state = useSceneStore.getState()
    const label = state.config.barcodes[0]!
    state.updateBarcode(label.id, { value: '4006381333931' })
    const pair = useSceneStore
      .getState()
      .config.barcodes.filter((item) => item.containerId === label.containerId)
    expect(pair.every((item) => item.value === '4006381333931')).toBe(true)
    state.applyBarcodeToAll(label.id)
    expect(useSceneStore.getState().config.barcodes.map((item) => item.side)).toEqual([
      'left',
      'right',
      'left',
      'right',
      'left',
      'right',
    ])
  })
  it('изменение габарита любого контейнера применяется ко всем трём', () => {
    const state = useSceneStore.getState()
    state.updateContainerItem(state.config.containers.items[1]!.id, { width: 1.4 })
    expect(
      useSceneStore.getState().config.containers.items.every((item) => item.width === 1.4),
    ).toBe(true)
  })
  it('отклоняет нарушение фиксированных сторон атомарно', () => {
    const state = useSceneStore.getState()
    const before = state.config
    state.updateBarcode(before.barcodes[0]!.id, { side: 'front' })
    expect(useSceneStore.getState().config).toBe(before)
    const json = serializeConfig(before)
    json.barcodes[0]!.side = 'front'
    expect(() => state.load(json)).toThrow()
    expect(useSceneStore.getState().config).toBe(before)
  })
  it('повторно загружает исправленную модель без изменений', () => {
    const config = useSceneStore.getState().config
    expect(parseConfig(serializeConfig(config))).toEqual(config)
  })

  it('добавление копии рядом не перекрывает оптику исходного бокового сканера', () => {
    const state = useSceneStore.getState()
    const original = state.config.scanners[0]!.id
    const visible = (config: typeof state.config) =>
      evaluateScene(config)
        .filter((pair) => pair.scannerId === original && pair.geometry.status === 'VISIBLE')
        .map((pair) => pair.barcodeId)
    const before = visible(state.config)
    expect(before).toHaveLength(3)
    state.duplicateScanner(original)
    expect(visible(useSceneStore.getState().config)).toEqual(before)
  })
  it('копирует сканер вместе с отдельной стойкой и локальными шарнирами', () => {
    const state = useSceneStore.getState()
    const source = state.config.scanners[0]!
    state.updateScanner(source.id, { bracketYaw: 20, bracketPitch: -15, yaw: 10 })
    state.duplicateScanner(source.id)
    const config = useSceneStore.getState().config
    const copy = config.scanners.at(-1)!
    expect(config.stands).toHaveLength(3)
    expect(copy.mountId).not.toBe(source.mountId)
    expect(copy.mountId).not.toBeNull()
    expect(copy).toMatchObject({ bracketYaw: 20, bracketPitch: -15, yaw: 10 })
    const originalPose = resolveScanner(config.scanners[0]!, config.stands)
    state.updateStand(copy.mountId!, { yaw: 70 })
    const next = useSceneStore.getState().config
    expect(resolveScanner(next.scanners[0]!, next.stands)).toEqual(originalPose)
    expect(resolveScanner(next.scanners.at(-1)!, next.stands).yaw).not.toBe(
      resolveScanner(copy, config.stands).yaw,
    )
  })
})
