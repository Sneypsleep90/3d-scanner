import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Copy, Download, Info, Plus, Save, Trash2, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { compareConfigurations, formatCost } from '../engine/comparison'
import { evaluateScene } from '../engine/visibility'
import {
  createHtmlReport,
  downloadText,
  scannerDataSource,
  scannerMissingData,
} from '../reports/export'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { createLayout, createScanner, LAYOUT_NAMES } from '../store/defaults'
import type { LayoutKind, SavedConfiguration, Scanner } from '../types/config'
import './comparison.css'
import { ScannerCatalog } from './ScannerCatalog'
import { reportsForScene } from '../decoder/reports'
import { downloadWorkspace } from '../reports/workspace'
import { StarterComparison } from './StarterComparison'
import { applyProfile, profileSettings } from '../types/config'

export function parseComparisonCounts(text: string): number[] | null {
  const tokens = text
    .trim()
    .split(/[,;\s]+/)
    .filter(Boolean)
  if (!tokens.length || tokens.some((token) => !/^\d+$/.test(token))) return null
  const counts = tokens.map(Number)
  return counts.every(Number.isSafeInteger) ? [...new Set(counts)] : null
}

function scannerModelSettings(model: Scanner) {
  return { ...profileSettings(model), profileId: model.profileId }
}

export function applyScannerModel(installed: Scanner, model: Scanner): Scanner {
  return { ...installed, ...scannerModelSettings(model) }
}

const layouts: { value: LayoutKind; label: string }[] = Object.entries(LAYOUT_NAMES).map(
  ([value, label]) => ({ value: value as LayoutKind, label }),
)
const opticalValue = (value: number | null, digits = 0) =>
  value === null ? '—' : value.toFixed(digits)

