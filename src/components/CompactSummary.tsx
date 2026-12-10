import type { SceneConfig } from '../types/config'
import type { CoverageAnalysis } from '../engine/coverageAnalysis'
import { COVERAGE_STYLES, pairVisualStatus } from '../engine/coverageAnalysis'
import { useSceneStore } from '../store/sceneStore'

export function CompactSummary({
  config,
  analysis,
  details,
  inspect,
}: {
  config: SceneConfig
  analysis: CoverageAnalysis
  inspect?: () => void
  details?: () => void
}) {
  const { summary, eligibleLabelCount } = analysis
  const state = () => useSceneStore.getState()
  const verdict = {
    pass: 'Расчётно подходит',
    review: 'Требуются характеристики',
    fail: 'Не подходит',
  }[analysis.verdict]
  const demo = config.scanners.some((scanner) => scanner.enabled && scanner.dataSource === 'demo')
  return (
    <section className="coverage-dock" aria-label="Покрытие контейнеров">
      <div className="coverage-verdict">
        <strong className={analysis.verdict}>
          {COVERAGE_STYLES[analysis.verdict].icon} {verdict}
        </strong>
        <span>
          Контейнеров расчётно покрыто{' '}
          <b data-testid="coverage-count">
            {summary.covered} / {summary.total}
          </b>
        </span>
        <span>
          Штрихкодов{' '}
          <b data-testid="eligible-label-count">
            {eligibleLabelCount} / {config.barcodes.length}
          </b>{' '}
          · резерв{' '}
          <b data-testid="redundancy-count">
            {summary.redundant} / {summary.total}
          </b>
        </span>
        <small data-testid="geometric-coverage">
          Видимы геометрически: {summary.geometricCovered} / {summary.total}
          {demo ? ' · учебное оборудование' : ' · предварительный расчёт'}
        </small>
        {details ? (
          <button className="text-button" onClick={details}>
            Причины и подробные расчёты →
          </button>
        ) : null}
      </div>
      <div className="coverage-table-wrap">
        <table className="coverage-table">
          <thead>
            <tr>
              <th>Контейнер</th>
              <th>Слева</th>
              <th>Справа</th>
              <th>Общий результат</th>
            </tr>
          </thead>
          <tbody>
            {config.containers.items.map((container) => {
              const item = summary.byContainer.find((item) => item.id === container.id)
              const verdict = analysis.containerVerdicts.get(container.id) ?? 'fail'
              return (
                <tr key={container.id}>
                  <th>
                    <button
                      onClick={() => {
                        inspect?.()
                        state().select({ kind: 'container', id: container.id })
                      }}
                    >
                      {container.name}
                    </button>
                  </th>
                  {(['left', 'right'] as const).map((side) => {
                    const label = config.barcodes.find(
                      (label) => label.containerId === container.id && label.side === side,
                    )
                    const pair = label ? analysis.bestByBarcode.get(label.id) : undefined
                    const status = pairVisualStatus(pair)
                    return (
                      <td key={side}>
                        <button
                          className={`side-status ${status}`}
                          title={pair?.reason ?? 'Нет активного сканера'}
                          aria-label={`${container.name}, ${side === 'left' ? 'слева' : 'справа'}: ${COVERAGE_STYLES[status].label}`}
                          onClick={() => {
                            inspect?.()
                            if (pair) state().selectPair(pair.scannerId, pair.barcodeId)
                            else if (label) state().select({ kind: 'barcode', id: label.id })
                          }}
                        >
                          <b>{COVERAGE_STYLES[status].icon}</b>
                          <span>
                            {pair?.eligible
                              ? (config.scanners.find((scanner) => scanner.id === pair.scannerId)
                                  ?.name ?? pair.scannerId)
                              : status === 'review'
                                ? 'Нет данных'
                                : 'Не покрыт'}
                          </span>
                        </button>
                      </td>
                    )
                  })}
                  <td>
                    <span className={`container-verdict ${verdict}`}>
                      {verdict === 'pass'
                        ? item?.redundant
                          ? 'Покрыт · резерв ✓'
                          : 'Покрыт · резерв не подтверждён'
                        : verdict === 'review'
                          ? 'Требуются характеристики'
                          : 'Не покрыт'}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
