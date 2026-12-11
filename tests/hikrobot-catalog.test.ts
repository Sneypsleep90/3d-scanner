import { afterEach, describe, expect, it, vi } from 'vitest'
import { calibrateCamera, hasReadingMap, interpolateFovTable } from '../src/engine/calibration'
import { equipmentCost } from '../src/engine/comparison'
import { resolveScanner } from '../src/engine/mounts'
import { evaluateScene } from '../src/engine/visibility'
import { scannerProfileSchema } from '../src/types/config'

const id3016 = 'hikrobot-mv-id3016xm-12m-rbn'
const id5200 = 'hikrobot-mv-id5200m-00c-nnn'

async function browserStore(values = new Map<string, string>()) {
  vi.resetModules()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    }),
  )
  return { ...(await import('../src/store/sceneStore')), values }
}
afterEach(() => vi.unstubAllGlobals())

describe('паспортные модели Hikrobot', () => {
  it('добавляет обе модели, сохраняя неизвестную оптику и цену камеры без объектива', async () => {
    const { useSceneStore } = await browserStore()
    const profile = useSceneStore.getState().catalog.find((item) => item.id === id5200)
    expect(profile).toBeDefined()
    expect(profile).toMatchObject({
      manufacturer: 'Hikrobot',
      model: 'MV-ID5200M-00C-NNN',
      resolutionWidth: 5440,
      resolutionHeight: 3648,
      pixelSize: 2.4,
      focalLength: null,
      horizontalFov: null,
      verticalFov: null,
      price: null,
      supportsInverse: null,
      supportsMulticode: null,
      maxCodes: null,
    })
    expect(profile!.sensorWidth).toBeCloseTo(13.056)
    expect(profile!.sensorHeight).toBeCloseTo(8.7552)
    useSceneStore.getState().replaceProfile(id5200, 'current')
    const config = useSceneStore.getState().config
    expect(calibrateCamera(config.scanners[0]!)).toBeNull()
    expect(evaluateScene(config).every((pair) => !pair.eligible)).toBe(true)
  })

  it('использует таблицу 12 мм, не переносит карту 1D на QR и не считает коды/с лимитом кадра', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const profile = state.catalog.find((item) => item.id === id3016)
    expect(profile).toBeDefined()
    expect(profile).toMatchObject({
      resolutionWidth: 1408,
      resolutionHeight: 1024,
      focalLength: 12,
      price: 145000,
      priceCurrency: 'RUB',
      supportsInverse: null,
      supportsMulticode: null,
      maxCodes: null,
      depthOfFieldNear: null,
      depthOfFieldFar: null,
      maxReadAngle: null,
      readingMapSymbologies: ['ean13', 'code128'],
    })
    expect(interpolateFovTable(profile!, 1)).toMatchObject({ width: 0.4069, height: 0.2989 })
    expect(interpolateFovTable(profile!, 2.1)).toBeNull()
    const original = structuredClone(state.config)
    state.replaceProfile(id3016, 'current')
    const installed = useSceneStore.getState().config
    expect(hasReadingMap(installed.scanners[0]!, { near: 1.5, far: 1.9 }, 'ean13')).toBe(true)
    expect(hasReadingMap(installed.scanners[0]!, { near: 1.5, far: 1.9 }, 'qr')).toBe(false)
    expect(hasReadingMap(installed.scanners[0]!, { near: 1.5, far: 1.9 }, 'datamatrix')).toBe(false)
    expect(installed.scanners.map((scanner) => resolveScanner(scanner, installed.stands))).toEqual(
      original.scanners.map((scanner) => ({
        ...resolveScanner(scanner, original.stands),
        ...profile,
        id: scanner.id,
        name: scanner.name,
        profileId: id3016,
      })),
    )
    expect(equipmentCost(installed)).toMatchObject({
      knownSubtotal: 290000,
      total: null,
      unknownCount: 2,
    })
    expect(evaluateScene(installed).every((pair) => !pair.eligible)).toBe(true)
  })

  it('дополняет старый каталог и сохранённое пространство без перезаписи пользовательской редакции', async () => {
    const custom = scannerProfileSchema.parse({
      id: id3016,
      name: 'Мой Hikrobot',
      model: 'MV-ID3016XM-12M-RBN',
      price: 130000,
      revision: 7,
    })
    const values = new Map([['scanlab:profiles:v1', JSON.stringify([custom])]])
    let { useSceneStore } = await browserStore(values)
    expect(useSceneStore.getState().catalog.find((item) => item.id === id3016)).toEqual(custom)
    expect(useSceneStore.getState().catalog.some((item) => item.id === id5200)).toBe(true)
    const state = useSceneStore.getState()
    const workspace = {
      kind: 'scanlab-workspace',
      version: 1,
      config: state.config,
      variants: state.variants,
      starterConfigurations: state.starterConfigurations,
      activeConfigurationId: state.activeConfigurationId,
      catalog: [custom],
    }
    const oldScene = structuredClone(workspace.config)
    values.set('scanlab:workspace:v1', JSON.stringify(workspace))
    ;({ useSceneStore } = await browserStore(values))
    expect(useSceneStore.getState().config).toEqual(oldScene)
    expect(useSceneStore.getState().catalog.find((item) => item.id === id3016)).toEqual(custom)
    expect(useSceneStore.getState().catalog.some((item) => item.id === id5200)).toBe(true)
    useSceneStore.getState().load(workspace)
    expect(useSceneStore.getState().catalog.some((item) => item.id === id5200)).toBe(true)
    expect(useSceneStore.getState().catalog.find((item) => item.id === id3016)).toEqual(custom)
  })
})