function ComparisonContent({ close }: { close: () => void }) {
  const {
    config,
    selection,
    variants,
    savedModels,
    catalog,
    setLayout,
    assignProfile,
    updateProject,
    saveVariant,
    loadVariant,
    deleteVariant,
    duplicateConfiguration,
    saveModel,
    deleteModel,
  } = useSceneStore(
    useShallow((state) => ({
      config: state.config,
      selection: state.selection,
      variants: state.variants,
      savedModels: state.savedModels,
      catalog: state.catalog,
      setLayout: state.setLayout,
      assignProfile: state.assignProfile,
      updateProject: state.updateProject,
      saveVariant: state.saveVariant,
      loadVariant: state.loadVariant,
      deleteVariant: state.deleteVariant,
      duplicateConfiguration: state.duplicateConfiguration,
      saveModel: state.saveModel,
      deleteModel: state.deleteModel,
    })),
  )
  const [variantName, setVariantName] = useState('')
  const [countsText, setCountsText] = useState('2,4,6')
  const [layout, setLayoutChoice] = useState<LayoutKind>('opposite')
  const [distanceText, setDistanceText] = useState('1.75')
  const scanner =
    config.scanners.find((item) => selection.kind === 'scanner' && selection.id === item.id) ??
    config.scanners[0]
  const counts = useMemo(() => parseComparisonCounts(countsText), [countsText])
  const distance = Number(distanceText)
  const validDistance = distanceText.trim() !== '' && Number.isFinite(distance) && distance > 0
  const configurations = useMemo<SavedConfiguration[]>(
    () => [{ id: 'comparison-current', name: config.name, config }, ...variants],
    [config, variants],
  )
  const comparisons = useMemo(() => compareConfigurations(configurations), [configurations])
  const currentSignature = comparisons[0]?.labelSignature
  const currenciesDiffer = new Set(comparisons.map((item) => item.cost.currency)).size > 1
  const quantityComparisons = useMemo(() => {
    if (!counts || !validDistance) return []
    return compareConfigurations(
      counts.map((count) => ({
        id: `quantity-${count}`,
        name: String(count),
        config: { ...config, ...createLayout(config, { count, layout, distance }, scanner) },
      })),
    )
  }, [config, scanner, counts, layout, distance, validDistance])
  const modelCandidates = useMemo(
    () =>
      availableProfiles(config, catalog).map((profile) => ({
        id: profile.id,
        name: profile.name,
        savedId: savedModels.some((model) => model.id === profile.id) ? profile.id : null,
        scanner: applyProfile(createScanner(0), profile),
      })),
    [config, catalog, savedModels],
  )
  const modelComparisons = useMemo(
    () =>
      compareConfigurations(
        modelCandidates.map((candidate) => ({
          id: candidate.id,
          name: candidate.name,
          config: {
            ...config,
            scanners: config.scanners.map((installed) =>
              applyScannerModel(installed, candidate.scanner),
            ),
          },
        })),
      ),
    [config, modelCandidates],
  )

  return (
    <>
      <h3>Дополнительное сравнение</h3>
      <p className="dialog-description">
        Сравнивайте текущую сцену, сохранённые варианты, количество устройств и модели. Покрытие —
        число контейнеров с хотя бы одной читаемой этикеткой; резервирование — минимум{' '}
        {config.criteria.redundancyTarget} разных сканеров на контейнер.
      </p>

      <section className="comparison-block" aria-labelledby="variant-title">
        <h3 id="variant-title">Сцена и сохранённые варианты</h3>
        <div className="comparison-form">
          <label className="comparison-field comparison-grow">
            <span>Название текущей сцены</span>
            <input
              key={config.name}
              defaultValue={config.name}
              maxLength={160}
              onBlur={(event) => {
                const name = event.target.value.trim()
                if (name) updateProject({ name })
                else event.target.value = config.name
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </label>
          <label className="comparison-field comparison-grow">
            <span>Название нового варианта</span>
            <input
              value={variantName}
              placeholder={config.name}
              maxLength={160}
              onChange={(event) => setVariantName(event.target.value)}
            />
          </label>
          <button
            className="primary-button"
            onClick={() => {
              saveVariant(variantName.trim() || config.name)
              setVariantName('')
            }}
          >
            <Save size={14} />
            Сохранить вариант
          </button>
          <button className="outline-button" onClick={duplicateConfiguration}>
            <Copy size={14} />
            Копия конфигурации
          </button>
        </div>
        <p className="helper-text">
          Сохранённый вариант — независимая копия всей сцены. Откройте его для редактирования; JSON
          рабочего пространства сохраняет сцену и варианты.
        </p>
        <div className="comparison-table-scroll">
          <table className="comparison-table">
            <caption className="sr-only">Текущая конфигурация и сохранённые варианты</caption>
            <thead>
              <tr>
                <th>Конфигурация</th>
                <th>
                  Сканеры
                  <br />
                  вкл. / всего
                </th>
                <th>Этикетки</th>
                <th>
                  Подтверждённое
                  <br />
                  покрытие
                </th>
                <th>Резервирование</th>
                <th>
                  Геометрическая
                  <br />
                  оценка
                </th>
                <th>Стоимость оборудования</th>
                <th>Коды / мин. PPM / запас</th>
                <th>Неизвестные данные</th>
                <th>Размещение этикеток</th>
                <th>Действия</th>
              </tr>
            </thead>
            <tbody>
              {comparisons.map((item, index) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.name}</strong>
                    <small>{index === 0 ? 'Текущая сцена' : 'Сохранённый вариант'}</small>
                    <small>{item.models.join(', ') || 'Нет сканеров'}</small>
                  </td>
                  <td className="mono">
                    {item.enabledScannerCount} / {item.scannerCount}
                  </td>
                  <td className="mono">{item.labelCount}</td>
                  <td>
                    <span
                      className={item.passed ? 'comparison-confirmed' : 'comparison-unconfirmed'}
                    >
                      {item.covered} / {item.total}
                    </span>
                  </td>
                  <td>
                    <span
                      className={
                        item.redundancyPassed ? 'comparison-confirmed' : 'comparison-unconfirmed'
                      }
                    >
                      {item.redundant} / {item.total}
                    </span>
                    <small>
                      А + Б: {item.twoSideRedundant} / {item.total}
                    </small>
                  </td>
                  <td className="comparison-estimate">
                    {item.geometricCovered} / {item.total}
                  </td>
                  <td>
                    <span className="comparison-cost">{formatCost(item.cost)}</span>
                    {item.cost.total === null ? <small>Полная стоимость неизвестна</small> : null}
                  </td>
                  <td className="mono">
                    {item.passedLabelCount} / {item.labelCount}
                    <small>
                      PPM: {item.minimumPpm === null ? '—' : item.minimumPpm.toFixed(2)}
                    </small>
                    <small>
                      Запас:{' '}
                      {item.opticalMargin === null
                        ? '—'
                        : `${(item.opticalMargin * 100).toFixed(1)}%`}
                    </small>
                  </td>
                  <td className="mono">{item.unknownSpecifications}</td>
                  <td>
                    <span>
                      {item.labelSignature === currentSignature
                        ? 'Как в текущей'
                        : 'Отличается от текущей'}
                    </span>
                    <details>
                      <summary>Позиции этикеток</summary>
                      <p>{item.positions || 'Нет этикеток'}</p>
                    </details>
                  </td>
                  <td>
                    {index === 0 ? (
                      <span className="muted">Открыта</span>
                    ) : (
                      <div className="comparison-row-actions">
                        <button
                          className="outline-button"
                          onClick={() => {
                            loadVariant(item.id)
                            close()
                          }}
                        >
                          Открыть
                        </button>
                        <button
                          className="icon-button"
                          aria-label={`Удалить вариант ${item.name}`}
                          onClick={() => deleteVariant(item.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {currenciesDiffer ? (
          <p className="comparison-note">
            <Info size={14} />
            Валюты различаются. Суммы показаны в исходных валютах без пересчёта и ранжирования по
            цене.
          </p>
        ) : null}
        <p className="comparison-note">
          <Info size={14} />
          Стоимость включает включённые сканеры и все стойки. Неизвестная цена не считается нулевой;
          учебные и неполные данные не подтверждают чтение.
        </p>
        <button className="outline-button" onClick={downloadWorkspace}>
          <Download size={14} />
          JSON рабочего пространства
        </button>
        <button
          className="outline-button"
          onClick={() =>
            downloadText(
              'scanlab-comparison.html',
              createHtmlReport(config, evaluateScene(config), null, scanner, {
                variants: [...useSceneStore.getState().starterConfigurations, ...variants],
                decoderReports: reportsForScene(config),
                ...(counts && validDistance ? { counts, layout, distance } : {}),
              }),
              'text/html;charset=utf-8',
            )
          }
        >
          <Download size={14} />
          HTML со сравнением
        </button>
      </section>

      <section className="comparison-block" aria-labelledby="quantity-title">
        <h3 id="quantity-title">Количество и раскладка сканеров</h3>
        <p className="helper-text">
          Шаблон:{' '}
          <strong>
            {scanner?.name ?? 'Новый учебный сканер'} · {scanner?.model ?? 'Area 5 MP'}
          </strong>
          . Положения этикеток и контейнеров берутся из текущей сцены.
        </p>
        <div className="comparison-form">
          <label className="comparison-field comparison-grow">
            <span>Количество для сравнения</span>
            <input
              value={countsText}
              onChange={(event) => setCountsText(event.target.value)}
              placeholder="Например: 2,4,6"
              inputMode="text"
              aria-describedby="quantity-help"
              aria-invalid={counts === null}
            />
          </label>
          <label className="comparison-field comparison-grow">
            <span>Раскладка</span>
            <select
              value={layout}
              onChange={(event) => {
                const selected = layouts.find((item) => item.value === event.target.value)
                if (selected) setLayoutChoice(selected.value)
              }}
            >
              {layouts.map((item) => (
                <option value={item.value} key={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="comparison-field">
            <span>Отступ от контейнеров, м</span>
            <input
              type="number"
              min="0.01"
              step="0.05"
              value={distanceText}
              onChange={(event) => setDistanceText(event.target.value)}
              aria-invalid={!validDistance}
            />
          </label>
        </div>
        <p
          id="quantity-help"
          className={`helper-text ${counts === null || !validDistance ? 'comparison-input-error' : ''}`}
        >
          {counts === null
            ? 'Введите целые неотрицательные количества через запятую, точку с запятой или пробел.'
            : !validDistance
              ? 'Укажите положительный отступ в метрах.'
              : '2,4,6 — редактируемый пример. Можно сравнивать любые целые неотрицательные количества.'}
        </p>
        <div className="comparison-table-scroll">
          <table className="comparison-table">
            <thead>
              <tr>
                <th>Сканеров</th>
                <th>Подтверждённое покрытие</th>
                <th>Резервирование</th>
                <th>Геометрическая оценка</th>
                <th>Стоимость оборудования</th>
                <th>Действие</th>
              </tr>
            </thead>
            <tbody>
              {quantityComparisons.map((item) => (
                <tr key={item.id}>
                  <td className="comparison-quantity">{item.scannerCount}</td>
                  <td className={item.passed ? 'comparison-confirmed' : 'comparison-unconfirmed'}>
                    {item.covered} / {item.total}
                  </td>
                  <td
                    className={
                      item.redundancyPassed ? 'comparison-confirmed' : 'comparison-unconfirmed'
                    }
                  >
                    {item.redundant} / {item.total}
                  </td>
                  <td className="comparison-estimate">
                    {item.geometricCovered} / {item.total}
                  </td>
                  <td>{formatCost(item.cost)}</td>
                  <td>
                    <button
                      className="outline-button"
                      onClick={() => {
                        setLayout({ count: item.scannerCount, layout, distance })
                        close()
                      }}
                    >
                      Применить схему
                      <ArrowRight size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="comparison-note">
          <Info size={14} />
          Применение схемы заменяет сканеры и стойки. Это проверка выбранных раскладок с заданным
          шаблоном, а не поиск глобального оптимума.
        </p>
      </section>

      <section className="comparison-block" aria-labelledby="models-title">
        <div className="comparison-section-heading">
          <h3 id="models-title">Модели на текущих позициях</h3>
          <button
            className="outline-button"
            disabled={!scanner}
            onClick={() => {
              if (scanner) saveModel(scanner.id)
            }}
          >
            <Plus size={14} />
            Сохранить модель шаблона
          </button>
        </div>
        <p className="helper-text">
          Оптика, декодер, источник и цена меняются у всех сканеров. Координаты, углы, крепления,
          имена и состояние включения сохраняются. Учебные профили дают предварительную
          геометрическую оценку.
        </p>
        <div className="comparison-table-scroll">
          <table className="comparison-table">
            <thead>
              <tr>
                <th>Модель / источник</th>
                <th>Матрица / фокус</th>
                <th>Подтверждённое покрытие</th>
                <th>Резервирование</th>
                <th>Геометрическая оценка</th>
                <th>Стоимость оборудования</th>
                <th>Действия</th>
              </tr>
            </thead>
            <tbody>
              {modelCandidates.map((candidate, index) => {
                const item = modelComparisons[index]
                if (!item) return null
                const missing = scannerMissingData(candidate.scanner)
                return (
                  <tr key={candidate.id}>
                    <td>
                      <strong>{candidate.name}</strong>
                      <small>{scannerDataSource(candidate.scanner)}</small>
                      {candidate.scanner.datasheetReference ? (
                        <small>{candidate.scanner.datasheetReference}</small>
                      ) : null}
                      {missing.length ? (
                        <details>
                          <summary>Не хватает данных: {missing.length}</summary>
                          <p>{missing.join(', ')}</p>
                        </details>
                      ) : null}
                    </td>
                    <td className="mono">
                      {opticalValue(candidate.scanner.resolutionWidth)} ×{' '}
                      {opticalValue(candidate.scanner.resolutionHeight)}
                      <small>{opticalValue(candidate.scanner.focalLength, 1)} мм</small>
                    </td>
                    <td className={item.passed ? 'comparison-confirmed' : 'comparison-unconfirmed'}>
                      {item.covered} / {item.total}
                    </td>
                    <td
                      className={
                        item.redundancyPassed ? 'comparison-confirmed' : 'comparison-unconfirmed'
                      }
                    >
                      {item.redundant} / {item.total}
                    </td>
                    <td className="comparison-estimate">
                      {item.geometricCovered} / {item.total}
                    </td>
                    <td>{formatCost(item.cost)}</td>
                    <td>
                      <div className="comparison-row-actions">
                        <button
                          className="outline-button"
                          disabled={!config.scanners.length}
                          onClick={() => {
                            assignProfile(
                              config.scanners.map((installed) => installed.id),
                              candidate.id,
                            )
                          }}
                        >
                          Применить ко всем
                        </button>
                        {candidate.savedId ? (
                          <button
                            className="icon-button"
                            aria-label={`Удалить модель ${candidate.name}`}
                            onClick={() => {
                              if (candidate.savedId) deleteModel(candidate.savedId)
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function HelpContent() {
  return (
    <>
      <h2 id="dialog-title">Как работать с симулятором</h2>
      <p className="dialog-description">
        Создайте сцену с нужным количеством контейнеров, этикеток, сканеров и независимых стоек.
        Результаты пересчитываются при изменении параметров и перемещении объектов.
      </p>
      <div className="help-grid">
        <article>
          <h3>1. Выберите схему</h3>
          <p>
            Кнопки 2, 4 и 6 сканеров восстанавливают три независимые расстановки. Чтобы начать с
            погрузчика и трёх контейнеров без оборудования, откройте «Новая конфигурация».
          </p>
        </article>
        <article>
          <h3>2. Задайте модель</h3>
          <p>
            Введите паспортные характеристики в каталоге. «Заменить модель» применяет профиль к
            выбранному сканеру, стороне, текущей схеме или всем трём схемам. Учебные профили
            предназначены для оценки геометрии.
          </p>
        </article>
        <article>
          <h3>3. Разместите оборудование</h3>
          <p>
            Выберите устройство в сцене или списке. Во вкладке «Расположение» меняются дистанция,
            высота, повороты стойки, кронштейна и корпуса. «Разместить группу» одновременно
            перемещает несколько устройств.
          </p>
        </article>
        <article>
          <h3>4. Проверьте контейнеры</h3>
          <p>
            У каждого контейнера два противоположных штрихкода с одним значением. Под сценой
            показаны покрытие каждой стороны и резерв разными сканерами. Нажмите на статус стороны,
            чтобы увидеть дистанцию, PPM, перекрытия и возможности декодера.
          </p>
        </article>
        <article>
          <h3>5. Распознайте кадр</h3>
          <p>
            «Посмотреть кадр» открывает калиброванную камеру. По кнопке «Распознать штрихкоды» ZXing
            читает растровое изображение. Результат хранится с исходными параметрами. Промышленное
            оборудование требует отдельной натурной проверки.
          </p>
        </article>
        <article>
          <h3>6. Сравните и сохраните</h3>
          <p>
            «Сравнение» показывает покрытие, PPM, результаты декодирования и известную стоимость.
            «Сохранить как…» создаёт именованный вариант. JSON рабочего пространства переносит все
            конфигурации, каталог и результаты.
          </p>
        </article>
      </div>
      <div className="help-note">
        <h3>Как считается оптика</h3>
        <p>
          Источник FOV выбирается явно: углы, сенсор/фокус или паспортная таблица на опорной
          дистанции. Для сенсора поле зрения = 2 × atan(размер сенсора / (2 × фокус)). Проецируются
          углы символа, проверяются рабочая дистанция, угол нормали, пиксели на модуль, высота в
          кадре и перекрытия. Для QR и Data Matrix детализация проверяется по обеим осям. Поддержка
          формата, инверсии, MultiCode и лимит кодов учитываются отдельно.
        </p>
        <p>
          Оси: Y вверх, погрузчик направлен вдоль +Z; оптическая ось сканера — локальная −Z. Yaw —
          вокруг Y, pitch — вокруг X, roll — вокруг Z. В JSON расстояния в метрах; сенсор и фокус в
          миллиметрах, свободные зоны — в модулях.
        </p>
      </div>
      <div className="help-note warning-note">
        <h3>Границы расчётной модели</h3>
        <p>
          Проверяются заданные границы глубины резкости; размытие, освещение, блики, MTF и смаз
          движения не моделируются. Перекрытия проверяются девятью лучами по боксам; тонкие
          препятствия между лучами могут быть пропущены. Паспортные данные и геометрический расчёт
          требуют проверки на реальных этикетках и оборудовании.
        </p>
      </div>
    </>
  )
}

export const Dialogs = memo(function Dialogs({
  mode,
  close,
  initialProfileId,
}: {
  mode: 'compare' | 'help' | 'catalog' | null
  initialProfileId?: string
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (mode && !ref.current?.open) ref.current?.showModal()
    else if (!mode && ref.current?.open) ref.current.close()
  }, [mode])
  return (
    <dialog
      ref={ref}
      className={`app-dialog comparison-dialog ${mode === 'catalog' ? 'catalog-dialog' : ''}`}
      onCancel={close}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-inner">
        <div className="dialog-top">
          <span className="dialog-kicker">
            SCANLAB /{' '}
            {mode === 'compare'
              ? 'ПОДБОР КОНФИГУРАЦИИ'
              : mode === 'catalog'
                ? 'ОБОРУДОВАНИЕ'
                : 'РУКОВОДСТВО'}
          </span>
          <button aria-label="Закрыть окно" className="icon-button" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {mode === 'catalog' ? (
          <ScannerCatalog close={close} initialProfileId={initialProfileId} />
        ) : mode === 'compare' ? (
          <>
            <h2 id="dialog-title">Сравнение конфигураций</h2>
            <StarterComparison close={close} />
            <details className="advanced-comparison">
              <summary>Мои варианты, произвольное количество и сравнение моделей</summary>
              <ComparisonContent close={close} />
            </details>
          </>
        ) : mode === 'help' ? (
          <HelpContent />
        ) : null}
      </div>
    </dialog>
  )
})
