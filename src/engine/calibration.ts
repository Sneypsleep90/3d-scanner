import type { Barcode, CalibratedScanner, CameraIntrinsics, Scanner } from '../types/config'
import { CODE_NAMES, type Symbology } from '../types/config'
import { specificationInfo, type SpecificationKey } from './specifications'

export const opticalFov = (sensorSize: number, focalLength: number) =>
  (2 * Math.atan(sensorSize / (2 * focalLength)) * 180) / Math.PI
export function interpolateFovTable(scanner: Pick<Scanner, 'fovTable'>, distance: number) {
  const table = scanner.fovTable
  if (!table.length || distance < table[0]!.distance || distance > table.at(-1)!.distance)
    return null
  const exact = table.find((point) => Math.abs(point.distance - distance) < 1e-10)
  if (exact) return exact
  const high = table.findIndex((point) => point.distance > distance)
  const a = table[high - 1],
    b = table[high]
  if (!a || !b || b.distance <= a.distance) return null
  const t = (distance - a.distance) / (b.distance - a.distance)
  return {
    distance,
    width: a.width + (b.width - a.width) * t,
    height: a.height + (b.height - a.height) * t,
    minModule:
      a.minModule === null || b.minModule === null
        ? null
        : a.minModule + (b.minModule - a.minModule) * t,
  }
}
/** FOV depends on the selected source, independently of resolution and working range. */
export function scannerFov(scanner: Scanner) {
  let h =
    scanner.horizontalFov ??
    (scanner.sensorWidth && scanner.focalLength
      ? opticalFov(scanner.sensorWidth, scanner.focalLength)
      : null)
  let v =
    scanner.verticalFov ??
    (scanner.sensorHeight && scanner.focalLength
      ? opticalFov(scanner.sensorHeight, scanner.focalLength)
      : null)
  if (scanner.fovSource === 'angles') {
    h = scanner.horizontalFov
    v = scanner.verticalFov
  } else if (scanner.fovSource === 'sensor') {
    h =
      scanner.sensorWidth && scanner.focalLength
        ? opticalFov(scanner.sensorWidth, scanner.focalLength)
        : null
    v =
      scanner.sensorHeight && scanner.focalLength
        ? opticalFov(scanner.sensorHeight, scanner.focalLength)
        : null
  } else if (scanner.fovSource === 'table') {
    // A single perspective camera cannot reproduce a non-angular table at every depth.
    // The widest angular envelope gives a shared, conservative camera and PPM projection.
    h = scanner.fovTable.length
      ? opticalFov(Math.max(...scanner.fovTable.map((row) => row.width / row.distance)), 1)
      : null
    v = scanner.fovTable.length
      ? opticalFov(Math.max(...scanner.fovTable.map((row) => row.height / row.distance)), 1)
      : null
  }
  return h && v ? { horizontalFov: h, verticalFov: v } : null
}
/** Image formation needs a projection and a sensor raster. Working distances are assessed separately. */
export function calibrateCamera(scanner: Scanner): (Scanner & CameraIntrinsics) | null {
  const fov = scannerFov(scanner)
  const { resolutionWidth, resolutionHeight } = scanner
  return fov && resolutionWidth && resolutionHeight
    ? { ...scanner, ...fov, resolutionWidth, resolutionHeight }
    : null
}
export function calibrateScanner(scanner: Scanner): CalibratedScanner | null {
  const camera = calibrateCamera(scanner)
  const { minDistance, maxDistance } = scanner
  return camera && minDistance && maxDistance && minDistance < maxDistance
    ? { ...camera, minDistance, maxDistance }
    : null
}
/** A chart substitutes for a PPM threshold only for the declared code and entire depth. */
export function hasReadingMap(
  scanner: Scanner,
  depthRange?: { near: number; far: number },
  symbology?: Symbology,
) {
  const rows = depthRange
    ? [
        interpolateFovTable(scanner, depthRange.near),
        ...scanner.fovTable.filter(
          (row) => row.distance > depthRange.near && row.distance < depthRange.far,
        ),
        interpolateFovTable(scanner, depthRange.far),
      ]
    : scanner.fovTable
  return (
    scanner.fovSource === 'table' &&
    !!symbology &&
    scanner.readingMapSymbologies.includes(symbology) &&
    rows.length > 0 &&
    rows.every((row) => row !== null && row.minModule !== null)
  )
}
export function fovSpecificationKeys(scanner: Scanner): SpecificationKey[] {
  if (scanner.fovSource === 'table') return ['fovTable']
  if (scanner.fovSource === 'sensor') return ['sensorWidth', 'sensorHeight', 'focalLength']
  if (scanner.fovSource === 'angles') return ['horizontalFov', 'verticalFov']
  return [
    ...(scanner.horizontalFov !== null
      ? ['horizontalFov' as const]
      : ['sensorWidth' as const, 'focalLength' as const]),
    ...(scanner.verticalFov !== null
      ? ['verticalFov' as const]
      : ['sensorHeight' as const, 'focalLength' as const]),
  ]
}
export function missingOpticalKeys(
  scanner: Scanner,
  depthRange?: { near: number; far: number },
  symbology?: Symbology,
): SpecificationKey[] {
  const required: SpecificationKey[] = [
    'resolutionWidth',
    'resolutionHeight',
    'minDistance',
    'maxDistance',
    'depthOfFieldNear',
    'depthOfFieldFar',
    'maxReadAngle',
  ]
  if (!hasReadingMap(scanner, depthRange, symbology)) required.push('minPixelsPerModule')
  return [
    ...required.filter((key) => scanner[key as keyof Scanner] === null),
    ...(!scannerFov(scanner)
      ? fovSpecificationKeys(scanner).filter(
          (key) => key === 'fovTable' || scanner[key as keyof Scanner] === null,
        )
      : []),
  ]
}
export function missingSpecifications(
  scanner: Scanner,
  depthRange?: { near: number; far: number },
  symbology?: Symbology,
) {
  return missingOpticalKeys(scanner, depthRange, symbology).map(
    (key) => specificationInfo(key).label,
  )
}

export function specificationGaps(scanner: Scanner, labels?: Barcode[], frameCount?: number) {
  const missing = [...missingSpecifications(scanner)]
  const enabled = labels?.filter((label) => label.enabled)
  const multi = frameCount === undefined || frameCount > 1
  if (multi && scanner.maxCodes === null) missing.push('лимит кодов')
  if (multi && scanner.supportsMulticode === null) missing.push('MultiCode')
  if (scanner.supportsInverse === null && (!enabled || enabled.some((label) => label.inverted)))
    missing.push('инверсия')
  for (const code of Object.keys(CODE_NAMES) as (keyof typeof CODE_NAMES)[]) {
    if (
      scanner.supportedCodes[code] === null &&
      (!enabled || enabled.some((label) => label.symbology === code))
    )
      missing.push(`поддержка ${CODE_NAMES[code]}`)
  }
  if (scanner.dataSource !== 'datasheet') missing.push('паспортный источник')
  return missing
}
