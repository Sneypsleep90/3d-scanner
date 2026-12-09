import { z } from 'zod'

const coordinate = z.number().finite().min(-20).max(20)
const degree = z.number().finite().min(-180).max(180)
export const vec3Schema = z.object({ x: coordinate, y: coordinate, z: coordinate })
export const scannerSchema = z
  .object({
    id: z.string().min(1).max(80),
    name: z.string().min(1).max(80),
    profileId: z.string().max(80),
    model: z.string().min(1).max(120),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    position: vec3Schema.extend({ y: z.number().finite().min(0.05).max(10) }),
    yaw: degree,
    pitch: degree,
    roll: degree,
    resolutionWidth: z.number().int().min(16).max(16384),
    resolutionHeight: z.number().int().min(16).max(16384),
    sensorWidth: z.number().finite().min(0.1).max(100),
    sensorHeight: z.number().finite().min(0.1).max(100),
    focalLength: z.number().finite().min(0.5).max(200),
    horizontalFov: z.number().finite().min(1).max(170),
    verticalFov: z.number().finite().min(1).max(170),
    minDistance: z.number().finite().min(0.01).max(20),
    maxDistance: z.number().finite().min(0.02).max(25),
    maxCodes: z.number().int().min(1).max(100),
    supports1D: z.boolean(),
    supportsMulticode: z.boolean(),
    supportsInverse: z.boolean(),
    enabled: z.boolean(),
  })
  .refine((value) => value.maxDistance > value.minDistance, {
    message: 'Максимальная дистанция должна быть больше минимальной',
    path: ['maxDistance'],
  })
export const barcodeSchema = z.object({
  id: z.string().min(1).max(80),
  containerId: z.enum(['C1', 'C2', 'C3']),
  side: z.enum(['front', 'back', 'left', 'right', 'top']),
  u: coordinate,
  v: coordinate,
  width: z.number().finite().min(0.01).max(2),
  height: z.number().finite().min(0.005).max(2),
  rotation: degree,
  margin: z.number().finite().min(0).max(0.5),
  moduleWidth: z.number().finite().min(0.00005).max(0.01),
  inverted: z.boolean(),
})
export const legacyConfigSchema = z
  .object({
    version: z.literal(1),
    name: z.string().min(1).max(120),
    forklift: z.object({
      x: coordinate,
      z: coordinate,
      yaw: degree,
      forkHeight: z.number().finite().min(0.08).max(3),
    }),
    containers: z.object({
      width: z.number().finite().min(0.2).max(3),
      depth: z.number().finite().min(0.2).max(3),
      height: z.number().finite().min(0.1).max(2),
      gap: z.number().finite().min(0).max(0.5),
      items: z
        .array(z.object({ id: z.enum(['C1', 'C2', 'C3']), offset: vec3Schema, yaw: degree }))
        .length(3),
    }),
    barcodes: z.array(barcodeSchema).length(3),
    scanners: z.array(scannerSchema).max(24),
    criteria: z.object({
      maxAngle: z.number().finite().min(1).max(85),
      minPixelsPerModule: z.number().finite().min(0.5).max(10),
      minPixelHeight: z.number().finite().min(1).max(100),
    }),
    scene: z.object({
      floorSize: z.number().finite().min(6).max(30),
      stopWidth: z.number().finite().min(1).max(10),
      stopDepth: z.number().finite().min(1).max(10),
    }),
  })
  .superRefine((config, ctx) => {
    const unique = (ids: string[], path: string) => {
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({
          code: 'custom',
          message: 'Идентификаторы должны быть уникальны',
          path: [path],
        })
    }
    unique(
      config.scanners.map((item) => item.id),
      'scanners',
    )
    unique(
      config.barcodes.map((item) => item.id),
      'barcodes',
    )
    unique(
      config.barcodes.map((item) => item.containerId),
      'barcodes',
    )
    unique(
      config.containers.items.map((item) => item.id),
      'containers',
    )
  })

export type Vec3 = z.infer<typeof vec3Schema>
export type Scanner = z.infer<typeof scannerSchema>
export type Barcode = z.infer<typeof barcodeSchema>
export type SceneConfig = z.infer<typeof legacyConfigSchema>
export type BarcodeSide = Barcode['side']
export type Criteria = SceneConfig['criteria']
export type VisibilityStatus =
  | 'visible'
  | 'partially_visible'
  | 'occluded'
  | 'out_of_fov'
  | 'too_small'
  | 'invalid_angle'
  | 'out_of_distance'
export type Selection =
  | { kind: 'scanner'; id: string }
  | { kind: 'barcode'; id: string }
  | { kind: 'forklift' }
  | { kind: 'containers' }
  | { kind: 'scene' }
export type CameraView = 'perspective' | 'top' | 'side' | 'front'

export function parseLegacyConfig(value: unknown): SceneConfig {
  return legacyConfigSchema.parse(value)
}
