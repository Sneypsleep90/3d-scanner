import type { SceneConfig, Vec3, BarcodeSide, Symbology, Barcode, Scanner } from '../types/config'
import {
  add,
  radians,
  rotateY,
  scale,
  sub,
  normalize,
  length,
  degrees,
  rotateVector,
  composeRotations,
} from './math'
import { resolveAssembly } from './mounts'
import { getMarking, type Marking } from './marking'

export type BoxObstacle = {
  id: string
  center: Vec3
  size: Vec3
  yaw: number
  pitch?: number
  roll?: number
}
export type ForkliftPart = BoxObstacle & { color: string; shape?: 'wheel'; radius?: number }
export type ContainerGeometry = BoxObstacle & { index: number }
export type BarcodeGeometry = {
  id: string
  containerId: string
  center: Vec3
  normal: Vec3
  corners: [Vec3, Vec3, Vec3, Vec3]
  width: number
  height: number
  moduleWidth: number
  inverted: boolean
  surfaceFits: boolean
  symbology?: Symbology
  marking?: Marking
  enabled?: boolean
  side?: BarcodeSide
}
export type SceneGeometry = ReturnType<typeof buildSceneGeometry>
type GeometryConfig = Pick<SceneConfig, 'forklift' | 'containers' | 'barcodes' | 'stands'> &
  Partial<Pick<SceneConfig, 'scanners'>>

/** Measured dimensions use the body pivot as their geometric center. */
export function scannerHousing(scanner: Scanner) {
  const measured = [scanner.bodyWidth, scanner.bodyHeight, scanner.bodyDepth].some(
    (value) => value != null,
  )
  return {
    size: {
      x: scanner.bodyWidth ?? 0.19,
      y: scanner.bodyHeight ?? 0.145,
      z: scanner.bodyDepth ?? 0.15,
    },
    center: { x: 0, y: 0, z: measured ? 0 : 0.03 },
  }
}
function scannerObstacles(source: Scanner, config: GeometryConfig): BoxObstacle[] {
  const pose = resolveAssembly(source, config.stands)
  const arm = bracketArmGeometry(source.bracketOffset)
  const housing = scannerHousing(source)
  return [
    {
      id: `scanner:${source.id}`,
      center: add(pose.bodyPosition, rotateVector(housing.center, pose.bodyRotation)),
      size: housing.size,
      ...pose.bodyRotation,
    },
    {
      id: `bracket:${source.id}`,
      center: add(pose.mountPosition, rotateVector(arm.center, pose.bracketRotation)),
      size: arm.size,
      ...composeArmRotation(pose.bracketRotation, arm),
    },
    {
      id: `mount:${source.id}`,
      center: add(pose.mountPosition, { x: 0, y: -0.18, z: 0 }),
      size: { x: 0.14, y: 0.035, z: 0.14 },
      yaw: 0,
    },
  ]
}

/** Local box shared by the rendered bracket arm and the occlusion engine. */
export function bracketArmGeometry(offset: Vec3): BoxObstacle {
  const direction = normalize(offset)
  return {
    id: 'arm',
    center: scale(offset, 0.5),
    size: { x: 0.045, y: 0.045, z: Math.max(0.001, length(offset)) },
    yaw: degrees(Math.atan2(-direction.x, -direction.z)),
    pitch: degrees(Math.atan2(direction.y, Math.hypot(direction.x, direction.z))),
  }
}

function composeArmRotation(
  parent: { yaw: number; pitch: number; roll: number },
  arm: BoxObstacle,
) {
  return composeRotations(parent, { yaw: arm.yaw, pitch: arm.pitch ?? 0, roll: arm.roll ?? 0 })
}

/** A visual overlay only; the engine's physical barcode coordinates stay unchanged. */
export function barcodeIndicatorLayout(barcode: BarcodeGeometry, surfaceOffset = 0.024) {
  const outward = scale(barcode.normal, surfaceOffset)
  const frame = barcode.corners.map((point) => add(point, outward))
  const u = normalize(sub(barcode.corners[1], barcode.corners[0]))
  const v = normalize(sub(barcode.corners[3], barcode.corners[0]))
  const center = add(add(barcode.corners[2], outward), add(scale(u, 0.026), scale(v, 0.026)))
  const corner = (x: number, y: number) =>
    add(center, add(scale(u, x * 0.018), scale(v, y * 0.018)))
  return { frame, icon: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] }
}

