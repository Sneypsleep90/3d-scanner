import { configurationDiagnostics } from '../engine/diagnostics'
import { specificationInfo } from '../engine/specifications'
import type { PairResult } from '../engine/visibility'
import type { SceneConfig } from '../types/config'

export function ConfigurationDiagnostics({
  config,
  results,
  edit,
}: {
  config: SceneConfig
  results: PairResult[]
  edit: (id: string) => void
}) {
  const groups = configurationDiagnostics(config, results)
  return (
    <section
      className="configuration-diagnostics"
      aria-label="Диагностика характеристик конфигурации"
    >
      <h3>Характеристики оборудования</h3>
      {groups.length ? (
        groups.map((group) => (
          <details key={group.profileId}>
            <summary>
              {group.name} · {group.scannerIds.length} сканеров · не хватает {group.missing.length},
              источники не подтверждены {group.unverified.length}
            </summary>
            {group.needsProfileConfirmation ? (
              <p>
                Паспортное происхождение профиля не подтверждено. Учебные и инженерные значения
                позволяют выполнить предварительную оценку.
              </p>
            ) : null}
            {group.missing.length ? (
              <>
                <b>Недостающие обязательные характеристики</b>
                <ul>
                  {group.missing.map((key) => {
                    const info = specificationInfo(key)
                    return (
                      <li key={key}>
                        <strong>{info.label}</strong> · {info.term} · {info.unit}
                        <p>
                          {info.explanation} Где искать: {info.location}.
                        </p>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : (
              <p>Пропусков значений в текущих проверках нет.</p>
            )}
            {group.unverified.length ? (
              <p>
                Уточните источники:{' '}
                {group.unverified.map((key) => specificationInfo(key).label).join(', ')}.
              </p>
            ) : null}
            <button className="outline-button" onClick={() => edit(group.profileId)}>
              Заполнить характеристики · {group.name}
            </button>
          </details>
        ))
      ) : (
        <p>
          Пропусков характеристик для доступных проверок нет. Известные нарушения показаны в
          результатах пар.
        </p>
      )}
    </section>
  )
}
