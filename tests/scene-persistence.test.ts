import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseConfig } from '../src/types/config'

async function createBrowserStore() {
  vi.resetModules()
  const values = new Map<string, string>()
  const setItem = vi.fn((key: string, value: string) => values.set(key, value))
  const browser = new EventTarget() as EventTarget & {
    localStorage: Pick<Storage, 'getItem' | 'setItem'>
  }
  browser.localStorage = { getItem: (key) => values.get(key) ?? null, setItem }
  vi.stubGlobal('window', browser)
  const { useSceneStore, STORAGE_KEY } = await import('../src/store/sceneStore')
  return { useSceneStore, STORAGE_KEY, values, setItem, browser }
}

afterEach(() => vi.unstubAllGlobals())

describe('scene persistence during transforms', () => {
  it('writes the last accepted pose once on release and persists other collections during the drag', async () => {
    const { useSceneStore, STORAGE_KEY, values, setItem } = await createBrowserStore()
    const store = useSceneStore.getState()
    const scanner = store.config.scanners[0]!
    store.setTransformDragging(true)
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.1 },
    })
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.2 },
    })
    expect(setItem.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(0)
    useSceneStore.setState((state) => ({
      variants: [...state.variants],
      catalog: [...state.catalog],
      savedModels: [...state.savedModels],
    }))
    expect(values.has('scanlab:variants:v1')).toBe(true)
    expect(values.has('scanlab:profiles:v1')).toBe(true)
    expect(values.has('scanlab:models:v1')).toBe(true)
    store.setTransformDragging(false)
    expect(setItem.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(1)
    expect(parseConfig(JSON.parse(values.get(STORAGE_KEY)!)).scanners[0]!.position.x).toBeCloseTo(
      scanner.position.x + 0.2,
    )
  })

  it('flushes the latest pose on pagehide during a gesture', async () => {
    const { useSceneStore, STORAGE_KEY, values, browser, setItem } = await createBrowserStore()
    const store = useSceneStore.getState()
    const scanner = store.config.scanners[0]!
    store.setTransformDragging(true)
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.3 },
    })
    browser.dispatchEvent(new Event('pagehide'))
    expect(parseConfig(JSON.parse(values.get(STORAGE_KEY)!)).scanners[0]!.position.x).toBeCloseTo(
      scanner.position.x + 0.3,
    )
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.4 },
    })
    store.setTransformDragging(false)
    expect(parseConfig(JSON.parse(values.get(STORAGE_KEY)!)).scanners[0]!.position.x).toBeCloseTo(
      scanner.position.x + 0.4,
    )
    expect(setItem.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(2)
  })
})
