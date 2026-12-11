import { z } from 'zod'
import { legacyConfigSchema } from './legacy'
import { migrateWorkingScene } from './workingScene'

const coordinate = z.number().finite()
const degree = z.number().finite()
const id = z.string().trim().min(1).max(120)
const size = z.number().finite().positive()
const opticalNumber = size.nullable().default(null)
const capability = z.boolean().nullable().default(null)
const price = z.number().finite().nonnegative().nullable().default(null)
export const vec3Schema = z.object({ x: coordinate, y: coordinate, z: coordinate })
export const symbologySchema = z.enum(['ean13', 'code128', 'qr', 'datamatrix'])
export const CODE_NAMES = {
  ean13: 'EAN-13',
  code128: 'Code 128',
  qr: 'QR',
  datamatrix: 'Data Matrix',
} as const
export const specificationSourceSchema = z.object({
  kind: z.enum(['datasheet', 'measured', 'assumption', 'unknown']),
  reference: z.string().max(1000).default(''),
})
export type SpecificationSource = z.infer<typeof specificationSourceSchema>
const specificationShape = {
  revision: z.number().int().positive().default(1),
  comment: z.string().max(4000).default(''),
  bodyWidth: opticalNumber,
  bodyHeight: opticalNumber,
  bodyDepth: opticalNumber,
  lensOffsetX: coordinate.nullable().default(null),
  lensOffsetY: coordinate.nullable().default(null),
  lensOffsetZ: coordinate.nullable().default(null),
  manufacturer: z.string().max(160).default(''),
  model: z.string().min(1).max(160),
  lensModel: z.string().max(160).default(''),
  resolutionWidth: z.number().int().positive().nullable().default(null),
  resolutionHeight: z.number().int().positive().nullable().default(null),
  sensorWidth: opticalNumber,
  sensorHeight: opticalNumber,
  pixelSize: opticalNumber,
  focalLength: opticalNumber,
  horizontalFov: z.number().finite().gt(0).lt(180).nullable().default(null),
  verticalFov: z.number().finite().gt(0).lt(180).nullable().default(null),
  fovSource: z.enum(['legacy', 'angles', 'sensor', 'table']).default('legacy'),
  fovReferenceDistance: opticalNumber,
  fovTable: z
    .array(
      z.object({
        distance: size,
        width: size,
        height: size,
        minModule: opticalNumber,
      }),
    )
    .default([]),
  minDistance: opticalNumber,
  maxDistance: opticalNumber,
  focusDistance: opticalNumber,
  depthOfFieldNear: opticalNumber,
  depthOfFieldFar: opticalNumber,
  minModuleWidth: opticalNumber,
  minPixelsPerModule: opticalNumber,
  maxReadAngle: z.number().finite().gt(0).lt(90).nullable().default(null),
  maxCodes: z.number().int().positive().nullable().default(null),
  supportedCodes: z
    .object({ ean13: capability, code128: capability, qr: capability, datamatrix: capability })
    .default({ ean13: null, code128: null, qr: null, datamatrix: null }),
  supportsMulticode: capability,
  supportsInverse: capability,
  dataSource: z.enum(['demo', 'missing', 'datasheet']).default('missing'),
  datasheetReference: z.string().max(1000).default(''),
  specificationSources: z.record(z.string().max(80), specificationSourceSchema).default({}),
  // An optical reading map may replace PPM only for explicitly declared formats.
  readingMapSymbologies: z.array(symbologySchema).default([]),
  price,
  priceCurrency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .default(null),
}
export const scannerSpecificationSchema = z.object(specificationShape)
const validateSpecification = (
  value: z.infer<typeof scannerSpecificationSchema>,
  ctx: z.RefinementCtx,
) => {
  for (const [near, far, path, message] of [
    [
      value.minDistance,
      value.maxDistance,
      'maxDistance',
      'Максимальная дистанция должна быть больше минимальной',
    ],
    [
      value.depthOfFieldNear,
      value.depthOfFieldFar,
      'depthOfFieldFar',
      'Дальняя граница ГРИП должна быть больше ближней',
    ],
  ] as const) {
    if (near !== null && far !== null && far <= near)
      ctx.addIssue({ code: 'custom', message, path: [path] })
  }
  value.fovTable.forEach((point, index) => {
    if (index && point.distance <= value.fovTable[index - 1]!.distance)
      ctx.addIssue({
        code: 'custom',
        message: 'Дистанции таблицы должны строго возрастать без повторений',
        path: ['fovTable', index, 'distance'],
      })
  })
}
export const scannerProfileSchema = z
  .object({
    ...specificationShape,
    id,
    name: z.string().trim().min(1).max(120),
  })
  .superRefine(validateSpecification)
