import { useMemo } from 'react'
import { useSceneStore } from '../store/sceneStore'
import { compareConfigurations, formatCost } from '../engine/comparison'
import { buildCoverageAnalysis } from '../engine/coverageAnalysis'
import { decodeSummary, useDecoderReports } from '../decoder/reports'
import { configurationDiagnostics } from '../engine/diagnostics'
import { specificationInfo } from '../engine/specifications'

export function StarterComparison({ close }: { close: () => void }) {
  const starters = useSceneStore((s) => s.starterConfigurations)
  const config = useSceneStore((s) => s.config)
  const active = useSceneStore((s) => s.activeConfigurationId)
  const reports = useDecoderReports((s) => s.reports)
  const scenes = useMemo(
    () => starters.map((item) => ({ ...item, config: item.id === active ? config : item.config })),
    [starters, config, active],
  )
  const comparisons = useMemo(() => compareConfigurations(scenes), [scenes])
  const distinct = (key: 'covered' | 'passedLabelCount' | 'redundant' | 'geometricCovered') =>
    new Set(comparisons.map((item) => item[key])).size > 1
  return (
    <section className="starter-comparison" aria-label="Сравнение трёх стартовых конфигураций">
      <h3>Три схемы при сохранённом размещении</h3>
      <p className="helper-text">
        Здесь показаны фактические сцены каждой вкладки. Изменения исходных условий можно применить
        ко всем схемам через меню конфигурации.
      </p>
      <div className="comparison-table-scroll">
        <table className="comparison-table">
          <thead>
            <tr>
              <th>Конфигурация / модель</th>
              <th>Сканеры</th>
              <th>Контейнеры</th>
              <th>Штрихкоды</th>
              <th>Слева / справа</th>
              <th>Резерв</th>
              <th>Мин. PPM / запас</th>
              <th>Недостающие данные</th>
              <th>Виртуальный декодер</th>
              <th>Стоимость</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {comparisons.map((item, index) => {
              const scene = scenes[index]!.config
              const analysis = buildCoverageAnalysis(scene, item.results, 'all', null)
              const visible = item.results.filter(
                (pair) => pair.geometricPass && pair.projectedCorners.length === 4,
              )
              const minPpm = visible.length
                ? Math.min(...visible.map((pair) => pair.pixelsPerModule))
                : null
              const ppmChecked = visible.filter((pair) =>
                pair.checks?.some((check) => check.id === 'ppm' && check.status === 'PASS'),
              )
              const margin = ppmChecked.length
                ? Math.min(
                    ...ppmChecked.map((pair) => pair.pixelsPerModule / pair.ppmThreshold - 1),
                  )
                : null
              const decode = decodeSummary(scene, reports)
              const sides = (side: string) =>
                new Set(
                  item.results
                    .filter((pair) => pair.side === side && pair.eligible)
                    .map((pair) => pair.containerId),
                ).size
              const gaps = configurationDiagnostics(scene, item.results).flatMap((group) => [
                ...group.missing.map((key) => `${group.name}: ${specificationInfo(key).label}`),
                ...(group.unverified.length || group.needsProfileConfirmation
                  ? [`${group.name}: не подтверждены источники характеристик`]
                  : []),
              ])
              return (
                <tr key={item.id}>
                  <td>
                    <strong>{item.name}</strong>
                    <small>{item.models.join(', ')}</small>
                    <small
                      className={
                        analysis.verdict === 'pass'
                          ? 'comparison-confirmed'
                          : 'comparison-unconfirmed'
                      }
                    >
                      {analysis.verdict === 'pass'
                        ? 'Расчётно подходит'
                        : analysis.verdict === 'review'
                          ? item.preliminaryCovered === item.total
                            ? 'Предварительно подходит'
                            : 'Уточнить характеристики'
                          : 'Не подходит'}
                    </small>
                  </td>
                  <td>
                    {item.enabledScannerCount} / {item.scannerCount}
                  </td>
                  <td className={distinct('covered') ? 'comparison-difference' : ''}>
                    {item.covered} / {item.total}
                    <small>
                      Предварительно: {item.preliminaryCovered} / {item.total}
                    </small>
                    <small>
                      Видимы: {item.geometricCovered} / {item.total}
                    </small>
                  </td>
                  <td className={distinct('passedLabelCount') ? 'comparison-difference' : ''}>
                    {item.passedLabelCount} / {item.labelCount}
                  </td>
                  <td>
                    {sides('left')} / {sides('right')}
                  </td>
                  <td className={distinct('redundant') ? 'comparison-difference' : ''}>
                    {item.redundant} / {item.total}
                  </td>
                  <td>
                    {minPpm === null ? '—' : minPpm.toFixed(2)}
                    <small>
                      {margin === null ? '—' : `${(margin * 100).toFixed(0)}%`}
                      {visible.some((pair) => pair.ppmThresholdAssumed)
                        ? ' · порог предварительный'
                        : ''}
                    </small>
                  </td>
                  <td>
                    {gaps.length ? (
                      <details>
                        <summary>{gaps.length} параметров</summary>
                        <p>{gaps.join('; ')}</p>
                      </details>
                    ) : (
                      'Достаточно для расчёта'
                    )}
                  </td>
                  <td>
                    {decode.performed
                      ? `${decode.matched} / ${decode.expected}`
                      : decode.stale
                        ? 'Результат устарел'
                        : 'Не выполнялось'}
                    <small>Отдельно от пригодности оборудования</small>
                  </td>
                  <td>
                    {formatCost(item.cost)}
                    {item.cost.total === null ? <small>Полная стоимость неизвестна</small> : null}
                  </td>
                  <td>
                    <button
                      className="outline-button"
                      onClick={() => {
                        useSceneStore.getState().switchConfiguration(item.id)
                        close()
                      }}
                    >
                      {active === item.id ? 'Открыта' : 'Открыть'}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="helper-text">
        UNKNOWN не считается покрытием. Резерв требует разных пригодных сканеров. Успех ZXing
        проверяет изображение и не подтверждает алгоритм промышленной модели.
      </p>
    </section>
  )
}
