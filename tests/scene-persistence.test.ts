import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseConfig, type SceneConfig } from '../src/types/config'
import { resolveScanner } from '../src/engine/mounts'
import { scannerBasis } from '../src/engine/math'

function expectOpticalPose(actual: SceneConfig, expected: SceneConfig) {
  const world = resolveScanner(actual.scanners[0]!, actual.stands)
  const previous = resolveScanner(expected.scanners[0]!, expected.stands)
  for (const axis of ['x', 'y', 'z'] as const)
    expect(world.position[axis]).toBeCloseTo(previous.position[axis], 10)
  const basis = scannerBasis(world)
  const previousBasis = scannerBasis(previous)
  for (const direction of ['right', 'up', 'forward'] as const)
    for (const axis of ['x', 'y', 'z'] as const)
      expect(basis[direction][axis]).toBeCloseTo(previousBasis[direction][axis], 10)
  expect(actual.scanners[0]).toMatchObject({
    mountId: expected.scanners[0]!.mountId,
    mountOffset: expected.scanners[0]!.mountOffset,
    bracketYaw: expected.scanners[0]!.bracketYaw,
    bracketPitch: expected.scanners[0]!.bracketPitch,
    bracketOffset: expected.scanners[0]!.bracketOffset,
    opticalOffset: expected.scanners[0]!.opticalOffset,
    yaw: expected.scanners[0]!.yaw,
    pitch: expected.scanners[0]!.pitch,
    roll: expected.scanners[0]!.roll,
  })
}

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
    store.updateStand(scanner.mountId!, { yaw: 73 })
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.1 },
      bracketYaw: 29,
      bracketPitch: -31,
      yaw: 17,
      pitch: 13,
      roll: -9,
      bracketOffset: { x: 0.2, y: 0.05, z: -0.18 },
      opticalOffset: { x: -0.012, y: 0.03, z: -0.092 },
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
    const saved = parseConfig(JSON.parse(values.get(STORAGE_KEY)!))
    expectOpticalPose(saved, useSceneStore.getState().config)
    expect(saved.stands.find((stand) => stand.id === scanner.mountId)!.yaw).toBe(73)
    expect(values.get(STORAGE_KEY)).not.toContain('worldPose')
  })

  it('flushes the latest pose on pagehide during a gesture', async () => {
    const { useSceneStore, STORAGE_KEY, values, browser, setItem } = await createBrowserStore()
    const store = useSceneStore.getState()
    const scanner = store.config.scanners[0]!
    store.setTransformDragging(true)
    store.updateStand(scanner.mountId!, { yaw: -124 })
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.3 },
      bracketYaw: 41,
      bracketPitch: -23,
      yaw: -17,
      pitch: 19,
      roll: 7,
    })
    browser.dispatchEvent(new Event('pagehide'))
    expect(parseConfig(JSON.parse(values.get(STORAGE_KEY)!)).scanners[0]!.position.x).toBeCloseTo(
      scanner.position.x + 0.3,
    )
    expectOpticalPose(
      parseConfig(JSON.parse(values.get(STORAGE_KEY)!)),
      useSceneStore.getState().config,
    )
    store.updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.4 },
    })
    store.setTransformDragging(false)
    expect(parseConfig(JSON.parse(values.get(STORAGE_KEY)!)).scanners[0]!.position.x).toBeCloseTo(
      scanner.position.x + 0.4,
    )
    expectOpticalPose(
      parseConfig(JSON.parse(values.get(STORAGE_KEY)!)),
      useSceneStore.getState().config,
    )
    expect(setItem.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(2)
  })
})
