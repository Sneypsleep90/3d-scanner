import { memo, useMemo, useRef, useState } from 'react'
import { Copy, Download, Plus, ScanLine, Trash2, Upload } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { downloadText } from '../reports/export'
import { ScannerProfileEditor } from './ScannerProfileEditor'

export const ScannerCatalog = memo(function ScannerCatalog({
  close,
  initialProfileId,
}: {
  close: () => void
  initialProfileId?: string
}) {
  const {
    scannerProfiles,
    currency,
    catalog,
    selectedScannerId,
    selectedProfileId,
    createProfile,
    duplicateProfile,
    removeProfile,
    updateProfile,
    importProfile,
    addScanner,
    assignProfile,
    notify,
  } = useSceneStore(
    useShallow((state) => ({
      scannerProfiles: state.config.scannerProfiles,
      currency: state.config.currency,
      catalog: state.catalog,
      selectedScannerId: state.selection.kind === 'scanner' ? state.selection.id : null,
      selectedProfileId: state.config.scanners.find(
        (item) => state.selection.kind === 'scanner' && item.id === state.selection.id,
      )?.profileId,
      createProfile: state.createProfile,
      duplicateProfile: state.duplicateProfile,
      removeProfile: state.removeProfile,
      updateProfile: state.updateProfile,
      importProfile: state.importProfile,
      addScanner: state.addScanner,
      assignProfile: state.assignProfile,
      notify: state.notify,
    })),
  )
  const scannerIds = useSceneStore(
    useShallow((state) => state.config.scanners.map((item) => item.id)),
  )
  const scannerProfileIds = useSceneStore(
    useShallow((state) =>
      [
        state.config,
        ...[...state.starterConfigurations, ...state.variants]
          .filter((item) => item.id !== state.activeConfigurationId)
          .map((item) => item.config),
      ].flatMap((scene) => scene.scanners.map((item) => item.profileId)),
    ),
  )
  const [chosen, setChosen] = useState(initialProfileId ?? '')
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const profiles = useMemo(
    () => availableProfiles({ scannerProfiles }, catalog),
    [scannerProfiles, catalog],
  )
  const profile =
    profiles.find((item) => item.id === chosen) ??
    profiles.find((item) => item.id === selectedProfileId) ??
    profiles[0]
  const filtered = profiles.filter((item) =>
    `${item.name} ${item.manufacturer} ${item.model} ${item.lensModel}`
      .toLocaleLowerCase('ru')
      .includes(query.toLocaleLowerCase('ru')),
  )
  const usage = scannerProfileIds.filter((id) => id === profile?.id).length
  return (
    <>
      <h2 id="dialog-title">Каталог сканеров</h2>
      <p className="dialog-description">
        Введите модель и оптику один раз, затем создавайте независимые экземпляры. Учебные профили
        предназначены для оценки геометрии.
      </p>
      <div className="catalog-layout">
        <div className="catalog-sidebar">
          <div className="catalog-actions">
            <button
              className="primary-button"
              onClick={() => {
                setChosen(createProfile())
                setQuery('')
              }}
            >
              <Plus size={14} />
              Создать профиль
            </button>
            <button className="outline-button" onClick={() => input.current?.click()}>
              <Upload size={14} />
              Импорт профиля
            </button>
            <input
              ref={input}
              className="sr-only"
              type="file"
              accept=".json,application/json"
              aria-label="Импорт JSON профиля"
              onChange={async (event) => {
                const element = event.currentTarget,
                  file = element.files?.[0]
                if (!file) return
                try {
                  if (file.size > 1_000_000) throw new Error('Файл профиля больше 1 МБ')
                  setChosen(importProfile(JSON.parse(await file.text())))
                  setQuery('')
                } catch {
                  notify(
                    'Профиль не импортирован: проверьте JSON, положительные размеры и порядок дистанций таблицы. Предел файла — 1 МБ.',
                  )
                } finally {
                  element.value = ''
                }
              }}
            />
          </div>
          <label className="text-field">
            <span>Найти профиль</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Название, производитель, объектив"
            />
          </label>
          <div className="catalog-list" aria-label="Профили сканеров">
            {filtered.map((item) => (
              <button
                key={item.id}
                className={`catalog-item ${item.id === profile?.id ? 'selected' : ''}`}
                aria-pressed={item.id === profile?.id}
                onClick={() => setChosen(item.id)}
              >
                <ScanLine size={17} />
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    {item.manufacturer || 'Производитель не указан'} ·{' '}
                    {item.dataSource === 'demo'
                      ? 'учебный'
                      : item.dataSource === 'datasheet'
                        ? 'паспорт'
                        : 'UNKNOWN'}
                  </small>
                  <small>
                    {item.model}
                    {item.lensModel ? ` / ${item.lensModel}` : ''}
                  </small>
                </span>
              </button>
            ))}
            {!filtered.length ? (
              <p className="helper-text">Нет профилей по этому запросу.</p>
            ) : null}
          </div>
        </div>
        {profile ? (
          <section
            className="catalog-detail"
            aria-label="Редактор профиля сканера"
            key={profile.id}
          >
            <div className="catalog-detail-top">
              <div>
                <small>ПРОФИЛЬ ОБОРУДОВАНИЯ</small>
                <h3>{profile.name}</h3>
              </div>
              <div className="catalog-actions">
                <button
                  className="outline-button"
                  aria-label="Дублировать профиль"
                  onClick={() => {
                    const id = duplicateProfile(profile.id)
                    if (id) setChosen(id)
                  }}
                >
                  <Copy size={14} />
                </button>
                <button
                  className="outline-button"
                  aria-label="Экспортировать профиль JSON"
                  onClick={() =>
                    downloadText(
                      'scanlab-scanner-profile.json',
                      JSON.stringify(
                        { kind: 'scanlab-scanner-profile', version: 1, profile },
                        null,
                        2,
                      ),
                      'application/json',
                    )
                  }
                >
                  <Download size={14} />
                </button>
                <button
                  className="outline-button"
                  aria-label="Удалить профиль"
                  disabled={usage > 0}
                  title={
                    usage ? `Профиль используется: ${usage} экз.` : 'Удалить неиспользуемый профиль'
                  }
                  onClick={() => {
                    removeProfile(profile.id)
                    setChosen('')
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            <div className="catalog-install-actions">
              <button
                className="primary-button"
                onClick={() => {
                  addScanner(profile.id)
                  close()
                }}
              >
                <Plus size={14} />
                Добавить экземпляр в сцену
              </button>
              {selectedScannerId && scannerIds.includes(selectedScannerId) ? (
                <button
                  className="outline-button"
                  onClick={() => {
                    assignProfile([selectedScannerId], profile.id)
                    close()
                  }}
                >
                  Заменить у выбранного сканера
                </button>
              ) : null}
              <button
                className="outline-button"
                disabled={!scannerIds.length}
                onClick={() => {
                  assignProfile(scannerIds, profile.id)
                  notify(`Профиль применён к ${scannerIds.length} сканерам. Положение сохранено.`)
                }}
              >
                Заменить у всех · {scannerIds.length}
              </button>
            </div>
            <ScannerProfileEditor
              profile={profile}
              usage={usage}
              currency={currency}
              onChange={(patch) => updateProfile(profile.id, patch, 'catalog')}
            />
          </section>
        ) : (
          <p className="helper-text">Создайте первый профиль.</p>
        )}
      </div>
    </>
  )
})
