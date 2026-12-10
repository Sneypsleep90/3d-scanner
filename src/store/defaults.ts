import type {
  Barcode,
  LayoutOptions,
  SceneConfig,
  Scanner,
  Stand,
  Symbology,
  Vec3,
} from '../types/config'
import { opticalFov } from '../engine/calibration'
import { add, rotateY, sub, scale, scannerBasis } from '../engine/math'
import { barcodeTemplateSchema, configSchema, scannerSchema } from '../types/config'
export { opticalFov } from '../engine/calibration'

export const SCANNER_COLORS = ['#3675ee', '#9564d9', '#1aa58b', '#d78433', '#d56189', '#498dae']
export const PROFILES = [
  {
    id: 'area-2mp',
    name: 'Area 2 MP',
    resolutionWidth: 1920,
    resolutionHeight: 1200,
    sensorWidth: 7.2,
    sensorHeight: 4.5,
    focalLength: 12,
    minDistance: 0.3,
    maxDistance: 3,
    maxCodes: 4,
    supportsInverse: false,
  },
  {
    id: 'area-5mp',
    name: 'Area 5 MP',
    resolutionWidth: 2448,
    resolutionHeight: 2048,
    sensorWidth: 8.8,
    sensorHeight: 7.36,
    focalLength: 19,
    minDistance: 0.4,
    maxDistance: 4,
    maxCodes: 8,
    supportsInverse: true,
  },
  {
    id: 'area-12mp',
    name: 'Area 12 MP',
    resolutionWidth: 4096,
    resolutionHeight: 3000,
    sensorWidth: 14.13,
    sensorHeight: 10.35,
    focalLength: 25,
    minDistance: 0.5,
    maxDistance: 5,
    maxCodes: 16,
    supportsInverse: true,
  },
  {
    id: 'demo-square-5120',
    name: 'Учебный 5120 × 5120',
    resolutionWidth: 5120,
    resolutionHeight: 5120,
    sensorWidth: 14.13,
    sensorHeight: 14.13,
    focalLength: 14.5,
    minDistance: 0.4,
    maxDistance: 4,
    maxCodes: 8,
    supportsInverse: true,
  },
] as const
export const LAYOUT_NAMES = { left: 'Слева', right: 'Справа', opposite: 'Слева и справа' } as const
export function aimAngles(position: Vec3, target: Vec3) {
  const d = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z }
  return {
    yaw: (Math.atan2(-d.x, -d.z) * 180) / Math.PI || 0,
    pitch: (Math.atan2(d.y, Math.hypot(d.x, d.z)) * 180) / Math.PI,
    roll: 0,
  }
}
export function createScanner(index: number): Scanner {
  const p = PROFILES[1]!
  return scannerSchema.parse({
    id: `S${String(index + 1).padStart(2, '0')}`,
    name: `Сканер ${String(index + 1).padStart(2, '0')}`,
    profileId: p.id,
    model: p.name,
    color: SCANNER_COLORS[index % SCANNER_COLORS.length] ?? '#3675ee',
    position: { x: 0, y: 1.2, z: 2.15 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    mountId: null,
    mountOffset: { x: 0, y: 0, z: 0 },
    resolutionWidth: p.resolutionWidth,
    resolutionHeight: p.resolutionHeight,
    sensorWidth: p.sensorWidth,
    sensorHeight: p.sensorHeight,
    focalLength: p.focalLength,
    horizontalFov: opticalFov(p.sensorWidth, p.focalLength),
    verticalFov: opticalFov(p.sensorHeight, p.focalLength),
    minDistance: p.minDistance,
    maxDistance: p.maxDistance,
    maxCodes: p.maxCodes,
    supportedCodes: { ean13: true, code128: true, qr: true, datamatrix: true },
    supportsMulticode: true,
    supportsInverse: p.supportsInverse,
    enabled: true,
    dataSource: 'demo',
    datasheetReference: '',
    price: null,
    fovSource: 'angles',
    minPixelsPerModule: 2,
    minModuleWidth: 0.0001,
    maxReadAngle: 55,
    depthOfFieldNear: p.minDistance,
    depthOfFieldFar: p.maxDistance,
  })
}
export function createBarcode(
  containerId: string,
  index: number,
  symbology: Symbology = 'code128',
): Barcode {
  const quiet = symbology === 'qr' ? 4 : symbology === 'datamatrix' ? 1 : 0
  return {
    id: `BC-${index + 1}`,
    containerId,
    value: symbology === 'ean13' ? '4006381333931' : containerId,
    symbology,
    side: 'left',
    u: 0,
    v: 0,
    width: 0.16,
    height: 0.09,
    rotation: 0,
    margin: 0.01,
    moduleWidth: 0.0008,
    quietZone: {
      left: symbology === 'ean13' ? 11 : symbology === 'code128' ? 10 : quiet,
      right: symbology === 'ean13' ? 7 : symbology === 'code128' ? 10 : quiet,
      top: quiet,
      bottom: quiet,
    },
    inverted: false,
    enabled: true,
    templateLinked: false,
  }
}
export function createLayout(config: SceneConfig, options: LayoutOptions, template?: Scanner) {
  if (
    !Number.isSafeInteger(options.count) ||
    options.count < 0 ||
    !Number.isFinite(options.distance) ||
    options.distance <= 0
  )
    throw new RangeError(
      'Количество должно быть неотрицательным целым, отступ — положительным конечным числом',
    )
  const count = options.count
  const items = config.containers.items
  const halfWidth = (item: SceneConfig['containers']['items'][number]) => {
    const a = (item.yaw * Math.PI) / 180
    return (Math.abs(Math.cos(a)) * item.width + Math.abs(Math.sin(a)) * item.depth) / 2
  }
  const halfDepth = (item: SceneConfig['containers']['items'][number]) => {
    const a = (item.yaw * Math.PI) / 180
    return (Math.abs(Math.sin(a)) * item.width + Math.abs(Math.cos(a)) * item.depth) / 2
  }
  const minX = items.length
    ? Math.min(...items.map((item) => item.position.x - halfWidth(item)))
    : -0.6
  const maxX = items.length
    ? Math.max(...items.map((item) => item.position.x + halfWidth(item)))
    : 0.6
  const minZ = items.length
    ? Math.min(...items.map((item) => item.position.z - halfDepth(item)))
    : 0.175
  const maxZ = items.length
    ? Math.max(...items.map((item) => item.position.z + halfDepth(item)))
    : 0.975
  const centerZ = (minZ + maxZ) / 2
  const sides: ('left' | 'right')[] =
    options.layout === 'left' || options.layout === 'front'
      ? ['left']
      : options.layout === 'right' || options.layout === 'side'
        ? ['right']
        : ['left', 'right']
  const heights = items
    .map((item) => item.position.y + config.forklift.forkHeight)
    .sort((a, b) => a - b)
  const world = (p: Vec3) =>
    add(rotateY(p, config.forklift.yaw), { x: config.forklift.x, y: 0, z: config.forklift.z })
  const scanners: Scanner[] = [],
    stands: Stand[] = []
  for (let i = 0; i < count; i++) {
    const sideIndex = i % sides.length,
      side = sides[sideIndex]!
    const level = Math.floor(i / sides.length),
      levels = Math.ceil((count - sideIndex) / sides.length)
    const group = heights.slice(
      Math.ceil((level * heights.length) / levels),
      Math.ceil(((level + 1) * heights.length) / levels),
    )
    const y = group.length
      ? group.reduce((a, b) => a + b, 0) / group.length
      : (heights[Math.min(level, heights.length - 1)] ?? 1)
    const target = {
      x: side === 'right' ? maxX : minX,
      y,
      z: centerZ,
    }
    const tangent = (level - (levels - 1) / 2) * 0.3
    const position = world({
      x: target.x + (side === 'right' ? options.distance : -options.distance),
      y: Math.max(0.1, y + 0.04),
      z: target.z + tangent,
    })
    const worldAngles = aimAngles(position, world(target))
    const bracketOffset = { x: 0, y: 0, z: -0.18 }
    const opticalOffset = { x: -0.012, y: 0, z: -0.092 }
    const optical = {
      x: template?.lensOffsetX ?? opticalOffset.x,
      y: template?.lensOffsetY ?? opticalOffset.y,
      z: template?.lensOffsetZ ?? opticalOffset.z,
    }
    const basis = scannerBasis(worldAngles)
    const lensOffset = add(
      add(scale(basis.right, optical.x), scale(basis.up, optical.y)),
      scale(basis.forward, -optical.z),
    )
    const mountPosition = sub(
      sub(position, lensOffset),
      rotateY(bracketOffset, config.forklift.yaw),
    )
    const base = createScanner(i)
    const height = Math.max(0.01, mountPosition.y - 0.12)
    const stand: Stand = {
      id: `ST-${i + 1}`,
      name: `Стойка ${i + 1}`,
      position: { x: mountPosition.x, y: 0, z: mountPosition.z },
      height,
      yaw: config.forklift.yaw,
      price: null,
    }
    stands.push(stand)
    scanners.push({
      ...(template ?? base),
      id: base.id,
      name: base.name,
      color: base.color,
      position: mountPosition,
      ...worldAngles,
      yaw: worldAngles.yaw - config.forklift.yaw,
      bracketOffset,
      opticalOffset,
      bracketYaw: 0,
      bracketPitch: 0,
      mountId: stand.id,
      mountOffset: { x: 0, y: mountPosition.y - height, z: 0 },
      enabled: true,
    })
  }
  return { scanners, stands }
}
/** Compatibility entry point; count is unrestricted and placement is explicitly selected. */
export function createPreset(config: SceneConfig, count: number, template?: Scanner) {
  return createLayout(config, { count, layout: 'left', distance: 1.75 }, template).scanners.map(
    (scanner) => ({ ...scanner, mountId: null }),
  )
}
export function demoContainerValue(index: number) {
  const digits = String(200512712197 + index)
  const sum = [...digits].reduce((total, digit, n) => total + Number(digit) * (n % 2 ? 3 : 1), 0)
  return digits + ((10 - (sum % 10)) % 10)
}
export function createDefaultConfig(): SceneConfig {
  const barcodes = Array.from({ length: 3 }, (_, i) => {
    const value = demoContainerValue(i)
    return (['left', 'right'] as const).map((side, j) => ({
      ...createBarcode(`C${i + 1}`, i * 2 + j, 'ean13'),
      value,
      side,
      moduleWidth: 0.08 / 95,
      width: (0.08 / 95) * 113,
      height: 0.035,
      inverted: true,
      templateLinked: true,
    }))
  }).flat()
  const config = configSchema.parse({
    version: 2,
    modelRevision: 3,
    name: 'Зона контроля',
    currency: 'RUB',
    forklift: { x: 0, z: -0.575, yaw: 0, forkHeight: 0.24 },
    containers: {
      width: 1.2,
      depth: 0.8,
      height: 0.72,
      gap: 0,
      markingTemplates: {
        left: barcodeTemplateSchema.parse(barcodes[0]),
        right: barcodeTemplateSchema.parse(barcodes[1]),
      },
      items: Array.from({ length: 3 }, (_, i) => ({
        id: `C${i + 1}`,
        name: `Контейнер ${i + 1}`,
        width: 1.2,
        depth: 0.8,
        height: 0.72,
        position: { x: 0, y: 0.72 * (i + 0.5), z: 0.575 },
        yaw: 0,
      })),
    },
    barcodes,
    scanners: [],
    stands: [],
    criteria: { maxAngle: 55, minPixelsPerModule: 2, minPixelHeight: 12, redundancyTarget: 2 },
    scene: { floorSize: 12, stopWidth: 2.6, stopDepth: 4.4 },
  })
  const profile = PROFILES[3]!
  const template = scannerSchema.parse({
    ...createScanner(0),
    ...profile,
    profileId: profile.id,
    model: profile.name,
    horizontalFov: opticalFov(profile.sensorWidth, profile.focalLength),
    verticalFov: opticalFov(profile.sensorHeight, profile.focalLength),
  })
  Object.assign(
    config,
    createLayout(config, { count: 2, layout: 'opposite', distance: 1.75 }, template),
  )
  return config
}
