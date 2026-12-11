import type { SceneConfig } from '../types/config'
import { summarize, type PairResult } from './visibility'

export type CoverageAnalysisMode = 'all' | 'selected'
export type VisualStatus = 'pass' | 'review' | 'fail' | 'outside' | 'unavailable'
export type CoverageVerdict = 'pass' | 'review' | 'fail'
export type ContainerVerdict = ReadonlyMap<string, CoverageVerdict>
export const COVERAGE_VERDICTS: Record<CoverageVerdict, string> = {
  pass: 'Конфигурация подходит по расчётным критериям',
  review: 'Требуется уточнение',
  fail: 'Конфигурация не подходит',
}
export const COVERAGE_STYLES: Record<VisualStatus, { color: string; icon: string; label: string }> =
  {
    pass: { color: '#24a57a', icon: '✓', label: 'Проходит' },
    review: { color: '#d49b24', icon: '?', label: 'Требует проверки' },
    fail: { color: '#e26762', icon: '×', label: 'Не проходит' },
    outside: { color: '#9aa5b6', icon: '○', label: 'Вне поля зрения' },
    unavailable: { color: '#9aa5b6', icon: '○', label: 'Недоступно' },
  }

export function pairVisualStatus(pair?: PairResult): VisualStatus {
  if (!pair) return 'unavailable'
  if (pair.status === 'disabled') return 'unavailable'
  if (pair.geometry.status === 'OUT_OF_FOV') return 'outside'
  if (pair.geometry.status === 'BACK_FACING' || pair.geometry.status === 'OCCLUDED')
    return 'unavailable'
  if (pair.eligible && pair.verdict === 'PASS') return 'pass'
  if (pair.verdict === 'UNKNOWN') return 'review'
  return 'fail'
}

/** Surface outlines communicate geometry independently of read eligibility. */
export function geometryVisualStatus(pair?: PairResult): VisualStatus {
  if (!pair || pair.status === 'disabled') return 'unavailable'
  switch (pair.geometry.status) {
    case 'VISIBLE':
      return 'pass'
    case 'OUT_OF_FOV':
      return 'outside'
    case 'UNKNOWN':
      return 'unavailable'
    default:
      return 'fail'
  }
}

const bestRank = (pair: PairResult) =>
  pair.eligible
    ? 100 + (pair.marginal ? 0 : 20) + (pair.geometricPass ? 1 : 0)
    : pair.preliminaryEligible
      ? 90
      : pair.verdict === 'UNKNOWN' && pair.geometricPass
        ? 80
        : pair.verdict === 'UNKNOWN'
          ? 60
          : pair.geometry.status === 'VISIBLE'
            ? 40
            : pair.status === 'out_of_fov'
              ? 0
              : 10

const geometryRank = (pair: PairResult) => {
  if (pair.status === 'disabled') return -1
  const ranks: Record<PairResult['geometry']['status'], number> = {
    VISIBLE: 6,
    PARTIALLY_VISIBLE: 5,
    UNKNOWN: 4,
    OCCLUDED: 3,
    BACK_FACING: 2,
    OUT_OF_FOV: 1,
  }
  return ranks[pair.geometry.status]
}

