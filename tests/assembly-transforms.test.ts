import { describe, expect, it } from 'vitest'
import type { Scanner, Stand, Vec3 } from '../src/types/config'
import { createScanner } from '../src/store/defaults'
import {
  aimScannerAt,
  offsetFromWorld,
  resolveAssembly,
  resolveScanner,
  scannerForMount,
  scannerWithWorldRotation,
} from '../src/engine/mounts'
import {
  inverseRotateVector,
  relativeRotation,
  rotateVector,
  scannerBasis,
  toCamera,
} from '../src/engine/math'

const zero = { x: 0, y: 0, z: 0 }
const scanner = (patch: Partial<Scanner> = {}): Scanner => ({
  ...createScanner(0),
  position: { ...zero },
  yaw: 0,
  pitch: 0,
  roll: 0,
  bracketYaw: 0,
  bracketPitch: 0,
  bracketOffset: { ...zero },
  opticalOffset: { ...zero },
  mountId: null,
  mountOffset: { ...zero },
  ...patch,
})
const stand = (patch: Partial<Stand> = {}): Stand => ({
  id: 'test-stand',
  name: 'Тестовая стойка',
  position: { ...zero },
  height: 1,
  yaw: 0,
  price: null,
  ...patch,
})
function closeVector(actual: Vec3, expected: Vec3) {
  expect(actual.x).toBeCloseTo(expected.x, 10)
  expect(actual.y).toBeCloseTo(expected.y, 10)
  expect(actual.z).toBeCloseTo(expected.z, 10)
}
function closeRotation(
  actual: Scanner | { yaw: number; pitch: number; roll: number },
  expected: { yaw: number; pitch: number; roll: number },
) {
  const actualBasis = scannerBasis(actual)
  const expectedBasis = scannerBasis(expected)
  closeVector(actualBasis.right, expectedBasis.right)
  closeVector(actualBasis.up, expectedBasis.up)
  closeVector(actualBasis.forward, expectedBasis.forward)
}

