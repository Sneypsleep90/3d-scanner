import type {
  ContainerItem,
  CalibratedScanner,
  Criteria,
  SceneConfig,
  Scanner,
  Vec3,
  VisibilityStatus,
  BarcodeSide,
  CameraIntrinsics,
} from '../types/config'
import { createLayout } from '../store/defaults'
import {
  calibrateScanner,
  missingSpecifications,
  scannerFov,
  hasReadingMap,
  fovSpecificationKeys,
} from './calibration'
import { specificationInfo, specificationSource, type SpecificationKey } from './specifications'
import { CODE_NAMES, type SpecificationSource } from '../types/config'
import { tableOptics } from './tableOptics'
import { resolveScanner, resolveScanners } from './mounts'
import {
  buildSceneGeometry,
  createGeometrySelector,
  type SceneGeometry,
  type BarcodeGeometry,
  type BoxObstacle,
} from './geometry'
import { minimumPixelsPerModule } from './optics'
import {
  add,
  clipToFrustum,
  degrees,
  distance,
  dot,
  intersectSegmentBox,
  normalize,
  projectPixel,
  scale,
  sub,
  toCamera,
} from './math'

export type GeometryStatus =
  'VISIBLE' | 'PARTIALLY_VISIBLE' | 'OUT_OF_FOV' | 'OCCLUDED' | 'BACK_FACING' | 'UNKNOWN'
export type GeometryResult = { status: GeometryStatus; reason: string }
export type Verdict = 'PASS' | 'FAIL' | 'UNKNOWN'
export type CriterionStatus = Verdict | 'NOT_APPLICABLE'
export type OpticalResult = { status: Verdict; reasons: string[] }
export type CompatibilityResult = { status: Verdict; reasons: string[] }

export type PairCheck = {
  id: string
  label: string
  status: CriterionStatus
  actual?: string
  required?: string
  detail?: string
  fields: SpecificationKey[]
  missing: SpecificationKey[]
  source?: SpecificationSource['kind']
}
export type PairResult = {
  checks?: PairCheck[]
  geometry: GeometryResult
  optical: OpticalResult
  compatibility: CompatibilityResult
  scannerId: string
  barcodeId: string
  containerId: string
  distance: number
  angle: number
  pixelWidth: number
  pixelHeight: number
  pixelsPerModule: number
  status: VisibilityStatus
  eligible: boolean
  preliminaryEligible: boolean
  preliminaryVerdict: Verdict
  assumptionBased: boolean
  unverifiedSpecifications: SpecificationKey[]
  marginal: boolean
  reason: string
  inFrame: boolean
  visibleSamples: number
  projectedCorners: { x: number; y: number }[]
  projectedFramePolygon?: { x: number; y: number }[]
  cameraDepth: number
  frameCount: number
  geometricPass: boolean
  dataStatus: 'confirmed' | 'unverified' | 'incomplete'
  pixelsPerModuleX: number
  pixelsPerModuleY: number
  value: string
  symbology: string
  verdict: 'PASS' | 'FAIL' | 'UNKNOWN'
  ppmThreshold: number
  ppmThresholdAssumed: boolean
  side: BarcodeSide
}

export function pairOutcomeLabel(pair: PairResult): string {
  if (pair.eligible) return 'Расчётно подходит'
  if (pair.preliminaryVerdict === 'PASS') return 'Предварительно подходит'
  if (pair.verdict === 'FAIL')
    return pair.dataStatus === 'confirmed' ? 'Не подходит' : 'Предварительно не подходит'
  return 'Пригодность не подтверждена'
}

export const STATUS_LABELS: Record<VisibilityStatus, string> = {
  visible: 'Виден целиком',
  partially_visible: 'Виден частично',
  occluded: 'Перекрыт',
  out_of_fov: 'Вне поля зрения',
  too_small: 'Мало пикселей',
  invalid_angle: 'Недопустимый угол',
  out_of_distance: 'Вне дистанции',
  unknown_optics: 'Нет данных оптики',
  invalid_marking: 'Некорректная маркировка',
  disabled: 'Отключено',
  out_of_focus: 'Вне глубины резкости',
  module_too_small: 'Штрих меньше паспортного',
}
export const STATUS_COLORS: Record<VisibilityStatus, string> = {
  visible: '#24a57a',
  partially_visible: '#d49b24',
  occluded: '#e26762',
  out_of_fov: '#9aa5b6',
  too_small: '#e26762',
  invalid_angle: '#e26762',
  out_of_distance: '#e26762',
  unknown_optics: '#b8974f',
  invalid_marking: '#e26762',
  disabled: '#9aa5b6',
  out_of_focus: '#e26762',
  module_too_small: '#e26762',
}

const pixelDistance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Bound perpendicular module spacing from above using one known pixel axis.
 * For projected module/bar derivatives a,b, spacing is |det(a,b)| / |b|.
 * Letting the unknown focal pixel scale grow without limit gives
 * fx * |(U × V)·P| / (Z * |Vy*Z - Y*Vz|), or the symmetric y bound.
 * Any corner below the threshold proves a failure somewhere on the label;
 * this upper bound never substitutes for the full-camera minimum PPM estimate.
 */
function knownAxisModuleUpperBound(
  corners: Vec3[],
  width: number,
  height: number,
  moduleWidth: number,
  axis: 'x' | 'y',
  focalPixels: number,
): number {
  if (corners.length !== 4 || corners.some((point) => point.z <= 1e-5)) return Infinity
  const origin = corners[0]!
  const u = scale(sub(corners[1]!, origin), 1 / width)
  const v = scale(sub(corners[3]!, origin), 1 / height)
  const normal = {
    x: u.y * v.z - u.z * v.y,
    y: u.z * v.x - u.x * v.z,
    z: u.x * v.y - u.y * v.x,
  }
  const other = axis === 'x' ? 'y' : 'x'
  return Math.min(
    ...corners.map((point) => {
      const denominator = point.z * Math.abs(v[other] * point.z - point[other] * v.z)
      return denominator > 1e-12
        ? (focalPixels * Math.abs(dot(normal, point)) * moduleWidth) / denominator
        : Infinity
    }),
  )
}

