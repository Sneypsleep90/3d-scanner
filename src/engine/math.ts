import type { CameraIntrinsics, Scanner, Vec3 } from '../types/config'

export const radians = (value: number) => (value * Math.PI) / 180
export const degrees = (value: number) => (value * 180) / Math.PI
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const scale = (a: Vec3, n: number): Vec3 => ({ x: a.x * n, y: a.y * n, z: a.z * n })
export const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
export const length = (a: Vec3) => Math.hypot(a.x, a.y, a.z)
export const distance = (a: Vec3, b: Vec3) => length(sub(a, b))
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / Math.max(length(a), 1e-12))
export const rotateY = (a: Vec3, yaw: number): Vec3 => {
  const angle = radians(yaw)
  return {
    x: a.x * Math.cos(angle) + a.z * Math.sin(angle),
    y: a.y,
    z: -a.x * Math.sin(angle) + a.z * Math.cos(angle),
  }
}
export const tuple = (a: Vec3): [number, number, number] => [a.x, a.y, a.z]

export function scannerBasis(scanner: Pick<Scanner, 'yaw' | 'pitch' | 'roll'>) {
  const [y, p, r] = [radians(scanner.yaw), radians(scanner.pitch), radians(scanner.roll)]
  const cy = Math.cos(y),
    sy = Math.sin(y),
    cp = Math.cos(p),
    sp = Math.sin(p),
    cr = Math.cos(r),
    sr = Math.sin(r)
  return {
    right: { x: cy * cr + sy * sp * sr, y: cp * sr, z: -sy * cr + cy * sp * sr },
    up: { x: -cy * sr + sy * sp * cr, y: cp * cr, z: sy * sr + cy * sp * cr },
    forward: { x: -sy * cp, y: sp, z: -cy * cp },
  }
}

export type Rotation = Pick<Scanner, 'yaw' | 'pitch' | 'roll'>

/** Rotate a displacement in the scene's YXZ convention (local optical axis is −Z). */
export function rotateVector(vector: Vec3, rotation: Rotation): Vec3 {
  const basis = scannerBasis(rotation)
  return add(
    add(scale(basis.right, vector.x), scale(basis.up, vector.y)),
    scale(basis.forward, -vector.z),
  )
}

/** Express a world displacement in the rotated local coordinate system. */
export function inverseRotateVector(vector: Vec3, rotation: Rotation): Vec3 {
  const basis = scannerBasis(rotation)
  return {
    x: dot(vector, basis.right),
    y: dot(vector, basis.up),
    z: -dot(vector, basis.forward),
  }
}

function rotationFromBasis({ right, up, forward }: ReturnType<typeof scannerBasis>): Rotation {
  const horizontal = Math.hypot(forward.x, forward.z)
  const pitch = Math.atan2(forward.y, horizontal)
  const regular = horizontal > 1e-12
  return {
    yaw: degrees(regular ? Math.atan2(-forward.x, -forward.z) : Math.atan2(-right.z, right.x)),
    pitch: degrees(pitch),
    roll: regular ? degrees(Math.atan2(right.y, up.y)) : 0,
  }
}

/** Compose parent × local rotations without adding Euler angles. */
export function composeRotations(parent: Rotation, local: Rotation): Rotation {
  const b = scannerBasis(local)
  return rotationFromBasis({
    right: rotateVector(b.right, parent),
    up: rotateVector(b.up, parent),
    forward: rotateVector(b.forward, parent),
  })
}

/** Remove the parent transform from a desired world orientation: parent⁻¹ × world. */
export function relativeRotation(parent: Rotation, world: Rotation): Rotation {
  const basis = scannerBasis(world)
  return rotationFromBasis({
    right: inverseRotateVector(basis.right, parent),
    up: inverseRotateVector(basis.up, parent),
    forward: inverseRotateVector(basis.forward, parent),
  })
}

export function toCamera(
  point: Vec3,
  scanner: Pick<Scanner, 'position' | 'yaw' | 'pitch' | 'roll'>,
): Vec3 {
  const delta = sub(point, scanner.position)
  const basis = scannerBasis(scanner)
  return { x: dot(delta, basis.right), y: dot(delta, basis.up), z: dot(delta, basis.forward) }
}

export function intersectSegmentBox(
  from: Vec3,
  to: Vec3,
  box: { center: Vec3; size: Vec3; yaw: number; pitch?: number; roll?: number },
) {
  const basis = scannerBasis({ yaw: box.yaw, pitch: box.pitch ?? 0, roll: box.roll ?? 0 })
  const local = (point: Vec3) => {
    const delta = sub(point, box.center)
    return { x: dot(delta, basis.right), y: dot(delta, basis.up), z: -dot(delta, basis.forward) }
  }
  const origin = local(from)
  const endpoint = local(to)
  const direction = sub(endpoint, origin)
  let near = 0.00001,
    far = 0.99999
  for (const axis of ['x', 'y', 'z'] as const) {
    const extent = box.size[axis] / 2
    if (Math.abs(direction[axis]) < 1e-12) {
      if (origin[axis] < -extent || origin[axis] > extent) return false
    } else {
      let a = (-extent - origin[axis]) / direction[axis]
      let b = (extent - origin[axis]) / direction[axis]
      if (a > b) [a, b] = [b, a]
      near = Math.max(near, a)
      far = Math.min(far, b)
      if (near > far) return false
    }
  }
  return near <= far
}

/** Sutherland–Hodgman in camera space. Handles overlap with no corner inside. */
export function clipToFrustum(polygon: Vec3[], horizontalFov: number, verticalFov: number): Vec3[] {
  const th = Math.tan(radians(horizontalFov / 2)),
    tv = Math.tan(radians(verticalFov / 2))
  const planes = [
    (p: Vec3) => p.z - 1e-5,
    (p: Vec3) => p.z * th + p.x,
    (p: Vec3) => p.z * th - p.x,
    (p: Vec3) => p.z * tv + p.y,
    (p: Vec3) => p.z * tv - p.y,
  ]
  let output = polygon
  for (const plane of planes) {
    const input = output
    output = []
    if (input.length === 0) break
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!,
        b = input[(i + 1) % input.length]!
      const da = plane(a),
        db = plane(b)
      if (da >= 0) output.push(a)
      if (da >= 0 !== db >= 0) output.push(add(a, scale(sub(b, a), da / (da - db))))
    }
  }
  return output
}

export const insideFov = (point: Vec3, scanner: CameraIntrinsics) =>
  point.z > 0 &&
  Math.abs(point.x) <= point.z * Math.tan(radians(scanner.horizontalFov / 2)) + 1e-9 &&
  Math.abs(point.y) <= point.z * Math.tan(radians(scanner.verticalFov / 2)) + 1e-9

export function projectPixel(point: Vec3, scanner: CameraIntrinsics) {
  return {
    x:
      (0.5 + point.x / (2 * point.z * Math.tan(radians(scanner.horizontalFov / 2)))) *
      scanner.resolutionWidth,
    y:
      (0.5 - point.y / (2 * point.z * Math.tan(radians(scanner.verticalFov / 2)))) *
      scanner.resolutionHeight,
  }
}