export function buildSceneGeometry(config: GeometryConfig) {
  const f = config.forklift
  const world = (point: Vec3) => add(rotateY(point, f.yaw), { x: f.x, y: 0, z: f.z })
  const containerBoxes: ContainerGeometry[] = config.containers.items.map((item, index) => ({
    id: item.id,
    index,
    center: world({ ...item.position, y: item.position.y + f.forkHeight }),
    size: { x: item.width, y: item.height, z: item.depth },
    yaw: f.yaw + item.yaw,
  }))
  const parts: ForkliftPart[] = []
  const part = (
    id: string,
    center: Vec3,
    size: Vec3,
    color: string,
    extras?: Partial<ForkliftPart>,
  ) => parts.push({ id, center: world(center), size, yaw: f.yaw, color, ...extras })
  const yellow = '#e9aa31',
    steel = '#424b55',
    dark = '#252d36'
  part('body', { x: 0, y: 0.48, z: -1.05 }, { x: 1.04, y: 0.59, z: 1.72 }, yellow)
  part('counterweight', { x: 0, y: 0.66, z: -1.77 }, { x: 1.1, y: 0.65, z: 0.43 }, yellow)
  part('engine-cover', { x: 0, y: 0.88, z: -1.46 }, { x: 0.96, y: 0.19, z: 0.55 }, yellow)
  part('floor', { x: 0, y: 0.44, z: -0.55 }, { x: 0.9, y: 0.1, z: 0.72 }, dark)
  part('seat', { x: 0, y: 1.02, z: -1.13 }, { x: 0.48, y: 0.14, z: 0.44 }, dark)
  part('seat-back', { x: 0, y: 1.22, z: -1.32 }, { x: 0.48, y: 0.45, z: 0.12 }, dark)
  part('dashboard', { x: 0, y: 1.04, z: -0.45 }, { x: 0.7, y: 0.19, z: 0.25 }, dark)
  part('roof', { x: 0, y: 2.01, z: -0.85 }, { x: 1.12, y: 0.08, z: 1.6 }, steel)
  for (const x of [-0.49, 0.49]) {
    for (const z of [-1.52, -0.17])
      part(`pillar-${x}-${z}`, { x, y: 1.45, z }, { x: 0.065, y: 1.08, z: 0.065 }, steel)
    part(`mast-${x}`, { x: x * 0.83, y: 1.15, z: -0.055 }, { x: 0.12, y: 2.3, z: 0.16 }, steel)
  }
  part('mast-top', { x: 0, y: 2.25, z: -0.055 }, { x: 0.88, y: 0.1, z: 0.16 }, steel)
  part(
    'carriage',
    { x: 0, y: f.forkHeight + 0.17, z: -0.035 },
    { x: 0.96, y: 0.36, z: 0.06 },
    steel,
  )
  for (const x of [-0.26, 0.26]) {
    part(
      `fork-${x}`,
      { x, y: f.forkHeight - 0.0225, z: 0.575 },
      { x: 0.12, y: 0.045, z: 1.15 },
      '#596571',
    )
  }
  for (const x of [-0.46, 0.46]) {
    for (const z of [-1.62, -0.32]) {
      const radius = z === -0.32 ? 0.29 : 0.235
      part(
        `wheel-${x}-${z}`,
        { x, y: radius, z },
        { x: 0.2, y: radius * 2, z: radius * 2 },
        '#252c34',
        { shape: 'wheel', radius },
      )
    }
  }
  const boxesById = new Map(containerBoxes.map((box) => [box.id, box]))
  const barcodes = config.barcodes.map((barcode) =>
    buildBarcodeGeometry(barcode, boxesById.get(barcode.containerId)!),
  )
  return {
    containers: containerBoxes,
    forkliftParts: parts,
    obstacles: [
      ...containerBoxes.map((box) => ({ ...box, id: `container:${box.id}` })),
      ...parts.map((part) => ({ ...part, id: `forklift:${part.id}` })),
      ...(config.scanners?.flatMap((scanner) => scannerObstacles(scanner, config)) ?? []),
      ...config.stands.flatMap((stand) => [
        {
          id: `stand:${stand.id}`,
          center: { ...stand.position, y: stand.position.y + stand.height / 2 },
          size: { x: 0.045, y: stand.height, z: 0.045 },
          yaw: stand.yaw,
        },
        {
          id: `stand-base:${stand.id}`,
          center: { ...stand.position, y: stand.position.y + 0.025 },
          size: { x: 0.31, y: 0.05, z: 0.31 },
          yaw: stand.yaw,
        },
      ]),
    ] as BoxObstacle[],
    barcodes,
  }
}

