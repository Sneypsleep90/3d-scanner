import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultConfig, createScanner, createLayout } from '../src/store/defaults'
import { createFixtureConfig } from './fixtures/scenes'
import { parseConfig, serializeConfig, type Vec3 } from '../src/types/config'
import { resolveAssembly, resolveScanner } from '../src/engine/mounts'
import { scannerBasis, toCamera } from '../src/engine/math'
import { useSceneStore } from '../src/store/sceneStore'
import { buildSceneGeometry } from '../src/engine/geometry'
import { createSceneEvaluator, evaluateScene } from '../src/engine/visibility'
import { aimAngles } from '../src/store/defaults'
import { add, scale, sub } from '../src/engine/math'
import { rotateY } from '../src/engine/math'
import articulatedExample from '../examples/articulated-mount.json'

beforeEach(() => useSceneStore.getState().reset())

function expectPoint(actual: Vec3, expected: Vec3) {
  expect(actual.x).toBeCloseTo(expected.x, 10)
  expect(actual.y).toBeCloseTo(expected.y, 10)
  expect(actual.z).toBeCloseTo(expected.z, 10)
}
function expectOrientation(
  actual: Parameters<typeof scannerBasis>[0],
  expected: Parameters<typeof scannerBasis>[0],
) {
  const a = scannerBasis(actual)
  const b = scannerBasis(expected)
  expectPoint(a.right, b.right)
  expectPoint(a.up, b.up)
  expectPoint(a.forward, b.forward)
}