const recommendationFor = (pair: PairResult) => {
  if (pair.status === 'disabled') return null
  if (pair.status === 'out_of_fov')
    return `Этикетка ${pair.barcodeId}: поверхность не пересекает поле зрения. Проверьте угол и положение; более широкий FOV может охватить большую область, но обычно уменьшает PPM.`
  if (pair.verdict === 'UNKNOWN' && /MultiCode|лимит кодов/i.test(pair.reason))
    return `Этикетка ${pair.barcodeId}: ${pair.reason}. Уточните MultiCode и лимит кодов в паспорте; перемещение может изменить состав кадра.`
  if (pair.verdict === 'UNKNOWN' && pair.ppmThresholdAssumed)
    return `Этикетка ${pair.barcodeId}: ${pair.reason}. Уточните паспортный порог PPM; изменение дистанции меняет компромисс между PPM и шириной охвата.`
  switch (pair.status) {
    case 'out_of_distance':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Проверьте другой рабочий диапазон или положение; расширение поля зрения может увеличить захват, но снизить PPM.`
    case 'too_small':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Рассмотрите оптику/сенсор с большим разрешением; уменьшение дистанции повышает PPM, но сужает охват сцены.`
    case 'out_of_focus':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Сверьте ГРИП модели и требуемый диапазон глубины.`
    case 'invalid_angle':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Проверьте допустимый угол установки и видимость всей поверхности.`
    case 'partially_visible':
    case 'occluded':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Проверьте взаимное расположение объектов и край кадра.`
    case 'module_too_small':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Сверьте минимальную ширину модуля с паспортом сканера.`
    case 'invalid_marking':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Исправьте параметры или физические размеры маркировки.`
    case 'unknown_optics':
      return `Этикетка ${pair.barcodeId}: ${pair.reason}. Уточните оптические параметры по паспорту сканера.`
    default:
      return pair.verdict === 'UNKNOWN'
        ? `Этикетка ${pair.barcodeId}: ${pair.reason}. Уточните неподтверждённые характеристики сканера по паспорту.`
        : `Этикетка ${pair.barcodeId}: ${pair.reason}. Проверьте требования декодера по паспорту.`
  }
}

export type CoverageAnalysis = {
  summary: ReturnType<typeof summarize>
  results: PairResult[]
  bestByBarcode: ReadonlyMap<string, PairResult>
  bestGeometryByBarcode: ReadonlyMap<string, PairResult>
  verdict: 'pass' | 'review' | 'fail'
  eligibleLabelCount: number
  recommendations: string[]
  containerVerdicts: ContainerVerdict
}

export function buildCoverageAnalysis(
  config: SceneConfig,
  results: PairResult[],
  mode: CoverageAnalysisMode,
  scannerId: string | null,
): CoverageAnalysis {
  const activeScannerIds = new Set(
    config.scanners.filter((scanner) => scanner.enabled).map((s) => s.id),
  )
  const selectedIsActive =
    mode === 'selected' && scannerId !== null && activeScannerIds.has(scannerId)
  const filtered = results.filter(
    (pair) =>
      activeScannerIds.has(pair.scannerId) &&
      (mode === 'all' || (selectedIsActive && pair.scannerId === scannerId)),
  )
  const summary = summarize(
    filtered,
    config.containers.items,
    config.criteria.redundancyTarget,
    config.criteria.coverageMode,
  )
  const bestByBarcode = new Map<string, PairResult>()
  const bestGeometryByBarcode = new Map<string, PairResult>()
  const pairsByContainer = new Map<string, PairResult[]>()
  for (const pair of filtered) {
    const containerBucket = pairsByContainer.get(pair.containerId) ?? []
    containerBucket.push(pair)
    pairsByContainer.set(pair.containerId, containerBucket)
    const previous = bestByBarcode.get(pair.barcodeId)
    if (
      !previous ||
      bestRank(pair) > bestRank(previous) ||
      (bestRank(pair) === bestRank(previous) && pair.pixelsPerModule > previous.pixelsPerModule)
    )
      bestByBarcode.set(pair.barcodeId, pair)
    const previousGeometry = bestGeometryByBarcode.get(pair.barcodeId)
    if (!previousGeometry || geometryRank(pair) > geometryRank(previousGeometry))
      bestGeometryByBarcode.set(pair.barcodeId, pair)
  }

  const labelsByContainer = new Map<string, (typeof config.barcodes)[number][]>()
  for (const barcode of config.barcodes) {
    const bucket = labelsByContainer.get(barcode.containerId) ?? []
    bucket.push(barcode)
    labelsByContainer.set(barcode.containerId, bucket)
  }
  const verdictEntries: [string, CoverageVerdict][] = config.containers.items.map((container) => {
    const labels = labelsByContainer.get(container.id) ?? []
    const pairs = pairsByContainer.get(container.id) ?? []
    const eligible = pairs.filter((pair) => pair.eligible)
    const unknown = pairs.filter((pair) => pair.verdict === 'UNKNOWN')
    const eligibleIds = [...new Set(eligible.map((pair) => pair.scannerId))]
    const covered = eligibleIds.length > 0
    const possiblePairs = [...eligible, ...unknown]
    const possible =
      config.criteria.coverageMode === 'two_sides'
        ? possiblePairs.some(
            (a) =>
              a.side === 'left' &&
              possiblePairs.some((b) => b.side === 'right' && b.scannerId !== a.scannerId),
          )
        : possiblePairs.length > 0
    const actualTwoSides = eligible.some(
      (a) =>
        a.side === 'left' &&
        eligible.some((b) => b.side === 'right' && b.scannerId !== a.scannerId),
    )
    const actual = config.criteria.coverageMode === 'two_sides' ? actualTwoSides : covered
    const verdict = actual ? 'pass' : labels.length > 0 && possible ? 'review' : 'fail'
    return [container.id, verdict]
  })
  const containerVerdicts = new Map(verdictEntries)

  const hasScene =
    config.containers.items.length > 0 && config.barcodes.some((barcode) => barcode.enabled)
  const allPass = hasScene && [...containerVerdicts.values()].every((item) => item === 'pass')
  const allPossible = hasScene && [...containerVerdicts.values()].every((item) => item !== 'fail')
  const verdict = allPass ? 'pass' : allPossible ? 'review' : 'fail'
  const recommendations: string[] = []
  const summaryByContainer = new Map(summary.byContainer.map((item) => [item.id, item]))
  for (const container of config.containers.items) {
    const containerSummary = summaryByContainer.get(container.id)
    const labels = labelsByContainer.get(container.id) ?? []
    const containerPairs = pairsByContainer.get(container.id) ?? []
    if (!labels.length) {
      recommendations.push(
        `Контейнер ${container.id}: добавьте и разместите этикетку для проверки покрытия.`,
      )
      continue
    }
    if (config.criteria.coverageMode === 'two_sides' && !containerSummary?.twoSideRedundant) {
      const eligibleBySide = (side: string) =>
        new Set(
          containerPairs
            .filter((pair) => pair.side === side && pair.eligible)
            .map((pair) => pair.scannerId),
        )
      const front = eligibleBySide('left')
      const right = eligibleBySide('right')
      if (
        front.size &&
        right.size &&
        ![...front].some((id) => [...right].some((other) => id !== other))
      ) {
        recommendations.push(
          `Контейнер ${container.id}. Один сканер ${[...front][0]} покрывает обе стороны. Для режима «Слева и справа» разместите второй сканер и проверьте независимое покрытие.`,
        )
      } else {
        const missingSides = new Set<string>()
        if (!front.size) missingSides.add('left')
        if (!right.size) missingSides.add('right')
        const labelSides = new Set(labels.map((label) => label.side))
        if (!front.size && !labelSides.has('left'))
          recommendations.push(
            `Контейнер ${container.id}. Проверьте этикетку слева для режима «Слева и справа».`,
          )
        if (!right.size && !labelSides.has('right'))
          recommendations.push(
            `Контейнер ${container.id}. Проверьте этикетку справа для режима «Слева и справа».`,
          )
        for (const label of labels.filter((item) => missingSides.has(item.side))) {
          const pair = bestByBarcode.get(label.id)
          if (pair && pair.verdict !== 'PASS') {
            const text = recommendationFor(pair)
            if (text) recommendations.push(text)
          }
        }
      }
      continue
    }
    if (containerVerdicts.get(container.id) === 'pass') continue
    for (const label of labels) {
      const pair = bestByBarcode.get(label.id)
      if (pair && pair.verdict !== 'PASS') {
        const text = recommendationFor(pair)
        if (text) recommendations.push(text)
      }
    }
  }
  const deduplicated = [...new Set(recommendations)]

  return {
    summary,
    results: filtered,
    bestByBarcode,
    bestGeometryByBarcode,
    verdict,
    eligibleLabelCount: new Set(
      filtered.filter((pair) => pair.eligible).map((pair) => pair.barcodeId),
    ).size,
    recommendations: deduplicated,
    containerVerdicts,
  }
}