function buildBarcodeGeometry(barcode: Barcode, box: ContainerGeometry): BarcodeGeometry {
  const { x: w, y: h, z: d } = box.size
  const sides: Record<
    BarcodeSide,
    { origin: Vec3; u: Vec3; v: Vec3; n: Vec3; width: number; height: number }
  > = {
    front: {
      origin: { x: 0, y: 0, z: d / 2 + 0.003 },
      u: { x: 1, y: 0, z: 0 },
      v: { x: 0, y: 1, z: 0 },
      n: { x: 0, y: 0, z: 1 },
      width: w,
      height: h,
    },
    back: {
      origin: { x: 0, y: 0, z: -d / 2 - 0.003 },
      u: { x: -1, y: 0, z: 0 },
      v: { x: 0, y: 1, z: 0 },
      n: { x: 0, y: 0, z: -1 },
      width: w,
      height: h,
    },
    left: {
      origin: { x: -w / 2 - 0.003, y: 0, z: 0 },
      u: { x: 0, y: 0, z: 1 },
      v: { x: 0, y: 1, z: 0 },
      n: { x: -1, y: 0, z: 0 },
      width: d,
      height: h,
    },
    right: {
      origin: { x: w / 2 + 0.003, y: 0, z: 0 },
      u: { x: 0, y: 0, z: -1 },
      v: { x: 0, y: 1, z: 0 },
      n: { x: 1, y: 0, z: 0 },
      width: d,
      height: h,
    },
    top: {
      origin: { x: 0, y: h / 2 + 0.003, z: 0 },
      u: { x: 1, y: 0, z: 0 },
      v: { x: 0, y: 0, z: -1 },
      n: { x: 0, y: 1, z: 0 },
      width: w,
      height: d,
    },
  }
  const side = sides[barcode.side]
  const rotation = radians(barcode.rotation)
  const u = add(scale(side.u, Math.cos(rotation)), scale(side.v, Math.sin(rotation)))
  const v = add(scale(side.u, -Math.sin(rotation)), scale(side.v, Math.cos(rotation)))
  const localCenter = add(side.origin, add(scale(side.u, barcode.u), scale(side.v, barcode.v)))
  const center = add(box.center, rotateY(localCenter, box.yaw))
  const worldU = rotateY(u, box.yaw),
    worldV = rotateY(v, box.yaw)
  const corner = (x: number, y: number) =>
    add(
      center,
      add(scale(worldU, (x * barcode.width) / 2), scale(worldV, (y * barcode.height) / 2)),
    )
  const extentU =
    (Math.abs(Math.cos(rotation)) * barcode.width) / 2 +
    (Math.abs(Math.sin(rotation)) * barcode.height) / 2
  const extentV =
    (Math.abs(Math.sin(rotation)) * barcode.width) / 2 +
    (Math.abs(Math.cos(rotation)) * barcode.height) / 2
  return {
    id: barcode.id,
    containerId: barcode.containerId,
    center,
    normal: rotateY(side.n, box.yaw),
    corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
    width: barcode.width,
    height: barcode.height,
    moduleWidth: barcode.moduleWidth,
    inverted: barcode.inverted,
    symbology: barcode.symbology,
    marking: getMarking(barcode),
    enabled: barcode.enabled,
    side: barcode.side,
    surfaceFits:
      Math.abs(barcode.u) + extentU + barcode.margin <= side.width / 2 + 1e-9 &&
      Math.abs(barcode.v) + extentV + barcode.margin <= side.height / 2 + 1e-9,
  }
}

/** Memoize geometry for immutable scene inputs. Each selector owns its own cache. */
export function createGeometrySelector() {
  let previous: GeometryConfig | undefined
  let geometry: SceneGeometry
  return (config: GeometryConfig) => {
    const poseKeys = [
      'id',
      'yaw',
      'pitch',
      'roll',
      'bracketYaw',
      'bracketPitch',
      'bracketOffset',
      'opticalOffset',
      'bodyWidth',
      'bodyHeight',
      'bodyDepth',
      'lensOffsetX',
      'lensOffsetY',
      'lensOffsetZ',
      'position',
      'mountId',
      'mountOffset',
    ] as const
    const scannersChanged =
      previous?.scanners !== config.scanners &&
      (previous?.scanners?.length !== config.scanners?.length ||
        config.scanners?.some((scanner, i) =>
          poseKeys.some((key) => scanner[key] !== previous?.scanners?.[i]?.[key]),
        ))
    if (
      !previous ||
      previous.forklift !== config.forklift ||
      previous.containers !== config.containers ||
      previous.stands !== config.stands ||
      scannersChanged
    ) {
      geometry = buildSceneGeometry(config)
    } else if (previous.barcodes !== config.barcodes) {
      const boxes = new Map(geometry.containers.map((box) => [box.id, box]))
      const oldLabels = new Map(
        previous.barcodes.map((barcode, index) => [
          barcode.id,
          { barcode, geometry: geometry.barcodes[index]! },
        ]),
      )
      geometry = {
        ...geometry,
        barcodes: config.barcodes.map((barcode) => {
          const old = oldLabels.get(barcode.id)
          return old?.barcode === barcode
            ? old.geometry
            : buildBarcodeGeometry(barcode, boxes.get(barcode.containerId)!)
        }),
      }
    }
    previous = {
      forklift: config.forklift,
      containers: config.containers,
      barcodes: config.barcodes,
      stands: config.stands,
      scanners: config.scanners,
    }
    return geometry
  }
}
