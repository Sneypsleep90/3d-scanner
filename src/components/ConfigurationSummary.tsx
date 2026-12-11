import { memo, useMemo } from 'react'
import type { PairResult } from '../engine/visibility'
import {
  COVERAGE_STYLES,
  COVERAGE_VERDICTS,
  pairVisualStatus,
  type CoverageAnalysis,
  type CoverageAnalysisMode,
} from '../engine/coverageAnalysis'
import { equipmentCost, formatCost } from '../engine/comparison'
import { configurationDiagnostics } from '../engine/diagnostics'
import { useSceneStore } from '../store/sceneStore'
import type { Barcode, BarcodeSide, SceneConfig } from '../types/config'

const sideNames: Record<BarcodeSide, string> = {
  front: 'Передняя (старый файл)',
  right: 'Справа',
  back: 'Сзади',
  left: 'Слева',
  top: 'Сверху',
}

function ContainerLabelResult({
  barcode,
  pair,
  onSelect,
}: {
  barcode: Barcode
  pair?: PairResult
  onSelect: () => void
}) {
  const status = pairVisualStatus(pair)
  const { icon, label } = COVERAGE_STYLES[status]
  return (
    <button
      type="button"
      className="container-label-result"
      data-coverage-status={status}
      aria-label={`${barcode.value} · ${barcode.id}: ${label}`}
      title={pair?.reason ?? label}
      onClick={onSelect}
    >
      <span aria-hidden="true">{icon}</span> {barcode.id}
    </button>
  )
}

