import { useEffect, useState } from 'react'
import { Box, Copy, Layers3, Plus, Trash2 } from 'lucide-react'
import { useSceneStore } from '../store/sceneStore'
import { metres, NumberField, TextField } from './ui'

export function ContainerEditor({ id }: { id: string }) {
  const item = useSceneStore((state) =>
    state.config.containers.items.find((container) => container.id === id),
  )
  const update = useSceneStore((state) => state.updateContainerItem)
  const duplicate = useSceneStore((state) => state.duplicateContainer)
  const remove = useSceneStore((state) => state.removeContainer)
  const addBarcode = useSceneStore((state) => state.addBarcode)
  if (!item)
    return <p className="helper-text">Контейнер удалён. Выберите другой объект в дереве.</p>
  return (
    <>
      <div className="object-label editor-object-label">
        <Box size={16} aria-hidden="true" />
        <strong title={item.id}>{item.id}</strong>
        <span title={item.name}>{item.name}</span>
      </div>
      <TextField
        label="ID контейнера"
        value={item.id}
        onChange={(value) => update(id, { id: value.trim() })}
      />
      <TextField
        label="Имя контейнера"
        value={item.name}
        onChange={(name) => update(id, { name })}
      />
      <p className="helper-text">
        ID уникален. При его изменении все этикетки остаются на этом контейнере.
      </p>
      <fieldset className="editor-fieldset">
        <legend>Индивидуальные размеры</legend>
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
          погрузчика. Размеры и положение соседних контейнеров не меняются.
        </p>
      </fieldset>
      <button type="button" className="editor-action" onClick={() => addBarcode(id)}>
        <Plus size={14} aria-hidden="true" />
        Добавить этикетку на контейнер
      </button>
      <div className="editor-action-group" aria-label="Действия с контейнером">
        <button type="button" className="editor-action" onClick={() => duplicate(id)}>
          <Copy size={14} aria-hidden="true" />
          Дублировать контейнер
        </button>
        <button type="button" className="editor-action is-destructive" onClick={() => remove(id)}>
          <Trash2 size={14} aria-hidden="true" />
          Удалить контейнер
        </button>
      </div>
      <p className="helper-text">
        Копия создаётся рядом вместе с этикетками: содержимое сохраняется, все ID новые. При
        удалении контейнера удаляются только его этикетки.
      </p>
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
        Каждый контейнер имеет собственные размеры и положение. Выберите его в дереве для точной
        настройки.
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
          Применяет три размера ко всем существующим контейнерам и задаёт их для новых. Сохраняет
          ID, имена, позиции, повороты и этикетки.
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
        повороты обнуляются. Индивидуальные размеры и этикетки сохраняются. Изменение зазора само по
        себе не перемещает контейнеры.
      </p>
      <button className="editor-action" onClick={() => openMarkingEditor(true)}>
        Штрихкоды · общий шаблон А/Б
      </button>
    </>
  )
}
