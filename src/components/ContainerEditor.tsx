import { useEffect, useState } from 'react'
import { Box, Layers3 } from 'lucide-react'
import { useSceneStore } from '../store/sceneStore'
import { metres, NumberField, TextField } from './ui'

export function ContainerEditor({ id }: { id: string }) {
  const item = useSceneStore((state) =>
    state.config.containers.items.find((container) => container.id === id),
  )
  const update = useSceneStore((state) => state.updateContainerItem)
  if (!item)
    return <p className="helper-text">Контейнер удалён. Выберите другой объект в списке.</p>
  return (
    <>
      <div className="object-label editor-object-label">
        <Box size={16} aria-hidden="true" />
        <strong title={item.name}>{item.name}</strong>
      </div>
      <TextField
        label="Имя контейнера"
        value={item.name}
        onChange={(name) => update(id, { name })}
      />
      <details className="rename-device">
        <summary>Идентификатор контейнера</summary>
        <TextField
          label="ID контейнера"
          value={item.id}
          onChange={(value) => update(id, { id: value.trim() })}
        />
        <p className="helper-text">
          ID уникален. При его изменении все этикетки остаются на этом контейнере.
        </p>
      </details>
      <fieldset className="editor-fieldset">
        <legend>Размеры всех трёх контейнеров</legend>
        <NumberField
          label="Ширина"
          ariaLabel="Ширина выбранного контейнера"
          value={item.width * 1000}
          onChange={(value) => update(id, { width: metres(value) })}
          min={0.001}
          step={10}
        />
        <div className="field-grid two">
          <NumberField
            label="Глубина"
            ariaLabel="Глубина выбранного контейнера"
            value={item.depth * 1000}
            onChange={(value) => update(id, { depth: metres(value) })}
            min={0.001}
            step={10}
          />
          <NumberField
            label="Высота"
            ariaLabel="Высота выбранного контейнера"
            value={item.height * 1000}
            onChange={(value) => update(id, { height: metres(value) })}
            min={0.001}
            step={10}
          />
        </div>
      </fieldset>
      <fieldset className="editor-fieldset">
        <legend>Центр относительно вил</legend>
        <div className="field-grid three">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <NumberField
              key={axis}
              label={axis.toUpperCase()}
              ariaLabel={`Локальная позиция ${axis.toUpperCase()} контейнера`}
              value={item.position[axis] * 1000}
              onChange={(value) =>
                update(id, { position: { ...item.position, [axis]: metres(value) } })
              }
              compact
            />
          ))}
        </div>
        <NumberField
          label="Поворот контейнера"
          value={item.yaw}
          unit="°"
          onChange={(yaw) => update(id, { yaw })}
        />
        <p className="helper-text">
          Y — высота центра над вилами, без высоты подъёма вил. X / Z и поворот заданы относительно
          погрузчика. Положение соседних контейнеров не меняется; габариты общие для всех трёх.
        </p>
      </fieldset>
    </>
  )
}

export function ContainerGroupEditor() {
  const containers = useSceneStore((state) => state.config.containers)
  const update = useSceneStore((state) => state.updateContainers)
  const restack = useSceneStore((state) => state.restackContainers)
  const notify = useSceneStore((state) => state.notify)
  const openMarkingEditor = useSceneStore((state) => state.openMarkingEditor)
  const [dimensions, setDimensions] = useState({
    width: containers.width,
    depth: containers.depth,
    height: containers.height,
  })
  useEffect(() => {
    setDimensions({ width: containers.width, depth: containers.depth, height: containers.height })
  }, [containers.width, containers.depth, containers.height])
  return (
    <>
      <p className="helper-text">
        Три контейнера имеют одинаковые размеры. Положения и повороты настраиваются отдельно.
      </p>
      <fieldset className="editor-fieldset">
        <legend>Размеры для всех контейнеров</legend>
        <NumberField
          label="Ширина"
          ariaLabel="Ширина контейнера"
          value={dimensions.width * 1000}
          onChange={(value) => setDimensions((current) => ({ ...current, width: metres(value) }))}
          min={0.001}
          step={10}
        />
        <div className="field-grid two">
          <NumberField
            label="Глубина"
            ariaLabel="Глубина контейнера"
            value={dimensions.depth * 1000}
            onChange={(value) => setDimensions((current) => ({ ...current, depth: metres(value) }))}
            min={0.001}
            step={10}
          />
          <NumberField
            label="Высота"
            ariaLabel="Высота контейнера"
            value={dimensions.height * 1000}
            onChange={(value) =>
              setDimensions((current) => ({ ...current, height: metres(value) }))
            }
            min={0.001}
            step={10}
          />
        </div>
        <button
          type="button"
          className="editor-action"
          aria-describedby="container-sizes-help"
          onClick={() => {
            update(dimensions)
            notify(
              `Размеры применены к контейнерам: ${containers.items.length}. Позиции сохранены.`,
            )
          }}
        >
          Применить размеры ко всем
        </button>
        <p id="container-sizes-help" className="helper-text">
          Применяет три размера ко всем существующим контейнерам при сохранении количества.
          Сохраняет ID, имена, позиции, повороты и этикетки.
        </p>
      </fieldset>
      <NumberField
        label="Зазор между контейнерами"
        value={containers.gap * 1000}
        onChange={(value) => update({ gap: metres(value) })}
        min={0}
        step={5}
      />
      <NumberField
        label="Вертикальный шаг штабеля"
        value={(containers.height + containers.gap) * 1000}
        min={containers.height * 1000}
        onChange={(v) => update({ gap: Math.max(0, v / 1000 - containers.height) })}
      />
      <fieldset className="editor-fieldset">
        <legend>Смещение стопки относительно вил</legend>
        <div className="field-grid three">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <NumberField
              key={axis}
              label={axis.toUpperCase()}
              ariaLabel={`Смещение стопки ${axis.toUpperCase()}`}
              value={containers.stackOffset[axis] * 1000}
              onChange={(v) =>
                update({ stackOffset: { ...containers.stackOffset, [axis]: v / 1000 } })
              }
              compact
            />
          ))}
        </div>
      </fieldset>
      <button
        type="button"
        className="editor-action"
        onClick={restack}
        disabled={!containers.items.length}
        aria-describedby="restack-containers-help"
      >
        <Layers3 size={14} aria-hidden="true" />
        Выстроить контейнеры в стопку
      </button>
      <p id="restack-containers-help" className="helper-text">
        Ставит контейнеры над вилами по порядку дерева, с указанным зазором и смещением стопки;
        повороты обнуляются. Размеры всех трёх контейнеров и этикетки сохраняются. Изменение зазора
        само по себе не перемещает контейнеры.
      </p>
      <button className="editor-action" onClick={() => openMarkingEditor(true)}>
        Штрихкоды · общий шаблон LEFT/RIGHT
      </button>
    </>
  )
}