export const scannerCatalogSchema = z
  .array(scannerProfileSchema)
  .refine(
    (profiles) => new Set(profiles.map((profile) => profile.id)).size === profiles.length,
    'ID профилей каталога должны быть уникальны',
  )
export const scannerInstanceSchema = z.object({
  id,
  name: z.string().min(1).max(120),
  profileId: id,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  position: vec3Schema,
  yaw: degree,
  pitch: degree,
  roll: degree,
  bracketYaw: degree.default(0),
  bracketPitch: degree.default(0),
  bracketOffset: vec3Schema.default({ x: 0, y: 0, z: 0 }),
  opticalOffset: vec3Schema.default({ x: 0, y: 0, z: 0 }),
  mountId: id.nullable().default(null),
  mountOffset: vec3Schema.default({ x: 0, y: 0, z: 0 }),
  enabled: z.boolean(),
  showFrustum: z.boolean().default(true),
})
/** Resolved runtime view. JSON stores profiles and physical instances separately. */
export const scannerSchema = scannerInstanceSchema
  .extend(specificationShape)
  .superRefine(validateSpecification)
export const quietZoneSchema = z.object({
  left: z.number().finite().nonnegative(),
  right: z.number().finite().nonnegative(),
  top: z.number().finite().nonnegative(),
  bottom: z.number().finite().nonnegative(),
})
export const barcodeSchema = z.object({
  id,
  containerId: id,
  value: z.string().max(4096),
  symbology: symbologySchema,
  side: z.enum(['front', 'back', 'left', 'right', 'top']),
  u: coordinate,
  v: coordinate,
  width: size,
  height: size,
  rotation: degree,
  margin: z.number().finite().nonnegative(),
  moduleWidth: size,
  quietZone: quietZoneSchema,
  inverted: z.boolean(),
  enabled: z.boolean(),
  templateLinked: z.boolean().default(false),
})
export const barcodeTemplateSchema = barcodeSchema.omit({
  id: true,
  containerId: true,
  value: true,
  side: true,
  templateLinked: true,
})
export const containerSchema = z.object({
  id,
  name: z.string().min(1).max(120),
  position: vec3Schema,
  width: size,
  depth: size,
  height: size,
  yaw: degree,
})
export const standSchema = z.object({
  id,
  name: z.string().min(1).max(120),
  position: vec3Schema,
  height: size,
  yaw: degree,
  price,
})
export const configSchema = z
  .object({
    version: z.literal(2),
    modelRevision: z.literal(3).optional(),
    name: z.string().min(1).max(160),
    currency: z.string().regex(/^[A-Z]{3}$/),
    forklift: z.object({
      x: coordinate,
      z: coordinate,
      yaw: degree,
      forkHeight: z.number().finite().nonnegative(),
    }),
    containers: z.object({
      width: size,
      depth: size,
      height: size,
      gap: z.number().finite().nonnegative(),
      stackOffset: vec3Schema.default({ x: 0, y: 0, z: 0.575 }),
      markingTemplates: z.preprocess(
        (value) => {
          if (typeof value === 'object' && value !== null && 'front' in value && !('left' in value))
            return { ...value, left: value.front }
          return value
        },
        z
          .object({ left: barcodeTemplateSchema, right: barcodeTemplateSchema })
          .nullable()
          .default(null),
      ),
      items: z.array(containerSchema),
    }),
    barcodes: z.array(barcodeSchema),
    scanners: z.array(scannerSchema),
    scannerProfiles: z.array(scannerProfileSchema).default([]),
    stands: z.array(standSchema),
    criteria: z.object({
      maxAngle: z.number().finite().gt(0).lt(90),
      minPixelsPerModule: size,
      minPixelHeight: size,
      redundancyTarget: z.number().int().min(2),
      coverageMode: z.enum(['sufficient', 'two_sides']).default('sufficient'),
    }),
    scene: z.object({ floorSize: size, stopWidth: size, stopDepth: size }),
  })
  .superRefine((config, ctx) => {
    const unique = (ids: string[], path: string[]) => {
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({
          code: 'custom',
          message: 'Внутренние ID экземпляров должны быть уникальны',
          path,
        })
    }
    unique(
      config.scanners.map((item) => item.id),
      ['scanners'],
    )
    unique(
      config.barcodes.map((item) => item.id),
      ['barcodes'],
    )
    unique(
      config.containers.items.map((item) => item.id),
      ['containers', 'items'],
    )
    unique(
      config.stands.map((item) => item.id),
      ['stands'],
    )
    unique(
      config.scannerProfiles.map((item) => item.id),
      ['scannerProfiles'],
    )
    if (config.modelRevision === 3) {
      if (config.containers.items.length !== 3)
        ctx.addIssue({
          code: 'custom',
          message: 'Рабочая сцена содержит ровно три контейнера',
          path: ['containers', 'items'],
        })
      const first = config.containers.items[0]
      if (
        first &&
        config.containers.items.some(
          (item) =>
            item.width !== first.width ||
            item.height !== first.height ||
            item.depth !== first.depth,
        )
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Размеры трёх контейнеров должны совпадать',
          path: ['containers', 'items'],
        })
      const values = new Set<string>()
      for (const container of config.containers.items) {
        const labels = config.barcodes.filter((label) => label.containerId === container.id)
        if (
          labels.length !== 2 ||
          labels.filter((label) => label.side === 'left').length !== 1 ||
          labels.filter((label) => label.side === 'right').length !== 1
        )
          ctx.addIssue({
            code: 'custom',
            message: 'Каждому контейнеру нужны ровно две этикетки: LEFT и RIGHT',
            path: ['barcodes'],
          })
        if (labels[0] && labels.some((label) => label.value !== labels[0]!.value))
          ctx.addIssue({
            code: 'custom',
            message: 'Обе этикетки контейнера должны содержать одинаковый идентификатор',
            path: ['barcodes'],
          })
        if (labels[0]) {
          if (values.has(labels[0].value))
            ctx.addIssue({
              code: 'custom',
              message: 'Идентификаторы трёх контейнеров должны различаться',
              path: ['barcodes'],
            })
          values.add(labels[0].value)
        }
      }
    }
    const profiles = new Set(config.scannerProfiles.map((item) => item.id))
    const containers = new Set(config.containers.items.map((item) => item.id))
    const stands = new Set(config.stands.map((item) => item.id))
    config.barcodes.forEach((barcode, index) => {
      if (!containers.has(barcode.containerId))
        ctx.addIssue({
          code: 'custom',
          message: 'Контейнер этикетки не найден',
          path: ['barcodes', index, 'containerId'],
        })
    })
    config.scanners.forEach((scanner, index) => {
      if (profiles.size && !profiles.has(scanner.profileId))
        ctx.addIssue({
          code: 'custom',
          message: 'Профиль сканера не найден',
          path: ['scanners', index, 'profileId'],
        })
      if (scanner.mountId && !stands.has(scanner.mountId))
        ctx.addIssue({
          code: 'custom',
          message: 'Монтажная стойка не найдена',
          path: ['scanners', index, 'mountId'],
        })
    })
  })
