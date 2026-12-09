import { Barcode as BarcodeIcon, Copy, Maximize2, Plus, Trash2 } from 'lucide-react'
import { getMarking, QUIET_MINIMUMS } from '../engine/marking'
import { useSceneStore } from '../store/sceneStore'
import { CODE_NAMES, symbologySchema, type Barcode, type BarcodeSide } from '../types/config'
import { metres, NumberField, SelectField, TextField, Toggle } from './ui'

const SIDES: { value: BarcodeSide; label: string }[] = [
  { value: 'front', label: 'Передняя · +Z' },
  { value: 'back', label: 'Задняя · −Z' },
  { value: 'left', label: 'Левая · −X' },
  { value: 'right', label: 'Правая · +X' },
  { value: 'top', label: 'Верхняя · +Y' },
]
const QUIET_SIDES = [
  { key: 'left', label: 'Слева', ariaLabel: 'Свободная зона слева' },
  { key: 'right', label: 'Справа', ariaLabel: 'Свободная зона справа' },
  { key: 'top', label: 'Сверху', ariaLabel: 'Свободная зона сверху' },
  { key: 'bottom', label: 'Снизу', ariaLabel: 'Свободная зона снизу' },
] as const
const physical = (value: number) =>
  value > 0 ? (value * 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 }) : '—'

function quietWithMinimums(barcode: Barcode, symbology = barcode.symbology) {
  const minimum = QUIET_MINIMUMS[symbology]
  return {
    left: Math.max(barcode.quietZone.left, minimum.left),
    right: Math.max(barcode.quietZone.right, minimum.right),
    top: Math.max(barcode.quietZone.top, minimum.top),
    bottom: Math.max(barcode.quietZone.bottom, minimum.bottom),
  }
}