/** An edge length is bounded only when its unknown image component is exactly constant. */
function knownAxisHeightUpperBound(corners: Vec3[], axis: 'x' | 'y', focalPixels: number) {
  if (corners.length !== 4 || corners.some((point) => point.z <= 1e-5)) return Infinity
  const other = axis === 'x' ? 'y' : 'x'
  const edges: [Vec3, Vec3][] = [
    [corners[0]!, corners[3]!],
    [corners[1]!, corners[2]!],
  ]
  return Math.min(
    ...edges.map(([a, b]) =>
      a[other] / a.z === b[other] / b.z
        ? focalPixels * Math.abs(a[axis] / a.z - b[axis] / b.z)
        : Infinity,
    ),
  )
}

function category(failures: string[], unknowns: string[]): OpticalResult {
  return {
    status: failures.length ? 'FAIL' : unknowns.length ? 'UNKNOWN' : 'PASS',
    reasons: [...failures, ...unknowns],
  }
}

function updateOutcome(result: PairResult, source: Scanner) {
  const used = [
    ...new Set(
      (result.checks ?? [])
        .filter((item) => item.status !== 'NOT_APPLICABLE')
        .flatMap((item) => item.fields),
    ),
  ]
  result.unverifiedSpecifications = used.filter(
    (key) => specificationSource(source, key).kind !== 'datasheet',
  )
  const sourceConfirmed =
    source.dataSource === 'datasheet' && result.unverifiedSpecifications.length === 0
  result.assumptionBased =
    source.dataSource === 'demo' ||
    result.ppmThresholdAssumed ||
    used.some((key) => specificationSource(source, key).kind === 'assumption')
  const disabled = result.status === 'disabled'
  const geometryFailure =
    result.geometry.status !== 'VISIBLE' && result.geometry.status !== 'UNKNOWN'
  const failed =
    disabled ||
    result.checks?.some((check) => check.status === 'FAIL') ||
    geometryFailure ||
    result.optical.status === 'FAIL' ||
    result.compatibility.status === 'FAIL'
  result.geometricPass = result.geometry.status === 'VISIBLE'
  const unresolved =
    result.checks?.some((check) => check.status === 'UNKNOWN') ||
    result.geometry.status === 'UNKNOWN' ||
    result.optical.status === 'UNKNOWN' ||
    result.compatibility.status === 'UNKNOWN'
  result.preliminaryVerdict = failed ? 'FAIL' : unresolved ? 'UNKNOWN' : 'PASS'
  result.preliminaryEligible = result.preliminaryVerdict === 'PASS'
  result.verdict = failed ? 'FAIL' : unresolved || !sourceConfirmed ? 'UNKNOWN' : 'PASS'
  result.eligible = result.verdict === 'PASS'
  result.dataStatus =
    result.checks?.some((check) => check.missing.length > 0) ||
    result.optical.status === 'UNKNOWN' ||
    result.compatibility.status === 'UNKNOWN' ||
    result.geometry.status === 'UNKNOWN'
      ? 'incomplete'
      : sourceConfirmed
        ? 'confirmed'
        : 'unverified'
  const reasons = [
    ...(result.checks ?? [])
      .filter((check) => check.id === 'surface' && check.status === 'FAIL')
      .map((check) => `${check.label}: ${check.actual ?? check.detail ?? 'критерий нарушен'}`),
    ...(result.geometry.status !== 'VISIBLE' ? [result.geometry.reason] : []),
    ...result.optical.reasons,
    ...result.compatibility.reasons,
    ...(!sourceConfirmed
      ? [
          `Паспортный допуск не подтверждён${source.dataSource === 'demo' ? ': учебный профиль' : ''}. ${result.unverifiedSpecifications.length ? `Уточните источники: ${result.unverifiedSpecifications.map((key) => specificationInfo(key).label).join(', ')}` : 'Укажите паспортный источник профиля'}`,
        ]
      : []),
  ]
  result.reason = disabled
    ? 'Этикетка или сканер отключены'
    : reasons.length
      ? [...new Set(reasons)].join('; ')
      : 'Все геометрические и оптические критерии соблюдены'
}

