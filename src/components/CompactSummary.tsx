import { BARCODE_SIDE_NAMES } from '../types/config'
import type { SceneConfig } from '../types/config'
import type { CoverageAnalysis } from '../engine/coverageAnalysis'
import { COVERAGE_STYLES, pairVisualStatus } from '../engine/coverageAnalysis'
import { useSceneStore } from '../store/sceneStore'

export function CompactSummary({
  config,
  analysis,
}: {
  config: SceneConfig
  analysis: CoverageAnalysis
}) {
  const { summary, eligibleLabelCount } = analysis
  const select = useSceneStore((state) => state.select)
  return (
    <section className="compact-summary" aria-label="Краткая сводка">
      <span>
        Сканеров{' '}
        <strong>
          {config.scanners.filter((item) => item.enabled).length}
          <small> / {config.scanners.length}</small>
        </strong>
      </span>
      <span>
        Контейнеры · допуск{' '}
        <strong data-testid="coverage-count">
          {summary.covered} / {summary.total}
        </strong>
      </span>
      <span>
        Коды · допуск{' '}
        <strong data-testid="eligible-label-count">
          {eligibleLabelCount} / {config.barcodes.length}
        </strong>
      </span>
      <span>
        Проблемных <strong>{summary.total - summary.covered}</strong>
      </span>
      <span data-testid="geometric-coverage">
        Геометрия{' '}
        <strong>
          {summary.geometricCovered} / {summary.total}
        </strong>
      </span>
      <span data-testid="redundancy-count">
        Резерв{' '}
        <strong>
          {summary.redundant} / {summary.total}
        </strong>
      </span>
      <div className="compact-container-strip" aria-label="Покрытие контейнеров">
        {summary.byContainer.map((item) => {
          const status = analysis.containerVerdicts.get(item.id) ?? 'fail'
          const labels = config.barcodes.filter((barcode) => barcode.containerId === item.id)
          return (
            <button
              key={item.id}
              title={`${item.id}: ${COVERAGE_STYLES[status].label}; ${item.redundant ? 'резерв есть' : 'резерва нет'}`}
              onClick={() => select({ kind: 'container', id: item.id })}
            >
              <strong style={{ color: COVERAGE_STYLES[status].color }}>
                {COVERAGE_STYLES[status].icon} {item.id}
              </strong>
              {labels.map((barcode) => (
                <span
                  key={barcode.id}
                  title={`${barcode.id}: ${analysis.bestByBarcode.get(barcode.id)?.reason ?? 'нет результата'}`}
                  style={{
                    color:
                      COVERAGE_STYLES[pairVisualStatus(analysis.bestByBarcode.get(barcode.id))]
                        .color,
                  }}
                >
                  {BARCODE_SIDE_NAMES[barcode.side]}{' '}
                  {COVERAGE_STYLES[pairVisualStatus(analysis.bestByBarcode.get(barcode.id))].icon}
                </span>
              ))}
              {!labels.length ? <span>нет кодов</span> : null}
              <span>{item.redundant ? 'резерв ✓' : 'резерв —'}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
