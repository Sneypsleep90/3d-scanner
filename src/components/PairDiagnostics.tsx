import type { GeometryStatus, PairResult } from '../engine/visibility'

const geometryNames: Record<GeometryStatus, string> = {
  VISIBLE: 'подтверждена',
  PARTIALLY_VISIBLE: 'частичная',
  OUT_OF_FOV: 'вне поля зрения',
  OCCLUDED: 'перекрыт',
  BACK_FACING: 'поверхность отвернута',
  UNKNOWN: 'неизвестна',
}

export function PairDiagnostics({ pair }: { pair: PairResult }) {
  return (
    <div className="pair-diagnostics">
      <p>Геометрическая видимость: {geometryNames[pair.geometry.status]}</p>
      <p>Оптическая пригодность: {pair.optical.status}</p>
      <p>Совместимость: {pair.compatibility.status}</p>
      <p>
        Перекрытия:{' '}
        {pair.visibleSamples === 9 ? 'отсутствуют' : `${9 - pair.visibleSamples} из 9 лучей`}
      </p>
      {pair.checks && (
        <ul className="criterion-list" aria-label="Независимые критерии">
          {pair.checks.map((item) => (
            <li key={item.label} data-status={item.status}>
              <b
                aria-label={
                  { PASS: 'Выполнено', FAIL: 'Нарушено', UNKNOWN: 'Неизвестно' }[item.status]
                }
              >
                {{ PASS: '✓', FAIL: '×', UNKNOWN: '?' }[item.status]}
              </b>
              <span>
                {item.label}
                {item.detail && <small>{item.detail}</small>}
              </span>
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
    </div>
  )
}