export function BarcodeEditor({ id }: { id: string }) {
  const barcode = useSceneStore((state) => state.config.barcodes.find((item) => item.id === id))
  const containers = useSceneStore((state) => state.config.containers.items)
  const update = useSceneStore((state) => state.updateBarcode)
  const duplicate = useSceneStore((state) => state.duplicateBarcode)
  const remove = useSceneStore((state) => state.removeBarcode)
  const applyAll = useSceneStore((state) => state.applyBarcodeToAll)
  const copyAll = useSceneStore((state) => state.copyBarcodeToAll)
  const select = useSceneStore((state) => state.select)
  const openEditor = useSceneStore((state) => state.openMarkingEditor)
  if (!barcode)
    return <p className="helper-text">Этикетка удалена. Выберите другой объект в дереве.</p>

  const marking = getMarking(barcode)
  const minimum = QUIET_MINIMUMS[barcode.symbology]
  const container = containers.find((item) => item.id === barcode.containerId)
  const fitLabel = () => {
    const quietZone = quietWithMinimums(barcode)
    const fitted = getMarking({ ...barcode, quietZone })
    if (!fitted.columns || !fitted.rows) return
    // Round upwards to keep the physical fit valid at floating-point boundaries.
    const roundUp = (value: number) => Math.ceil(value * 1e9) / 1e9
    update(id, {
      quietZone,
      width: roundUp(fitted.requiredWidth),
      height: roundUp(fitted.requiredHeight),
    })
  }

  return (
    <>
      <div className="object-label editor-object-label">
        <BarcodeIcon size={16} aria-hidden="true" />
        <strong title={barcode.id}>{barcode.id}</strong>
        <span title={container?.name}>{container?.name ?? barcode.containerId}</span>
      </div>
      <button className="editor-action" onClick={() => openEditor(true)}>
        <Maximize2 size={14} />
        Открыть плоский редактор А/Б
      </button>
      {barcode.templateLinked ? (
        <p className="helper-text">
          Связано с общим шаблоном стороны. Индивидуальная правка ниже отключит связь; в плоском
          редакторе можно менять всю сторону.
        </p>
      ) : null}
      <TextField
        label="ID экземпляра"
        ariaLabel="ID экземпляра этикетки"
        value={barcode.id}
        onChange={(value) => {
          const nextId = value.trim()
          update(id, { id: nextId })
          // Changing the ID must keep the renamed instance selected.
          const labels = useSceneStore.getState().config.barcodes
          if (
            nextId !== id &&
            labels.some((item) => item.id === nextId) &&
            !labels.some((item) => item.id === id)
          ) {
            select({ kind: 'barcode', id: nextId })
          }
        }}
      />
      <TextField
        label="Содержимое кода"
        value={barcode.value}
        onChange={(value) => update(id, { value })}
      />
      <p className="helper-text">
        ID уникален для экземпляра этикетки. Содержимое кодируется в символе и может повторяться на
        любых этикетках.
      </p>
      <SelectField
        label="Контейнер этикетки"
        value={barcode.containerId}
        onChange={(containerId) => update(id, { containerId })}
        options={containers.map((item) => ({ value: item.id, label: `${item.id} · ${item.name}` }))}
      />
      <SelectField
        label="Тип кода"
        value={barcode.symbology}
        onChange={(value) => {
          const parsed = symbologySchema.safeParse(value)
          if (parsed.success)
            update(id, {
              symbology: parsed.data,
              quietZone: quietWithMinimums(barcode, parsed.data),
            })
        }}
        options={symbologySchema.options.map((value) => ({ value, label: CODE_NAMES[value] }))}
      />
      <SelectField
        label="Сторона контейнера"
        value={barcode.side}
        onChange={(value) => {
          const side = SIDES.find((option) => option.value === value)
          if (side) update(id, { side: side.value })
        }}
        options={SIDES}
      />
      <fieldset className="editor-fieldset">
        <legend>Размер этикетки</legend>
        <div className="field-grid two">
          <NumberField
            label="Ширина"
            ariaLabel="Ширина этикетки"
            value={barcode.width * 1000}
            onChange={(value) => update(id, { width: metres(value) })}
            min={0.001}
            step={0.1}
          />
          <NumberField
            label="Высота"
            ariaLabel="Высота этикетки"
            value={barcode.height * 1000}
            onChange={(value) => update(id, { height: metres(value) })}
            min={0.001}
            step={0.1}
          />
        </div>
      </fieldset>
      <fieldset className="editor-fieldset">
        <legend>Положение на грани</legend>
        <div className="field-grid two">
          <NumberField
            label="U"
            ariaLabel="Смещение U этикетки"
            value={barcode.u * 1000}
            onChange={(value) => update(id, { u: metres(value) })}
          />
          <NumberField
            label="V"
            ariaLabel="Смещение V этикетки"
            value={barcode.v * 1000}
            onChange={(value) => update(id, { v: metres(value) })}
          />
        </div>
        <NumberField
          label="Поворот этикетки"
          value={barcode.rotation}
          unit="°"
          onChange={(rotation) => update(id, { rotation })}
        />
        <NumberField
          label="Отступ от края грани"
          value={barcode.margin * 1000}
          onChange={(value) => update(id, { margin: metres(value) })}
          min={0}
          step={0.1}
        />
        <p className="helper-text">
          U / V — локальные координаты от центра выбранной грани. Отступ задаёт минимальный зазор
          между этикеткой и краем контейнера.
        </p>
      </fieldset>
      <NumberField
        label="Размер модуля"
        value={barcode.moduleWidth * 1000}
        onChange={(value) => update(id, { moduleWidth: metres(value) })}
        min={0.001}
        step={0.01}
      />
      <fieldset className="editor-fieldset">
        <legend>Свободные зоны · в модулях</legend>
        <div className="field-grid two">
          {QUIET_SIDES.map(({ key, label, ariaLabel }) => (
            <NumberField
              key={key}
              label={label}
              ariaLabel={ariaLabel}
              unit="мод."
              value={barcode.quietZone[key]}
              min={0}
              onChange={(value) =>
                update(id, { quietZone: { ...barcode.quietZone, [key]: value } })
              }
            />
          ))}
        </div>
        <p className="helper-text">
          Минимум для {CODE_NAMES[barcode.symbology]}: слева {minimum.left}, справа {minimum.right},
          сверху {minimum.top}, снизу {minimum.bottom} модулей. При смене типа зоны увеличиваются до
          его минимума; содержимое сохраняется.
        </p>
      </fieldset>
      <Toggle
        label="Инверсная этикетка"
        checked={barcode.inverted}
        onChange={() => update(id, { inverted: !barcode.inverted })}
      />
      <Toggle
        label="Этикетка включена"
        checked={barcode.enabled}
        onChange={() => update(id, { enabled: !barcode.enabled })}
      />
      <div
        className={`marking-status ${marking.valid ? 'is-valid' : 'is-invalid'}`}
        aria-live="polite"
      >
        <strong>{marking.valid ? 'Символ готов' : 'Проверьте маркировку'}</strong>
        {marking.error ? <p>{marking.error}</p> : null}
        <dl className="marking-metrics">
          <div>
            <dt>Строки × столбцы</dt>
            <dd aria-label="Закодированные строки и столбцы">
              {marking.rows} × {marking.columns}
            </dd>
          </div>
          <div>
            <dt>Символ</dt>
            <dd aria-label="Физический размер символа">
              {physical(marking.symbolWidth)} × {physical(marking.symbolHeight)} мм
            </dd>
          </div>
          <div>
            <dt>С зонами</dt>
            <dd>
              {physical(marking.requiredWidth)} × {physical(marking.requiredHeight)} мм
            </dd>
          </div>
        </dl>
      </div>
      <button
        type="button"
        className="editor-action"
        onClick={fitLabel}
        disabled={!marking.columns || !marking.rows}
      >
        <Maximize2 size={14} aria-hidden="true" />
        Подогнать этикетку
      </button>
      <p className="helper-text">
        Подгонка задаёт размер по символу и свободным зонам, повышая зоны до минимума. Для 1D
        сохраняется высота этикетки, если в ней помещается хотя бы один модуль. Положение и
        содержимое сохраняются.
      </p>
      <div className="editor-action-group" aria-label="Действия с этикеткой">
        <button type="button" className="editor-action" onClick={() => duplicate(id)}>
          <Copy size={14} aria-hidden="true" />
          Дублировать этикетку
        </button>
        <button type="button" className="editor-action is-destructive" onClick={() => remove(id)}>
          <Trash2 size={14} aria-hidden="true" />
          Удалить этикетку
        </button>
      </div>
      <div className="editor-bulk-actions">
        <button
          type="button"
          className="editor-action"
          onClick={() => applyAll(id)}
          aria-describedby="apply-label-settings-help"
        >
          Применить настройки ко всем этикеткам
        </button>
        <p id="apply-label-settings-help" className="helper-text">
          Меняет тип кода, грань, U/V, размеры, поворот, отступ, модуль, свободные зоны, инверсию и
          включение у всех существующих этикеток. Сохраняет ID, содержимое и контейнер каждой. Новые
          этикетки не создаются.
        </p>
        <button
          type="button"
          className="editor-action"
          onClick={() => copyAll(id)}
          disabled={containers.length < 2}
          aria-describedby="copy-label-help"
        >
          <Plus size={14} aria-hidden="true" />
          Копировать этикетку на все контейнеры
        </button>
        <p id="copy-label-help" className="helper-text">
          Добавляет по одной новой этикетке на каждый другой контейнер с тем же содержимым и
          настройками, но новым ID. Существующие этикетки сохраняются; на исходном контейнере копия
          не создаётся. Повторное нажатие добавит ещё копии.
        </p>
      </div>
    </>
  )
}
