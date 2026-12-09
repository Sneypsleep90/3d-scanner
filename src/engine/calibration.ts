import type { CalibratedScanner, Scanner } from '../types/config'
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
export function calibrateScanner(scanner: Scanner): CalibratedScanner | null {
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
    const point =
      scanner.fovReferenceDistance === null
        ? null
        : interpolateFovTable(scanner, scanner.fovReferenceDistance)
    // A single perspective camera cannot reproduce a non-angular table at every depth.
    // The widest angular envelope gives a shared, conservative camera and PPM projection.
    h = point
      ? opticalFov(Math.max(...scanner.fovTable.map((row) => row.width / row.distance)), 1)
      : null
    v = point
      ? opticalFov(Math.max(...scanner.fovTable.map((row) => row.height / row.distance)), 1)
      : null
  }
  const { resolutionWidth, resolutionHeight, minDistance, maxDistance } = scanner
  if (
    !h ||
    !v ||
    !resolutionWidth ||
    !resolutionHeight ||
    !minDistance ||
    !maxDistance ||
    minDistance >= maxDistance
  )
    return null
  return {
    ...scanner,
    horizontalFov: h,
    verticalFov: v,
    resolutionWidth,
    resolutionHeight,
    minDistance,
    maxDistance,
  }
}
export function missingSpecifications(scanner: Scanner) {
  const names: Partial<Record<keyof Scanner, string>> = {
    resolutionWidth: 'разрешение W',
    resolutionHeight: 'разрешение H',
    sensorWidth: 'сенсор W',
    sensorHeight: 'сенсор H',
    focalLength: 'фокус',
    minDistance: 'минимальная дистанция',
    maxDistance: 'максимальная дистанция',
    maxCodes: 'лимит кодов',
    supportsMulticode: 'MultiCode',
    supportsInverse: 'инверсия',
    depthOfFieldNear: 'ближняя граница ГРИП',
    depthOfFieldFar: 'дальняя граница ГРИП',
    minPixelsPerModule: 'паспортный минимум PPM',
    maxReadAngle: 'допустимый угол',
  }
  const missing = Object.entries(names)
    .filter(([key]) => scanner[key as keyof Scanner] === null)
    .map(([, name]) => name!)
  if (
    scanner.minModuleWidth === null &&
    !(
      scanner.fovSource === 'table' &&
      scanner.fovTable.length &&
      scanner.fovTable.every((point) => point.minModule !== null)
    )
  )
    missing.push('минимальный распознаваемый штрих')
  if (!calibrateScanner(scanner)) missing.push('калибровка выбранного источника FOV')
  return missing
}

export function specificationGaps(scanner: Scanner) {
  const missing = [...missingSpecifications(scanner)]
  for (const code of Object.keys(CODE_NAMES) as (keyof typeof CODE_NAMES)[]) {
    if (scanner.supportedCodes[code] === null) missing.push(`поддержка ${CODE_NAMES[code]}`)
  }
  if (scanner.dataSource !== 'datasheet' || !scanner.datasheetReference.trim())
    missing.push('паспортный источник')
  return missing
}