describe('кронштейн и корпус', () => {
  it('поставляемый пример с двумя шарнирами загружается повторно без потери углов', () => {
    const config = parseConfig(articulatedExample)
    expect(config.scanners.some((scanner) => scanner.bracketYaw !== 0 && scanner.yaw !== 0)).toBe(
      true,
    )
    expect(parseConfig(serializeConfig(config))).toEqual(config)
  })

  it('шаблон размещения наводит корпус независимо от углов исходного кронштейна', () => {
    const config = createDefaultConfig()
    config.forklift.yaw = 37
    const template = { ...config.scanners[0]!, bracketYaw: 90, bracketPitch: 30, roll: 25 }
    Object.assign(
      config,
      createLayout(config, { count: 1, layout: 'left', distance: 1.75 }, template),
    )
    const leftPairs = evaluateScene(config).filter((pair) => pair.side === 'left')
    expect(leftPairs).toHaveLength(3)
    expect(leftPairs.every((pair) => pair.geometricPass)).toBe(true)
    expect(config.scanners[0]).toMatchObject({ bracketYaw: 0, bracketPitch: 0 })
  })

  it.each([0, 37, -125])('отвергает левую грань при сканере справа и общем yaw %s°', (yaw) => {
    const config = createDefaultConfig()
    config.forklift.yaw = yaw
    config.containers.items = [config.containers.items[0]!]
    config.barcodes = [{ ...config.barcodes[0]!, side: 'left' }]
    config.stands = []
    const geometry = buildSceneGeometry(config)
    const target = geometry.barcodes[0]!.center
    const position = add(geometry.containers[0]!.center, rotateY({ x: 2, y: 0, z: 0 }, yaw))
    config.scanners = [{ ...createScanner(0), position, ...aimAngles(position, target) }]
    const pair = evaluateScene(config)[0]!
    expect(pair.inFrame).toBe(true)
    expect(pair.status).toBe('invalid_angle')
    expect(pair.geometricPass).toBe(false)
    expect(pair.eligible).toBe(false)
  })
  it('компонует локальный наклон корпуса с горизонтальным поворотом кронштейна', () => {
    const config = createDefaultConfig()
    const json = serializeConfig(config)
    Object.assign(json.scanners[0]!, {
      bracketYaw: 90,
      bracketPitch: 0,
      yaw: 0,
      pitch: 30,
      roll: 0,
    })
    const scanner = parseConfig(json).scanners[0]!
    const world = resolveScanner(scanner, [])
    const forward = scannerBasis(world).forward
    expect(forward.x).toBeCloseTo(-Math.sqrt(3) / 2)
    expect(forward.y).toBeCloseTo(0.5)
    expect(forward.z).toBeCloseTo(0)
  })

  it('порядок поворотов не сводится к сложению углов', () => {
    const json = serializeConfig(createDefaultConfig())
    Object.assign(json.scanners[0]!, {
      bracketYaw: 0,
      bracketPitch: 60,
      yaw: 90,
      pitch: 0,
      roll: 0,
    })
    const world = resolveScanner(parseConfig(json).scanners[0]!, [])
    expect(scannerBasis(world).forward.x).toBeCloseTo(-1)
    expect(scannerBasis(world).forward.y).toBeCloseTo(0)
  })

  it('повторное разрешение мировой позы не применяет кронштейн дважды', () => {
    const source = {
      ...createScanner(0),
      bracketYaw: 40,
      bracketPitch: -20,
      yaw: 15,
      pitch: 10,
      roll: 8,
    }
    const world = resolveScanner(source, [])
    expect(scannerBasis(resolveScanner(world, []))).toEqual(scannerBasis(world))
  })

  it('копирует отдельную стойку, локальные шарниры и общий профиль при JSON round trip', () => {
    const state = useSceneStore.getState()
    const json = serializeConfig(state.config)
    Object.assign(json.scanners[0]!, {
      bracketYaw: 40,
      bracketPitch: -20,
      yaw: 15,
      pitch: 10,
      roll: 8,
    })
    state.load(json)
    const loadedSource = useSceneStore.getState().config.scanners[0]!
    state.updateStand(loadedSource.mountId!, { yaw: 73 })
    const before = useSceneStore.getState().config
    const source = before.scanners[0]!
    const sourceStand = before.stands.find((stand) => stand.id === source.mountId)!
    const sourceWorld = resolveScanner(source, before.stands)
    state.duplicateScanner(source.id)
    const config = useSceneStore.getState().config
    const copy = config.scanners.at(-1)!
    const copyStand = config.stands.find((stand) => stand.id === copy.mountId)!
    expect(config.stands).toHaveLength(before.stands.length + 1)
    expect(copyStand.id).not.toBe(sourceStand.id)
    expect(copyStand.yaw).toBe(sourceStand.yaw)
    const delta = {
      x: copyStand.position.x - sourceStand.position.x,
      y: 0,
      z: copyStand.position.z - sourceStand.position.z,
    }
    expect(Math.hypot(delta.x, delta.z)).toBeCloseTo(0.3)
    expect(copyStand.position.y).toBe(sourceStand.position.y)
    expect(copy).toMatchObject({ bracketYaw: 40, bracketPitch: -20, yaw: 15, pitch: 10, roll: 8 })
    expect(copy.bracketOffset).toEqual(source.bracketOffset)
    expect(copy.opticalOffset).toEqual(source.opticalOffset)
    expect(copy.bracketOffset).not.toBe(source.bracketOffset)
    expect(copy.opticalOffset).not.toBe(source.opticalOffset)
    expect(copy.profileId).toBe(source.profileId)
    expect(
      config.scannerProfiles.filter((profile) => profile.id === source.profileId),
    ).toHaveLength(1)
    const copyWorld = resolveScanner(copy, config.stands)
    expectOrientation(copyWorld, sourceWorld)
    expectPoint(copyWorld.position, add(sourceWorld.position, delta))
    expect(parseConfig(serializeConfig(config))).toEqual(config)
    state.updateStand(copyStand.id, { yaw: copyStand.yaw + 45 })
    state.updateScanner(copy.id, { pitch: copy.pitch + 13 })
    const changed = useSceneStore.getState().config
    const original = changed.scanners.find((scanner) => scanner.id === source.id)!
    expect(original).toEqual(source)
    expect(changed.stands.find((stand) => stand.id === sourceStand.id)).toEqual(sourceStand)
    expectOrientation(resolveScanner(original, changed.stands), sourceWorld)
    expectPoint(resolveScanner(original, changed.stands).position, sourceWorld.position)
    const reloaded = parseConfig(serializeConfig(changed))
    const reloadedCopy = reloaded.scanners.find((scanner) => scanner.id === copy.id)!
    const changedCopy = changed.scanners.find((scanner) => scanner.id === copy.id)!
    expectOrientation(
      resolveScanner(reloadedCopy, reloaded.stands),
      resolveScanner(changedCopy, changed.stands),
    )
    expectPoint(
      resolveScanner(reloadedCopy, reloaded.stands).position,
      resolveScanner(changedCopy, changed.stands).position,
    )
  })

  it('добавляет независимую стойку копии свободного сканера без изменения оптической позы', () => {
    const state = useSceneStore.getState()
    const id = state.config.scanners[0]!.id
    state.attachScanner(id, null)
    state.updateScanner(id, { bracketYaw: 41, bracketPitch: -23, yaw: -17, pitch: 19, roll: 7 })
    const before = useSceneStore.getState().config
    const source = before.scanners.find((scanner) => scanner.id === id)!
    const sourceWorld = resolveScanner(source, before.stands)
    state.duplicateScanner(id)
    const after = useSceneStore.getState().config
    const copy = after.scanners.at(-1)!
    expect(source.mountId).toBeNull()
    expect(copy.mountId).not.toBeNull()
    expect(after.stands).toHaveLength(before.stands.length + 1)
    expect(after.stands.some((stand) => stand.id === copy.mountId)).toBe(true)
    expect(copy.profileId).toBe(source.profileId)
    expectOrientation(resolveScanner(copy, after.stands), sourceWorld)
    expectPoint(
      resolveScanner(copy, after.stands).position,
      add(sourceWorld.position, {
        x: copy.position.x - source.position.x,
        y: 0,
        z: copy.position.z - source.position.z,
      }),
    )
    expect(parseConfig(JSON.parse(JSON.stringify(serializeConfig(after))))).toEqual(after)
  })

  it('наводит весь узел с ненулевым кронштейном на конкретную этикетку', async () => {
    const { buildSceneGeometry } = await import('../src/engine/geometry')
    const state = useSceneStore.getState()
    const json = serializeConfig(state.config)
    Object.assign(json.scanners[0]!, { bracketYaw: 75, bracketPitch: 20 })
    state.load(json)
    const id = json.scanners[0]!.id
    const label = json.barcodes[0]!
    state.aimScanner(id, { kind: 'barcode', id: label.id })
    const config = useSceneStore.getState().config
    const world = resolveScanner(config.scanners[0]!, config.stands)
    const target = buildSceneGeometry(config).barcodes[0]!.center
    const projected = toCamera(target, world)
    expect(projected.x).toBeCloseTo(0)
    expect(projected.y).toBeCloseTo(0)
    expect(projected.z).toBeGreaterThan(0)
  })

  it('старые экземпляры сохраняют ориентацию', () => {
    const scanner = createScanner(0)
    expectOrientation(resolveScanner(scanner, []), scanner)
  })

  it('удаление стойки сохраняет мировую позу и локальные углы шарниров', () => {
    const state = useSceneStore.getState()
    const source = state.config.scanners[0]!
    state.updateScanner(source.id, {
      bracketYaw: 42,
      bracketPitch: -17,
      yaw: 13,
      pitch: 11,
      roll: 7,
    })
    state.updateStand(source.mountId!, { yaw: 73 })
    const before = useSceneStore.getState().config
    const world = resolveScanner(before.scanners[0]!, before.stands)
    state.removeStand(source.mountId!)
    const after = useSceneStore.getState().config
    const scanner = after.scanners[0]!
    expect(scanner).toMatchObject({
      bracketYaw: 115,
      bracketPitch: -17,
      yaw: 13,
      pitch: 11,
      roll: 7,
    })
    expectOrientation(resolveScanner(scanner, after.stands), world)
    expectPoint(resolveScanner(scanner, after.stands).position, world.position)
  })

  it('крепление к другой повёрнутой стойке и отвязка сохраняют оптическую позу', () => {
    const state = useSceneStore.getState()
    const source = state.config.scanners[0]!
    state.updateStand(source.mountId!, { yaw: 71 })
    state.updateScanner(source.id, {
      bracketYaw: 29,
      bracketPitch: -31,
      yaw: 17,
      pitch: 13,
      roll: -9,
    })
    state.addStand()
    const added = useSceneStore.getState().config.stands.at(-1)!
    state.updateStand(added.id, { yaw: -124, position: { x: -3, y: 0.2, z: 1 }, height: 2 })
    const before = useSceneStore.getState().config
    const raw = before.scanners.find((scanner) => scanner.id === source.id)!
    const pose = resolveAssembly(raw, before.stands)
    for (const mountId of [added.id, null]) {
      state.attachScanner(source.id, mountId)
      const current = useSceneStore.getState().config
      const scanner = current.scanners.find((item) => item.id === source.id)!
      const resolved = resolveAssembly(scanner, current.stands)
      expect(scanner.mountId).toBe(mountId)
      expect(scanner).toMatchObject({
        yaw: raw.yaw,
        pitch: raw.pitch,
        roll: raw.roll,
        bracketPitch: raw.bracketPitch,
      })
      expectPoint(resolved.mountPosition, pose.mountPosition)
      expectPoint(resolved.bodyPosition, pose.bodyPosition)
      expectPoint(resolved.opticalPosition, pose.opticalPosition)
      expectOrientation(resolved.opticalRotation, pose.opticalRotation)
    }
  })

  it('учитывает корпус другого сканера и обновляет перекрытие после его переноса', () => {
    let config = createFixtureConfig()
    config.stands = []
    config.barcodes = [config.barcodes[0]!]
    const target = buildSceneGeometry(config).barcodes[0]!.center
    const position = add(target, { x: 0, y: 0, z: 1.5 })
    config.scanners = config.scanners.map((scanner, i) => ({
      ...scanner,
      mountId: null,
      position: i ? add(target, { x: 4, y: 0, z: 1 }) : position,
      ...aimAngles(position, target),
    }))
    const evaluate = createSceneEvaluator()
    expect(evaluate(config)[0]!.geometricPass).toBe(true)
    config = {
      ...config,
      scanners: config.scanners.map((scanner, i) =>
        i
          ? { ...scanner, enabled: false, position: add(target, scale(sub(position, target), 0.5)) }
          : scanner,
      ),
    }
    expect(evaluate(config)[0]!.geometricPass).toBe(false)
    expect(evaluate(config)[0]!.reason).toMatch(/сканер|корпус/)
    expect(evaluate(config)).toEqual(evaluateScene(config))
  })
})
