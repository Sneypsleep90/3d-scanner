import { useMemo } from 'react'
import { aggregateContainerResults, type PairResult } from '../engine/visibility'
import { equipmentCost, formatCost } from '../engine/comparison'
import { specificationGaps } from '../engine/calibration'
import { useSceneStore } from '../store/sceneStore'
import type { SceneConfig } from '../types/config'

export function ConfigurationSummary({
  config,
  results,
}: {
  config: SceneConfig
  results: PairResult[]
}) {
  const updateCriteria = useSceneStore((state) => state.updateCriteria)
  const metrics = useMemo(() => {
    const passing = results.filter((pair) => pair.eligible)
    const containers = aggregateContainerResults(config, results)
    const scanners = config.scanners.filter((scanner) => scanner.enabled)
    const profiles = [...new Map(scanners.map((scanner) => [scanner.profileId, scanner])).values()]
    const gaps = profiles.reduce((sum, scanner) => sum + specificationGaps(scanner).length, 0)
    return {
      containers,
      scanners,
      profiles,
      gaps,
      passingLabels: new Set(passing.map((pair) => pair.barcodeId)).size,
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
      ppm: passing.length ? Math.min(...passing.map((pair) => pair.pixelsPerModule)) : null,
      cost: equipmentCost(config),
    }
  }, [config, results])
  const failed = metrics.containers.filter((item) => !item.meetsCoverageMode)
  return (
    <section className="configuration-insight" aria-label="Сводка конфигурации">
      <div className="insight-metrics">
        <div>
          <small>Сканеры / модели</small>
          <strong>
            {metrics.scanners.length}
            <span> / {metrics.profiles.length}</span>
          </strong>
        </div>
        <div>
          <small>Коды · расчётный допуск</small>
          <strong data-testid="eligible-label-count">
            {metrics.passingLabels}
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
            <span>А</span> {metrics.containers.filter((item) => item.sideA).length}
            <span>Б</span> {metrics.containers.filter((item) => item.sideB).length}
          </strong>
          <small>
            Резерв А + Б: {metrics.containers.filter((item) => item.twoSideRedundant).length}
          </small>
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
            <option value="two_sides">А и Б · разные сканеры</option>
          </select>
        </label>
        <details className="uncovered-containers">
          <summary>
            {failed.length
              ? `Требуют проверки: ${failed.map((item) => item.name).join(', ')}`
              : config.containers.items.length
                ? 'Все контейнеры соответствуют выбранному режиму'
                : 'Добавьте контейнеры для оценки'}
          </summary>
          <div>
            {failed.map((item) => (
              <p key={item.containerId}>
                <strong>
                  {item.name} · {item.containerId}.
                </strong>{' '}
                {!item.barcodeCount
                  ? 'Нет маркировки.'
                  : item.covered
                    ? 'Нет покрытия обеих сторон разными пригодными сканерами.'
                    : item.reasons.slice(0, 3).join('; ') || 'Нет включённых сканеров.'}
              </p>
            ))}
          </div>
        </details>
      </div>
    </section>
  )
}