function evaluatePairCalibrated(
  source: Scanner,
  barcode: BarcodeGeometry,
  obstacles: BoxObstacle[],
  criteria: Criteria,
  calibrated: CalibratedScanner | null,
): PairResult {
  const ppmThreshold = source.minPixelsPerModule ?? criteria.minPixelsPerModule
  const ppmThresholdAssumed = source.minPixelsPerModule === null
  const maxAngle = Math.min(criteria.maxAngle, source.maxReadAngle ?? criteria.maxAngle)
  const enabled = source.enabled && barcode.enabled !== false
  const fov = calibrated ?? scannerFov(source)
  const camera: CameraIntrinsics | null =
    fov && source.resolutionWidth !== null && source.resolutionHeight !== null
      ? {
          horizontalFov: fov.horizontalFov,
          verticalFov: fov.verticalFov,
          resolutionWidth: source.resolutionWidth,
          resolutionHeight: source.resolutionHeight,
        }
      : null
  const cameraCorners = barcode.corners.map((corner) => toCamera(corner, source))
  const clipped = fov ? clipToFrustum(cameraCorners, fov.horizontalFov, fov.verticalFov) : []
  const table = source.fovSource === 'table' ? tableOptics(source, cameraCorners) : null
  const inFrame = !!fov && clipped.length >= 3 && (!table || table.missing || table.intersects)
  const allInside =
    !!fov &&
    cameraCorners.every(
      (corner) =>
        corner.z > 0 &&
        Math.abs(corner.x) <= corner.z * Math.tan((fov.horizontalFov * Math.PI) / 360) + 1e-9 &&
        Math.abs(corner.y) <= corner.z * Math.tan((fov.verticalFov * Math.PI) / 360) + 1e-9,
    ) &&
    (!table || (!table.missing && table.full))
  const angle = degrees(
    Math.acos(
      Math.max(
        -1,
        Math.min(1, dot(barcode.normal, normalize(sub(source.position, barcode.center)))),
      ),
    ),
  )
  const projectedCorners =
    camera && cameraCorners.every((corner) => corner.z > 1e-5)
      ? cameraCorners.map((corner) => projectPixel(corner, camera))
      : []
  const projectedFramePolygon =
    camera && inFrame
      ? clipped.map((point) => {
          const pixel = projectPixel(point, camera)
          return {
            x: Math.max(0, Math.min(camera.resolutionWidth, pixel.x)),
            y: Math.max(0, Math.min(camera.resolutionHeight, pixel.y)),
          }
        })
      : []
  const pixelWidth =
    projectedCorners.length === 4
      ? Math.min(
          pixelDistance(projectedCorners[0]!, projectedCorners[1]!),
          pixelDistance(projectedCorners[3]!, projectedCorners[2]!),
        )
      : 0
  const pixelHeight =
    projectedCorners.length === 4
      ? Math.min(
          pixelDistance(projectedCorners[0]!, projectedCorners[3]!),
          pixelDistance(projectedCorners[1]!, projectedCorners[2]!),
        )
      : 0
  const pixelsPerModuleX = camera
    ? minimumPixelsPerModule(
        cameraCorners,
        camera,
        barcode.width,
        barcode.height,
        barcode.moduleWidth,
      )
    : 0
  const pixelsPerModuleY = camera
    ? minimumPixelsPerModule(
        [cameraCorners[0]!, cameraCorners[3]!, cameraCorners[2]!, cameraCorners[1]!],
        camera,
        barcode.height,
        barcode.width,
        barcode.moduleWidth,
      )
    : 0
  const matrix = barcode.symbology === 'qr' || barcode.symbology === 'datamatrix'
  const pixelsPerModule = matrix ? Math.min(pixelsPerModuleX, pixelsPerModuleY) : pixelsPerModuleX
  const samples: Vec3[] = [
    barcode.center,
    ...barcode.corners,
    ...barcode.corners.map((corner, i) => scale(add(corner, barcode.corners[(i + 1) % 4]!), 0.5)),
  ]
  // The lens may lie inside its approximated body box. Its bracket, mount and
  // stand remain ordinary opaque obstacles even when they belong to this scanner.
  const blockers = obstacles.filter((obstacle) => obstacle.id !== `scanner:${source.id}`)
  const blockerCounts = new Map<string, number>()
  let visibleSamples = 0
  for (const point of samples) {
    const blocker = blockers.find((obstacle) =>
      intersectSegmentBox(source.position, point, obstacle),
    )
    if (blocker) blockerCounts.set(blocker.id, (blockerCounts.get(blocker.id) ?? 0) + 1)
    else visibleSamples += 1
  }
  const obstacleDescription = [...blockerCounts]
    .map(([id, count]) => {
      const type = id.startsWith('scanner:')
        ? 'корпус сканера'
        : id.startsWith('bracket:')
          ? 'кронштейн сканера'
          : id.startsWith('mount:')
            ? 'основание сканера'
            : id.startsWith('container:')
              ? 'контейнер'
              : id.startsWith('forklift:')
                ? 'погрузчик'
                : id.startsWith('stand-base:')
                  ? 'основание стойки'
                  : id.startsWith('stand:')
                    ? 'стойка'
                    : 'объект'
      return `${type} ${id.slice(id.indexOf(':') + 1)} (${count} луч.)`
    })
    .join(', ')
  let geometry: GeometryResult
  if (!enabled) geometry = { status: 'UNKNOWN', reason: 'Этикетка или сканер отключены' }
  else if (angle >= 90)
    geometry = {
      status: 'BACK_FACING',
      reason: 'Поверхность этикетки отвернута от сканера; чтение с обратной стороны невозможно',
    }
  else if (visibleSamples === 0)
    geometry = {
      status: 'OCCLUDED',
      reason: `Все 9 контрольных лучей перекрыты: ${obstacleDescription || 'геометрия сцены'}`,
    }
  else if (table?.missing && !table.full)
    geometry = {
      status: 'PARTIALLY_VISIBLE',
      reason:
        'Часть маркировки выходит за известное сечение поля зрения; на остальных глубинах данных карты недостаточно',
    }
  else if (!fov || table?.missing)
    geometry = {
      status: 'UNKNOWN',
      reason: table?.missing
        ? 'Неизвестно паспортное поле зрения на дистанции всей этикетки'
        : 'Неизвестно поле зрения выбранного источника FOV',
    }
  else if (!inFrame)
    geometry = { status: 'OUT_OF_FOV', reason: 'Площадь кода не пересекает поле зрения' }
  else if (!allInside || visibleSamples < samples.length || !barcode.surfaceFits)
    geometry = {
      status: 'PARTIALLY_VISIBLE',
      reason: !barcode.surfaceFits
        ? 'Код или его защитное поле выходит за край контейнера'
        : !allInside
          ? source.fovSource === 'table'
            ? 'Площадь кода выходит за паспортное поле зрения на одной из глубин'
            : 'Один или несколько углов кода вне поля зрения'
          : `Открыто ${visibleSamples} из 9 контрольных лучей; перекрытия: ${obstacleDescription}`,
    }
  else geometry = { status: 'VISIBLE', reason: 'Вся маркировка в поле зрения; перекрытий нет' }

  const distances = barcode.corners.map((corner) => distance(source.position, corner))
  const u = normalize(sub(barcode.corners[1], barcode.corners[0]))
  const v = normalize(sub(barcode.corners[3], barcode.corners[0]))
  const toScanner = sub(source.position, barcode.center)
  const closestPoint = add(
    barcode.center,
    add(
      scale(u, Math.max(-barcode.width / 2, Math.min(barcode.width / 2, dot(toScanner, u)))),
      scale(v, Math.max(-barcode.height / 2, Math.min(barcode.height / 2, dot(toScanner, v)))),
    ),
  )
  const nearestDistance = distance(source.position, closestPoint)
  const farthestDistance = Math.max(...distances)
  const nearDepth = Math.min(...cameraCorners.map((corner) => corner.z))
  const farDepth = Math.max(...cameraCorners.map((corner) => corner.z))
  const readingMap = hasReadingMap(
    source,
    { near: nearDepth, far: farDepth },
    barcode.symbology ?? 'code128',
  )
  const useMap = readingMap && source.minPixelsPerModule === null
  const opticalFailures: string[] = []
  const opticalUnknowns = missingSpecifications(
    source,
    { near: nearDepth, far: farDepth },
    barcode.symbology ?? 'code128',
  ).map((field) => `Нет паспортных данных: ${field}`)
  let resolutionFailed = false
  let heightFailed = false
  let ppmKnownUpperBound = Infinity
  let heightKnownUpperBound = Infinity
  let opticalFailureStatus: VisibilityStatus | undefined
  const failOptics = (status: VisibilityStatus, reason: string) => {
    opticalFailures.push(reason)
    opticalFailureStatus ??= status
  }
  if (barcode.marking && !barcode.marking.valid)
    failOptics('invalid_marking', barcode.marking.error ?? 'Маркировка не проходит проверку')
  if (
    (source.minDistance !== null && nearestDistance < source.minDistance) ||
    (source.maxDistance !== null && farthestDistance > source.maxDistance)
  ) {
    const limits = [
      ...(source.minDistance !== null
        ? [`минимум ${(source.minDistance * 1000).toFixed(1)} мм`]
        : []),
      ...(source.maxDistance !== null
        ? [`максимум ${(source.maxDistance * 1000).toFixed(1)} мм`]
        : []),
    ]
    failOptics(
      'out_of_distance',
      `Дистанция до площади ${(nearestDistance * 1000).toFixed(1)}–${(farthestDistance * 1000).toFixed(1)} мм вне допустимой (${limits.join('; ')})`,
    )
  }
  if (
    (source.depthOfFieldNear !== null && nearDepth < source.depthOfFieldNear) ||
    (source.depthOfFieldFar !== null && farDepth > source.depthOfFieldFar)
  )
    failOptics(
      'out_of_focus',
      `Глубина резкости: участок кода ${(nearDepth * 1000).toFixed(1)}–${(farDepth * 1000).toFixed(1)} мм; паспортная ГРИП ${source.depthOfFieldNear === null ? 'неизвестна' : `${(source.depthOfFieldNear * 1000).toFixed(1)} мм`}–${source.depthOfFieldFar === null ? 'неизвестна' : `${(source.depthOfFieldFar * 1000).toFixed(1)} мм`}`,
    )
  if (angle > maxAngle)
    failOptics(
      'invalid_angle',
      `Угол ${angle.toFixed(1)}° превышает допустимые ${maxAngle.toFixed(1)}°`,
    )
  const tableModule =
    !source.readingMapSymbologies.length ||
    source.readingMapSymbologies.includes(barcode.symbology ?? 'code128')
      ? table?.minModule
      : null
  const moduleMinimum = Math.max(source.minModuleWidth ?? 0, tableModule ?? 0)
  if (barcode.moduleWidth + 1e-10 < moduleMinimum)
    failOptics(
      'module_too_small',
      `Штрих ${(barcode.moduleWidth * 1000).toFixed(3)} мм меньше паспортного минимума ${(moduleMinimum * 1000).toFixed(3)} мм`,
    )
  if (table?.missing)
    opticalUnknowns.push('Нет паспортных данных: таблица FOV на дистанции всей этикетки')
  if (
    camera &&
    ((!useMap && pixelsPerModule < ppmThreshold) ||
      (!matrix && pixelHeight < criteria.minPixelHeight))
  ) {
    resolutionFailed = !useMap && pixelsPerModule < ppmThreshold
    heightFailed = !matrix && pixelHeight < criteria.minPixelHeight
    failOptics(
      'too_small',
      `${pixelsPerModule.toFixed(2)} px/модуль при минимуме ${ppmThreshold.toFixed(2)}${ppmThresholdAssumed ? ' (инженерное допущение)' : ''}; высота ${pixelHeight.toFixed(0)} px при минимуме ${criteria.minPixelHeight.toFixed(0)} px`,
    )
  }
  if (!camera && fov) {
    for (const axis of ['x', 'y'] as const) {
      const resolution = axis === 'x' ? source.resolutionWidth : source.resolutionHeight
      if (resolution === null) continue
      const angleFov = axis === 'x' ? fov.horizontalFov : fov.verticalFov
      const focalPixels = resolution / (2 * Math.tan((angleFov * Math.PI) / 360))
      let ppmUpperBound = knownAxisModuleUpperBound(
        cameraCorners,
        barcode.width,
        barcode.height,
        barcode.moduleWidth,
        axis,
        focalPixels,
      )
      if (matrix)
        ppmUpperBound = Math.min(
          ppmUpperBound,
          knownAxisModuleUpperBound(
            [cameraCorners[0]!, cameraCorners[3]!, cameraCorners[2]!, cameraCorners[1]!],
            barcode.height,
            barcode.width,
            barcode.moduleWidth,
            axis,
            focalPixels,
          ),
        )
      ppmKnownUpperBound = Math.min(ppmKnownUpperBound, ppmUpperBound)
      const dimension = axis === 'x' ? 'W' : 'H'
      if (!useMap && ppmUpperBound < ppmThreshold) {
        resolutionFailed = true
        failOptics(
          'too_small',
          `PPM не более ${ppmUpperBound.toFixed(2)} px/модуль по известному разрешению ${dimension} ${resolution} px; требуется ${ppmThreshold.toFixed(2)} px/модуль${ppmThresholdAssumed ? ' (инженерное допущение)' : ''}`,
        )
      }
      const heightUpperBound = knownAxisHeightUpperBound(cameraCorners, axis, focalPixels)
      heightKnownUpperBound = Math.min(heightKnownUpperBound, heightUpperBound)
      if (!matrix && heightUpperBound < criteria.minPixelHeight) {
        heightFailed = true
        failOptics(
          'too_small',
          `Высота изображения не более ${heightUpperBound.toFixed(2)} px по известному разрешению ${dimension} ${resolution} px; требуется ${criteria.minPixelHeight.toFixed(0)} px`,
        )
      }
    }
  }
  const optical = category(opticalFailures, opticalUnknowns)

  const compatibilityFailures: string[] = []
  const compatibilityUnknowns: string[] = []
  const capability = source.supportedCodes[barcode.symbology ?? 'code128']
  if (capability === false)
    compatibilityFailures.push(
      `Тип маркировки ${CODE_NAMES[barcode.symbology ?? 'code128']} не поддерживается сканером`,
    )
  else if (capability !== true)
    compatibilityUnknowns.push(
      `Не подтверждена поддержка ${CODE_NAMES[barcode.symbology ?? 'code128']}`,
    )
  if (barcode.inverted) {
    if (source.supportsInverse === false)
      compatibilityFailures.push('Инверсная маркировка не поддерживается сканером')
    else if (source.supportsInverse !== true)
      compatibilityUnknowns.push('Поддержка инверсной маркировки неизвестна')
  }
  const compatibility = category(compatibilityFailures, compatibilityUnknowns)
  const sourceConfirmed = source.dataSource === 'datasheet'
  const dataStatus =
    opticalUnknowns.length || compatibilityUnknowns.length
      ? 'incomplete'
      : sourceConfirmed
        ? 'confirmed'
        : 'unverified'
  const geometryLegacy: Record<GeometryStatus, VisibilityStatus> = {
    VISIBLE: 'visible',
    PARTIALLY_VISIBLE: 'partially_visible',
    OUT_OF_FOV: 'out_of_fov',
    OCCLUDED: 'occluded',
    BACK_FACING: 'invalid_angle',
    UNKNOWN: 'unknown_optics',
  }
  const status: VisibilityStatus = !enabled
    ? 'disabled'
    : geometry.status !== 'VISIBLE'
      ? geometryLegacy[geometry.status]
      : (opticalFailureStatus ?? (optical.status === 'UNKNOWN' ? 'unknown_optics' : 'visible'))
  const check = (failed: boolean, known: boolean): CriterionStatus =>
    failed ? 'FAIL' : known ? 'PASS' : 'UNKNOWN'
  const capabilityCheck = (value: boolean | null): CriterionStatus =>
    check(value === false, value !== null)
  const mm = (value: number) => (value * 1000).toFixed(1)
  const limit = (value: number | null) => (value === null ? '?' : mm(value))
  const fields = (keys: SpecificationKey[]) => ({
    fields: keys,
    missing: keys.filter((key) => {
      if (key === 'fovTable') return !fov || !!table?.missing
      if (key.startsWith('supportedCodes.')) return capability === null
      return source[key as keyof Scanner] === null
    }),
  })
  const checks: PairCheck[] = [
    {
      id: 'projection',
      label: 'Разрешение изображения',
      status: check(false, camera !== null),
      actual: `${source.resolutionWidth ?? '?'} × ${source.resolutionHeight ?? '?'} px`,
      required: 'Известные размеры растра и FOV для формирования изображения',
      ...fields(['resolutionWidth', 'resolutionHeight']),
    },
    {
      id: 'fov',
      label: 'Попадание штрихкода в поле зрения',
      status: check(
        !!fov && ((!table?.missing && !allInside) || (!!table?.missing && !table.full)),
        !!fov && !table?.missing,
      ),
      actual: fov
        ? `${allInside ? 'Весь полигон' : inFrame ? 'Часть полигона' : 'Вне кадра'}; FOV ${fov.horizontalFov.toFixed(2)}° × ${fov.verticalFov.toFixed(2)}°`
        : 'FOV неизвестен',
      required: 'Вся маркировка и свободные зоны внутри поля зрения',
      ...fields(fovSpecificationKeys(source)),
    },
    {
      id: 'facing',
      label: 'Физическая видимость',
      status: check(angle >= 90, true),
      actual: `${angle.toFixed(1)}° к нормали`,
      required: 'Лицевая сторона; угол < 90°',
      fields: [],
      missing: [],
    },
    {
      id: 'occlusion',
      label: 'Отсутствие перекрытий',
      status: check(visibleSamples < samples.length, true),
      actual: `${visibleSamples} / ${samples.length} лучей свободны`,
      required: '9 / 9 контрольных лучей',
      detail: obstacleDescription || 'Приближение девятью лучами по OBB',
      fields: [],
      missing: [],
    },
    {
      id: 'distance',
      label: 'Рабочая дистанция',
      status: check(
        (source.minDistance !== null && nearestDistance < source.minDistance) ||
          (source.maxDistance !== null && farthestDistance > source.maxDistance),
        source.minDistance !== null && source.maxDistance !== null,
      ),
      actual: `${mm(nearestDistance)}–${mm(farthestDistance)} мм до площади кода`,
      required: `${limit(source.minDistance)}–${limit(source.maxDistance)} мм`,
      ...fields(['minDistance', 'maxDistance']),
    },
    {
      id: 'focus',
      label: 'Глубина резкости',
      status: check(
        (source.depthOfFieldNear !== null && nearDepth < source.depthOfFieldNear) ||
          (source.depthOfFieldFar !== null && farDepth > source.depthOfFieldFar),
        source.depthOfFieldNear !== null && source.depthOfFieldFar !== null,
      ),
      actual: `${mm(nearDepth)}–${mm(farDepth)} мм вдоль оптической оси`,
      required: `${limit(source.depthOfFieldNear)}–${limit(source.depthOfFieldFar)} мм`,
      ...fields(['depthOfFieldNear', 'depthOfFieldFar']),
    },
    {
      id: 'angle',
      label: 'Допустимый угол считывания',
      status: check(angle > maxAngle, source.maxReadAngle !== null),
      actual: `${angle.toFixed(1)}°`,
      required:
        source.maxReadAngle === null
          ? `Угол оборудования неизвестен; ограничение сцены ${criteria.maxAngle}°`
          : `До ${maxAngle.toFixed(1)}° (оборудование ${source.maxReadAngle}°, сцена ${criteria.maxAngle}°)`,
      ...fields(['maxReadAngle']),
    },
    {
      id: 'ppm',
      label: 'Оптическое разрешение PPM',
      status: useMap
        ? 'NOT_APPLICABLE'
        : check(resolutionFailed, camera !== null && !ppmThresholdAssumed),
      actual: camera
        ? `${pixelsPerModule.toFixed(2)} px/модуль${matrix ? `; X ${pixelsPerModuleX.toFixed(2)}, Y ${pixelsPerModuleY.toFixed(2)}` : ''}`
        : Number.isFinite(ppmKnownUpperBound)
          ? `Не более ${ppmKnownUpperBound.toFixed(2)} px/модуль по известной оси`
          : 'Нет полной проекции в пикселях',
      required: useMap
        ? 'Заменён применимой картой чтения'
        : `${ppmThreshold.toFixed(2)} px/модуль${ppmThresholdAssumed ? ' — ориентир сцены; порог оборудования неизвестен' : ''}`,
      ...fields(useMap ? [] : ['resolutionWidth', 'resolutionHeight', 'minPixelsPerModule']),
    },
    {
      id: 'height',
      label: 'Высота линейного кода',
      status: matrix ? 'NOT_APPLICABLE' : check(heightFailed, camera !== null),
      actual: camera
        ? `${pixelHeight.toFixed(1)} px`
        : Number.isFinite(heightKnownUpperBound)
          ? `Не более ${heightKnownUpperBound.toFixed(1)} px по известной оси`
          : 'Нет проекции',
      required: matrix
        ? 'Для 2D-кода проверяются обе оси PPM'
        : `Не менее ${criteria.minPixelHeight} px`,
      ...fields(matrix ? [] : ['resolutionWidth', 'resolutionHeight']),
    },
    {
      id: 'module',
      label: 'Минимальная ширина модуля',
      status:
        moduleMinimum > 0
          ? check(barcode.moduleWidth + 1e-10 < moduleMinimum, true)
          : 'NOT_APPLICABLE',
      actual: `${(barcode.moduleWidth * 1000).toFixed(3)} мм`,
      required:
        moduleMinimum > 0
          ? `Не менее ${(moduleMinimum * 1000).toFixed(3)} мм${useMap ? ' по применимой карте чтения' : ''}`
          : 'Дополнительное ограничение не задано; используется PPM',
      ...fields([
        ...(source.minModuleWidth !== null ? ['minModuleWidth' as const] : []),
        ...(tableModule !== null && tableModule !== undefined ? ['fovTable' as const] : []),
        ...(useMap ? ['readingMapSymbologies' as const] : []),
      ]),
    },
    {
      id: 'format',
      label: 'Совместимость с типом штрихкода',
      status: capabilityCheck(capability),
      actual: CODE_NAMES[barcode.symbology ?? 'code128'],
      required:
        capability === null
          ? 'Поддержка не подтверждена'
          : capability
            ? 'Поддерживается'
            : 'Не поддерживается',
      ...fields([`supportedCodes.${barcode.symbology ?? 'code128'}`]),
    },
    {
      id: 'inverse',
      label: 'Поддержка инверсной маркировки',
      status: barcode.inverted ? capabilityCheck(source.supportsInverse) : 'NOT_APPLICABLE',
      actual: barcode.inverted ? 'Инверсная маркировка' : 'Обычная полярность',
      required: !barcode.inverted
        ? 'Неприменимо'
        : source.supportsInverse === null
          ? 'Поддержка не подтверждена'
          : source.supportsInverse
            ? 'Поддерживается'
            : 'Не поддерживается',
      ...fields(barcode.inverted ? ['supportsInverse'] : []),
    },
    {
      id: 'multicode',
      label: 'Возможности множественного считывания',
      status: 'NOT_APPLICABLE',
      actual: 'Один код',
      required: 'MultiCode не требуется',
      fields: [],
      missing: [],
    },
  ]
  if (barcode.marking && !barcode.marking.valid)
    checks.push({
      id: 'marking',
      label: 'Корректность маркировки',
      status: 'FAIL',
      actual: barcode.marking.error ?? 'Некорректная маркировка',
      fields: [],
      missing: [],
    })
  if (!barcode.surfaceFits)
    checks.push({
      id: 'surface',
      label: 'Размещение на контейнере',
      status: 'FAIL',
      actual: 'Маркировка или свободные зоны выходят за поверхность',
      fields: [],
      missing: [],
    })
  for (const item of checks) {
    const kinds = item.fields.map((key) => specificationSource(source, key).kind)
    item.source = kinds.includes('assumption')
      ? 'assumption'
      : kinds.includes('unknown')
        ? 'unknown'
        : kinds.includes('measured')
          ? 'measured'
          : kinds.length
            ? 'datasheet'
            : undefined
  }
  const result: PairResult = {
    checks,
    scannerId: source.id,
    barcodeId: barcode.id,
    containerId: barcode.containerId,
    geometry,
    optical,
    compatibility,
    distance: distance(source.position, barcode.center),
    angle,
    pixelWidth,
    pixelHeight,
    pixelsPerModule,
    status,
    eligible: false,
    preliminaryEligible: false,
    preliminaryVerdict: 'UNKNOWN',
    assumptionBased: false,
    unverifiedSpecifications: [],
    geometricPass: geometry.status === 'VISIBLE',
    dataStatus,
    pixelsPerModuleX,
    pixelsPerModuleY,
    value: '',
    symbology: barcode.symbology ?? 'code128',
    marginal:
      geometry.status === 'VISIBLE' &&
      optical.status === 'PASS' &&
      ((!useMap && pixelsPerModule < ppmThreshold * 1.15) ||
        angle > maxAngle * 0.85 ||
        (source.maxDistance !== null && farthestDistance > source.maxDistance * 0.9) ||
        (source.minDistance !== null && nearestDistance < source.minDistance * 1.1)),
    reason: '',
    inFrame,
    visibleSamples,
    projectedCorners,
    projectedFramePolygon,
    cameraDepth: toCamera(barcode.center, source).z,
    frameCount: 0,
    verdict: 'UNKNOWN',
    ppmThreshold,
    ppmThresholdAssumed: ppmThresholdAssumed && !useMap,
    side: barcode.side ?? 'front',
  }
  updateOutcome(result, source)
  return result
}
export function evaluatePair(
  source: Scanner,
  barcode: BarcodeGeometry,
  obstacles: BoxObstacle[],
  criteria: Criteria,
): PairResult {
  const scanner = resolveScanner(source, [])
  return evaluatePairCalibrated(scanner, barcode, obstacles, criteria, calibrateScanner(scanner))
}

