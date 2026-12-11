import type { DecoderReport } from '../decoder/reports'
import { BARCODE_SIDE_NAMES } from '../types/config'
import {
  CODE_NAMES,
  serializeConfig,
  type LayoutKind,
  type SavedConfiguration,
  type SceneConfig,
  type Scanner,
} from '../types/config'
import { compareConfigurations, equipmentCost, formatCost } from '../engine/comparison'
import { SOURCE_NAMES, specificationInfo } from '../engine/specifications'
import { calibrateScanner, specificationGaps } from '../engine/calibration'
import { resolveScanner } from '../engine/mounts'
import {
  aggregateContainerResults,
  STATUS_LABELS,
  summarize,
  type PairResult,
} from '../engine/visibility'
import { createLayout, LAYOUT_NAMES } from '../store/defaults'

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  )
const csvCell = (value: unknown) => {
  const text = String(value ?? '')
  const safe = /^\s*[=+\-@]|^[\t\r\n]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}
const confirmed = (result: PairResult) => result.eligible && result.dataStatus === 'confirmed'
const confirmedResults = (results: PairResult[]) =>
  results.map((result) =>
    result.eligible && !confirmed(result) ? { ...result, eligible: false } : result,
  )
const specification = (value: number | null, digits = 1, unit = '') =>
  value === null ? 'Неизвестно' : `${value.toFixed(digits)}${unit}`
const capability = (value: boolean | null) => (value === null ? 'Неизвестно' : value ? 'Да' : 'Нет')
const dataStatusName = (status: PairResult['dataStatus']) =>
  ({
    confirmed: 'Паспортные данные',
    unverified: 'Данные не подтверждены',
    incomplete: 'Данные неполные',
  })[status]

export function scannerDataSource(scanner: Scanner) {
  if (scanner.dataSource === 'demo') return 'Учебные данные'
  if (scanner.dataSource === 'missing') return 'Не заданы'
  return scanner.datasheetReference.trim() ? 'Паспорт / документация' : 'Паспорт без ссылки'
}

export function scannerMissingData(scanner: Scanner) {
  return specificationGaps(scanner)
}

export function createCsv(config: SceneConfig, results: PairResult[]) {
  const scanners = new Map(config.scanners.map((scanner) => [scanner.id, scanner]))
  const labels = new Map(config.barcodes.map((label) => [label.id, label]))
  const containers = new Map(config.containers.items.map((container) => [container.id, container]))
  const rows: unknown[][] = [
    [
      'Сканер ID',
      'Сканер',
      'Модель',
      'Контейнер ID',
      'Контейнер',
      'Этикетка ID',
      'Значение',
      'Формат',
      'Дистанция, мм',
      'Угол, °',
      'Ширина, px',
      'Высота, px',
      'px/модуль',
      'px/модуль X',
      'px/модуль Y',
      'Кодов в кадре',
      'Статус',
      'Расчётный допуск',
      'Геометрическая оценка',
      'Достоверность данных',
      'Источник данных',
      'Паспорт / ссылка',
      'Недостающие данные',
      'Причина',
      'Сторона LEFT/RIGHT',
      'Итог PASS/FAIL/UNKNOWN',
      'Порог PPM',
      'Порог является допущением',
      'Попадание в кадр',
      'Открытые лучи из 9',
      'Геометрическая видимость',
      'Причина геометрии',
      'Оптическая пригодность',
      'Причины оптики',
      'Совместимость',
      'Причины совместимости',
      'Предварительный итог',
      'Результат основан на допущениях',
      'Независимые критерии',
    ],
  ]
  for (const result of results) {
    const scanner = scanners.get(result.scannerId)
    const label = labels.get(result.barcodeId)
    const metric = (value: number, digits = 0) =>
      result.projectedCorners.length !== 4 ? 'Неизвестно' : value.toFixed(digits)
    rows.push([
      result.scannerId,
      scanner?.name ?? result.scannerId,
      scanner?.model ?? 'Неизвестно',
      result.containerId,
      containers.get(result.containerId)?.name ?? result.containerId,
      result.barcodeId,
      label?.value ?? result.value,
      label ? CODE_NAMES[label.symbology] : result.symbology,
      (result.distance * 1000).toFixed(0),
      result.angle.toFixed(1),
      metric(result.pixelWidth),
      metric(result.pixelHeight),
      metric(result.pixelsPerModule, 2),
      metric(result.pixelsPerModuleX, 2),
      metric(result.pixelsPerModuleY, 2),
      result.frameCount,
      result.status,
      confirmed(result) ? 'Да' : 'Нет',
      result.geometricPass ? 'Да' : 'Нет',
      dataStatusName(result.dataStatus),
      scanner ? scannerDataSource(scanner) : 'Не заданы',
      scanner?.datasheetReference ?? '',
      [...new Set((result.checks ?? []).flatMap((check) => check.missing))]
        .map((key) => specificationInfo(key).label)
        .join(', '),
      result.reason,
      BARCODE_SIDE_NAMES[result.side],
      result.verdict,
      result.checks?.find((check) => check.id === 'ppm')?.status === 'NOT_APPLICABLE'
        ? 'NOT_APPLICABLE: карта чтения'
        : result.ppmThreshold,
      result.ppmThresholdAssumed ? 'Да' : 'Нет',
      result.inFrame ? 'Да' : 'Нет',
      result.visibleSamples,
      result.geometry.status,
      result.geometry.reason,
      result.optical.status,
      result.optical.reasons.join('; '),
      result.compatibility.status,
      result.compatibility.reasons.join('; '),
      result.preliminaryVerdict,
      result.assumptionBased ? 'Да' : 'Нет',
      (result.checks ?? [])
        .map(
          (check) =>
            `${check.label}: ${check.status}; получено ${check.actual ?? '—'}; требуется ${check.required ?? '—'}${check.source ? `; источник ${SOURCE_NAMES[check.source]}` : ''}`,
        )
        .join(' | '),
    ])
  }
  return rows.map((row) => row.map(csvCell).join(';')).join('\r\n')
}

