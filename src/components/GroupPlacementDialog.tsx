import { useState } from 'react'
import { useSceneStore } from '../store/sceneStore'
import { scannerIdsInScope } from '../store/groupPlacement'
import { WorkspaceModal } from './WorkspaceControls'
import { NumberField } from './ui'
import { LayoutToolbar } from './LayoutToolbar'

export function GroupPlacementDialog({
  close,
  compare,
}: {
  close: () => void
  compare: () => void
}) {
  const config = useSceneStore((s) => s.config)
  const selection = useSceneStore((s) => s.selection)
  const [scope, setScope] = useState<'selected' | 'left' | 'right' | 'current'>('current')
  const [distance, setDistance] = useState(0)
  const [height, setHeight] = useState(0)
  const [horizontal, setHorizontal] = useState(0)
  const ids = scannerIdsInScope(
    config,
    scope,
    selection.kind === 'scanner' ? selection.id : undefined,
  )
  const apply = useSceneStore.getState().arrangeScannerGroup
  return (
    <WorkspaceModal title="Размещение группы сканеров" close={close}>
      <label className="workspace-field">
        Область перемещения
        <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
          <option value="selected" disabled={selection.kind !== 'scanner'}>
            Один выбранный сканер
          </option>
          <option value="left">Все сканеры слева</option>
          <option value="right">Все сканеры справа</option>
          <option value="current">Все сканеры текущей конфигурации</option>
        </select>
      </label>
      <p className="helper-text">
        Выбрано устройств: {ids.length}. Смещения сохраняют взаимное расположение. Положительное
        расстояние отдаляет сканеры от стопки, отрицательное приближает.
      </p>
      <div className="field-grid three">
        <NumberField label="Изменение расстояния" value={distance} onChange={setDistance} />
        <NumberField label="Изменение высоты" value={height} onChange={setHeight} />
        <NumberField label="Горизонтальный сдвиг" value={horizontal} onChange={setHorizontal} />
      </div>
      <button
        className="primary-button full-width"
        disabled={!ids.length}
        onClick={() => {
          apply(ids, {
            kind: 'shift',
            distance: distance / 1000,
            height: height / 1000,
            horizontal: horizontal / 1000,
          })
          setDistance(0)
          setHeight(0)
          setHorizontal(0)
        }}
      >
        Применить смещения
      </button>
      <div className="group-placement-actions">
        <button
          className="outline-button"
          disabled={!ids.length}
          onClick={() => apply(ids, { kind: 'distribute' })}
        >
          Распределить по высоте
        </button>
        <button
          className="outline-button"
          disabled={!ids.length}
          onClick={() => apply(ids, { kind: 'symmetric' })}
        >
          Расположить симметрично
        </button>
        <button
          className="outline-button"
          disabled={!ids.length}
          onClick={() => apply(ids, { kind: 'aim' })}
        >
          Направить на соответствующие цели
        </button>
      </div>
      <details className="advanced-comparison">
        <summary>Заменить оборудование шаблоном</summary>
        <p className="helper-text">
          Это действие пересоздаёт все сканеры и стойки текущей конфигурации. Число устройств
          свободное.
        </p>
        <LayoutToolbar compare={compare} />
      </details>
    </WorkspaceModal>
  )
}
