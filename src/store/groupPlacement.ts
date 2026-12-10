import {
  cloneConfig,
  parseConfig,
  type SceneConfig,
  type Scanner,
  type Vec3,
} from '../types/config'
import { add, rotateY, sub } from '../engine/math'
import { aimScannerAt, offsetFromWorld, resolveAssembly, resolveScanner } from '../engine/mounts'
import { buildSceneGeometry } from '../engine/geometry'

export type GroupArrangement =
  | { kind: 'shift'; distance: number; height: number; horizontal: number }
  | { kind: 'distribute' | 'symmetric' | 'aim' }

export function scannerInstallationSide(config: SceneConfig, scanner: Scanner): 'left' | 'right' {
  const mount = resolveAssembly(scanner, config.stands).mountPosition
  const local = rotateY(
    sub(mount, { x: config.forklift.x, y: 0, z: config.forklift.z }),
    -config.forklift.yaw,
  )
  const center =
    config.containers.items.reduce((sum, item) => sum + item.position.x, 0) /
    (config.containers.items.length || 1)
  return local.x < center ? 'left' : 'right'
}

/** A deliberate group edit, preserving IDs, optics, and all unselected world poses. */
export function arrangeScannerGroup(
  config: SceneConfig,
  ids: string[],
  operation: GroupArrangement,
): SceneConfig {
  const next = cloneConfig(config)
  const geometry = buildSceneGeometry(config)
  const chosen = new Set(ids)
  const origin = { x: config.forklift.x, y: 0, z: config.forklift.z }
  const local = (position: Vec3) => rotateY(sub(position, origin), -config.forklift.yaw)
  const centerX = geometry.containers.length
    ? geometry.containers.reduce((sum, item) => sum + local(item.center).x, 0) /
      geometry.containers.length
    : 0
  const side = (id: string) =>
    scannerInstallationSide(
      config,
      config.scanners.find((item) => item.id === id)!,
    )
  const move = (id: string, delta: Vec3) => {
    const scanner = next.scanners.find((item) => item.id === id)!
    const mount = resolveAssembly(scanner, next.stands).mountPosition
    const position = add(mount, delta)
    const stand = next.stands.find((item) => item.id === scanner.mountId)
    if (stand && next.scanners.filter((item) => item.mountId === stand.id).length === 1) {
      stand.position = add(stand.position, { x: delta.x, y: 0, z: delta.z })
      stand.height += delta.y
    } else if (stand) scanner.mountOffset = offsetFromWorld(position, stand)
    scanner.position = position
  }
  const scanners = config.scanners.filter((scanner) => chosen.has(scanner.id))
  if (operation.kind === 'shift') {
    if (![operation.distance, operation.height, operation.horizontal].every(Number.isFinite))
      throw new RangeError('Смещения должны быть конечными числами')
    scanners.forEach((scanner) =>
      move(
        scanner.id,
        rotateY(
          {
            x: (side(scanner.id) === 'left' ? -1 : 1) * operation.distance,
            y: operation.height,
            z: operation.horizontal,
          },
          config.forklift.yaw,
        ),
      ),
    )
  } else if (operation.kind === 'symmetric') {
    const radius =
      scanners.reduce(
        (sum, scanner) =>
          sum + Math.abs(local(resolveScanner(scanner, config.stands).position).x - centerX),
        0,
      ) / Math.max(1, scanners.length)
    scanners.forEach((scanner) => {
      const x = local(resolveScanner(scanner, config.stands).position).x
      move(
        scanner.id,
        rotateY(
          { x: centerX + (side(scanner.id) === 'left' ? -radius : radius) - x, y: 0, z: 0 },
          config.forklift.yaw,
        ),
      )
    })
  } else {
    for (const scannerSide of ['left', 'right'] as const) {
      const group = scanners
        .filter((scanner) => side(scanner.id) === scannerSide)
        .sort(
          (a, b) =>
            resolveScanner(a, config.stands).position.y -
            resolveScanner(b, config.stands).position.y,
        )
      const labels = geometry.barcodes
        .filter(
          (label) => config.barcodes.find((item) => item.id === label.id)?.side === scannerSide,
        )
        .sort((a, b) => a.center.y - b.center.y)
      group.forEach((scanner, index) => {
        const level =
          group.length === 1
            ? (labels.length - 1) / 2
            : (index * (labels.length - 1)) / (group.length - 1)
        const target = labels[Math.round(level)]
        if (!target) return
        if (operation.kind === 'distribute') {
          const world = resolveScanner(
            next.scanners.find((item) => item.id === scanner.id)!,
            next.stands,
          )
          move(scanner.id, { x: 0, y: target.center.y - world.position.y, z: 0 })
        }
        const itemIndex = next.scanners.findIndex((item) => item.id === scanner.id)
        next.scanners[itemIndex] = aimScannerAt(
          next.scanners[itemIndex]!,
          next.stands,
          target.center,
        )
      })
    }
  }
  return parseConfig(next)
}

export function scannerIdsInScope(
  config: SceneConfig,
  scope: 'selected' | 'left' | 'right' | 'current',
  scannerId?: string,
): string[] {
  return config.scanners
    .filter((scanner) => {
      if (scope === 'current') return true
      if (scope === 'selected') return scanner.id === scannerId
      return scannerInstallationSide(config, scanner) === scope
    })
    .map((scanner) => scanner.id)
}
