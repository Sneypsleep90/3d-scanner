import type {
  ContainerItem,
  CalibratedScanner,
  Criteria,
  SceneConfig,
  Scanner,
  Vec3,
  VisibilityStatus,
  BarcodeSide,
} from '../types/config'
import { createLayout } from '../store/defaults'
import { calibrateScanner, missingSpecifications } from './calibration'
import { tableOptics } from './tableOptics'
import { resolveScanners } from './mounts'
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
  insideFov,
  intersectSegmentBox,
  normalize,
  projectPixel,
  scale,
  sub,
  toCamera,
} from './math'

export type PairResult = {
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

function evaluatePairCalibrated(
  source: Scanner,
  barcode: BarcodeGeometry,
  obstacles: BoxObstacle[],
  criteria: Criteria,
  scanner: CalibratedScanner | null,
): PairResult {
  const ppmThreshold = source.minPixelsPerModule ?? criteria.minPixelsPerModule
  const ppmThresholdAssumed = source.minPixelsPerModule === null
  const maxAngle = Math.min(criteria.maxAngle, source.maxReadAngle ?? criteria.maxAngle)
  const knownDecoderFailure =
    source.supportedCodes[barcode.symbology ?? 'code128'] === false ||
    (barcode.inverted && source.supportsInverse === false)
  if (!scanner)
    return {
      scannerId: source.id,
      barcodeId: barcode.id,
      containerId: barcode.containerId,
      distance: distance(source.position, barcode.center),
      angle: degrees(
        Math.acos(
          Math.max(
            -1,
            Math.min(1, dot(barcode.normal, normalize(sub(source.position, barcode.center)))),
          ),
        ),
      ),
      pixelWidth: 0,
      pixelHeight: 0,
      pixelsPerModule: 0,
      pixelsPerModuleX: 0,
      pixelsPerModuleY: 0,
      status: source.enabled && barcode.enabled !== false ? 'unknown_optics' : 'disabled',
      eligible: false,
      geometricPass: false,
      marginal: false,
      reason:
        source.enabled && barcode.enabled !== false
          ? knownDecoderFailure
            ? 'Тип или инверсия маркировки не поддерживается сканером; оптика не калибрована'
            : 'Не заданы разрешение, поле зрения или рабочая дистанция'
          : 'Этикетка или сканер отключены',
      inFrame: false,
      visibleSamples: 0,
      projectedCorners: [],
      projectedFramePolygon: [],
      cameraDepth: 0,
      frameCount: 0,
      dataStatus: 'incomplete',
      value: '',
      symbology: barcode.symbology ?? 'code128',
      verdict:
        source.enabled && barcode.enabled !== false && !knownDecoderFailure ? 'UNKNOWN' : 'FAIL',
      ppmThreshold,
      ppmThresholdAssumed,
      side: barcode.side ?? 'front',
    }
  const cameraCorners = barcode.corners.map((corner) => toCamera(corner, scanner))
  const clipped = clipToFrustum(cameraCorners, scanner.horizontalFov, scanner.verticalFov)
  const table = source.fovSource === 'table' ? tableOptics(source, cameraCorners) : null
  const inFrame = clipped.length >= 3 && (!table || table.missing || table.intersects)
  const allInside =
    cameraCorners.every((corner) => insideFov(corner, scanner)) && (!table || table.full)
  const angle = degrees(
    Math.acos(
      Math.max(
        -1,
        Math.min(1, dot(barcode.normal, normalize(sub(scanner.position, barcode.center)))),
      ),
    ),
  )
  const projectedCorners = cameraCorners.every((corner) => corner.z > 1e-5)
    ? cameraCorners.map((corner) => projectPixel(corner, scanner))
    : []
  const projectedFramePolygon =
    inFrame && clipped.length >= 3
      ? clipped.map((point) => {
          const pixel = projectPixel(point, scanner)
          return {
            x: Math.max(0, Math.min(scanner.resolutionWidth, pixel.x)),
            y: Math.max(0, Math.min(scanner.resolutionHeight, pixel.y)),
          }
        })
      : []
  // Use the shorter opposite edge: perspective foreshortening must not be hidden by a bounding box.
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
  const pixelsPerModuleX = minimumPixelsPerModule(
    cameraCorners,
    scanner,
    barcode.width,
    barcode.height,
    barcode.moduleWidth,
  )
  const pixelsPerModuleY = minimumPixelsPerModule(
    [cameraCorners[0]!, cameraCorners[3]!, cameraCorners[2]!, cameraCorners[1]!],
    scanner,
    barcode.height,
    barcode.width,
    barcode.moduleWidth,
  )
  const matrix = barcode.symbology === 'qr' || barcode.symbology === 'datamatrix'
  const pixelsPerModule = matrix ? Math.min(pixelsPerModuleX, pixelsPerModuleY) : pixelsPerModuleX
  const samples: Vec3[] = [
    barcode.center,
    ...barcode.corners,
    ...barcode.corners.map((corner, i) => scale(add(corner, barcode.corners[(i + 1) % 4]!), 0.5)),
  ]
  const blockers = obstacles.filter(
    (obstacle) =>
      obstacle.id !== barcode.containerId &&
      obstacle.id !== `container:${barcode.containerId}` &&
      obstacle.id !== `stand:${scanner.mountId}` &&
      obstacle.id !== `stand-base:${scanner.mountId}`,
  )
  const blockerCounts = new Map<string, number>()
  let visibleSamples = 0
  for (const point of samples) {
    const blocker = blockers.find((obstacle) =>
      intersectSegmentBox(scanner.position, point, obstacle),
    )
    if (blocker) blockerCounts.set(blocker.id, (blockerCounts.get(blocker.id) ?? 0) + 1)
    else visibleSamples += 1
  }
  const distances = barcode.corners.map((corner) => distance(scanner.position, corner))
  const u = normalize(sub(barcode.corners[1], barcode.corners[0]))
  const v = normalize(sub(barcode.corners[3], barcode.corners[0]))
  const toScanner = sub(scanner.position, barcode.center)
  const closestPoint = add(
    barcode.center,
    add(
      scale(u, Math.max(-barcode.width / 2, Math.min(barcode.width / 2, dot(toScanner, u)))),
      scale(v, Math.max(-barcode.height / 2, Math.min(barcode.height / 2, dot(toScanner, v)))),
    ),
  )
  const nearestDistance = distance(scanner.position, closestPoint)
  const farthestDistance = Math.max(...distances)
  const obstacleDescription = () =>
    [...blockerCounts]
      .map(([id, count]) => {
        const type = id.startsWith('container:')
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
  const moduleMinimum = Math.max(source.minModuleWidth ?? 0, table?.minModule ?? 0)
  const nearDepth = Math.min(...cameraCorners.map((corner) => corner.z))
  const farDepth = Math.max(...cameraCorners.map((corner) => corner.z))
  let status: VisibilityStatus = 'visible'
  let reason = 'Все геометрические и оптические критерии соблюдены'
  if (barcode.enabled === false || !scanner.enabled) {
    status = 'disabled'
    reason = 'Этикетка или сканер отключены'
  } else if (barcode.marking && !barcode.marking.valid) {
    status = 'invalid_marking'
    reason = barcode.marking.error ?? 'Маркировка не проходит проверку'
  } else if (!inFrame) {
    status = 'out_of_fov'
    reason = 'Площадь кода не пересекает поле зрения'
  } else if (angle > maxAngle) {
    status = 'invalid_angle'
    reason = `Угол ${angle.toFixed(1)}° превышает допустимые ${maxAngle.toFixed(1)}°`
  } else if (visibleSamples === 0) {
    status = 'occluded'
    reason = `Все 9 контрольных лучей перекрыты: ${obstacleDescription() || 'геометрия сцены'}`
  } else if (!allInside || visibleSamples < samples.length || !barcode.surfaceFits) {
    status = 'partially_visible'
    reason = !barcode.surfaceFits
      ? 'Код или его защитное поле выходит за край контейнера'
      : !allInside
        ? source.fovSource === 'table'
          ? 'Площадь кода выходит за паспортное поле зрения на одной из глубин'
          : 'Один или несколько углов кода вне поля зрения'
        : visibleSamples < samples.length
          ? `Открыто ${visibleSamples} из 9 контрольных лучей; перекрытия: ${obstacleDescription()}`
          : `Открыто ${visibleSamples} из 9 контрольных лучей`
  } else if (nearestDistance < scanner.minDistance || farthestDistance > scanner.maxDistance) {
    status = 'out_of_distance'
    const violations = [
      ...(nearestDistance < scanner.minDistance ? ['слишком близко'] : []),
      ...(farthestDistance > scanner.maxDistance ? ['слишком далеко'] : []),
    ]
    reason = `Дистанция до площади ${(nearestDistance * 1000).toFixed(
      1,
    )}–${(farthestDistance * 1000).toFixed(1)} мм; допустимо ${(scanner.minDistance * 1000).toFixed(
      1,
    )}–${(scanner.maxDistance * 1000).toFixed(1)} мм (${violations.join('; ')})`
  } else if (
    (source.depthOfFieldNear !== null && nearDepth < source.depthOfFieldNear) ||
    (source.depthOfFieldFar !== null && farDepth > source.depthOfFieldFar)
  ) {
    status = 'out_of_focus'
    const focusViolations = [
      ...(source.depthOfFieldNear !== null && nearDepth < source.depthOfFieldNear
        ? ['ближе ближней границы']
        : []),
      ...(source.depthOfFieldFar !== null && farDepth > source.depthOfFieldFar
        ? ['дальше дальней границы']
        : []),
    ]
    reason = `Глубина резкости: участок кода ${(nearDepth * 1000).toFixed(1)}–${(
      farDepth * 1000
    ).toFixed(1)} мм; паспортная ГРИП ${
      source.depthOfFieldNear === null
        ? 'не задана'
        : `${(source.depthOfFieldNear * 1000).toFixed(1)} мм`
    }–${
      source.depthOfFieldFar === null
        ? 'не задана'
        : `${(source.depthOfFieldFar * 1000).toFixed(1)} мм`
    } (${focusViolations.join('; ')})`
  } else if (barcode.moduleWidth + 1e-10 < moduleMinimum) {
    status = 'module_too_small'
    reason = `Штрих ${(barcode.moduleWidth * 1000).toFixed(3)} мм меньше паспортного минимума ${(moduleMinimum * 1000).toFixed(3)} мм`
  } else if (pixelsPerModule < ppmThreshold || pixelHeight < criteria.minPixelHeight) {
    status = 'too_small'
    reason = `${pixelsPerModule.toFixed(2)} px/модуль при минимуме ${ppmThreshold.toFixed(2)}${ppmThresholdAssumed ? ' (инженерное допущение)' : ''}; высота ${pixelHeight.toFixed(0)} px при минимуме ${criteria.minPixelHeight.toFixed(0)} px`
  }
  const marginal =
    status === 'visible' &&
    (pixelsPerModule < ppmThreshold * 1.15 ||
      angle > maxAngle * 0.85 ||
      farthestDistance > scanner.maxDistance * 0.9 ||
      nearestDistance < scanner.minDistance * 1.1)
  const geometricPass = status === 'visible'
  const missing = missingSpecifications(source)
  if (table?.missing) missing.push('паспортная таблица на дистанции всей этикетки')
  const sourceConfirmed = source.dataSource === 'datasheet' && !!source.datasheetReference.trim()
  const dataStatus = missing.length ? 'incomplete' : sourceConfirmed ? 'confirmed' : 'unverified'
  const capability = source.supportedCodes[barcode.symbology ?? 'code128']
  let eligible = geometricPass
  if (eligible && missing.length) {
    eligible = false
    reason = `Нет паспортных данных: ${missing.join(', ')}`
  } else if (eligible && !sourceConfirmed) {
    eligible = false
    reason = 'Паспортные данные не подтверждены: доступна только геометрическая оценка'
  } else if (eligible && capability !== true) {
    eligible = false
    reason =
      capability === false
        ? 'Тип маркировки не поддерживается сканером'
        : 'Поддержка типа маркировки неизвестна'
  } else if (eligible && barcode.inverted && source.supportsInverse !== true) {
    eligible = false
    reason = 'Инверсные коды не поддерживаются или поддержка неизвестна'
  }
  if (geometricPass && knownDecoderFailure) {
    eligible = false
    reason =
      capability === false
        ? 'Тип маркировки не поддерживается сканером'
        : 'Инверсная маркировка не поддерживается сканером'
  }
  return {
    scannerId: scanner.id,
    barcodeId: barcode.id,
    containerId: barcode.containerId,
    distance: distance(scanner.position, barcode.center),
    angle,
    pixelWidth,
    pixelHeight,
    pixelsPerModule,
    status,
    eligible,
    geometricPass,
    dataStatus,
    pixelsPerModuleX,
    pixelsPerModuleY,
    value: '',
    symbology: barcode.symbology ?? 'code128',
    marginal,
    reason,
    inFrame,
    visibleSamples,
    projectedCorners,
    projectedFramePolygon,
    cameraDepth: toCamera(barcode.center, scanner).z,
    frameCount: 0,
    verdict: eligible ? 'PASS' : !geometricPass || knownDecoderFailure ? 'FAIL' : 'UNKNOWN',
    ppmThreshold,
    ppmThresholdAssumed,
    side: barcode.side ?? 'front',
  }
}

export function evaluatePair(
  source: Scanner,
  barcode: BarcodeGeometry,
  obstacles: BoxObstacle[],
  criteria: Criteria,
): PairResult {
  return evaluatePairCalibrated(source, barcode, obstacles, criteria, calibrateScanner(source))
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
        result.inFrame &&
        result.visibleSamples > 0 &&
        result.angle < 90 &&
        labels.get(result.barcodeId)?.enabled,
    ).length
    const capacity =
      scanner.supportsMulticode === true
        ? scanner.maxCodes
        : scanner.supportsMulticode === false
          ? 1
          : null
    for (const result of results) {
      result.value = labels.get(result.barcodeId)?.value ?? ''
      result.frameCount = frameCount
      if (!scanner.enabled) {
        result.eligible = false
        result.geometricPass = false
        result.reason = 'Сканер отключён'
        result.status = 'disabled'
        result.verdict = 'FAIL'
      } else if (result.geometricPass && (capacity === null || frameCount > capacity)) {
        result.eligible = false
        const capacityReason =
          capacity === null
            ? 'Паспортные данные MultiCode или лимита кодов неизвестны'
            : `${frameCount} этикеток в кадре при лимите MultiCode ${capacity}; считывание всего кадра не гарантируется`
        if (result.verdict === 'FAIL') result.reason += `; ${capacityReason}`
        else {
          result.verdict = capacity === null ? 'UNKNOWN' : 'FAIL'
          result.reason = capacityReason
        }
      }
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
      .filter((pair) => pair.eligible && pair.side === 'front')
      .map((pair) => pair.scannerId)
    const sideB = pairs
      .filter((pair) => pair.eligible && pair.side === 'right')
      .map((pair) => pair.scannerId)
    const twoSideRedundant = sideA.some((a) => sideB.some((b) => a !== b))
    return {
      id,
      scannerIds,
      covered: scannerIds.length > 0,
      redundant: scannerIds.length >= redundancyTarget,
      geometricCovered: pairs.some((result) => result.geometricPass),
      twoSideRedundant,
    }
  })
  const covered = byContainer.filter((item) => item.covered).length
  return {
    covered,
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
        (a, b) => Number(b.eligible) - Number(a.eligible) || b.pixelsPerModule - a.pixelsPerModule,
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
    const sideAScanners = sideScanners('front'),
      sideBScanners = sideScanners('right')
    const twoSideRedundant = sideAScanners.some((a) => sideBScanners.some((b) => b !== a))
    return {
      containerId: container.id,
      name: container.name,
      barcodeCount: labels.length,
      uniqueValues: [...new Set(labels.map((label) => label.value))],
      scannerIds,
      covered: scannerIds.length > 0,
      redundant: scannerIds.length >= config.criteria.redundancyTarget,
      geometricCovered: pairs.some((result) => result.geometricPass),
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
  layout: import('../types/config').LayoutKind = 'front',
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
