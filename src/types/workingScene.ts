import type { Barcode, SceneConfig, Scanner } from './config'
import { add, composeRotations, rotateY, scale, scannerBasis, sub } from '../engine/math'

/** v1/old v2 stored a world optical pose and did not inherit stand orientation. */
function migrateMount(source: Scanner, config: SceneConfig): Scanner {
  const stand = config.stands.find((item) => item.id === source.mountId)
  const oldOptical = stand
    ? add(
        stand.position,
        rotateY({ ...source.mountOffset, y: stand.height + source.mountOffset.y }, stand.yaw),
      )
    : source.position
  const bracketOffset = { x: 0, y: 0, z: -0.18 }
  const opticalOffset = { x: -0.012, y: 0, z: -0.092 }
  const oldRotation = composeRotations(
    { yaw: source.bracketYaw, pitch: source.bracketPitch, roll: 0 },
    source,
  )
  const rotate = (v: Scanner['position'], rotation: Pick<Scanner, 'yaw' | 'pitch' | 'roll'>) => {
    const basis = scannerBasis(rotation)
    return add(add(scale(basis.right, v.x), scale(basis.up, v.y)), scale(basis.forward, -v.z))
  }
  const mountPosition = sub(
    sub(oldOptical, rotate(opticalOffset, oldRotation)),
    rotate(bracketOffset, { yaw: source.bracketYaw, pitch: source.bracketPitch, roll: 0 }),
  )
  const local = stand ? rotateY(sub(mountPosition, stand.position), -stand.yaw) : source.mountOffset
  return {
    ...source,
    position: mountPosition,
    bracketYaw: source.bracketYaw - (stand?.yaw ?? 0),
    bracketOffset,
    opticalOffset,
    mountOffset: stand ? { ...local, y: local.y - stand.height } : local,
  }
}

export function migrateWorkingScene(config: SceneConfig): SceneConfig {
  if (config.containers.items.length !== 3)
    throw new Error('Для новой рабочей сцены нужны три контейнера. Исходный файл не изменён.')
  const first = config.containers.items[0]!
  if (
    config.containers.items.some(
      (item) =>
        item.width !== first.width || item.depth !== first.depth || item.height !== first.height,
    )
  )
    throw new Error(
      'Перед импортом приведите размеры трёх контейнеров к одному значению. Исходный файл не изменён.',
    )
  const barcodes: Barcode[] = []
  const used = new Set(config.barcodes.map((label) => label.id))
  const nextId = () => {
    let n = 1
    while (used.has(`BC-${n}`)) n++
    const id = `BC-${n}`
    used.add(id)
    return id
  }
  for (const container of config.containers.items) {
    const labels = config.barcodes.filter((label) => label.containerId === container.id)
    if (
      labels.length > 2 ||
      (labels[0] && labels.some((label) => label.value !== labels[0]!.value))
    )
      throw new Error(
        `Контейнер ${container.id}: старая маркировка неоднозначна; нужны два кода с одинаковым значением. Исходный файл не изменён.`,
      )
    const fallback = (): Barcode => ({
      id: nextId(),
      containerId: container.id,
      value: container.id,
      symbology: 'code128',
      side: 'left',
      u: 0,
      v: 0,
      width: 0.16,
      height: 0.09,
      rotation: 0,
      margin: 0.01,
      moduleWidth: 0.0008,
      quietZone: { left: 10, right: 10, top: 0, bottom: 0 },
      inverted: false,
      enabled: true,
      templateLinked: true,
    })
    const originalRight = labels.find((label) => label.side === 'right')
    const leftSource =
      labels.find((label) => label.side === 'left') ??
      labels.find((label) => label.id !== originalRight?.id)
    const right = originalRight ?? labels.find((label) => label.id !== leftSource?.id)
    const seed = leftSource ?? right ?? fallback()
    const left = leftSource ?? { ...structuredClone(seed), id: labels.length ? nextId() : seed.id }
    barcodes.push(
      { ...left, side: 'left' },
      {
        ...structuredClone(right ?? left),
        id: right?.id ?? nextId(),
        side: 'right',
        value: left.value,
      },
    )
  }
  return {
    ...config,
    modelRevision: 3,
    barcodes,
    scanners: config.scanners.map((scanner) => migrateMount(scanner, config)),
  }
}