describe('полная кинематика крепления', () => {
  it('поворот стойки на 90° вращает смещение крепления и оптическую ось', () => {
    const support = stand({ yaw: 90, position: { x: 2, y: 0.2, z: 3 } })
    const world = resolveScanner(
      scanner({ mountId: support.id, mountOffset: { x: 1, y: 0.25, z: 0 } }),
      [support],
    )
    closeVector(world.position, { x: 2, y: 1.45, z: 2 })
    closeVector(scannerBasis(world).forward, { x: -1, y: 0, z: 0 })
  })

  it('поворот кронштейна переносит корпус и оптический центр вокруг крепления', () => {
    const world = resolveScanner(
      scanner({
        position: { x: 4, y: 2, z: 1 },
        bracketYaw: 90,
        bracketOffset: { x: 1, y: 0, z: 0 },
        opticalOffset: { x: 0, y: 0, z: -0.5 },
      }),
      [],
    )
    closeVector(world.position, { x: 3.5, y: 2, z: 0 })
    closeVector(scannerBasis(world).forward, { x: -1, y: 0, z: 0 })
  })

  it('наклон и roll корпуса вращают его некоаксиальный оптический центр', () => {
    const world = resolveScanner(
      scanner({
        position: { x: 1, y: 2, z: 3 },
        bracketOffset: { x: 0.25, y: 0, z: 0 },
        opticalOffset: { x: 1, y: 0, z: -1 },
        pitch: 90,
        roll: 90,
      }),
      [],
    )
    closeVector(world.position, { x: 1.25, y: 3, z: 4 })
    closeVector(scannerBasis(world).forward, { x: 0, y: 1, z: 0 })
  })

  it('повороты стойки, кронштейна и корпуса применяются в порядке родителей', () => {
    const support = stand({ yaw: 90 })
    const world = resolveScanner(scanner({ mountId: support.id, bracketPitch: 90, yaw: 90 }), [
      support,
    ])
    closeVector(scannerBasis(world).forward, { x: 0, y: 0, z: 1 })
    closeVector(scannerBasis(world).up, { x: 1, y: 0, z: 0 })
  })

  it('повторное разрешение не применяет стойку и смещения дважды', () => {
    const support = stand({ yaw: 73 })
    const raw = scanner({
      mountId: support.id,
      bracketYaw: 29,
      bracketPitch: -31,
      yaw: 17,
      pitch: 13,
      roll: -9,
      bracketOffset: { x: 0.2, y: 0.1, z: 0.3 },
      opticalOffset: { x: 0.03, y: -0.02, z: -0.08 },
    })
    const world = resolveScanner(raw, [support])
    const repeated = resolveScanner(world, [support])
    expect(repeated).toBe(world)
    expect(repeated.position).toEqual(world.position)
    expect(scannerBasis(repeated)).toEqual(scannerBasis(world))
    expect(raw.bracketYaw).toBe(29)
    expect(JSON.stringify(world)).not.toContain('worldPose')
  })

  it('поворот корпуса оставляет pivots крепления и кронштейна неподвижными', () => {
    const raw = scanner({
      bracketYaw: 90,
      bracketPitch: 30,
      bracketOffset: { x: 0.3, y: 0.2, z: 0.1 },
      opticalOffset: { x: 0.04, y: -0.02, z: -0.1 },
    })
    const before = resolveAssembly(raw, [])
    const after = resolveAssembly({ ...raw, yaw: 73, pitch: -48, roll: 91 }, [])
    expect(after.mountPosition).toEqual(before.mountPosition)
    expect(after.bracketPosition).toEqual(before.bracketPosition)
    expect(after.bracketRotation).toEqual(before.bracketRotation)
    expect(after.bodyPosition).toEqual(before.bodyPosition)
    expect(after.opticalPosition).not.toEqual(before.opticalPosition)
    expect(resolveAssembly(resolveScanner(raw, []), [])).toEqual(before)
  })

  it('перенос на другую стойку и отвязка сохраняют полную мировую позу', () => {
    const first = stand({ yaw: 73, position: { x: 2, y: 0.2, z: 3 } })
    const second = stand({ id: 'other', yaw: -124, height: 2, position: { x: -3, y: 0, z: 1 } })
    const raw = scanner({
      mountId: first.id,
      mountOffset: { x: 0.25, y: -0.15, z: -0.1 },
      bracketYaw: 17,
      bracketPitch: -31,
      yaw: -41,
      pitch: 23,
      roll: 36,
      bracketOffset: { x: 0.2, y: 0.1, z: 0.3 },
      opticalOffset: { x: 0.03, y: -0.02, z: -0.08 },
    })
    const before = resolveAssembly(raw, [first])
    const attached = scannerForMount(raw, [first], second)
    const after = resolveAssembly(attached, [second])
    closeVector(after.mountPosition, before.mountPosition)
    closeVector(after.bodyPosition, before.bodyPosition)
    closeVector(after.opticalPosition, before.opticalPosition)
    closeRotation(after.opticalRotation, before.opticalRotation)
    expect(attached).toMatchObject({
      mountId: second.id,
      yaw: raw.yaw,
      pitch: raw.pitch,
      roll: raw.roll,
    })
    expect(attached.bracketPitch).toBe(raw.bracketPitch)
    const detached = scannerForMount(attached, [second], null)
    const free = resolveAssembly(detached, [])
    expect(detached.mountId).toBeNull()
    closeVector(free.opticalPosition, before.opticalPosition)
    closeRotation(free.opticalRotation, before.opticalRotation)
    closeVector(detached.position, before.mountPosition)
    closeVector(offsetFromWorld(before.mountPosition, second), attached.mountOffset)
  })

  it('задаёт мировой поворот корпуса через обратную родительскую композицию', () => {
    const support = stand({ yaw: 87 })
    const raw = scanner({
      mountId: support.id,
      bracketYaw: -42,
      bracketPitch: 26,
      bracketOffset: { x: 0.2, y: 0.05, z: 0.1 },
      opticalOffset: { x: 0.03, y: 0.01, z: -0.07 },
    })
    const desired = { yaw: -103, pitch: 61, roll: 29 }
    const updated = scannerWithWorldRotation(raw, [support], desired)
    const before = resolveAssembly(raw, [support])
    const after = resolveAssembly(updated, [support])
    closeRotation(after.opticalRotation, desired)
    expect(after.mountPosition).toEqual(before.mountPosition)
    expect(after.bodyPosition).toEqual(before.bodyPosition)
    expect(updated).toMatchObject({
      position: raw.position,
      mountOffset: raw.mountOffset,
      bracketYaw: raw.bracketYaw,
      bracketPitch: raw.bracketPitch,
    })
  })

  it.each([-90, -89.999, 89.999, 90])(
    'сохраняет весь мировой базис при pitch корпуса %s°',
    (pitch) => {
      const support = stand({ yaw: 63 })
      const raw = scanner({ mountId: support.id, bracketYaw: 31, bracketPitch: -17 })
      const desired = { yaw: -103, pitch, roll: 29 }
      const updated = scannerWithWorldRotation(raw, [support], desired)
      closeRotation(resolveScanner(updated, [support]), desired)
    },
  )

  it.each([
    { x: 0.8, y: 1.5, z: -2 },
    { x: 0.02, y: 4, z: 0.01 },
    { x: -1.5, y: -0.7, z: 1.2 },
  ])('наводит луч из некоаксиального оптического центра на %j', (target) => {
    const support = stand({ yaw: 73 })
    const raw = scanner({
      mountId: support.id,
      bracketYaw: 48,
      bracketPitch: -29,
      bracketOffset: { x: 0.2, y: 0.04, z: 0.1 },
      opticalOffset: { x: 0.25, y: -0.12, z: -0.08 },
    })
    const updated = aimScannerAt(raw, [support], target)
    const cameraPoint = toCamera(target, resolveScanner(updated, [support]))
    expect(cameraPoint.x).toBeCloseTo(0, 10)
    expect(cameraPoint.y).toBeCloseTo(0, 10)
    expect(cameraPoint.z).toBeGreaterThan(0)
    expect(resolveAssembly(updated, [support]).bodyPosition).toEqual(
      resolveAssembly(raw, [support]).bodyPosition,
    )
    expect(updated.position).toEqual(raw.position)
  })

  it('оставляет корпус на месте, когда цель недостижима оптическим лучом', () => {
    const raw = scanner({ opticalOffset: { x: 1, y: 0, z: 0 } })
    expect(aimScannerAt(raw, [], { x: 0.1, y: 0, z: 0 })).toBe(raw)
    expect(aimScannerAt(raw, [], raw.position)).toBe(raw)
  })
})

describe('обратные пространственные преобразования', () => {
  it('обращает полный YXZ поворот вектора', () => {
    const rotation = { yaw: 73, pitch: -48, roll: 127 }
    const vector = { x: 0.3, y: -0.2, z: 0.7 }
    closeVector(inverseRotateVector(rotateVector(vector, rotation), rotation), vector)
  })

  it('вычитает мировую ориентацию родителя в обратном порядке', () => {
    const parent = { yaw: 90, pitch: 90, roll: 0 }
    const world = { yaw: 0, pitch: 0, roll: 0 }
    const local = relativeRotation(parent, world)
    // Rparent maps +X to -Z, +Y to +X and +Z to -Y.
    closeVector(scannerBasis(local).right, { x: 0, y: 1, z: 0 })
    closeVector(scannerBasis(local).up, { x: 0, y: 0, z: -1 })
    closeVector(scannerBasis(local).forward, { x: 1, y: 0, z: 0 })
  })
})
