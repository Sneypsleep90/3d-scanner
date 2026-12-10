import { Box, Copy, Forklift, MoreHorizontal, Power, ScanLine, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import { useSceneStore } from '../store/sceneStore'
import { scannerInstallationSide } from '../store/groupPlacement'
import type { PairResult } from '../engine/visibility'

export function EquipmentPanel({
  results,
  add,
  replace,
}: {
  results: PairResult[]
  add: () => void
  replace: () => void
}) {
  const config = useSceneStore((s) => s.config)
  const selection = useSceneStore((s) => s.selection)
  const selectedIds = useSceneStore((s) => s.selectedScannerIds)
  const pairs = useMemo(() => {
    const groups = new Map<string, PairResult[]>()
    results.forEach((pair) =>
      groups.set(pair.scannerId, [...(groups.get(pair.scannerId) ?? []), pair]),
    )
    return groups
  }, [results])
  const state = () => useSceneStore.getState()
  return (
    <aside
      className="left-panel surface-panel equipment-panel"
      aria-label="Объекты и параметры сцены"
    >
      <div className="panel-heading">
        <ScanLine size={17} />
        <h2>Оборудование</h2>
        <span className="count-pill">{config.scanners.length}</span>
      </div>
      <div className="equipment-list">
        {!config.scanners.length ? (
          <div className="equipment-empty">
            <ScanLine size={28} />
            <strong>Добавьте первый сканер</strong>
            <p>Выберите профиль оборудования или создайте новый.</p>
            <button className="primary-button" onClick={add}>
              Добавить сканер
            </button>
          </div>
        ) : null}
        {config.scanners.map((scanner) => {
          const own = pairs.get(scanner.id) ?? []
          const covered = new Set(own.filter((pair) => pair.eligible).map((pair) => pair.barcodeId))
            .size
          const status = !scanner.enabled
            ? 'disabled'
            : covered
              ? 'pass'
              : own.some((pair) => pair.verdict === 'UNKNOWN')
                ? 'review'
                : 'fail'
          const side = scannerInstallationSide(config, scanner)
          const selected = selection.kind === 'scanner' && selection.id === scanner.id
          return (
            <div
              key={scanner.id}
              className={`equipment-row ${selected ? 'selected' : ''} ${scanner.enabled ? '' : 'disabled'}`}
            >
              <input
                type="checkbox"
                aria-label={`Включить ${scanner.id} в группу`}
                checked={selectedIds.includes(scanner.id)}
                onChange={() => state().setScannerSelection(scanner.id, true)}
              />
              <button
                className="equipment-select"
                aria-label={`Сканер ${scanner.id} · ${scanner.name}`}
                aria-pressed={selected}
                onClick={(event) => state().setScannerSelection(scanner.id, event.shiftKey)}
              >
                <span className="equipment-name">
                  <strong>{scanner.name}</strong>
                  <small>{side === 'left' ? 'Слева' : 'Справа'}</small>
                </span>
                <span className="equipment-model" title={scanner.model}>
                  {scanner.model}
                </span>
                <span className={`equipment-status ${status}`}>
                  {!scanner.enabled
                    ? '○ Отключён'
                    : `${status === 'pass' ? '✓' : status === 'review' ? '?' : '×'} ${covered} кодов расчётно`}
                </span>
              </button>
              <details className="action-menu equipment-menu">
                <summary aria-label={`Действия сканера ${scanner.id}`}>
                  <MoreHorizontal size={17} />
                </summary>
                <div
                  onClick={(event) =>
                    event.currentTarget.closest('details')?.removeAttribute('open')
                  }
                >
                  <button
                    onClick={() => {
                      state().select({ kind: 'scanner', id: scanner.id })
                      replace()
                    }}
                  >
                    Заменить модель
                  </button>
                  <button onClick={() => state().duplicateScanner(scanner.id)}>
                    <Copy size={14} />
                    Дублировать узел
                  </button>
                  <button
                    onClick={() => state().updateScanner(scanner.id, { enabled: !scanner.enabled })}
                  >
                    <Power size={14} />
                    {scanner.enabled ? 'Отключить' : 'Включить'}
                  </button>
                  <button onClick={() => state().removeScanner(scanner.id)}>
                    <Trash2 size={14} />
                    Удалить сканер
                  </button>
                </div>
              </details>
            </div>
          )
        })}
      </div>
      <div className="scene-object-groups">
        <details>
          <summary>
            <Box size={15} />
            Контейнеры и маркировка <span>3 / 6</span>
          </summary>
          <button
            className="tree-row"
            aria-label="Контейнеры"
            onClick={() => state().select({ kind: 'containers' })}
          >
            Общие размеры и маркировка
          </button>
          {config.containers.items.map((container) => (
            <div key={container.id}>
              <button
                className="tree-row"
                aria-label={`Контейнер ${container.id}`}
                onClick={() => state().select({ kind: 'container', id: container.id })}
              >
                {container.name}
              </button>
              <div className="equipment-label-links">
                {config.barcodes
                  .filter((label) => label.containerId === container.id)
                  .map((label) => (
                    <button
                      key={label.id}
                      aria-label={`Штрихкод ${label.id}`}
                      onClick={() => state().select({ kind: 'barcode', id: label.id })}
                    >
                      {label.side === 'left' ? 'Слева' : 'Справа'}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </details>
        <details>
          <summary>
            <Forklift size={15} />
            Погрузчик и площадка
          </summary>
          <button
            className="tree-row"
            aria-label="Погрузчик"
            onClick={() => state().select({ kind: 'forklift' })}
          >
            Положение и высота вил
          </button>
          <button className="tree-row" onClick={() => state().select({ kind: 'scene' })}>
            Зона остановки
          </button>
        </details>
        <details>
          <summary>
            Стойки <span>{config.stands.length}</span>
          </summary>
          {config.stands.map((stand) => (
            <button
              key={stand.id}
              className="tree-row"
              aria-label={`Стойка ${stand.id}`}
              onClick={() => state().select({ kind: 'stand', id: stand.id })}
            >
              {stand.name}
            </button>
          ))}
          <button className="tree-row" onClick={() => state().addStand()}>
            + Добавить стойку
          </button>
        </details>
      </div>
    </aside>
  )
}