export type Vec3 = z.infer<typeof vec3Schema>
export type ScannerProfile = z.infer<typeof scannerProfileSchema>
export type ScannerInstance = z.infer<typeof scannerInstanceSchema>
export type BarcodeTemplate = z.infer<typeof barcodeTemplateSchema>
export type ContainerProfile = Omit<z.infer<typeof configSchema>['containers'], 'items'>
export type ContainerInstance = z.infer<typeof containerSchema>
export type Scanner = z.infer<typeof scannerSchema>
export type Barcode = z.infer<typeof barcodeSchema>
export type ContainerItem = z.infer<typeof containerSchema>
export type Stand = z.infer<typeof standSchema>
export type SceneConfig = z.infer<typeof configSchema>
export type Symbology = z.infer<typeof symbologySchema>
export type BarcodeSide = Barcode['side']
export const BARCODE_SIDE_NAMES: Record<BarcodeSide, string> = {
  front: 'Передняя (старый файл)',
  right: 'Справа',
  back: 'Сзади',
  left: 'Слева',
  top: 'Сверху',
}
export type Criteria = SceneConfig['criteria']
export type CameraIntrinsics = {
  horizontalFov: number
  verticalFov: number
  resolutionWidth: number
  resolutionHeight: number
}
export type CalibratedScanner = Scanner &
  CameraIntrinsics & { minDistance: number; maxDistance: number }
