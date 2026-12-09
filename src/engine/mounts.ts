import type { SceneConfig, Scanner, Stand, Vec3 } from '../types/config'
import { add, rotateY, sub } from './math'

export function resolveScanner(scanner: Scanner, stands: Stand[]): Scanner {
  const stand = stands.find((item) => item.id === scanner.mountId)
  if (!stand) return scanner
  return {
    ...scanner,
    position: add(
      stand.position,
      rotateY({ ...scanner.mountOffset, y: stand.height + scanner.mountOffset.y }, stand.yaw),
    ),
  }
}
export const resolveScanners = (config: SceneConfig) =>
  config.scanners.map((scanner) => resolveScanner(scanner, config.stands))
export function offsetFromWorld(position: Vec3, stand: Stand): Vec3 {
  const local = rotateY(sub(position, stand.position), -stand.yaw)
  return { ...local, y: local.y - stand.height }
}
