import { pairOutcomeLabel, type GeometryStatus, type PairResult } from '../engine/visibility'
import { SOURCE_NAMES, specificationInfo } from '../engine/specifications'

const geometryNames: Record<GeometryStatus, string> = {
  VISIBLE: 'подтверждена геометрическим расчётом',
  PARTIALLY_VISIBLE: 'частичная',
  OUT_OF_FOV: 'вне поля зрения',
  OCCLUDED: 'перекрыт',
  BACK_FACING: 'поверхность отвернута',
  UNKNOWN: 'неизвестна',
}
const statusNames = {
  PASS: 'Выполнено',
  FAIL: 'Нарушено',
  UNKNOWN: 'Недостаточно данных',
  NOT_APPLICABLE: 'Неприменимо',
}
export function PairDiagnostics({ pair }: { pair: PairResult }) {
  return (
    <div className="pair-diagnostics">
      <p>
        <strong>{pairOutcomeLabel(pair)}</strong>
      </p>
      <p>Геометрическая видимость: {geometryNames[pair.geometry.status]}</p>
      <p>Предварительная оптическая пригодность: {pair.optical.status}</p>
      <p>
        Паспортная пригодность:{' '}
        {pair.eligible
          ? 'PASS'
          : pair.verdict === 'FAIL' && !pair.assumptionBased
            ? 'FAIL'
            : 'не подтверждена'}
      </p>
      {pair.assumptionBased ? (
        <p>
          Используются предварительные инженерные допущения. Поддержка оборудования ими не
          подтверждается.
        </p>
      ) : null}
      {pair.checks && (
        <ul className="criterion-list" aria-label="Независимые критерии">
          {pair.checks.map((item) => (
            <li key={item.id} data-status={item.status}>
              <b aria-label={statusNames[item.status]}>
                {{ PASS: '✓', FAIL: '×', UNKNOWN: '?', NOT_APPLICABLE: '—' }[item.status]}
              </b>
              <div>
                <strong>{item.label}</strong> · {item.status}
                {item.actual ? <small>Получено: {item.actual}</small> : null}
                {item.required ? <small>Требуется: {item.required}</small> : null}
                {item.detail ? <small>{item.detail}</small> : null}
                {item.source && item.status !== 'NOT_APPLICABLE' ? (
                  <small>Источник: {SOURCE_NAMES[item.source]}</small>
                ) : null}
                {item.missing.length ? (
                  <details className="criterion-help">
                    <summary>
                      Не хватает:{' '}
                      {item.missing.map((key) => specificationInfo(key).label).join(', ')}
                    </summary>
                    {item.missing.map((key) => {
                      const info = specificationInfo(key)
                      return (
                        <p key={key}>
                          <b>{info.label}</b> · {info.term} · {info.unit}
                          <br />
                          {info.explanation}
                          <br />
                          Где искать: {info.location}.
                        </p>
                      )
                    })}
                  </details>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {pair.geometry.status !== 'VISIBLE' ? <p>{pair.geometry.reason}</p> : null}
      {pair.optical.reasons.length ? (
        <ul>
          {pair.optical.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {pair.compatibility.reasons.length ? (
        <ul>
          {pair.compatibility.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {pair.unverifiedSpecifications.length ? (
        <details>
          <summary>
            Неподтверждённые источники характеристик ({pair.unverifiedSpecifications.length})
          </summary>
          <ul>
            {pair.unverifiedSpecifications.map((key) => (
              <li key={key}>{specificationInfo(key).label}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="helper-text">
        Виртуальное декодирование выполняется отдельно в окне сканера; расчёт не подтверждает чтение
        промышленным оборудованием.
      </p>
    </div>
  )
}
