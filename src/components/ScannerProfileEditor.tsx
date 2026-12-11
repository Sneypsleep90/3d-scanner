import { useState } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { CODE_NAMES, type ScannerProfile } from '../types/config'
import { scannerFov, missingSpecifications } from '../engine/calibration'
import { createScanner } from '../store/defaults'
import {
  CapabilityField,
  NullableNumberField,
  PanelSection,
  SelectField,
  TextField,
  Toggle,
} from './ui'

import { SourceFields } from './SpecificationDialog'
import {
  NUMERIC_SPECIFICATIONS,
  type NumericSpecification,
  type SpecificationKey,
} from '../engine/specifications'

type Props = {
  profile: ScannerProfile
  onChange: (patch: Partial<ScannerProfile>) => void
  usage: number
  currency: string
}
export function ScannerProfileEditor({ profile: p, onChange, usage, currency }: Props) {
  const calibrated = scannerFov({
    ...createScanner(0),
    ...p,
    id: 'preview',
    name: p.name,
    profileId: p.id,
  })
  const missing = missingSpecifications(
    {
      ...createScanner(0),
      ...p,
      id: 'preview',
      name: p.name,
      profileId: p.id,
    },
    undefined,
    p.readingMapSymbologies[0],
  )
  return (
    <div className="profile-editor">
      <div className="profile-impact" role="status">
        Версия {p.revision}. Изменения общего профиля применятся к {usage} связанным экземплярам во
        всех конфигурациях. Для индивидуальных характеристик создайте копию профиля.
      </div>
      <div className="properties-block">
        <TextField
          label="Название профиля"
          value={p.name}
          onChange={(name) => onChange({ name })}
        />
        <div className="field-grid two">
          <TextField
            label="Производитель"
            value={p.manufacturer}
            onChange={(manufacturer) => onChange({ manufacturer })}
          />
          <TextField
            label="Название модели сканера"
            value={p.model}
            onChange={(model) => onChange({ model })}
          />
        </div>
        <TextField
          label="Модель объектива"
          value={p.lensModel}
          onChange={(lensModel) => onChange({ lensModel })}
        />
        <SelectField
          label="Источник характеристик"
          value={p.dataSource}
          onChange={(value) => {
            if (value === 'demo' || value === 'missing' || value === 'datasheet')
              onChange({ dataSource: value })
          }}
          options={[
            { value: 'missing', label: 'Неизвестно / не подтверждено' },
            { value: 'demo', label: 'Учебный расчётный профиль' },
            { value: 'datasheet', label: 'Внесены из паспорта' },
          ]}
        />
        <TextField
          label="Комментарий к характеристикам"
          value={p.comment}
          onChange={(comment) => onChange({ comment })}
        />
        <TextField
          label="Документ или ссылка на паспорт"
          value={p.datasheetReference}
          onChange={(datasheetReference) => onChange({ datasheetReference })}
        />
        <div className="field-grid two">
          <NullableNumberField
            label="Цена сканера"
            value={p.price}
            unit={p.priceCurrency ?? currency}
            min={0}
            step={100}
            onChange={(price) => onChange({ price, priceCurrency: p.priceCurrency ?? currency })}
          />
          <TextField
            label="Валюта цены · ISO"
            value={p.priceCurrency ?? ''}
            onChange={(value) =>
              onChange({ priceCurrency: value.trim() ? value.toUpperCase() : null })
            }
          />
        </div>
      </div>
      <PanelSection title="Оптика и матрица">
        <p className="helper-text">
          Пустое поле = UNKNOWN. Разрешение берите в пикселях, физический размер сенсора и фокус — в
          мм.
        </p>
        <div className="field-grid two">
          <NullableNumberField
            label="Ширина матрицы"
            value={p.resolutionWidth}
            unit="px"
            min={1}
            onChange={(value) =>
              onChange({ resolutionWidth: value === null ? null : Math.round(value) })
            }
          />
          <NullableNumberField
            label="Высота матрицы"
            value={p.resolutionHeight}
            unit="px"
            min={1}
            onChange={(value) =>
              onChange({ resolutionHeight: value === null ? null : Math.round(value) })
            }
          />
          <NullableNumberField
            label="Сенсор W"
            value={p.sensorWidth}
            min={0.001}
            step={0.01}
            onChange={(sensorWidth) => onChange({ sensorWidth })}
          />
          <NullableNumberField
            label="Сенсор H"
            value={p.sensorHeight}
            min={0.001}
            step={0.01}
            onChange={(sensorHeight) => onChange({ sensorHeight })}
          />
          <NullableNumberField
            label="Размер пикселя"
            value={p.pixelSize}
            unit="мкм"
            min={0.001}
            step={0.01}
            onChange={(pixelSize) => onChange({ pixelSize })}
          />
          <NullableNumberField
            label="Фокусное расстояние"
            value={p.focalLength}
            min={0.001}
            step={0.1}
            onChange={(focalLength) => onChange({ focalLength })}
          />
        </div>
        <SelectField
          label="Источник расчёта FOV"
          value={p.fovSource}
          options={[
            { value: 'angles', label: 'Паспортные углы HFOV / VFOV' },
            { value: 'sensor', label: 'Размер сенсора и фокус' },
            { value: 'table', label: 'Паспортная таблица на дистанции' },
            ...(p.fovSource === 'legacy'
              ? [{ value: 'legacy', label: 'Совместимость: углы, затем сенсор' }]
              : []),
          ]}
          onChange={(value) => {
            if (value === 'angles' || value === 'sensor' || value === 'table')
              onChange({ fovSource: value })
          }}
        />
        <div className="field-grid two">
          <NullableNumberField
            label="FOV по горизонтали"
            value={p.horizontalFov}
            unit="°"
            min={0.01}
            max={179.99}
            step={0.1}
            onChange={(horizontalFov) => onChange({ horizontalFov })}
          />
          <NullableNumberField
            label="FOV по вертикали"
            value={p.verticalFov}
            unit="°"
            min={0.01}
            max={179.99}
            step={0.1}
            onChange={(verticalFov) => onChange({ verticalFov })}
          />
        </div>
        <p className="helper-text">
          {p.fovSource === 'sensor'
            ? 'Используется 2 × atan(сенсор / 2f); ручные углы не участвуют.'
            : p.fovSource === 'table'
              ? 'Камера и PPM используют консервативную угловую огибающую всех строк. Попадание проверяется по фактическим сечениям, включая промежуточные глубины. Линейная интерполяция, без экстраполяции.'
              : 'Используются только заданные углы; изменение сенсора не меняет этот источник.'}
        </p>
        <output className="calibrated-fov">
          Расчётное поле:{' '}
          {calibrated
            ? `${calibrated.horizontalFov.toFixed(2)}° × ${calibrated.verticalFov.toFixed(2)}°`
            : 'нет калибровки'}
        </output>
        <div className="field-grid two">
          <NullableNumberField
            label="Мин. дистанция"
            value={p.minDistance === null ? null : p.minDistance * 1000}
            min={0.001}
            onChange={(v) => onChange({ minDistance: v === null ? null : v / 1000 })}
          />
          <NullableNumberField
            label="Макс. дистанция"
            value={p.maxDistance === null ? null : p.maxDistance * 1000}
            min={0.001}
            onChange={(v) => onChange({ maxDistance: v === null ? null : v / 1000 })}
          />
        </div>
      </PanelSection>
      <PanelSection title="Корпус и оптический центр" defaultOpen={false}>
        <p className="helper-text">
          Размеры корпуса и координаты объектива задаются в миллиметрах относительно шарнира
          корпуса. Для неизвестных размеров отображается схематический корпус. Пустая координата
          объектива использует монтажное смещение экземпляра.
        </p>
        <div className="field-grid three">
          {(
            [
              ['bodyWidth', 'Ширина корпуса'],
              ['bodyHeight', 'Высота корпуса'],
              ['bodyDepth', 'Глубина корпуса'],
              ['lensOffsetX', 'Объектив X'],
              ['lensOffsetY', 'Объектив Y'],
              ['lensOffsetZ', 'Объектив Z'],
            ] as const
          ).map(([field, label]) => (
            <NullableNumberField
              key={field}
              label={label}
              value={p[field] === null ? null : p[field] * 1000}
              min={field.startsWith('body') ? 0.001 : undefined}
              onChange={(value) => onChange({ [field]: value === null ? null : value / 1000 })}
            />
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Резкость и пороги распознавания">
        <div className="field-grid two">
          <NullableNumberField
            label="Плоскость фокусировки"
            value={p.focusDistance === null ? null : p.focusDistance * 1000}
            min={0.001}
            onChange={(v) => onChange({ focusDistance: v === null ? null : v / 1000 })}
          />
          <NullableNumberField
            label="Минимальная ширина штриха"
            value={p.minModuleWidth === null ? null : p.minModuleWidth * 1000}
            min={0.001}
            step={0.001}
            onChange={(v) => onChange({ minModuleWidth: v === null ? null : v / 1000 })}
          />
          <NullableNumberField
            label="ГРИП · ближняя граница"
            value={p.depthOfFieldNear === null ? null : p.depthOfFieldNear * 1000}
            min={0.001}
            onChange={(v) => onChange({ depthOfFieldNear: v === null ? null : v / 1000 })}
          />
          <NullableNumberField
            label="ГРИП · дальняя граница"
            value={p.depthOfFieldFar === null ? null : p.depthOfFieldFar * 1000}
            min={0.001}
            onChange={(v) => onChange({ depthOfFieldFar: v === null ? null : v / 1000 })}
          />
          <NullableNumberField
            label="Паспортный минимум PPM"
            value={p.minPixelsPerModule}
            unit="px/мод."
            min={0.001}
            step={0.1}
            onChange={(minPixelsPerModule) => onChange({ minPixelsPerModule })}
          />
          <NullableNumberField
            label="Допустимый угол считывания"
            value={p.maxReadAngle}
            unit="°"
            min={0.1}
            max={89.9}
            onChange={(maxReadAngle) => onChange({ maxReadAngle })}
          />
        </div>
        <p className="helper-text">
          ГРИП — диапазон резкости при выбранной оптике. Неизвестный PPM можно заменить применимой
          картой чтения или заполнить предварительным значением с источником «Инженерное допущение».
          Ориентир сцены сам по себе не подтверждает достаточный PPM.
        </p>
      </PanelSection>
      <PanelSection title="Паспортная таблица FOV" defaultOpen={p.fovSource === 'table'}>
        <NullableNumberField
          label="Опорная дистанция таблицы"
          value={p.fovReferenceDistance === null ? null : p.fovReferenceDistance * 1000}
          min={0.001}
          onChange={(v) => onChange({ fovReferenceDistance: v === null ? null : v / 1000 })}
        />
        <FovTable profile={p} onChange={onChange} />
        <p className="helper-text">
          Укажите форматы, для которых в документе задан минимальный модуль карты. Только такая
          карта на всей глубине этикетки заменяет отдельный порог PPM.
        </p>
        {(Object.keys(CODE_NAMES) as (keyof typeof CODE_NAMES)[]).map((code) => (
          <Toggle
            key={code}
            label={`Карта чтения применима к ${CODE_NAMES[code]}`}
            checked={p.readingMapSymbologies.includes(code)}
            onChange={() =>
              onChange({
                readingMapSymbologies: !p.readingMapSymbologies.includes(code)
                  ? [...new Set([...p.readingMapSymbologies, code])]
                  : p.readingMapSymbologies.filter((item) => item !== code),
              })
            }
          />
        ))}
      </PanelSection>
      <PanelSection title="Типы кодов и декодер">
        <div className="field-grid two">
          {(Object.keys(CODE_NAMES) as (keyof typeof CODE_NAMES)[]).map((type) => (
            <CapabilityField
              key={type}
              label={`Поддержка ${CODE_NAMES[type]}`}
              value={p.supportedCodes[type]}
              onChange={(value) =>
                onChange({ supportedCodes: { ...p.supportedCodes, [type]: value } })
              }
            />
          ))}
        </div>
        <CapabilityField
          label="Поддержка инверсии"
          value={p.supportsInverse}
          onChange={(supportsInverse) => onChange({ supportsInverse })}
        />
        <CapabilityField
          label="Поддержка MultiCode"
          value={p.supportsMulticode}
          onChange={(supportsMulticode) => onChange({ supportsMulticode })}
        />
        <NullableNumberField
          label="Максимум кодов в кадре"
          value={p.maxCodes}
          unit="шт."
          min={1}
          onChange={(v) => onChange({ maxCodes: v === null ? null : Math.round(v) })}
        />
      </PanelSection>
      <PanelSection title="Происхождение отдельных характеристик" defaultOpen={false}>
        <p className="helper-text">
          Источник отдельного значения имеет приоритет над общим источником профиля. Измерения и
          инженерные допущения дают предварительный результат. Пустое числовое поле остаётся
          неизвестным при любом источнике.
        </p>
        {(
          [
            ...(Object.keys(NUMERIC_SPECIFICATIONS) as NumericSpecification[]),
            'fovTable',
            'readingMapSymbologies',
            'supportsInverse',
            'supportsMulticode',
            ...Object.keys(CODE_NAMES).map((code) => `supportedCodes.${code}`),
          ] as SpecificationKey[]
        ).map((field) => (
          <details key={field}>
            <summary>
              {field.startsWith('supportedCodes.')
                ? `Поддержка ${CODE_NAMES[field.slice(15) as keyof typeof CODE_NAMES]}`
                : field in NUMERIC_SPECIFICATIONS
                  ? NUMERIC_SPECIFICATIONS[field as NumericSpecification][0]
                  : field === 'supportsInverse'
                    ? 'Инверсная маркировка'
                    : field === 'supportsMulticode'
                      ? 'MultiCode'
                      : field === 'fovTable'
                        ? 'Паспортная карта'
                        : 'Форматы карты'}
            </summary>
            <SourceFields profile={p} field={field} onChange={onChange} />
          </details>
        ))}
      </PanelSection>
      {missing.length || p.dataSource !== 'datasheet' ? (
        <p className="data-missing profile-missing">
          Общие неподтверждённые данные профиля (без учёта конкретной сцены):{' '}
          {missing.length ? missing.join(', ') : 'укажите паспортный источник'}.
        </p>
      ) : (
        <p className="helper-text">
          Паспортные поля заполнены. Допуск определяется расчётом каждой пары сканер — маркировка.
        </p>
      )}
    </div>
  )
}

type TableDraft = {
  distance: number | null
  width: number | null
  height: number | null
  minModule: number | null
}
const emptyRow: TableDraft = { distance: null, width: null, height: null, minModule: null }
function FovTable({ profile, onChange }: Pick<Props, 'profile' | 'onChange'>) {
  const [draft, setDraft] = useState<TableDraft>(emptyRow)
  const [editing, setEditing] = useState<number | null>(null)
  const [error, setError] = useState('')
  const save = () => {
    if (draft.distance === null || draft.width === null || draft.height === null) return
    const row = {
      ...draft,
      distance: draft.distance / 1000,
      width: draft.width / 1000,
      height: draft.height / 1000,
      minModule: draft.minModule === null ? null : draft.minModule / 1000,
    }
    const rows = [...profile.fovTable.filter((_, index) => index !== editing), row].sort(
      (a, b) => a.distance - b.distance,
    )
    if (rows.some((item, index) => index && item.distance === rows[index - 1]!.distance)) {
      setError('На каждой дистанции должна быть одна строка.')
      return
    }
    onChange({ fovTable: rows })
    setDraft(emptyRow)
    setEditing(null)
    setError('')
  }
  return (
    <div className="fov-table-editor">
      <div className="table-scroll">
        <table className="profile-table">
          <thead>
            <tr>
              <th>D, мм</th>
              <th>W, мм</th>
              <th>H, мм</th>
              <th>Штрих, мм</th>
              <th>
                <span className="sr-only">Действия</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {profile.fovTable.map((row, index) => (
              <tr key={row.distance}>
                <td>{row.distance * 1000}</td>
                <td>{row.width * 1000}</td>
                <td>{row.height * 1000}</td>
                <td>
                  {row.minModule === null ? 'UNKNOWN' : Number((row.minModule * 1000).toFixed(4))}
                </td>
                <td>
                  <button
                    className="icon-button"
                    aria-label={`Изменить строку ${index + 1} таблицы FOV`}
                    onClick={() => {
                      setEditing(index)
                      setDraft({
                        distance: row.distance * 1000,
                        width: row.width * 1000,
                        height: row.height * 1000,
                        minModule: row.minModule === null ? null : row.minModule * 1000,
                      })
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Удалить строку ${index + 1} таблицы FOV`}
                    onClick={() => {
                      onChange({ fovTable: profile.fovTable.filter((_, i) => i !== index) })
                      setEditing(null)
                      setDraft(emptyRow)
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!profile.fovTable.length ? (
        <p className="helper-text">
          Добавьте измеренные или паспортные значения. За пределами таблицы данные остаются
          неизвестными.
        </p>
      ) : null}
      <div className="field-grid two">
        {(
          [
            ['distance', 'Таблица · дистанция'],
            ['width', 'Таблица · ширина FOV'],
            ['height', 'Таблица · высота FOV'],
            ['minModule', 'Таблица · мин. штрих'],
          ] as const
        ).map(([key, label]) => (
          <NullableNumberField
            key={key}
            label={label}
            value={draft[key]}
            min={0.001}
            step={key === 'minModule' ? 0.001 : 1}
            onChange={(value) => setDraft((current) => ({ ...current, [key]: value }))}
          />
        ))}
      </div>
      <button
        className="editor-action"
        onClick={save}
        disabled={draft.distance === null || draft.width === null || draft.height === null}
      >
        <Plus size={13} />
        {editing === null ? 'Добавить строку таблицы' : 'Сохранить строку таблицы'}
      </button>
      {editing !== null ? (
        <button
          className="text-button"
          onClick={() => {
            setDraft(emptyRow)
            setEditing(null)
          }}
        >
          Отменить правку строки
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="data-missing">
          {error}
        </p>
      ) : null}
    </div>
  )
}
