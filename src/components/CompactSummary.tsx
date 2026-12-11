import type { SceneConfig } from '../types/config'
import type { CoverageAnalysis } from '../engine/coverageAnalysis'
import { COVERAGE_STYLES, pairVisualStatus } from '../engine/coverageAnalysis'
import { useSceneStore } from '../store/sceneStore'
import { decodeSummary, useDecoderReports } from '../decoder/reports'
import { configurationDiagnostics } from '../engine/diagnostics'
import { specificationInfo } from '../engine/specifications'
import { pairOutcomeLabel } from '../engine/visibility'

export function CompactSummary({
  config,
  analysis,
  details,
  inspect,
  edit,
}: {
  config: SceneConfig
  analysis: CoverageAnalysis
  inspect?: () => void
  details?: () => void
  edit: (id: string) => void
}) {
  const { summary, eligibleLabelCount } = analysis
  const state = () => useSceneStore.getState()
  const decoderReports = useDecoderReports((state) => state.reports)
  const activeIds = new Set(analysis.results.map((pair) => pair.scannerId))
  const decoded = decodeSummary(
    config,
    decoderReports.filter((report) => activeIds.has(report.scannerId)),
  )
  const groups = configurationDiagnostics(config, analysis.results)
  const preliminary = summary.total > 0 && summary.preliminaryCovered === summary.total
  const verdict =
    analysis.verdict === 'review' && preliminary
      ? 'Предварительно подходит'
      : analysis.verdict === 'fail' && analysis.results.some((pair) => pair.assumptionBased)
        ? 'Предварительно не подходит'
        : {
            pass: 'Расчётно подходит',
            review: 'Пригодность не подтверждена',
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
          Паспортный расчётный допуск{' '}
          <b data-testid="coverage-count">
            {summary.covered} / {summary.total}
          </b>
        </span>
        <span>
          Предварительно покрыто{' '}
          <b>
            {summary.preliminaryCovered} / {summary.total}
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
        <details className="coverage-levels">
          <summary>Уровни покрытия</summary>
          <dl>
            <div>
              <dt>Геометрически видимые контейнеры</dt>
              <dd>
                {summary.geometricCovered} / {summary.total}
              </dd>
            </div>
            <div>
              <dt>Прошли доступные оптические проверки</dt>
              <dd data-testid="available-optics-coverage">
                {summary.availableOpticsCovered} / {summary.total}
              </dd>
            </div>
            <div>
              <dt>Предварительно покрытые контейнеры</dt>
              <dd data-testid="preliminary-coverage">
                {summary.preliminaryCovered} / {summary.total}
              </dd>
            </div>
            <div>
              <dt>Подтверждённая расчётная пригодность</dt>
              <dd>
                {summary.covered} / {summary.total}
              </dd>
            </div>
            <div>
              <dt>Неподтверждённая пригодность</dt>
              <dd>
                {summary.unconfirmed} / {summary.total}
              </dd>
            </div>
            <div>
              <dt>Не прошли проверку</dt>
              <dd>
                {summary.failed} / {summary.total}
              </dd>
            </div>
            <div>
              <dt>Распознаны виртуальным декодером</dt>
              <dd data-testid="decoded-coverage">
                {decoded.matched} / {summary.total}
              </dd>
            </div>
          </dl>
          <small>
            {decoded.performed
              ? `Актуальных кадров: ${decoded.performed}`
              : 'Декодирование не выполнено для текущей сцены'}
            . Доступные оптические проверки могут быть неполными; их прохождение не означает допуск.
          </small>
        </details>
        {groups.length ? (
          <details className="coverage-gaps">
            <summary>Характеристики · {groups.length} профилей</summary>
            {groups.map((group) => (
              <div key={group.profileId}>
                <b>{group.name}</b> · {group.scannerIds.length} сканеров
                <p>
                  {group.missing.length
                    ? `Не хватает: ${group.missing.map((key) => specificationInfo(key).label).join(', ')}`
                    : 'Значения заданы; требуется подтверждение паспортного происхождения.'}
                </p>
                <button className="text-button" onClick={() => edit(group.profileId)}>
                  Заполнить характеристики · {group.name}
                </button>
              </div>
            ))}
          </details>
        ) : null}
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
                            {pair?.preliminaryEligible && !pair.eligible
                              ? 'Предварительно подходит'
                              : pair?.eligible
                                ? (config.scanners.find((scanner) => scanner.id === pair.scannerId)
                                    ?.name ?? pair.scannerId)
                                : status === 'review'
                                  ? `Не хватает: ${
                                      pair?.checks
                                        ?.flatMap((check) => check.missing)
                                        .slice(0, 1)
                                        .map((key) => specificationInfo(key).label)
                                        .join(', ') || 'паспортного источника'
                                    }`
                                  : 'Не покрыт'}
                          </span>
                        </button>
                      </td>
                    )
                  })}
                  <td>
                    <button
                      className={`container-verdict ${verdict}`}
                      onClick={() => {
                        inspect?.()
                        const pairs = [...analysis.bestByBarcode.values()].filter(
                          (pair) => pair.containerId === container.id,
                        )
                        const pair =
                          pairs.find((pair) => pair.eligible) ??
                          pairs.find((pair) => pair.preliminaryEligible) ??
                          pairs.find((pair) => pair.verdict === 'UNKNOWN') ??
                          pairs[0]
                        if (pair) state().selectPair(pair.scannerId, pair.barcodeId)
                        else state().select({ kind: 'container', id: container.id })
                      }}
                    >
                      {verdict === 'pass'
                        ? item?.redundant
                          ? 'Покрыт · резерв ✓'
                          : 'Покрыт · резерв не подтверждён'
                        : item?.preliminaryCovered
                          ? 'Предварительно подходит'
                          : verdict === 'review'
                            ? 'Уточнить характеристики'
                            : (() => {
                                const pair = analysis.results.find(
                                  (pair) => pair.containerId === container.id && pair.geometricPass,
                                )
                                return pair ? pairOutcomeLabel(pair) : 'Не покрыт'
                              })()}
                    </button>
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
