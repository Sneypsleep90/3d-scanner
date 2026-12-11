import { useState } from 'react'
import {
  scannerProfileSchema,
  type ScannerProfile,
  type SpecificationSource,
} from '../types/config'
import { type ProfileDiagnostics } from '../engine/diagnostics'
import {
  NUMERIC_SPECIFICATIONS,
  SOURCE_NAMES,
  specificationInfo,
  specificationSource,
  specificationValue,
  type SpecificationKey,
} from '../engine/specifications'
import { useSceneStore } from '../store/sceneStore'
import { WorkspaceModal } from './WorkspaceControls'
import { CapabilityField, NullableNumberField, SelectField, TextField } from './ui'

const sourceOptions = Object.entries(SOURCE_NAMES).map(([value, label]) => ({ value, label }))
function isSource(value: string): value is SpecificationSource['kind'] {
  return (
    value === 'datasheet' || value === 'measured' || value === 'assumption' || value === 'unknown'
  )
}
export function SourceFields({
  profile,
  field,
  onChange,
}: {
  profile: ScannerProfile
  field: SpecificationKey
  onChange: (patch: Partial<ScannerProfile>) => void
}) {
  const source = specificationSource(profile, field)
  const label = specificationInfo(field).label
  const change = (patch: Partial<SpecificationSource>) =>
    onChange({
      specificationSources: { ...profile.specificationSources, [field]: { ...source, ...patch } },
    })
  return (
    <div className="field-grid two">
      <SelectField
        label={`Источник: ${label}`}
        value={source.kind}
        options={sourceOptions}
        onChange={(kind) => {
          if (isSource(kind)) change({ kind })
        }}
      />
      <TextField
        label={`Документ или примечание: ${label}`}
        value={source.reference}
        onChange={(reference) => change({ reference })}
      />
    </div>
  )
}
function MissingField({
  field,
  profile,
  change,
  editFull,
}: {
  field: SpecificationKey
  profile: ScannerProfile
  change: (patch: Partial<ScannerProfile>) => void
  editFull: () => void
}) {
  const info = specificationInfo(field)
  const value = specificationValue(profile, field)
  const numeric = field in NUMERIC_SPECIFICATIONS
  const setCapability = (next: boolean | null) => {
    if (field.startsWith('supportedCodes.')) {
      const code = field.slice(15) as keyof ScannerProfile['supportedCodes']
      change({ supportedCodes: { ...profile.supportedCodes, [code]: next } })
    } else change({ [field]: next })
  }
  return (
    <section className="specification-field">
      {numeric ? (
        <NullableNumberField
          label={info.label}
          unit={info.unit}
          value={typeof value === 'number' ? value * info.scale : null}
          min={0.001}
          max={field === 'maxReadAngle' ? 89.99 : field.endsWith('Fov') ? 179.99 : undefined}
          step={field === 'minModuleWidth' ? 0.001 : field === 'minPixelsPerModule' ? 0.1 : 1}
          onChange={(next) =>
            change({
              [field]:
                next === null
                  ? null
                  : ['resolutionWidth', 'resolutionHeight', 'maxCodes'].includes(field)
                    ? Math.round(next)
                    : next / info.scale,
            })
          }
        />
      ) : field === 'fovTable' || field === 'readingMapSymbologies' ? (
        <>
          <b>{info.label}</b>
          <button className="text-button" onClick={editFull}>
            Открыть карту в полном редакторе
          </button>
        </>
      ) : (
        <CapabilityField
          label={info.label}
          value={typeof value === 'boolean' ? value : null}
          onChange={setCapability}
        />
      )}
      <small>{info.term}</small>
      <p>{info.explanation}</p>
      <small>
        Единица: {info.unit}. Где искать: {info.location}.
      </small>
      <SourceFields profile={profile} field={field} onChange={change} />
    </section>
  )
}
export function SpecificationDialog({
  profile,
  diagnostics,
  usage,
  close,
  editFull,
}: {
  profile: ScannerProfile
  diagnostics?: ProfileDiagnostics
  usage: number
  close: () => void
  editFull: () => void
}) {
  const [draft, setDraft] = useState(() => structuredClone(profile))
  const [error, setError] = useState('')
  const [sourceKind, setSourceKind] = useState<SpecificationSource['kind']>('unknown')
  const [reference, setReference] = useState('')
  const missing = diagnostics?.missing ?? []
  const unverified = diagnostics?.unverified ?? []
  const fields = [...new Set([...missing, ...unverified])]
  const change = (patch: Partial<ScannerProfile>) =>
    setDraft((current) => ({ ...current, ...patch }))
  const applySource = () => {
    change({
      specificationSources: {
        ...draft.specificationSources,
        ...Object.fromEntries(fields.map((field) => [field, { kind: sourceKind, reference }])),
      },
    })
  }
  const save = () => {
    const parsed = scannerProfileSchema.safeParse(draft)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Проверьте значения.')
      return
    }
    useSceneStore.getState().updateProfile(profile.id, parsed.data)
    const updated = useSceneStore
      .getState()
      .config.scannerProfiles.find((item) => item.id === profile.id)
    if (
      updated &&
      (updated.revision > profile.revision ||
        JSON.stringify(parsed.data) === JSON.stringify(profile))
    )
      close()
    else setError('Изменения не сохранены. Проверьте диапазоны характеристик.')
  }
  return (
    <WorkspaceModal title="Заполнить недостающие характеристики" close={close}>
      <div className="specification-dialog">
        <p>
          <strong>{profile.name}</strong> · используется в {diagnostics?.scannerIds.length ?? 0}{' '}
          активных сканерах текущей сцены.
        </p>
        <p className="helper-text">
          Сохранение создаст новую версию общего профиля и обновит {usage} связанных экземпляров во
          всех конфигурациях. Значения не подставляются автоматически.
        </p>
        {diagnostics?.needsProfileConfirmation ? (
          <p className="profile-impact">
            {profile.dataSource === 'demo'
              ? 'Учебный профиль: заданные числа позволяют выполнить предварительный расчёт. Для паспортного допуска требуется промышленный профиль и подтверждённые источники используемых характеристик.'
              : 'Паспортное происхождение профиля не подтверждено.'}
          </p>
        ) : null}
        <SelectField
          label="Назначение профиля"
          value={draft.dataSource}
          options={[
            { value: 'demo', label: 'Учебный профиль · только предварительная оценка' },
            { value: 'missing', label: 'Происхождение оборудования не подтверждено' },
            { value: 'datasheet', label: 'Промышленное оборудование · данные из паспорта' },
          ]}
          onChange={(value) => {
            if (value === 'demo' || value === 'missing' || value === 'datasheet')
              change({ dataSource: value })
          }}
        />
        <p className="helper-text">
          Назначение профиля подтверждается отдельно. Указание источников отдельных полей не
          превращает учебный профиль в промышленную модель.
        </p>
        <h3>Недостающие обязательные характеристики ({missing.length})</h3>
        {missing.length ? (
          missing.map((field) => (
            <MissingField
              key={field}
              field={field}
              profile={draft}
              change={change}
              editFull={editFull}
            />
          ))
        ) : (
          <p>Числовых и логических пропусков для текущего расчёта нет.</p>
        )}
        {unverified.length ? (
          <details className="specification-provenance">
            <summary>Уточнить источники заданных характеристик ({unverified.length})</summary>
            {unverified.map((field) => {
              const info = specificationInfo(field),
                value = specificationValue(draft, field)
              return (
                <section className="specification-field" key={field}>
                  <b>{info.label}</b> ·{' '}
                  {value === null
                    ? 'см. карту'
                    : typeof value === 'boolean'
                      ? value
                        ? 'Поддерживается'
                        : 'Не поддерживается'
                      : `${Number((value * info.scale).toFixed(5))} ${info.unit}`}
                  <small>{info.term}</small>
                  <p>{info.explanation}</p>
                  <small>Где искать: {info.location}.</small>
                  <SourceFields profile={draft} field={field} onChange={change} />
                </section>
              )
            })}
          </details>
        ) : null}
        {fields.length ? (
          <section className="specification-field">
            <SelectField
              label="Источник для полей формы"
              value={sourceKind}
              options={sourceOptions}
              onChange={(kind) => {
                if (isSource(kind)) setSourceKind(kind)
              }}
            />
            <TextField
              label="Документ, ссылка или описание источника"
              value={reference}
              onChange={setReference}
            />
            <button className="outline-button" onClick={applySource}>
              Применить источник к полям формы
            </button>
            <p className="helper-text">
              Применяется к {fields.length} перечисленным характеристикам, включая возможности
              декодера. Выбор паспорта — явное подтверждение пользователем их происхождения.
              Допущения дают только предварительный результат.
            </p>
          </section>
        ) : null}
        <details>
          <summary>Дополнительные и альтернативные данные</summary>
          <p>
            Стоимость, название, размеры корпуса и плоскость фокусировки не обязательны для
            оптической пригодности. Сенсор и фокус заменяют углы FOV; выбранный источник определяет
            используемые поля. Карта чтения может заменить отдельный PPM только для указанных
            форматов и всей глубины кода. Инверсия нужна только для инверсной маркировки; MultiCode
            — для нескольких физических кодов в кадре.
          </p>
        </details>
        <div className="specification-actions">
          <button className="text-button" onClick={editFull}>
            Полный редактор профиля
          </button>
          <button className="primary-button" onClick={save}>
            Сохранить характеристики
          </button>
        </div>
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </WorkspaceModal>
  )
}
