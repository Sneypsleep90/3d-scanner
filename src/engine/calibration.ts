import type { Barcode, CalibratedScanner, CameraIntrinsics, Scanner } from '../types/config'
import { CODE_NAMES } from '../types/config'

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
export function missingSpecifications(
  scanner: Scanner,
  depthRange?: { near: number; far: number },
) {
  const names: Partial<Record<keyof Scanner, string>> = {
    resolutionWidth: 'разрешение W',
    resolutionHeight: 'разрешение H',
    minDistance: 'минимальная дистанция',
    maxDistance: 'максимальная дистанция',
    depthOfFieldNear: 'ближняя граница ГРИП',
    depthOfFieldFar: 'дальняя граница ГРИП',
    minPixelsPerModule: 'паспортный минимум PPM',
    maxReadAngle: 'допустимый угол',
  }
  const missing = Object.entries(names)
    .filter(([key]) => scanner[key as keyof Scanner] === null)
    .map(([, name]) => name!)
  const moduleRows = depthRange
    ? [
        interpolateFovTable(scanner, depthRange.near),
        ...scanner.fovTable.filter(
          (row) => row.distance > depthRange.near && row.distance < depthRange.far,
        ),
        interpolateFovTable(scanner, depthRange.far),
      ]
    : scanner.fovTable
  if (
    scanner.minModuleWidth === null &&
    !(
      scanner.fovSource === 'table' &&
      moduleRows.length &&
      moduleRows.every((point) => point !== null && point.minModule !== null)
    )
  )
    missing.push('минимальный распознаваемый штрих')
  if (!scannerFov(scanner)) missing.push('поле зрения выбранного источника FOV')
  return missing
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
