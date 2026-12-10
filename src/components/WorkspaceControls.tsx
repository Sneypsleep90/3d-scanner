import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Copy, FilePlus2, FolderOpen, MoreHorizontal, Plus, Save, X } from 'lucide-react'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { downloadText } from '../reports/export'
import { serializeConfig } from '../types/config'
import { downloadWorkspace } from '../reports/workspace'

export function WorkspaceModal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`workspace-modal ${wide ? 'wide' : ''}`}
      aria-label={title}
      onCancel={close}
    >
      <div className="workspace-modal-heading">
        <h2>{title}</h2>
        <button className="icon-button" aria-label={`Закрыть: ${title}`} onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function ConfigurationDiagram({ count }: { count: number }) {
  return (
    <svg viewBox="0 0 84 44" width="66" height="38" aria-hidden="true">
      {[0, 1, 2].map((n) => (
        <rect
          key={n}
          x="32"
          y={3 + n * 13}
          width="20"
          height="11"
          rx="1.5"
          fill="currentColor"
          opacity=".24"
        />
      ))}
      {Array.from({ length: count }, (_, n) => {
        const perSide = count / 2
        const y = 22 + (Math.floor(n / 2) - (perSide - 1) / 2) * 13
        const x = n % 2 ? 68 : 10
        return (
          <g key={n}>
            <path
              d={`M${x} ${y} L42 ${y}`}
              stroke="currentColor"
              opacity=".35"
              strokeDasharray="2 2"
            />
            <rect x={x - 4} y={y - 4} width="8" height="8" rx="2" fill="currentColor" />
            <path d={`M${x} ${y + 4}v5m-4 0h8`} stroke="currentColor" />
          </g>
        )
      })}
    </svg>
  )
}

type WorkspaceDialog = 'new' | 'mine' | 'save' | 'common' | null
export function WorkspaceControls({
  openFile,
  report,
}: {
  openFile: () => void
  report: () => void
}) {
  const config = useSceneStore((s) => s.config)
  const starters = useSceneStore((s) => s.starterConfigurations)
  const active = useSceneStore((s) => s.activeConfigurationId)
  const variants = useSceneStore((s) => s.variants)
  const [dialog, setDialog] = useState<WorkspaceDialog>(null)
  const [name, setName] = useState(config.name)
  const [commonIds, setCommonIds] = useState<string[]>([])
  const [templateCount, setTemplateCount] = useState(2)
  const state = () => useSceneStore.getState()
  const close = () => setDialog(null)
  return (
    <>
      <section className="configuration-bar" aria-label="Управление конфигурацией">
        <div className="configuration-title">
          <span>КОНФИГУРАЦИЯ</span>
          <input
            aria-label="Название конфигурации"
            key={`${active}-${config.name}`}
            defaultValue={config.name}
            maxLength={160}
            onBlur={(e) => {
              if (e.target.value.trim()) state().updateProject({ name: e.target.value.trim() })
              else e.target.value = config.name
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </div>
        <div className="configuration-file-actions">
          <button className="outline-button" onClick={() => setDialog('new')}>
            <Plus size={15} />
            Новая конфигурация
          </button>
          <button className="quiet-button" aria-label="Открыть" title="Открыть" onClick={openFile}>
            <FolderOpen size={15} />
            <span>Открыть</span>
          </button>
          <button
            className="quiet-button"
            aria-label="Сохранить"
            title="Сохранить"
            onClick={() => {
              state().saveConfiguration()
              downloadWorkspace()
            }}
          >
            <Save size={15} />
            <span>Сохранить</span>
          </button>
          <details className="action-menu">
            <summary aria-label="Другие действия конфигурации">
              <MoreHorizontal size={20} />
            </summary>
            <div
              onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
            >
              <button
                onClick={() => {
                  setName(config.name)
                  setDialog('save')
                }}
              >
                Сохранить как…
              </button>
              <button onClick={() => state().createConfiguration('copy')}>
                <Copy size={14} />
                Дублировать
              </button>
              <button
                onClick={() => {
                  setCommonIds(starters.map((s) => s.id))
                  setDialog('common')
                }}
              >
                Общие исходные условия…
              </button>
              <button
                onClick={() =>
                  downloadText(
                    'scanlab-scene.json',
                    JSON.stringify(serializeConfig(state().config), null, 2),
                    'application/json',
                  )
                }
              >
                Сохранить JSON
              </button>
              <button onClick={downloadWorkspace}>Экспорт рабочего пространства</button>
              <button onClick={report}>Экспорт HTML-отчёта</button>
              <button onClick={() => state().restoreConfiguration()}>
                Восстановить исходную схему
              </button>
            </div>
          </details>
        </div>
      </section>
      <div className="configuration-switcher">
        <div className="starter-tabs" role="group" aria-label="Стартовые конфигурации">
          {starters.map((item, index) => {
            const count = [2, 4, 6][index] ?? item.config.scanners.length
            return (
              <button
                key={item.id}
                aria-pressed={active === item.id}
                onClick={() => state().switchConfiguration(item.id)}
              >
                <ConfigurationDiagram count={count} />
                <span>
                  <strong>
                    {count} {count === 6 ? 'сканеров' : 'сканера'}
                  </strong>
                  <small>
                    {count / 2} слева + {count / 2} справа
                  </small>
                </span>
              </button>
            )
          })}
        </div>
        <button
          className="quiet-button my-configurations"
          aria-label="Мои конфигурации"
          title="Мои конфигурации"
          onClick={() => setDialog('mine')}
        >
          <FolderOpen size={16} />
          Мои конфигурации <span>{variants.length}</span>
        </button>
      </div>
      {dialog === 'new' ? (
        <WorkspaceModal title="Новая конфигурация" close={close}>
          <p className="helper-text">
            Погрузчик, три контейнера и шесть этикеток уже подготовлены. Существующие варианты
            сохранятся независимо.
          </p>
          <div className="creation-options">
            <button
              aria-label="Создать с нуля"
              onClick={() => {
                state().createConfiguration('blank')
                close()
              }}
            >
              <FilePlus2 size={21} />
              <span>
                <strong>Создать с нуля</strong>
                <small>Без оборудования — добавьте свой первый сканер</small>
              </span>
            </button>
            <label className="template-quantity">
              Шаблон
              <select
                aria-label="Количество сканеров в шаблоне"
                value={templateCount}
                onChange={(e) => setTemplateCount(Number(e.target.value))}
              >
                <option value={2}>2 сканера</option>
                <option value={4}>4 сканера</option>
                <option value={6}>6 сканеров</option>
              </select>
            </label>
            <button
              onClick={() => {
                state().createConfiguration('template', templateCount)
                close()
              }}
            >
              <ConfigurationDiagram count={templateCount} />
              <span>
                <strong>Создать по готовому шаблону</strong>
                <small>Сканеры, стойки и кронштейны с двух сторон</small>
              </span>
            </button>
            <button
              onClick={() => {
                state().createConfiguration('copy')
                close()
              }}
            >
              <Copy size={21} />
              <span>
                <strong>Копировать существующую</strong>
                <small>{config.name}</small>
              </span>
            </button>
            <button
              onClick={() => {
                close()
                openFile()
              }}
            >
              <FolderOpen size={21} />
              <span>
                <strong>Импортировать из JSON</strong>
                <small>Сцена v1/v2 или рабочее пространство</small>
              </span>
            </button>
          </div>
        </WorkspaceModal>
      ) : null}
      {dialog === 'save' ? (
        <WorkspaceModal title="Сохранить как" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) {
                state().saveConfiguration(name.trim(), true)
                close()
              }
            }}
          >
            <label className="workspace-field">
              Название нового варианта
              <input
                autoFocus
                required
                value={name}
                maxLength={160}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="helper-text">Будет создана независимая копия всей конфигурации.</p>
            <button className="primary-button" type="submit">
              Сохранить вариант
            </button>
          </form>
        </WorkspaceModal>
      ) : null}
      {dialog === 'mine' ? (
        <WorkspaceModal title="Мои конфигурации" close={close}>
          <div className="saved-configurations">
            {variants.length ? (
              variants.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    state().switchConfiguration(item.id)
                    close()
                  }}
                >
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {item.config.scanners.length} сканеров · {item.config.stands.length} стоек
                    </small>
                  </span>
                  <span>{active === item.id ? 'Открыта' : 'Открыть →'}</span>
                </button>
              ))
            ) : (
              <p className="helper-text">Сохраните свою сцену действием «Сохранить как…».</p>
            )}
          </div>
        </WorkspaceModal>
      ) : null}
      {dialog === 'common' ? (
        <WorkspaceModal title="Общие исходные условия" close={close}>
          <p className="helper-text">
            Применить из «{config.name}»: размеры и шаг контейнеров, положение обеих маркировок,
            высоту вил и положение погрузчика. Расположение оборудования в каждом варианте
            сохранится.
          </p>
          <div className="configuration-checks">
            {starters.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={commonIds.includes(item.id)}
                  onChange={(e) =>
                    setCommonIds((ids) =>
                      e.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id),
                    )
                  }
                />
                {item.name}
              </label>
            ))}
          </div>
          <button
            className="primary-button"
            disabled={!commonIds.length}
            onClick={() => {
              state().applyCommonConditions(commonIds)
              close()
            }}
          >
            Применить исходные условия
          </button>
        </WorkspaceModal>
      ) : null}
    </>
  )
}

