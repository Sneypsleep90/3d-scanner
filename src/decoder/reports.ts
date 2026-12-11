import { z } from 'zod'
import { create } from 'zustand'
import type { SceneConfig, Scanner, ScannerProfile } from '../types/config'
import type { RasterDecode } from './VirtualBarcodeDecoder'

const identity = z.string().min(1).max(120)
export const DecoderDetectionSchema = z.object({
  value: z.string().max(4096),
  format: z.string().min(1).max(80),
  corners: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite() }))
    .refine(
      (corners) => corners.length === 0 || corners.length === 4,
      'Нужны четыре угла обнаруженного кода',
    ),
  inverted: z.boolean(),
})
export const DecoderReportSchema = z.object({
  version: z.literal(1),
  sourceKey: z.string().min(1),
  scannerId: identity,
  capturedAt: z.string().datetime(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationMs: z.number().finite().nonnegative(),
  inversionAttempted: z.boolean(),
  idealized: z.literal(true),
  engine: z.literal('ZXing-C++ / zxing-wasm 3.1.8'),
  detections: z.array(DecoderDetectionSchema),
  matchedContainerIds: z.array(identity),
  matchedBarcodeIds: z.array(identity),
})
export const DecoderReportsSchema = z.array(DecoderReportSchema).superRefine((reports, ctx) => {
  const keys = reports.map((report) => JSON.stringify([report.scannerId, report.sourceKey]))
  if (new Set(keys).size !== keys.length)
    ctx.addIssue({ code: 'custom', message: 'Повторяющийся отчёт декодирования' })
})
export type DecoderDetection = z.infer<typeof DecoderDetectionSchema>
export type DecoderReport = z.infer<typeof DecoderReportSchema>

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value === 'object' && value !== null)
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

function profileProvenance(profile: Scanner | ScannerProfile) {
  const { specificationSources, readingMapSymbologies, ...existing } = profile
  // Empty schema defaults do not change a historical image or invalidate its report.
  return {
    ...existing,
    ...(Object.keys(specificationSources ?? {}).length ? { specificationSources } : {}),
    ...(readingMapSymbologies?.length ? { readingMapSymbologies } : {}),
  }
}
/** Exact canonical provenance avoids hash collisions and includes profile specifications. */
export function decoderSourceKey(config: SceneConfig, scannerId: string): string {
  return canonical({
    scannerId,
    forklift: config.forklift,
    containers: config.containers,
    barcodes: config.barcodes,
    scanners: config.scanners.map(profileProvenance),
    scannerProfiles: config.scannerProfiles.map(profileProvenance),
    stands: config.stands,
    scene: config.scene,
  })
}

type ProjectedLabel = {
  barcodeId: string
  projectedFramePolygon?: { x: number; y: number }[] | null
}
function insidePolygon(point: { x: number; y: number }, polygon: { x: number; y: number }[]) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!,
      b = polygon[j]!
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside
  }
  return inside
}
export function createDecoderReport(
  config: SceneConfig,
  scannerId: string,
  result: RasterDecode,
  projections: ProjectedLabel[] = [],
): DecoderReport {
  if (!config.scanners.some((scanner) => scanner.id === scannerId))
    throw new Error('Сканер не найден')
  // Matching happens only after the raster decoder returns; duplicate sides count once.
  const values = new Set(result.detections.map((item) => item.value))
  const labels = config.barcodes.filter((barcode) => barcode.enabled && values.has(barcode.value))
  return DecoderReportSchema.parse({
    version: 1,
    sourceKey: decoderSourceKey(config, scannerId),
    scannerId,
    capturedAt: new Date().toISOString(),
    ...result,
    idealized: true,
    engine: 'ZXing-C++ / zxing-wasm 3.1.8',
    matchedContainerIds: [...new Set(labels.map((label) => label.containerId))],
    matchedBarcodeIds: labels
      .filter((label) =>
        result.detections.some((detection) => {
          if (detection.value !== label.value || detection.corners.length !== 4) return false
          const polygon = projections.find(
            (item) => item.barcodeId === label.id,
          )?.projectedFramePolygon
          if (!polygon || polygon.length < 3) return false
          const center = detection.corners.reduce(
            (sum, point) => ({ x: sum.x + point.x / 4, y: sum.y + point.y / 4 }),
            { x: 0, y: 0 },
          )
          return insidePolygon(center, polygon)
        }),
      )
      .map((label) => label.id),
  })
}

export function parseDecoderReports(value: unknown): DecoderReport[] {
  return DecoderReportsSchema.parse(value)
}

export function reportsForScene(
  config: SceneConfig,
  reports = useDecoderReports.getState().reports,
) {
  return reports.filter(
    (report) =>
      config.scanners.some((scanner) => scanner.id === report.scannerId) &&
      report.sourceKey === decoderSourceKey(config, report.scannerId),
  )
}

export function decodeSummary(config: SceneConfig, reports = useDecoderReports.getState().reports) {
  const current = reportsForScene(config, reports)
  const relevant = reports.filter((report) =>
    config.scanners.some((scanner) => scanner.id === report.scannerId),
  )
  const values = new Set(current.flatMap((report) => report.detections.map((item) => item.value)))
  const matchedIds = config.containers.items
    .filter((container) =>
      config.barcodes.some(
        (label) => label.enabled && label.containerId === container.id && values.has(label.value),
      ),
    )
    .map((container) => container.id)
  return {
    matched: matchedIds.length,
    expected: config.containers.items.length,
    performed: current.length,
    stale: relevant.length - current.length,
    matchedContainerIds: matchedIds,
  }
}

export const DECODER_STORAGE_KEY = 'scanlab:decoder-reports:v1'
type ReadStorage = Pick<Storage, 'getItem'>
type WriteStorage = Pick<Storage, 'setItem'>
function browserStorage() {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}
export function readDecoderReports(
  storage: ReadStorage | undefined = browserStorage(),
): DecoderReport[] {
  try {
    const raw = storage?.getItem(DECODER_STORAGE_KEY)
    return raw ? parseDecoderReports(JSON.parse(raw)) : []
  } catch {
    return []
  }
}
export function saveDecoderReports(
  reports: DecoderReport[],
  storage: WriteStorage | undefined = browserStorage(),
) {
  try {
    if (!storage) return false
    storage.setItem(DECODER_STORAGE_KEY, JSON.stringify(parseDecoderReports(reports)))
    return true
  } catch {
    return false
  }
}

type DecoderState = {
  reports: DecoderReport[]
  storageAvailable: boolean
  persistReport: (report: DecoderReport) => void
  importReports: (reports: unknown) => void
}
export const useDecoderReports = create<DecoderState>((set, get) => ({
  reports: readDecoderReports(),
  storageAvailable: true,
  persistReport: (value) => {
    const report = DecoderReportSchema.parse(value)
    const reports = [
      ...get().reports.filter(
        (old) => old.sourceKey !== report.sourceKey || old.scannerId !== report.scannerId,
      ),
      report,
    ]
    set({ reports, storageAvailable: saveDecoderReports(reports) })
  },
  importReports: (value) => {
    const imported = parseDecoderReports(value)
    const reports = [
      ...get().reports.filter(
        (old) =>
          !imported.some(
            (report) => report.sourceKey === old.sourceKey && report.scannerId === old.scannerId,
          ),
      ),
      ...imported,
    ]
    set({ reports, storageAvailable: saveDecoderReports(reports) })
  },
}))