type PairEvaluator = (
  scanner: Scanner,
  barcode: BarcodeGeometry,
  obstacles: BoxObstacle[],
  criteria: Criteria,
  calibrated: () => CalibratedScanner | null,
) => PairResult

function evaluateSceneWith(
  config: SceneConfig,
  evaluate: PairEvaluator,
  geometry: SceneGeometry = buildSceneGeometry(config),
): PairResult[] {
  const labels = new Map(config.barcodes.map((barcode) => [barcode.id, barcode]))
  return resolveScanners(config).flatMap((scanner) => {
    let calibration: CalibratedScanner | null | undefined
    const calibrated = () => {
      if (calibration === undefined) calibration = calibrateScanner(scanner)
      return calibration
    }
    const results = geometry.barcodes.map((barcode) =>
      evaluate(scanner, barcode, geometry.obstacles, config.criteria, calibrated),
    )
    const frameCount = results.filter(
      (result) =>
        (result.geometry.status === 'VISIBLE' || result.geometry.status === 'PARTIALLY_VISIBLE') &&
        result.visibleSamples > 0 &&
        result.angle < 90 &&
        labels.get(result.barcodeId)?.enabled,
    ).length
    for (const result of results) {
      result.value = labels.get(result.barcodeId)?.value ?? ''
      result.frameCount = frameCount
      if (scanner.enabled && result.status !== 'disabled' && frameCount > 1) {
        const failures: string[] = []
        const unknowns: string[] = []
        if (scanner.supportsMulticode === false)
          failures.push(
            `${frameCount} этикеток в кадре; MultiCode не поддерживается (лимит 1). Отдельный код может быть прочитан, состав полного набора не подтверждён`,
          )
        else if (scanner.supportsMulticode === null)
          unknowns.push('Паспортная поддержка MultiCode для нескольких этикеток в кадре неизвестна')
        if (scanner.maxCodes !== null && frameCount > scanner.maxCodes)
          failures.push(
            `${frameCount} этикеток в кадре при лимите MultiCode ${scanner.maxCodes}; считывание всего кадра не гарантируется`,
          )
        else if (scanner.maxCodes === null && scanner.supportsMulticode !== false)
          unknowns.push('Паспортный лимит кодов в кадре неизвестен')
        const frameCompatibility = category(failures, unknowns)
        const multiKeys: SpecificationKey[] = [
          'supportsMulticode',
          ...(scanner.supportsMulticode !== false ? ['maxCodes' as const] : []),
        ]
        const kinds = multiKeys.map((key) => specificationSource(scanner, key).kind)
        result.checks = (result.checks ?? []).map((item) =>
          item.id === 'multicode'
            ? {
                id: 'multicode',
                label: 'Возможности множественного считывания',
                status: frameCompatibility.status,
                actual: `${frameCount} физических этикеток в кадре`,
                required: `MultiCode: ${scanner.supportsMulticode === null ? 'неизвестно' : scanner.supportsMulticode ? 'поддерживается' : 'не поддерживается'}; лимит ${scanner.maxCodes ?? '?'}`,
                fields: multiKeys,
                missing: multiKeys.filter((key) => scanner[key as keyof Scanner] === null),
                source: kinds.includes('assumption')
                  ? 'assumption'
                  : kinds.includes('unknown')
                    ? 'unknown'
                    : kinds.includes('measured')
                      ? 'measured'
                      : 'datasheet',
              }
            : item,
        )
        result.compatibility = {
          status:
            result.compatibility.status === 'FAIL' || frameCompatibility.status === 'FAIL'
              ? 'FAIL'
              : result.compatibility.status === 'UNKNOWN' || frameCompatibility.status === 'UNKNOWN'
                ? 'UNKNOWN'
                : 'PASS',
          reasons: [...result.compatibility.reasons, ...frameCompatibility.reasons],
        }
        if (unknowns.length) result.dataStatus = 'incomplete'
      }
      updateOutcome(result, scanner)
    }
    return results
  })
}