export type VisibilityStatus =
  | 'visible'
  | 'partially_visible'
  | 'occluded'
  | 'out_of_fov'
  | 'too_small'
  | 'invalid_angle'
  | 'out_of_distance'
  | 'unknown_optics'
  | 'invalid_marking'
  | 'disabled'
  | 'out_of_focus'
  | 'module_too_small'
export type Selection =
  | { kind: 'none' }
  | { kind: 'scanner'; id: string }
  | { kind: 'barcode'; id: string }
  | { kind: 'stand'; id: string }
  | { kind: 'container'; id: string }
  | { kind: 'forklift' }
  | { kind: 'containers' }
  | { kind: 'scene' }
export type CameraView = 'perspective' | 'top' | 'side' | 'front'
export type LayoutKind = 'left' | 'right' | 'front' | 'side' | 'adjacent' | 'opposite' | 'surround'
export type LayoutOptions = { count: number; layout: LayoutKind; distance: number }
export type LookAtTarget = { kind: 'container' | 'barcode'; id: string }
export type SavedConfiguration = { id: string; name: string; config: SceneConfig }
export type SavedModel = { id: string; name: string; scanner: Scanner }

function parseUnmigratedConfig(value: unknown): SceneConfig {
  if (typeof value === 'object' && value !== null && 'version' in value && value.version === 1) {
    const old = legacyConfigSchema.parse(value)
    const stands = old.scanners.map((scanner) => ({
      id: `stand-${scanner.id}`,
      name: `Стойка ${scanner.id}`,
      position: { x: scanner.position.x, y: 0, z: scanner.position.z },
      height: Math.max(0.01, scanner.position.y - 0.1),
      yaw: 0,
      price: null,
    }))
    return configSchema.parse({
      ...old,
      version: 2,
      currency: 'RUB',
      stands,
      containers: {
        ...old.containers,
        items: old.containers.items.map((item, index) => ({
          id: item.id,
          name: item.id,
          width: old.containers.width,
          depth: old.containers.depth,
          height: old.containers.height,
          yaw: item.yaw,
          position: {
            x: item.offset.x,
            y: old.containers.height * (index + 0.5) + old.containers.gap * index + item.offset.y,
            z: 0.575 + item.offset.z,
          },
        })),
      },
      barcodes: old.barcodes.map((barcode) => ({
        ...barcode,
        value: barcode.containerId,
        symbology: 'code128',
        quietZone: { left: 10, right: 10, top: 0, bottom: 0 },
        enabled: true,
      })),
      scanners: old.scanners.map((scanner, index) => ({
        ...scanner,
        profileId: scanner.profileId.trim() || 'legacy-profile',
        mountId: stands[index]!.id,
        mountOffset: { x: 0, y: scanner.position.y - stands[index]!.height, z: 0 },
        supportedCodes: {
          ean13: scanner.supports1D,
          code128: scanner.supports1D,
          qr: null,
          datamatrix: null,
        },
        dataSource: 'demo',
        datasheetReference: '',
        price: null,
      })),
      criteria: { ...old.criteria, redundancyTarget: 2 },
    })
  }
  // New v2 documents contain only installation fields on each scanner.
  // Legacy inline v2 remains accepted; normalization is performed by the store/export boundary.
  const envelope = z
    .object({
      scanners: z.array(z.unknown()),
      scannerProfiles: z.array(scannerProfileSchema).default([]),
    })
    .passthrough()
    .parse(value)
  const profiles = new Map(envelope.scannerProfiles.map((profile) => [profile.id, profile]))
  const scanners = envelope.scanners.map((raw) => {
    if (typeof raw === 'object' && raw !== null && 'model' in raw) {
      const legacy = z
        .object({ profileId: z.string().max(120) })
        .passthrough()
        .parse(raw)
      return { ...legacy, profileId: legacy.profileId.trim() || 'legacy-profile' }
    }
    const instance = scannerInstanceSchema.parse(raw)
    const profile = profiles.get(instance.profileId)
    if (!profile) throw new Error(`Профиль ${instance.profileId} не найден`)
    return applyProfile(instance, profile)
  })
  return configSchema.parse({ ...envelope, scanners })
}