export function ReplaceModelDialog({ close }: { close: () => void }) {
  const config = useSceneStore((s) => s.config)
  const catalog = useSceneStore((s) => s.catalog)
  const selection = useSceneStore((s) => s.selection)
  const profiles = useMemo(
    () => availableProfiles(config, catalog),
    [config.scannerProfiles, catalog],
  )
  const scanner = config.scanners.find((s) => selection.kind === 'scanner' && s.id === selection.id)
  const [profileId, setProfileId] = useState(scanner?.profileId ?? profiles[0]?.id ?? '')
  const [scope, setScope] = useState<'selected' | 'left' | 'right' | 'current' | 'starters'>(
    scanner ? 'selected' : 'current',
  )
  return (
    <WorkspaceModal title="Заменить модель оборудования" close={close}>
      <label className="workspace-field">
        Модель оборудования
        <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.dataSource === 'demo' ? ' · учебный' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="workspace-field">
        Область замены модели
        <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
          <option value="selected" disabled={!scanner}>
            Только выбранный сканер
          </option>
          <option value="left">Все сканеры слева</option>
          <option value="right">Все сканеры справа</option>
          <option value="current">Все сканеры текущей конфигурации</option>
          <option value="starters">Все три стартовые конфигурации</option>
        </select>
      </label>
      <p className="helper-text">
        Стойки, кронштейны, координаты и углы установки сохранятся. Поле зрения и расчётная
        считываемость обновятся по выбранному профилю.
      </p>
      <button
        className="primary-button"
        disabled={!profileId}
        onClick={() => {
          useSceneStore.getState().replaceProfile(profileId, scope, scanner?.id)
          close()
        }}
      >
        Применить модель
      </button>
    </WorkspaceModal>
  )
}