/** A pure evaluation on every call, suitable for independent scenes and exports. */
export function evaluateScene(config: SceneConfig): PairResult[] {
  return evaluateSceneWith(config, (scanner, barcode, obstacles, criteria, calibrated) =>
    evaluatePairCalibrated(scanner, barcode, obstacles, criteria, calibrated()),
  )
}

// Store validation structurally shares unchanged nested fields. Display-only fields
// never affect projection, occlusion or decoder eligibility.
function sameScannerInputs(a: Scanner, b: Scanner): boolean {
  const visual = new Set<keyof Scanner>(['name', 'color', 'showFrustum'])
  return (Object.keys(a) as (keyof Scanner)[]).every((key) => visual.has(key) || a[key] === b[key])
}

/** Cache the previous immutable scene. Callers must replace edited input objects. */
export function createSceneEvaluator(): (config: SceneConfig) => PairResult[] {
  const selectGeometry = createGeometrySelector()
  let previousConfig: SceneConfig | undefined
  let previousGeometry: SceneGeometry | undefined
  let lastResult: PairResult[] = []
  type Entry = {
    scanner: Scanner
    stand: SceneConfig['stands'][number] | undefined
    barcode: BarcodeGeometry
    result: PairResult
  }
  let previous = new Map<string, Map<string, Entry>>()
  return (config) => {
    const geometry = selectGeometry(config)
    if (
      previousConfig &&
      previousGeometry === geometry &&
      previousConfig.scanners === config.scanners &&
      previousConfig.criteria === config.criteria
    )
      return lastResult
    if (
      !previousConfig ||
      previousGeometry?.obstacles !== geometry.obstacles ||
      previousConfig.criteria !== config.criteria
    )
      previous = new Map()
    const sources = new Map(config.scanners.map((scanner) => [scanner.id, scanner]))
    const stands = new Map(config.stands.map((stand) => [stand.id, stand]))
    const next = new Map<string, Map<string, Entry>>()
    const reusableScanners = new Map<string, boolean>()
    for (const scanner of config.scanners) {
      const prior = previous.get(scanner.id)?.values().next().value as Entry | undefined
      reusableScanners.set(scanner.id, !!prior && sameScannerInputs(prior.scanner, scanner))
    }
    const result = evaluateSceneWith(
      config,
      (scanner, barcode, obstacles, criteria, calibrated) => {
        const source = sources.get(scanner.id)!
        const stand = source.mountId ? stands.get(source.mountId) : undefined
        const cached = previous.get(scanner.id)?.get(barcode.id)
        const pair =
          cached &&
          reusableScanners.get(scanner.id) &&
          cached.stand === stand &&
          cached.barcode === barcode
            ? cached.result
            : evaluatePairCalibrated(scanner, barcode, obstacles, criteria, calibrated())
        let scannerEntries = next.get(scanner.id)
        if (!scannerEntries) next.set(scanner.id, (scannerEntries = new Map()))
        scannerEntries.set(barcode.id, { scanner: source, stand, barcode, result: pair })
        // Frame-wide MultiCode rules mutate the result, never the cached pair.
        return { ...pair }
      },
      geometry,
    )
    previous = next
    previousConfig = config
    previousGeometry = geometry
    lastResult = result
    return result
  }
}