export type ReportOptions = {
  decoderReports?: DecoderReport[]
  variants?: SavedConfiguration[]
  counts?: number[]
  layout?: LayoutKind
  distance?: number
}

export function createHtmlReport(
  config: SceneConfig,
  results: PairResult[],
  screenshot?: string | null,
  template?: Scanner,
  options: ReportOptions = {},
) {
  const pairs = confirmedResults(results)
  const summary = summarize(
    pairs,
    config.containers.items,
    config.criteria.redundancyTarget,
    config.criteria.coverageMode,
  )
  const containers = aggregateContainerResults(config, pairs)
  const cost = equipmentCost(config)
  const scanners = new Map(config.scanners.map((scanner) => [scanner.id, scanner]))
  const labels = new Map(config.barcodes.map((label) => [label.id, label]))
  const row = (cells: unknown[], tag: 'td' | 'th' = 'td') =>
    `<tr>${cells.map((value) => `<${tag}>${escapeHtml(value)}</${tag}>`).join('')}</tr>`
  const table = (id: string, headings: string[], rows: unknown[][], empty: string) =>
    `<div class="table-scroll"><table id="${id}"><thead>${row(headings, 'th')}</thead><tbody>${rows.length ? rows.map((cells) => row(cells)).join('') : `<tr><td colspan="${headings.length}">${escapeHtml(empty)}</td></tr>`}</tbody></table></div>`
  const image =
    screenshot && /^data:image\/png;base64,[A-Za-z0-9+/=\r\n]+$/.test(screenshot)
      ? `<img alt="Текущая 3D-сцена" src="${escapeHtml(screenshot)}"/>`
      : '<p>Снимок сцены недоступен. Доступны все расчётные параметры.</p>'
  const current: SavedConfiguration = { id: 'report-current', name: 'Текущая конфигурация', config }
  const layout = options.layout ?? 'opposite'
  const distance = options.distance !== undefined && options.distance > 0 ? options.distance : 1.75
  const requested = [...new Set(options.counts ?? [])]
    .filter((count) => Number.isSafeInteger(count) && count >= 0)
    .map((count) => ({
      id: `report-count-${count}`,
      name: `Сканеров: ${count} · ${LAYOUT_NAMES[layout === 'left' || layout === 'right' ? layout : 'opposite']}`,
      config: {
        ...config,
        ...createLayout(config, { count, layout, distance }, template ?? config.scanners[0]),
      },
    }))
  const comparisons = compareConfigurations([
    current,
    ...(options.variants ?? []),
    ...requested,
  ]).map((item, index) => (index === 0 ? { ...item, ...summary } : item))
  const currenciesDiffer = new Set(comparisons.map((item) => item.cost.currency)).size > 1
  const currentSignature = comparisons[0]?.labelSignature
  const comparisonTable = table(
    'report-comparison',
    [
      'Конфигурация',
      'Сканеры, вкл. / всего',
      'Этикетки',
      'Подтверждённое покрытие',
      'Резервирование',
      'Геометрическая оценка',
      'Стоимость оборудования',
      'Модели',
      'Размещение этикеток',
      'Позиции этикеток',
      'Проходящие коды',
      'Минимальный PPM',
      'Запас PPM',
      'Неподтверждённые характеристики',
      'Резерв слева + справа',
    ],
    comparisons.map((item) => [
      item.name,
      `${item.enabledScannerCount} / ${item.scannerCount}`,
      item.labelCount,
      `${item.covered} / ${item.total}`,
      `${item.redundant} / ${item.total}`,
      `${item.geometricCovered} / ${item.total}`,
      formatCost(item.cost),
      item.models.join(', ') || 'Нет сканеров',
      item.labelSignature === currentSignature
        ? 'Как в текущей конфигурации'
        : 'Отличается от текущей',
      item.positions || 'Нет этикеток',
      `${item.passedLabelCount} / ${item.labelCount}`,
      item.minimumPpm === null ? '—' : item.minimumPpm.toFixed(2),
      item.opticalMargin === null ? '—' : `${(item.opticalMargin * 100).toFixed(1)}%`,
      item.unknownSpecifications,
      `${item.twoSideRedundant} / ${item.total}`,
    ]),
    'Нет конфигураций',
  )
  const decoderTable = table(
    'report-decoding',
    ['Сканер', 'Кадр', 'Найденные значения', 'Контейнеры', 'Время', 'Обработка'],
    (options.decoderReports ?? []).map((report) => [
      scanners.get(report.scannerId)?.name ?? report.scannerId,
      `${report.width} × ${report.height} px`,
      report.detections.map((item) => item.value).join(', ') || 'Не распознано',
      `${report.matchedContainerIds.length} / ${config.containers.items.length}`,
      `${report.durationMs.toFixed(0)} мс`,
      report.detections.some((item) => item.inverted)
        ? 'С программной инверсией'
        : 'Исходная полярность',
    ]),
    'Для текущих параметров декодирование не выполнялось',
  )
  const containerTable = table(
    'report-containers',
    [
      'Контейнер',
      'ID',
      'Этикетки',
      'Значения',
      'Расчётный допуск',
      'Уникальные сканеры',
      `Резервирование ≥ ${config.criteria.redundancyTarget}`,
      'Геометрическая оценка',
      'Слева',
      'Справа',
      'Резерв слева + справа разными сканерами',
    ],
    containers.map((item) => [
      item.name,
      item.containerId,
      item.barcodeCount || 'Нет этикеток',
      item.uniqueValues.join('; '),
      item.covered ? 'Да' : 'Нет',
      `${item.scannerIds.length} (${item.scannerIds.join(', ') || 'нет'})`,
      item.redundant ? 'Да' : 'Нет',
      item.geometricCovered ? 'Да, предварительно' : 'Нет',
      item.sideAScanners.join(', ') || 'Нет',
      item.sideBScanners.join(', ') || 'Нет',
      item.twoSideRedundant ? 'Да' : 'Нет',
    ]),
    'Нет контейнеров',
  )
  const scannerTable = table(
    'report-scanners',
    [
      'Сканер / ID',
      'Модель',
      'Включён',
      'Разрешение',
      'Сенсор W / H, мм',
      'Фокус, мм',
      'FOV H / V',
      'Дистанция, м',
      'MultiCode / лимит',
      'Инверсия',
      'Поддержка форматов',
      'Источник данных',
      'Паспорт / ссылка',
      'Недостающие данные',
      'Цена',
      'Стойка',
      'Мировая позиция X / Y / Z, м',
      'Yaw / Pitch / Roll',
      'Производитель / объектив',
      'Источник FOV',
      'ГРИП, м',
      'Минимальный штрих, мм / PPM / угол',
    ],
    config.scanners.map((scanner) => {
      const resolved = resolveScanner(scanner, config.stands)
      const calibrated = calibrateScanner(scanner)
      return [
        `${scanner.name} / ${scanner.id}`,
        scanner.model,
        scanner.enabled ? 'Да' : 'Нет',
        `${specification(scanner.resolutionWidth, 0)} × ${specification(scanner.resolutionHeight, 0)}`,
        `${specification(scanner.sensorWidth, 2)} / ${specification(scanner.sensorHeight, 2)}`,
        specification(scanner.focalLength, 2),
        `${specification(calibrated?.horizontalFov ?? null, 1, '°')} / ${specification(calibrated?.verticalFov ?? null, 1, '°')}`,
        `${specification(scanner.minDistance, 2)}–${specification(scanner.maxDistance, 2)}`,
        `${capability(scanner.supportsMulticode)} / ${specification(scanner.maxCodes, 0)}`,
        capability(scanner.supportsInverse),
        Object.entries(CODE_NAMES)
          .map(
            ([code, name]) =>
              `${name}: ${capability(Object.entries(scanner.supportedCodes).find(([key]) => key === code)?.[1] ?? null)}`,
          )
          .join('; '),
        scannerDataSource(scanner),
        scanner.datasheetReference || 'Не задан',
        scannerMissingData(scanner).join(', ') || 'Нет',
        scanner.price === null
          ? 'Неизвестно'
          : `${scanner.price} ${scanner.priceCurrency ?? config.currency}`,
        scanner.mountId ?? 'Свободный',
        `${resolved.position.x.toFixed(3)} / ${resolved.position.y.toFixed(3)} / ${resolved.position.z.toFixed(3)}`,
        `${resolved.yaw.toFixed(1)}° / ${resolved.pitch.toFixed(1)}° / ${resolved.roll.toFixed(1)}°`,
        `${scanner.manufacturer || 'Неизвестно'} / ${scanner.lensModel || 'Неизвестно'}`,
        scanner.fovSource,
        `${specification(scanner.depthOfFieldNear, 3)}–${specification(scanner.depthOfFieldFar, 3)}`,
        `${specification(scanner.minModuleWidth === null ? null : scanner.minModuleWidth * 1000, 3)} / ${specification(scanner.minPixelsPerModule, 2)} / ${specification(scanner.maxReadAngle, 1, '°')}`,
      ]
    }),
    'Нет сканеров',
  )
  const labelTable = table(
    'report-labels',
    [
      'Этикетка ID',
      'Контейнер ID',
      'Значение',
      'Формат',
      'Включена',
      'Грань',
      'U / V, мм',
      'Поворот',
      'Размер, мм',
      'Модуль, мм',
      'Свободные зоны L / R / T / B, модулей',
    ],
    config.barcodes.map((label) => [
      label.id,
      label.containerId,
      label.value,
      CODE_NAMES[label.symbology],
      label.enabled ? 'Да' : 'Нет',
      label.side,
      `${(label.u * 1000).toFixed(1)} / ${(label.v * 1000).toFixed(1)}`,
      `${label.rotation.toFixed(1)}°`,
      `${(label.width * 1000).toFixed(1)} × ${(label.height * 1000).toFixed(1)}`,
      (label.moduleWidth * 1000).toFixed(3),
      `${label.quietZone.left} / ${label.quietZone.right} / ${label.quietZone.top} / ${label.quietZone.bottom}`,
    ]),
    'Нет этикеток',
  )
  const pairTable = table(
    'report-pairs',
    [
      'Сканер / ID',
      'Контейнер ID',
      'Этикетка ID',
      'Значение',
      'Формат',
      'Дистанция',
      'Угол',
      'Размер, px',
      'px/модуль X / Y',
      'Кодов в кадре',
      'Видимость',
      'Геометрическая оценка',
      'Расчётный допуск',
      'Достоверность данных',
      'Причина',
      'Итог PASS/FAIL/UNKNOWN',
      'Порог PPM / допущение',
      'Геометрия / оптика / совместимость',
      'Предварительный итог',
    ],
    pairs.map((result) => {
      const label = labels.get(result.barcodeId)
      return [
        `${scanners.get(result.scannerId)?.name ?? result.scannerId} / ${result.scannerId}`,
        result.containerId,
        result.barcodeId,
        label?.value ?? result.value,
        label ? CODE_NAMES[label.symbology] : result.symbology,
        `${(result.distance * 1000).toFixed(0)} мм`,
        `${result.angle.toFixed(1)}°`,
        result.projectedCorners.length !== 4
          ? 'Неизвестно'
          : `${result.pixelWidth.toFixed(0)} × ${result.pixelHeight.toFixed(0)}`,
        result.projectedCorners.length !== 4
          ? 'Неизвестно'
          : `${result.pixelsPerModuleX.toFixed(2)} / ${result.pixelsPerModuleY.toFixed(2)}`,
        result.frameCount,
        STATUS_LABELS[result.status],
        result.geometricPass ? 'Да, предварительно' : 'Нет',
        confirmed(result) ? (result.marginal ? 'Да, малый запас' : 'Да') : 'Нет',
        dataStatusName(result.dataStatus),
        result.reason,
        result.verdict,
        result.checks?.find((check) => check.id === 'ppm')?.status === 'NOT_APPLICABLE'
          ? 'NOT_APPLICABLE: карта чтения'
          : `${result.ppmThreshold} / ${result.ppmThresholdAssumed ? 'Да' : 'Нет'}`,
        `${result.geometry.status} / ${result.optical.status} / ${result.compatibility.status}; ${[result.geometry.reason, ...result.optical.reasons, ...result.compatibility.reasons].join('; ')}`,
        result.preliminaryVerdict,
      ]
    }),
    'Нет пар: добавьте сканеры и этикетки',
  )
  const criteriaTable = table(
    'report-criteria',
    [
      'Сканер ID',
      'Этикетка ID',
      'Критерий',
      'Статус',
      'Фактическое значение',
      'Требование',
      'Источник',
      'Недостающие характеристики',
    ],
    pairs.flatMap((pair) =>
      (pair.checks ?? []).map((check) => [
        pair.scannerId,
        pair.barcodeId,
        check.label,
        check.status,
        check.actual ?? '—',
        check.required ?? '—',
        check.source ? SOURCE_NAMES[check.source] : 'Геометрия / критерий сцены',
        check.missing.map((key) => specificationInfo(key).label).join(', '),
      ]),
    ),
    'Нет критериев',
  )
  const standTable = table(
    'report-stands',
    ['Стойка / ID', 'Позиция X / Y / Z, м', 'Высота, м', 'Yaw', 'Цена'],
    config.stands.map((stand) => [
      `${stand.name} / ${stand.id}`,
      `${stand.position.x.toFixed(3)} / ${stand.position.y.toFixed(3)} / ${stand.position.z.toFixed(3)}`,
      stand.height.toFixed(3),
      `${stand.yaw.toFixed(1)}°`,
      stand.price === null ? 'Неизвестно' : `${stand.price} ${config.currency}`,
    ]),
    'Нет стоек',
  )

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Scanlab — отчёт</title><style>
body{font:14px/1.6 system-ui,sans-serif;color:#26324a;max-width:1500px;margin:40px auto;padding:0 28px}h1{font-size:30px}h2{margin-top:32px;font-size:20px}small,.muted{color:#657184}.table-scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #dfe5ec;padding:9px;text-align:left;overflow-wrap:anywhere;min-width:80px}th{background:#f4f6fa}img{width:100%;border:1px solid #dfe5ec;border-radius:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f6fa;padding:20px;font-size:11px}.summary{padding:18px;background:#fff5e3;border-radius:8px}.summary-pass{background:#eaf7f0}.geometry{padding:12px;background:#f4f6fa;border-radius:8px}@media print{body{margin:0;padding:0}img{max-height:450px;object-fit:contain}table{font-size:9px;break-inside:auto}td,th{min-width:0;padding:4px}tr{break-inside:avoid}.table-scroll{overflow:visible}pre{font-size:9px}}
</style></head><body><small>SCANLAB / ИНЖЕНЕРНЫЙ ОТЧЁТ · ${escapeHtml(new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }))} МСК</small><h1>${escapeHtml(config.name)}</h1>
<p class="summary${summary.passed ? ' summary-pass' : ''}"><strong>${summary.covered} из ${summary.total} контейнеров имеют расчётный допуск.</strong> ${summary.redundant} из ${summary.total} контейнеров имеют резервирование минимум ${config.criteria.redundancyTarget} уникальными сканерами.${summary.marginal ? ' Есть чтение с малым запасом.' : ''}</p>
<p class="geometry"><strong>Геометрическая оценка: ${summary.geometricCovered} / ${summary.total} контейнеров.</strong> Учебные и неполные данные дают только предварительную оценку. Расчётный допуск требует паспортных параметров, совместимого декодера и выполнения всех критериев. На контейнере достаточно одной подходящей этикетки; повторяющиеся значения не объединяют контейнеры или экземпляры этикеток.</p>
<p><strong>Предварительно покрытые контейнеры: ${summary.preliminaryCovered} / ${summary.total}.</strong> Прошли доступные оптические проверки: ${summary.availableOpticsCovered} / ${summary.total}; неподтверждённая пригодность: ${summary.unconfirmed} / ${summary.total}; не прошли проверку: ${summary.failed} / ${summary.total}.</p>
<p>Режим оценки: ${config.criteria.coverageMode === 'two_sides' ? 'Слева и справа разными сканерами' : 'хотя бы одна пригодная сторона'}. Две этикетки у одного сканера не создают резерв. PASS — расчётный допуск, FAIL — известный отказ, UNKNOWN — недостаточно данных.</p><h2>Сцена</h2>${image}
<h2>Стоимость оборудования</h2><p><strong>${escapeHtml(formatCost(cost))}</strong>. Учтены включённые сканеры (${cost.scannerCount}) и все стойки (${cost.standCount}). ${cost.total === null ? 'Полная стоимость неизвестна: заполните отсутствующие цены.' : 'Все цены заполнены.'}</p>
<h2>Сравнение конфигураций</h2><p>Текущая сцена${options.variants?.length ? ' и сохранённые варианты' : ''}${requested.length ? `; выбранная раскладка на расстоянии ${escapeHtml(distance)} м, шаблон ${escapeHtml((template ?? config.scanners[0])?.model ?? 'учебный Area 5 MP')}` : ''}. Числители покрытия и резервирования считаются по контейнерам каждого варианта.</p>${currenciesDiffer ? '<p>Валюты различаются: суммы показаны в исходных валютах без пересчёта и ранжирования по стоимости.</p>' : ''}${comparisonTable}
<h2>Покрытие и резервирование контейнеров</h2>${containerTable}
<h2>Сканеры и паспортные данные</h2>${scannerTable}
<h2>Программное декодирование кадра</h2><p>ZXing обрабатывает растровое изображение идеализированной камеры. Результат промышленного сканера проверяется на оборудовании.</p>${decoderTable}
<h2>Размещение этикеток</h2>${labelTable}
<h2>Стойки</h2>${standTable}
<h2>Результаты всех пар сканер × этикетка</h2>${pairTable}<h2>Независимые критерии считываемости</h2>${criteriaTable}
<h2>Ограничения модели</h2><p>Перспективная модель без освещения, оптического размытия, MTF, размытия, натурного считывания и деформации этикетки. Символы EAN-13, Code 128, QR и Data Matrix кодируются из значения этикетки; проверяются физический размер модулей и свободные зоны. Перекрытия оцениваются 9 лучами по боксам; малые препятствия между лучами могут быть пропущены. Учебные профили не являются паспортными характеристиками производителя. Итог требует проверки на реальных этикетках и оборудовании.</p>
<h2>Полные параметры сцены</h2><p>Единицы JSON: метры; сенсор и фокус — мм; углы — градусы. Y вверх, погрузчик вдоль +Z; оптическая ось сканера — локальная −Z, Euler YXZ.</p><pre>${escapeHtml(JSON.stringify(serializeConfig(config), null, 2))}</pre></body></html>`
}

export function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([mime.startsWith('text/csv') ? '\uFEFF' : '', content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
