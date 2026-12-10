import type { DecoderReport } from './reports'
import type { SceneConfig } from '../types/config'
import './decoder.css'

export function DecoderPanel({
  config,
  report,
  stale,
  busy,
  error,
  disabled,
  storageAvailable,
  onDecode,
}: {
  config: SceneConfig
  report: DecoderReport | undefined
  stale: boolean
  busy: boolean
  error: string | null
  disabled: boolean
  storageAvailable: boolean
  onDecode: () => void
}) {
  const values = new Set(report?.detections.map((item) => item.value) ?? [])
  const matched = config.containers.items.filter((container) =>
    config.barcodes.some(
      (label) => label.enabled && label.containerId === container.id && values.has(label.value),
    ),
  )
  return (
    <section className="decoder-panel" aria-label="Виртуальный декодер">
      <div className="decoder-toolbar">
        <button
          type="button"
          className="primary-button"
          onClick={onDecode}
          disabled={disabled || busy}
        >
          {busy ? 'Распознавание…' : 'Распознать штрихкоды'}
        </button>
        <strong role="status" data-testid="decoder-status">
          {busy
            ? 'Обработка виртуального кадра'
            : stale
              ? 'Результат неактуален — повторите декодирование'
              : !report
                ? 'Декодирование не выполнялось'
                : report.detections.length
                  ? 'Распознан виртуальным декодером'
                  : 'Не распознан виртуальным декодером'}
        </strong>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {report ? (
        <div className={stale ? 'decoder-stale' : ''} data-testid="decoder-results">
          <p>
            <strong>
              Найдено уникальных идентификаторов: {matched.length} из{' '}
              {config.containers.items.length}.
            </strong>{' '}
            {new Set(report.detections.map((item) => item.value)).size} уникальных значений ·{' '}
            {report.durationMs.toFixed(0)} мс · {report.width} × {report.height} px
          </p>
          <ul className="decoder-container-list">
            {config.containers.items.map((container, index) => (
              <li key={container.id}>
                Контейнер {index + 1} —{' '}
                {matched.some((item) => item.id === container.id) ? 'распознан' : 'не распознан'}
              </li>
            ))}
          </ul>
          {report.detections.length ? (
            <ul className="decoder-values">
              {report.detections.map((item, index) => (
                <li key={`${item.value}-${index}`}>
                  <code>{item.value}</code> · {item.format}
                  {item.inverted ? ' · программная инверсия кадра' : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p>Штрихкоды в растровом кадре не обнаружены.</p>
          )}
          <small>
            Проверена также программная инверсия. Она не подтверждает поддержку инверсных кодов
            оборудованием.
          </small>
        </div>
      ) : null}
      {!storageAvailable ? (
        <p role="alert">
          Хранилище недоступно: отчёт доступен до закрытия приложения. Сохраните JSON рабочего
          пространства.
        </p>
      ) : null}
      <small>
        Идеализированное изображение: без модели размытия, экспозиции, шума и бликов. ZXing-C++
        отличается от алгоритма производителя; успех и отказ не изменяют паспортную пригодность.
      </small>
    </section>
  )
}