export function bestResult(results: PairResult[], barcodeId: string): PairResult | undefined {
  const ranking: Record<VisibilityStatus, number> = {
    visible: 6,
    unknown_optics: -1,
    invalid_marking: -1,
    disabled: -2,
    out_of_focus: 3,
    module_too_small: 4,
    partially_visible: 5,
    too_small: 4,
    out_of_distance: 3,
    invalid_angle: 2,
    occluded: 1,
    out_of_fov: 0,
  }
  return results
    .filter((result) => result.barcodeId === barcodeId)
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        Number(b.preliminaryEligible) - Number(a.preliminaryEligible) ||
        ranking[b.status] - ranking[a.status] ||
        b.pixelsPerModule - a.pixelsPerModule,
    )[0]
}

export function summarize(
  results: PairResult[],
  containers: Pick<ContainerItem, 'id'>[],
  redundancyTarget = 2,
  coverageMode: SceneConfig['criteria']['coverageMode'] = 'sufficient',
) {
  const unique = [...new Set(containers.map((item) => item.id))]
  const byContainer = unique.map((id) => {
    const pairs = results.filter((result) => result.containerId === id)
    const scannerIds = [
      ...new Set(pairs.filter((result) => result.eligible).map((result) => result.scannerId)),
    ]
    const sideA = pairs
      .filter((pair) => pair.eligible && pair.side === 'left')
      .map((pair) => pair.scannerId)
    const sideB = pairs
      .filter((pair) => pair.eligible && pair.side === 'right')
      .map((pair) => pair.scannerId)
    const twoSideRedundant = sideA.some((a) => sideB.some((b) => a !== b))
    const satisfiesMode = (items: PairResult[]) =>
      coverageMode === 'two_sides'
        ? items.some(
            (a) =>
              a.side === 'left' &&
              items.some((b) => b.side === 'right' && a.scannerId !== b.scannerId),
          )
        : items.length > 0
    const active = pairs.filter((pair) => pair.status !== 'disabled')
    const confirmed = satisfiesMode(active.filter((pair) => pair.eligible))
    const possible = satisfiesMode(active.filter((pair) => pair.verdict !== 'FAIL'))
    const preliminaryCovered = satisfiesMode(active.filter((pair) => pair.preliminaryEligible))
    return {
      id,
      scannerIds,
      covered: confirmed,
      redundant: scannerIds.length >= redundancyTarget,
      geometricCovered: pairs.some((result) => result.geometry.status === 'VISIBLE'),
      twoSideRedundant,
      preliminaryCovered,
      availableOpticsCovered: satisfiesMode(
        active.filter(
          (pair) =>
            pair.geometricPass &&
            pair.optical.status !== 'FAIL' &&
            pair.checks?.some(
              (check) =>
                ['ppm', 'module', 'distance', 'focus', 'angle'].includes(check.id) &&
                check.status === 'PASS',
            ),
        ),
      ),
      unconfirmed: !confirmed && possible,
      failed: !confirmed && !possible,
    }
  })
  const covered = byContainer.filter((item) => item.covered).length
  return {
    covered,
    availableOpticsCovered: byContainer.filter((item) => item.availableOpticsCovered).length,
    preliminaryCovered: byContainer.filter((item) => item.preliminaryCovered).length,
    unconfirmed: byContainer.filter((item) => item.unconfirmed).length,
    failed: byContainer.filter((item) => item.failed).length,
    total: unique.length,
    passed:
      unique.length > 0 &&
      byContainer.every((item) =>
        coverageMode === 'two_sides' ? item.twoSideRedundant : item.covered,
      ),
    redundant: byContainer.filter((item) => item.redundant).length,
    redundancyPassed: unique.length > 0 && byContainer.every((item) => item.redundant),
    geometricCovered: byContainer.filter((item) => item.geometricCovered).length,
    marginal: results.some((result) => result.eligible && result.marginal),
    best: unique.map((id) => {
      const pairs = results.filter((result) => result.containerId === id)
      return pairs.sort(
        (a, b) =>
          Number(b.eligible) - Number(a.eligible) ||
          Number(b.preliminaryEligible) - Number(a.preliminaryEligible) ||
          b.pixelsPerModule - a.pixelsPerModule,
      )[0]
    }),
    byContainer,
    twoSideRedundant: byContainer.filter((item) => item.twoSideRedundant).length,
  }
}
export type CalculationResult = PairResult
export type CoverageResult = ReturnType<typeof summarize>
export function aggregateContainerResults(
  config: Pick<SceneConfig, 'containers' | 'criteria' | 'barcodes'>,
  results: PairResult[],
) {
  return config.containers.items.map((container) => {
    const pairs = results.filter((result) => result.containerId === container.id)
    const scannerIds = [
      ...new Set(pairs.filter((result) => result.eligible).map((result) => result.scannerId)),
    ]
    const labels = config.barcodes.filter((label) => label.containerId === container.id)
    const passing = pairs.filter((pair) => pair.eligible)
    const sideScanners = (side: string) => [
      ...new Set(
        passing
          .filter((pair) =>
            labels.some((label) => label.id === pair.barcodeId && label.side === side),
          )
          .map((pair) => pair.scannerId),
      ),
    ]
    const sideAScanners = sideScanners('left'),
      sideBScanners = sideScanners('right')
    const twoSideRedundant = sideAScanners.some((a) => sideBScanners.some((b) => b !== a))
    return {
      containerId: container.id,
      name: container.name,
      barcodeCount: labels.length,
      uniqueValues: [...new Set(labels.map((label) => label.value))],
      scannerIds,
      covered:
        config.criteria.coverageMode === 'two_sides' ? twoSideRedundant : scannerIds.length > 0,
      redundant: scannerIds.length >= config.criteria.redundancyTarget,
      geometricCovered: pairs.some((result) => result.geometry.status === 'VISIBLE'),
      redundancyTarget: config.criteria.redundancyTarget,
      sideA: sideAScanners.length > 0,
      sideB: sideBScanners.length > 0,
      sideAScanners,
      sideBScanners,
      twoSideRedundant,
      meetsCoverageMode:
        config.criteria.coverageMode === 'two_sides' ? twoSideRedundant : scannerIds.length > 0,
      reasons: scannerIds.length ? [] : [...new Set(pairs.map((pair) => pair.reason))],
    }
  })
}
export function comparePresets(
  config: SceneConfig,
  template?: Scanner,
  counts: number[] = [config.scanners.length],
  layout: import('../types/config').LayoutKind = 'left',
) {
  return [...new Set(counts)].map((count) => {
    const preset = {
      ...config,
      ...createLayout(config, { count, layout, distance: 1.75 }, template),
    }
    return {
      count,
      ...summarize(
        evaluateScene(preset),
        config.containers.items,
        config.criteria.redundancyTarget,
      ),
    }
  })
}