export const ConfigurationSummary = memo(function ConfigurationSummary({
  config,
  analysis,
  mode,
  scannerId,
}: {
  config: SceneConfig
  analysis: CoverageAnalysis
  mode: CoverageAnalysisMode
  scannerId: string | null
}) {
  const updateCriteria = useSceneStore((state) => state.updateCriteria)
  const select = useSceneStore((state) => state.select)
  const {
    results,
    summary,
    verdict,
    eligibleLabelCount,
    bestByBarcode,
    containerVerdicts,
    recommendations,
  } = analysis
  const metrics = useMemo(() => {
    const scanners = config.scanners.filter(
      (scanner) => scanner.enabled && (mode === 'all' || scanner.id === scannerId),
    )
    const profiles = [...new Map(scanners.map((scanner) => [scanner.profileId, scanner])).values()]
    const gaps = configurationDiagnostics(config, results).reduce(
      (sum, group) =>
        sum +
        group.missing.length +
        group.unverified.length +
        Number(group.needsProfileConfirmation),
      0,
    )
    return {
      scanners,
      profiles,
      gaps,
      visibleLabels: new Set(
        results
          .filter(
            (pair) =>
              pair.inFrame &&
              pair.visibleSamples > 0 &&
              pair.angle < 90 &&
              pair.status !== 'disabled',
          )
          .map((pair) => pair.barcodeId),
      ).size,
      ppm: results.reduce<number | null>(
        (minimum, pair) =>
          pair.eligible ? Math.min(minimum ?? pair.pixelsPerModule, pair.pixelsPerModule) : minimum,
        null,
      ),
      cost: equipmentCost(config),
    }
  }, [config, results, mode, scannerId])
  const containerNames = useMemo(
    () => new Map(config.containers.items.map(({ id, name }) => [id, name])),
    [config.containers.items],
  )
  const scannerNames = useMemo(
    () => new Map(config.scanners.map(({ id, name }) => [id, name])),
    [config.scanners],
  )
  const labelsByContainer = useMemo(() => {
    const groups = new Map<string, Map<BarcodeSide, Barcode[]>>()
    for (const barcode of config.barcodes) {
      let sides = groups.get(barcode.containerId)
      if (!sides) {
        sides = new Map()
        groups.set(barcode.containerId, sides)
      }
      const labels = sides.get(barcode.side)
      if (labels) labels.push(barcode)
      else sides.set(barcode.side, [barcode])
    }
    return groups
  }, [config.barcodes])
  return (
    <section className="configuration-insight" aria-label="Сводка конфигурации">
      <div className="insight-verdict">
        <strong data-coverage-status={verdict}>
          <span aria-hidden="true">{COVERAGE_STYLES[verdict].icon}</span>{' '}
          {mode === 'selected' && !scannerId
            ? 'Выберите активный сканер для анализа'
            : COVERAGE_VERDICTS[verdict]}
        </strong>
        <span>
          Контейнеры {summary.covered} / {summary.total} · резерв {summary.redundant} /{' '}
          {summary.total}
        </span>
      </div>
      <div className="insight-metrics">
        <div>
          <small>Активные сканеры / модели в анализе</small>
          <strong>
            {metrics.scanners.length}
            <span> / {metrics.profiles.length}</span>
          </strong>
        </div>
        <div>
          <small>Коды · расчётный допуск</small>
          <strong>
            {eligibleLabelCount}
            <span> / {config.barcodes.length}</span>
          </strong>
          <small>Видимых: {metrics.visibleLabels}</small>
        </div>
        <div>
          <small>Минимальный PPM</small>
          <strong>{metrics.ppm === null ? '—' : metrics.ppm.toFixed(2)}</strong>
          <small>среди пригодных связей</small>
        </div>
        <div className="insight-sides">
          <small>Контейнеры по сторонам</small>
          <strong>
            <span>Слева</span>{' '}
            {
              new Set(
                results
                  .filter((pair) => pair.eligible && pair.side === 'left')
                  .map((pair) => pair.containerId),
              ).size
            }
            <span>Справа</span>{' '}
            {
              new Set(
                results
                  .filter((pair) => pair.eligible && pair.side === 'right')
                  .map((pair) => pair.containerId),
              ).size
            }
          </strong>
          <small>Резерв слева + справа: {summary.twoSideRedundant}</small>
        </div>
        <div>
          <small>Паспортные данные</small>
          <strong className={metrics.gaps ? 'text-orange' : 'text-green'}>{metrics.gaps}</strong>
          <small>неподтверждённых полей</small>
        </div>
        <div className="insight-cost">
          <small>
            {metrics.cost.total === null
              ? 'Известная стоимость · неполная'
              : 'Стоимость оборудования'}
          </small>
          <strong>{formatCost(metrics.cost)}</strong>
          <small>включённые сканеры и все стойки</small>
        </div>
      </div>
      <div className="insight-bottom">
        <label>
          Режим оценки
          <select
            aria-label="Режим оценки конфигурации"
            value={config.criteria.coverageMode}
            onChange={(event) =>
              updateCriteria({
                coverageMode: event.target.value === 'two_sides' ? 'two_sides' : 'sufficient',
              })
            }
          >
            <option value="sufficient">Хотя бы одна сторона</option>
            <option value="two_sides">Слева и справа · разные сканеры</option>
          </select>
        </label>
        {recommendations.length ? (
          <details className="coverage-recommendations">
            <summary>Рекомендации по результатам расчёта</summary>
            <ul>
              {recommendations.map((recommendation) => (
                <li key={recommendation}>{recommendation}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      <section className="container-coverage" aria-label="Покрытие по контейнерам">
        {summary.total ? (
          <ul className="container-coverage-list">
            {summary.byContainer.map((item) => {
              const status = containerVerdicts.get(item.id) ?? 'fail'
              const name = containerNames.get(item.id) ?? item.id
              const sides = labelsByContainer.get(item.id)
              const displayedSides = (Object.keys(sideNames) as BarcodeSide[]).filter(
                (side) => side === 'left' || side === 'right' || sides?.has(side),
              )
              return (
                <li key={item.id}>
                  <div className="container-coverage-title">
                    <strong>{name === item.id ? name : `${name} · ${item.id}`}</strong>
                    <span data-coverage-status={status}>
                      <span aria-hidden="true">{COVERAGE_STYLES[status].icon}</span>{' '}
                      {status === 'pass'
                        ? 'Покрыт'
                        : status === 'review'
                          ? 'Требуется уточнение'
                          : 'Критерий не выполнен'}
                    </span>
                  </div>
                  <div className="container-coverage-sides">
                    {displayedSides.map((side) => (
                      <div key={side} role="group" aria-label={`Сторона ${sideNames[side]}`}>
                        <strong>{sideNames[side]}</strong>
                        {sides
                          ?.get(side)
                          ?.map((barcode) => (
                            <ContainerLabelResult
                              key={barcode.id}
                              barcode={barcode}
                              pair={bestByBarcode.get(barcode.id)}
                              onSelect={() => select({ kind: 'barcode', id: barcode.id })}
                            />
                          )) ?? <span>нет этикеток</span>}
                      </div>
                    ))}
                  </div>
                  <p>
                    {item.scannerIds.length
                      ? `Пригодные сканеры · ${item.scannerIds
                          .map((id) => {
                            const name = scannerNames.get(id)
                            return name && name !== id ? `${name} · ${id}` : id
                          })
                          .join(', ')}`
                      : 'Пригодных сканеров нет'}
                  </p>
                  <p>
                    {item.redundant ? 'Резерв есть' : 'Резерв не достигнут'} ·{' '}
                    {item.scannerIds.length} / {config.criteria.redundancyTarget}
                  </p>
                </li>
              )
            })}
          </ul>
        ) : (
          <p>Добавьте контейнеры для оценки.</p>
        )}
      </section>
    </section>
  )
})
