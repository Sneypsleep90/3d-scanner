import type { SceneConfig, Scanner, Stand, Vec3 } from '../types/config'
import {
  add,
  composeRotations,
  degrees,
  dot,
  relativeRotation,
  rotateVector,
  rotateY,
  sub,
  type Rotation,
} from './math'

export type AssemblyPose = {
  mountPosition: Vec3
  mountRotation: Rotation
  bracketPosition: Vec3
  bracketRotation: Rotation
  bodyPosition: Vec3
  bodyRotation: Rotation
  opticalPosition: Vec3
  opticalRotation: Rotation
}

/** A runtime view, never a replacement for the stored local instance. */
export type ResolvedScanner = Scanner & { readonly worldPose: true }
const resolvedMetadata = new WeakMap<Scanner, { source: Scanner; assembly: AssemblyPose }>()

/** Model measurements override the installation's original schematic optical offset. */
export function opticalOffsetFor(scanner: Scanner): Vec3 {
  return {
    x: scanner.lensOffsetX ?? scanner.opticalOffset.x,
    y: scanner.lensOffsetY ?? scanner.opticalOffset.y,
    z: scanner.lensOffsetZ ?? scanner.opticalOffset.z,
  }
}

/** Resolve every pivot from the same parent × local transforms used by the renderer. */
export function resolveAssembly(scanner: Scanner, stands: Stand[]): AssemblyPose {
  const cached = resolvedMetadata.get(scanner)
  if (cached) return cached.assembly
  const stand = stands.find((item) => item.id === scanner.mountId)
  const mountRotation = { yaw: stand?.yaw ?? 0, pitch: 0, roll: 0 }
  const mountPosition = stand
    ? add(
        stand.position,
        rotateY({ ...scanner.mountOffset, y: stand.height + scanner.mountOffset.y }, stand.yaw),
      )
    : { ...scanner.position }
  const bracketRotation = composeRotations(mountRotation, {
    yaw: scanner.bracketYaw,
    pitch: scanner.bracketPitch,
    roll: 0,
  })
  const bodyPosition = add(mountPosition, rotateVector(scanner.bracketOffset, bracketRotation))
  const bodyRotation = composeRotations(bracketRotation, scanner)
  const opticalPosition = add(bodyPosition, rotateVector(opticalOffsetFor(scanner), bodyRotation))
  return {
    mountPosition,
    mountRotation,
    bracketPosition: { ...mountPosition },
    bracketRotation,
    bodyPosition,
    bodyRotation,
    opticalPosition,
    opticalRotation: { ...bodyRotation },
  }
}

export function resolveScanner(scanner: Scanner, stands: Stand[]): ResolvedScanner {
  if (resolvedMetadata.has(scanner)) return scanner as ResolvedScanner
  const assembly = resolveAssembly(scanner, stands)
  const resolved = {
    ...scanner,
    position: assembly.opticalPosition,
    ...assembly.opticalRotation,
  }
  Object.defineProperty(resolved, 'worldPose', { value: true, enumerable: false })
  resolvedMetadata.set(resolved, { source: scanner, assembly })
  return resolved as ResolvedScanner
}
export const resolveScanners = (config: SceneConfig) =>
  config.scanners.map((scanner) => resolveScanner(scanner, config.stands))
/** Inverse of the stand transform, for the world mounting pivot rather than optical center. */
export function offsetFromWorld(position: Vec3, stand: Stand): Vec3 {
  const local = rotateY(sub(position, stand.position), -stand.yaw)
  return { ...local, y: local.y - stand.height }
}

/** Reparent the whole scanner assembly while preserving every world pivot and optical basis. */
export function scannerForMount(
  scanner: Scanner,
  oldStands: Stand[],
  newStand: Stand | null,
): Scanner {
  const source = resolvedMetadata.get(scanner)?.source ?? scanner
  const assembly = resolveAssembly(scanner, oldStands)
  const oldStand = oldStands.find((item) => item.id === source.mountId)
  return {
    ...source,
    position: { ...assembly.mountPosition },
    mountId: newStand?.id ?? null,
    mountOffset: newStand
      ? offsetFromWorld(assembly.mountPosition, newStand)
      : { x: 0, y: 0, z: 0 },
    // Both parents rotate only around Y. This adjustment preserves the full
    // bracket frame, including its local pitch, without disturbing the body joint.
    bracketYaw: source.bracketYaw + (oldStand?.yaw ?? 0) - (newStand?.yaw ?? 0),
  }
}

/** Convert a world optical/body orientation into the body joint's local YXZ angles. */
export function scannerWithWorldRotation(
  scanner: Scanner,
  stands: Stand[],
  worldRotation: Rotation,
): Scanner {
  const source = resolvedMetadata.get(scanner)?.source ?? scanner
  return {
    ...source,
    ...relativeRotation(resolveAssembly(scanner, stands).bracketRotation, worldRotation),
  }
}

function directionRotation(vector: Vec3): Rotation {
  return {
    yaw: degrees(Math.atan2(-vector.x, -vector.z)),
    pitch: degrees(Math.atan2(vector.y, Math.hypot(vector.x, vector.z))),
    roll: 0,
  }
}

/** Aim the optical ray without moving either mounting pivot, including off-axis optics. */
export function aimScannerAt(scanner: Scanner, stands: Stand[], target: Vec3): Scanner {
  const source = resolvedMetadata.get(scanner)?.source ?? scanner
  const bodyToTarget = sub(target, resolveAssembly(scanner, stands).bodyPosition)
  const offset = opticalOffsetFor(source)
  const axialSquared = dot(bodyToTarget, bodyToTarget) - offset.x ** 2 - offset.y ** 2
  if (axialSquared < 0) return source
  const axialDistance = Math.sqrt(axialSquared)
  const rayDistance = offset.z + axialDistance
  if (rayDistance <= 1e-12 || dot(bodyToTarget, bodyToTarget) <= 1e-24) return source

  // target − bodyPivot = R × (opticalOffset + t × localForward).
  // Length preservation gives t analytically; the two rotations then align
  // that local vector with the target without assuming a coaxial optical center.
  const localTarget = { x: offset.x, y: offset.y, z: -axialDistance }
  const inverseLocalDirection = relativeRotation(directionRotation(localTarget), {
    yaw: 0,
    pitch: 0,
    roll: 0,
  })
  const worldRotation = composeRotations(directionRotation(bodyToTarget), inverseLocalDirection)
  return scannerWithWorldRotation(source, stands, worldRotation)
}