export function parseConfig(value: unknown): SceneConfig {
  const parsed = parseUnmigratedConfig(value)
  return parsed.modelRevision === 3 ? parsed : configSchema.parse(migrateWorkingScene(parsed))
}

export function cloneConfig(config: SceneConfig): SceneConfig {
  return structuredClone(config)
}
export function parseVariants(value: unknown): SavedConfiguration[] {
  return z
    .array(z.object({ id, name: z.string().min(1).max(160), config: z.unknown() }))
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      'ID вариантов должны быть уникальны',
    )
    .parse(value)
    .map((item) => ({ ...item, config: parseConfig(item.config) }))
}
export function parseWorkspace(value: unknown) {
  const workspace = z
    .object({
      kind: z.literal('scanlab-workspace'),
      version: z.literal(1),
      config: z.unknown(),
      variants: z.unknown(),
      catalog: scannerCatalogSchema.optional(),
      starterConfigurations: z.unknown().optional(),
      activeConfigurationId: id.nullable().optional(),
    })
    .parse(value)
  const variants = parseVariants(workspace.variants)
  const starterConfigurations =
    workspace.starterConfigurations === undefined
      ? undefined
      : parseVariants(workspace.starterConfigurations)
  const ids = [...(starterConfigurations ?? []), ...variants].map((item) => item.id)
  if (new Set(ids).size !== ids.length) throw new Error('ID конфигураций должны быть уникальны')
  if (workspace.activeConfigurationId && !ids.includes(workspace.activeConfigurationId))
    throw new Error('Активная конфигурация не найдена')
  return {
    config: parseConfig(workspace.config),
    variants,
    catalog: workspace.catalog,
    starterConfigurations,
    activeConfigurationId: workspace.activeConfigurationId,
  }
}

export function profileFromScanner(
  scanner: Scanner,
  profileId = scanner.profileId,
  name = scanner.model,
): ScannerProfile {
  return scannerProfileSchema.parse({
    ...scanner,
    id: profileId.trim() || 'legacy-profile',
    name: name.trim().slice(0, 120) || 'Профиль без названия',
  })
}
export function profileSettings(profile: ScannerProfile | Scanner) {
  return scannerSpecificationSchema.parse(profile)
}
export function applyProfile(instance: ScannerInstance, profile: ScannerProfile): Scanner {
  return scannerSchema.parse({
    ...scannerInstanceSchema.parse(instance),
    ...profileSettings(profile),
    profileId: profile.id,
  })
}
/** Register legacy inline specifications without merging differing optics under one ID. */
export function registerProfiles(config: SceneConfig): SceneConfig {
  const profiles = [...config.scannerProfiles]
  const scanners = config.scanners.map((scanner) => {
    const same = profiles.find((profile) => profile.id === scanner.profileId)
    const candidate = profileFromScanner(scanner, scanner.profileId, same?.name ?? scanner.model)
    if (
      same &&
      JSON.stringify(profileSettings(same)) === JSON.stringify(profileSettings(candidate))
    )
      return scanner
    let profileId = candidate.id
    let suffix = 1
    while (profiles.some((profile) => profile.id === profileId))
      profileId = `${scanner.profileId.slice(0, 105)}-${suffix++}`
    const profile = { ...candidate, id: profileId }
    profiles.push(profile)
    return { ...scanner, profileId }
  })
  return { ...config, scannerProfiles: profiles, scanners }
}
export function serializeConfig(config: SceneConfig) {
  const resolved = registerProfiles(config)
  return {
    ...resolved,
    scanners: resolved.scanners.map((scanner) => scannerInstanceSchema.parse(scanner)),
  }
}
export type SceneConfiguration = ReturnType<typeof serializeConfig>
export function parseProfile(value: unknown): ScannerProfile {
  if (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'scanlab-scanner-profile' &&
    'profile' in value
  )
    return z
      .object({
        kind: z.literal('scanlab-scanner-profile'),
        version: z.literal(1),
        profile: scannerProfileSchema,
      })
      .parse(value).profile
  return scannerProfileSchema.parse(value)
}
