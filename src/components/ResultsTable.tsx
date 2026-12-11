import { PairDiagnostics } from './PairDiagnostics'
import { memo, useMemo, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Download, Info, Rows3, TriangleAlert } from 'lucide-react'
import {
  aggregateContainerResults,
  evaluateScene,
  STATUS_LABELS,
  pairOutcomeLabel,
  type PairResult,
} from '../engine/visibility'
import { useSceneStore } from '../store/sceneStore'
import { createCsv, downloadText } from '../reports/export'
import { BARCODE_SIDE_NAMES, CODE_NAMES, type SceneConfig } from '../types/config'
import { dimension } from './ui'
import './comparison.css'

const isConfirmed = (pair: PairResult) => pair.eligible && pair.dataStatus === 'confirmed'
type CellVerdict = 'confirmed' | 'estimate' | 'failed' | 'unknown' | 'disabled' | 'empty'
type MatrixCell = {
  scannerId: string
  confirmedCount: number
  geometricCount: number
  preliminaryCount: number
  pairCount: number
  verdict: CellVerdict
  marginal: boolean
  reason: string
}

export function buildScannerContainerMatrix(config: SceneConfig, results: PairResult[]) {
  const normalized = results.map((pair) =>
    pair.eligible && !isConfirmed(pair) ? { ...pair, eligible: false } : pair,
  )
  const grouped = new Map<string, Map<string, PairResult[]>>()
  for (const pair of normalized) {
    let container = grouped.get(pair.containerId)
    if (!container) {
      container = new Map()
      grouped.set(pair.containerId, container)
    }
    const pairs = container.get(pair.scannerId)
    if (pairs) pairs.push(pair)
    else container.set(pair.scannerId, [pair])
  }
  const containersWithEnabledLabels = new Set(
    config.barcodes.filter((label) => label.enabled).map((label) => label.containerId),
  )
  return aggregateContainerResults(config, normalized).map((container) => {
    const hasEnabledLabels = containersWithEnabledLabels.has(container.containerId)
    const cells: MatrixCell[] = config.scanners.map((scanner) => {
      const pairs = grouped.get(container.containerId)?.get(scanner.id) ?? []
      const confirmedPairs = pairs.filter(isConfirmed)
      const confirmedCount = new Set(confirmedPairs.map((pair) => pair.barcodeId)).size
      const geometricCount = new Set(
        pairs.filter((pair) => pair.geometricPass).map((pair) => pair.barcodeId),
      ).size
      let verdict: CellVerdict
      if (!container.barcodeCount) verdict = 'empty'
      else if (
        !scanner.enabled ||
        !hasEnabledLabels ||
        (pairs.length > 0 && pairs.every((pair) => pair.status === 'disabled'))
      )
        verdict = 'disabled'
      else if (confirmedCount) verdict = 'confirmed'
      else if (pairs.some((pair) => pair.geometricPass && pair.verdict === 'UNKNOWN'))
        verdict = 'estimate'
      else if (!pairs.length || pairs.some((pair) => pair.verdict === 'UNKNOWN'))
        verdict = 'unknown'
      else verdict = 'failed'
      return {
        scannerId: scanner.id,
        confirmedCount,
        geometricCount,
        preliminaryCount: new Set(
          pairs.filter((pair) => pair.preliminaryEligible).map((pair) => pair.barcodeId),
        ).size,
        pairCount: pairs.length,
        verdict,
        marginal: confirmedPairs.length > 0 && confirmedPairs.every((pair) => pair.marginal),
        reason: !container.barcodeCount
          ? 'Нет этикеток на контейнере'
          : !scanner.enabled
            ? 'Сканер отключён'
            : !hasEnabledLabels
              ? 'Все этикетки контейнера отключены'
              : pairs.length
                ? [...new Set(pairs.map((pair) => pair.reason))].join('; ')
                : 'Нет данных расчёта',
      }
    })
    return { ...container, cells }
  })
}

const tabs = [
  { id: 'matrix', title: 'Сканеры × контейнеры' },
  { id: 'pairs', title: 'Все пары с этикетками' },
  { id: 'containers', title: 'Сводка контейнеров' },
] as const
type ResultTab = (typeof tabs)[number]['id']
const verdictNames: Record<CellVerdict, string> = {
  confirmed: 'Расчётный допуск',
  estimate: 'Только геометрия',
  failed: 'Не проходит',
  unknown: 'Данных недостаточно',
  disabled: 'Отключено',
  empty: 'Нет этикеток',
}
const filterPair = (pair: PairResult, filter: string) =>
  filter === 'passed'
    ? isConfirmed(pair)
    : filter === 'geometric'
      ? pair.geometricPass && !isConfirmed(pair)
      : filter === 'failed'
        ? pair.verdict === 'FAIL'
        : filter === 'unknown'
          ? pair.verdict === 'UNKNOWN'
          : true

export const ResultsTable = memo(function ResultsTable({
  config,
  results,
  edit,
}: {
  config: SceneConfig
  results: PairResult[]
  edit?: (id: string) => void
}) {
  const select = useSceneStore((state) => state.select)
  const selectPair = useSceneStore((state) => state.selectPair)
  const pairSelection = useSceneStore((state) => state.pairSelection)
  const [collapsed, setCollapsed] = useState(false)
  const [tab, setTab] = useState<ResultTab>('matrix')
  const [filter, setFilter] = useState('all')
  const [coverageFilter, setCoverageFilter] = useState('all')
  const [scannerFilter, setScannerFilter] = useState('')
  const [containerFilter, setContainerFilter] = useState('')
  const [labelFilter, setLabelFilter] = useState('')
  const [codeFilter, setCodeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const activeScanner = config.scanners.some((scanner) => scanner.id === scannerFilter)
    ? scannerFilter
    : ''
  const activeContainer = config.containers.items.some(
    (container) => container.id === containerFilter,
  )
    ? containerFilter
    : ''
  const activeLabel = config.barcodes.some((label) => label.id === labelFilter) ? labelFilter : ''
  const symbologies = [...new Set(config.barcodes.map((label) => label.symbology))]
  const activeCode = symbologies.find((code) => code === codeFilter) ?? ''
  const statuses = [...new Set(results.map((pair) => pair.status))]
  const activeStatus = statuses.find((status) => status === statusFilter) ?? ''
  const matrix = useMemo(() => buildScannerContainerMatrix(config, results), [config, results])
  const scannersById = useMemo(
    () => new Map(config.scanners.map((scanner) => [scanner.id, scanner])),
    [config.scanners],
  )
  const labelsById = useMemo(
    () => new Map(config.barcodes.map((label) => [label.id, label])),
    [config.barcodes],
  )
  const containersById = useMemo(
    () => new Map(config.containers.items.map((container) => [container.id, container])),
    [config.containers.items],
  )
  const visibleScanners = config.scanners.filter(
    (scanner) => !activeScanner || scanner.id === activeScanner,
  )
  const visibleMatrix = matrix.filter(
    (container) => !activeContainer || container.containerId === activeContainer,
  )
  const containerRows = visibleMatrix.filter((container) =>
    coverageFilter === 'covered'
      ? container.covered
      : coverageFilter === 'uncovered'
        ? !container.covered
        : coverageFilter === 'redundant'
          ? container.redundant
          : coverageFilter === 'no-reserve'
            ? !container.redundant
            : coverageFilter === 'geometric'
              ? container.geometricCovered && !container.covered
              : true,
  )
  const filtered = useMemo(
    () =>
      results.filter((pair) => {
        const label = labelsById.get(pair.barcodeId)
        return (
          filterPair(pair, filter) &&
          (!activeScanner || pair.scannerId === activeScanner) &&
          (!activeContainer || pair.containerId === activeContainer) &&
          (!activeLabel || pair.barcodeId === activeLabel) &&
          (!activeCode || label?.symbology === activeCode) &&
          (!activeStatus || pair.status === activeStatus)
        )
      }),
    [
      results,
      labelsById,
      filter,
      activeScanner,
      activeContainer,
      activeLabel,
      activeCode,
      activeStatus,
    ],
  )
  const confirmedCount = results.filter(isConfirmed).length
  const totalCovered = matrix.filter((container) => container.covered).length
  const totalRedundant = matrix.filter((container) => container.redundant).length
  const tableId = `results-panel-${tab}`
  const changeTabWithKeys = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const nextIndex =
      event.key === 'ArrowRight'
        ? (currentIndex + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (currentIndex + tabs.length - 1) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : null
    if (nextIndex === null) return
    event.preventDefault()
    const next = tabs[nextIndex]
    if (next) setTab(next.id)
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [nextIndex]?.focus()
  }

  return (
    <section
      className="results-section surface-panel universal-results"
      aria-labelledby="results-title"
    >
      <div className="results-header">
        <div className="results-title">
          <Rows3 size={16} />
          <h2 id="results-title">Результаты проверки</h2>
          <span className="count-pill">{results.length} пар</span>
        </div>
        <button
          className="outline-button results-collapse"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Развернуть результаты' : 'Свернуть результаты'}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronDown size={13} />
          {collapsed ? 'Развернуть' : 'Свернуть'}
        </button>
        <button
          className="outline-button csv-button"
          aria-label="Скачать CSV"
          onClick={() => {
            const current = useSceneStore.getState().config
            downloadText(
              'scanlab-results.csv',
              createCsv(current, evaluateScene(current)),
              'text/csv;charset=utf-8',
            )
          }}
        >
          <Download size={13} />
          CSV всех пар
        </button>
      </div>
      <div hidden={collapsed}>
        <div className="result-tabs" role="tablist" aria-label="Представление результатов">
          {tabs.map((item, index) => (
            <button
              key={item.id}
              id={`results-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={tab === item.id}
              aria-controls={`results-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => changeTabWithKeys(event, index)}
            >
              {item.title}
              <span>
                {item.id === 'pairs'
                  ? results.length
                  : item.id === 'matrix'
                    ? `${config.scanners.length} × ${matrix.length}`
                    : matrix.length}
              </span>
            </button>
          ))}
        </div>
        <div className="result-toolbar">
          {tab !== 'containers' ? (
            <label className="table-filter">
              <select
                aria-label="Фильтр по сканеру"
                value={activeScanner}
                onChange={(event) => setScannerFilter(event.target.value)}
              >
                <option value="">Все сканеры</option>
                {config.scanners.map((scanner) => (
                  <option value={scanner.id} key={scanner.id}>
                    {scanner.name} · {scanner.id}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </label>
          ) : null}
          <label className="table-filter">
            <select
              aria-label="Фильтр по контейнеру"
              value={activeContainer}
              onChange={(event) => setContainerFilter(event.target.value)}
            >
              <option value="">Все контейнеры</option>
              {config.containers.items.map((container) => (
                <option value={container.id} key={container.id}>
                  {container.name} · {container.id}
                </option>
              ))}
            </select>
            <ChevronDown size={12} />
          </label>
          {tab === 'pairs' ? (
            <>
              <label className="table-filter">
                <select
                  aria-label="Фильтр результатов"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                >
                  <option value="all">Все результаты</option>
                  <option value="passed">PASS · Расчётный допуск ({confirmedCount})</option>
                  <option value="geometric">Только геометрия</option>
                  <option value="failed">FAIL · Известный отказ</option>
                  <option value="unknown">UNKNOWN · Недостаточно данных</option>
                </select>
                <ChevronDown size={12} />
              </label>
              <label className="table-filter result-label-filter">
                <select
                  aria-label="Фильтр по этикетке"
                  value={activeLabel}
                  onChange={(event) => setLabelFilter(event.target.value)}
                >
                  <option value="">Все этикетки</option>
                  {config.barcodes.map((label) => (
                    <option key={label.id} value={label.id}>
                      {label.id} · {label.value.slice(0, 40) || 'Пустое значение'} ·{' '}
                      {label.containerId}
                    </option>
                  ))}
                </select>
                <ChevronDown size={12} />
              </label>
              <label className="table-filter">
                <select
                  aria-label="Фильтр по формату"
                  value={activeCode}
                  onChange={(event) => setCodeFilter(event.target.value)}
                >
                  <option value="">Все форматы</option>
                  {symbologies.map((code) => (
                    <option key={code} value={code}>
                      {CODE_NAMES[code]}
                    </option>
                  ))}
                </select>
                <ChevronDown size={12} />
              </label>
              <label className="table-filter">
                <select
                  aria-label="Фильтр по видимости"
                  value={activeStatus}
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  <option value="">Любая видимость</option>
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
                <ChevronDown size={12} />
              </label>
            </>
          ) : tab === 'containers' ? (
            <label className="table-filter">
              <select
                aria-label="Фильтр покрытия контейнеров"
                value={coverageFilter}
                onChange={(event) => setCoverageFilter(event.target.value)}
              >
                <option value="all">Все результаты</option>
                <option value="covered">Есть расчётный допуск</option>
                <option value="uncovered">Нет расчётного допуска</option>
                <option value="redundant">Есть резервирование</option>
                <option value="no-reserve">Недостаточно резерва</option>
                <option value="geometric">Только геометрия</option>
              </select>
              <ChevronDown size={12} />
            </label>
          ) : null}
        </div>
        {pairSelection &&
          (() => {
            const pair = results.find(
              (item) =>
                item.scannerId === pairSelection.scannerId &&
                item.barcodeId === pairSelection.barcodeId,
            )
            const scanner = pair ? scannersById.get(pair.scannerId) : undefined
            return pair ? (
              <section
                className="result-selected-diagnostics"
                aria-label="Подробности выбранного результата"
              >
                <h3>
                  {scanner?.name ?? pair.scannerId} ·{' '}
                  {containersById.get(pair.containerId)?.name ?? pair.containerId} ·{' '}
                  {pair.barcodeId}
                </h3>
                {edit && scanner ? (
                  <button className="outline-button" onClick={() => edit(scanner.profileId)}>
                    Заполнить характеристики
                  </button>
                ) : null}
                <PairDiagnostics pair={pair} />
              </section>
            ) : null
          })()}
        <div
          id={tableId}
          role="tabpanel"
          aria-labelledby={`results-tab-${tab}`}
          tabIndex={0}
          className="result-tab-panel"
        >
          {tab === 'matrix' ? (
            <div className="table-scroll">
              <table className="results-table result-matrix" data-testid="results-table">
                <caption className="sr-only">Агрегированная матрица сканер × контейнер</caption>
                <thead>
                  <tr>
                    <th>Контейнер / этикетки</th>
                    {visibleScanners.length ? (
                      visibleScanners.map((scanner) => (
                        <th key={scanner.id}>
                          <button
                            className="table-scanner"
                            onClick={() => select({ kind: 'scanner', id: scanner.id })}
                          >
                            <span className="color-dot" style={{ background: scanner.color }} />
                            {scanner.name}
                            <span>
                              {scanner.id} · {scanner.enabled ? scanner.model : 'Отключён'}
                            </span>
                          </button>
                        </th>
                      ))
                    ) : (
                      <th>Сканеры</th>
                    )}
                    <th>По всей сцене</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMatrix.map((container) => (
                    <tr key={container.containerId}>
                      <td>
                        <button
                          className="result-object-link"
                          onClick={() => select({ kind: 'container', id: container.containerId })}
                        >
                          {container.name}
                        </button>
                        <small>
                          {container.containerId} · Этикеток: {container.barcodeCount}
                        </small>
                      </td>
                      {visibleScanners.length ? (
                        container.cells
                          .filter((cell) => !activeScanner || cell.scannerId === activeScanner)
                          .map((cell) => (
                            <td key={cell.scannerId}>
                              <button
                                className={`result-matrix-cell result-cell-${cell.verdict}`}
                                title={cell.reason}
                                onClick={() => {
                                  const pairs = results.filter(
                                    (pair) =>
                                      pair.scannerId === cell.scannerId &&
                                      pair.containerId === container.containerId,
                                  )
                                  const pair =
                                    pairs.find((pair) => pair.eligible) ??
                                    pairs.find((pair) => pair.preliminaryEligible) ??
                                    pairs.find((pair) => pair.verdict === 'UNKNOWN') ??
                                    pairs[0]
                                  if (pair) selectPair(pair.scannerId, pair.barcodeId)
                                  else select({ kind: 'scanner', id: cell.scannerId })
                                }}
                              >
                                <span>
                                  {cell.verdict === 'confirmed' ? (
                                    <Check size={12} />
                                  ) : cell.verdict === 'estimate' || cell.verdict === 'unknown' ? (
                                    <Info size={12} />
                                  ) : null}
                                  {cell.preliminaryCount && cell.verdict !== 'confirmed'
                                    ? 'Предварительно подходит'
                                    : verdictNames[cell.verdict]}
                                </span>
                                {cell.pairCount ? (
                                  <small>
                                    {cell.confirmedCount} подтвержд. · {cell.geometricCount} геом. /{' '}
                                    {cell.pairCount} этикеток{cell.marginal ? ' · малый запас' : ''}
                                  </small>
                                ) : null}
                              </button>
                            </td>
                          ))
                      ) : (
                        <td className="muted">Нет сканеров</td>
                      )}
                      <td>
                        <span
                          className={`result-verdict ${container.covered ? 'result-confirmed' : 'result-unconfirmed'}`}
                        >
                          {container.covered ? 'Расчётный допуск' : 'Нет расчётного допуска'}
                        </span>
                        <small>
                          Резерв: {container.scannerIds.length} / {container.redundancyTarget}
                        </small>
                        <small>
                          А: {container.sideAScanners.join(', ') || 'нет'} · Б:{' '}
                          {container.sideBScanners.join(', ') || 'нет'}
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visibleMatrix.length ? (
                <div className="empty-results">
                  {config.containers.items.length
                    ? 'Нет контейнеров с выбранным фильтром.'
                    : 'Добавьте контейнеры для расчёта покрытия.'}
                </div>
              ) : null}
            </div>
          ) : tab === 'pairs' ? (
            <div className="table-scroll">
              <table className="results-table result-pairs" data-testid="results-pairs-table">
                <caption className="sr-only">Все пары сканеров и экземпляров этикеток</caption>
                <thead>
                  <tr>
                    <th>Сканер</th>
                    <th>Контейнер</th>
                    <th>Этикетка / значение</th>
                    <th>Сторона / FOV / лучи</th>
                    <th>Дистанция / угол</th>
                    <th>Размер, px</th>
                    <th>px / модуль X / Y</th>
                    <th>Видимость</th>
                    <th>Геометрическая оценка</th>
                    <th>Расчётный допуск</th>
                    <th>Причина</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((result) => {
                    const scanner = scannersById.get(result.scannerId)
                    const label = labelsById.get(result.barcodeId)
                    const passes = isConfirmed(result)
                    const knownOptics = result.projectedCorners.length === 4
                    return (
                      <tr
                        key={`${result.scannerId}:${result.barcodeId}`}
                        tabIndex={0}
                        aria-selected={
                          pairSelection?.scannerId === result.scannerId &&
                          pairSelection.barcodeId === result.barcodeId
                        }
                        onClick={() => selectPair(result.scannerId, result.barcodeId)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            selectPair(result.scannerId, result.barcodeId)
                          }
                        }}
                      >
                        <td>
                          <button
                            className="table-scanner"
                            onClick={() => select({ kind: 'scanner', id: result.scannerId })}
                          >
                            <span className="color-dot" style={{ background: scanner?.color }} />
                            {scanner?.name ?? result.scannerId}
                            <span>
                              {result.scannerId} · {scanner?.model}
                            </span>
                          </button>
                        </td>
                        <td>
                          <button
                            className="result-object-link"
                            onClick={() => select({ kind: 'container', id: result.containerId })}
                          >
                            {containersById.get(result.containerId)?.name ?? result.containerId}
                          </button>
                          <small>{result.containerId}</small>
                        </td>
                        <td className="result-label-value">
                          <button
                            className="result-object-link"
                            onClick={() => select({ kind: 'barcode', id: result.barcodeId })}
                          >
                            {result.barcodeId}
                          </button>
                          <span>{label?.value ?? result.value}</span>
                          <small>{label ? CODE_NAMES[label.symbology] : result.symbology}</small>
                        </td>
                        <td>
                          <strong>{BARCODE_SIDE_NAMES[result.side]}</strong>
                          <small>
                            FOV:{' '}
                            {result.geometry.status === 'UNKNOWN'
                              ? 'UNKNOWN'
                              : result.inFrame
                                ? 'в кадре'
                                : 'вне кадра'}
                          </small>
                          <small>Открыто лучей: {result.visibleSamples} / 9</small>
                        </td>
                        <td className="mono">
                          {dimension(result.distance)} <span className="unit-text">мм</span>
                          <small>{result.angle.toFixed(1)}°</small>
                        </td>
                        <td className="mono">
                          {knownOptics
                            ? `${Math.round(result.pixelWidth)} × ${Math.round(result.pixelHeight)}`
                            : 'Неизвестно'}
                        </td>
                        <td className="mono">
                          {knownOptics
                            ? `${result.pixelsPerModuleX.toFixed(2)} / ${result.pixelsPerModuleY.toFixed(2)}`
                            : 'Неизвестно'}
                        </td>
                        <td>
                          <span
                            className={`result-status ${passes ? 'result-confirmed' : result.status === 'visible' || result.status === 'unknown_optics' ? 'result-estimate' : 'result-neutral'}`}
                            title={result.reason}
                          >
                            {STATUS_LABELS[result.status]}
                          </span>
                        </td>
                        <td>
                          <span className={result.geometricPass ? 'result-estimate' : 'muted'}>
                            {result.geometricPass
                              ? 'Проходит'
                              : result.geometry.status !== 'UNKNOWN'
                                ? 'Не проходит'
                                : 'Неизвестно'}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`result-verdict ${passes ? (result.marginal ? 'result-margin' : 'result-confirmed') : result.verdict === 'FAIL' ? 'result-unconfirmed' : 'result-estimate'}`}
                          >
                            {passes ? <Check size={12} /> : <TriangleAlert size={11} />}
                            <strong>{result.verdict}</strong>{' '}
                            {passes
                              ? result.marginal
                                ? 'Да, малый запас'
                                : 'Да'
                              : result.verdict === 'FAIL'
                                ? 'Нет'
                                : pairOutcomeLabel(result)}
                          </span>
                          <small>
                            {result.dataStatus === 'confirmed'
                              ? 'Паспортные данные'
                              : result.dataStatus === 'incomplete'
                                ? 'Данные неполные'
                                : 'Учебные / непроверенные'}
                          </small>
                        </td>
                        <td className="result-reason">
                          {result.reason}
                          <details>
                            <summary>
                              Геометрия · {result.geometry.status} / оптика ·{' '}
                              {result.optical.status} / совместимость ·{' '}
                              {result.compatibility.status}
                            </summary>
                            <PairDiagnostics pair={result} />
                          </details>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!filtered.length ? (
                <div className="empty-results">
                  {!config.scanners.length
                    ? 'Добавьте сканеры для расчёта пар.'
                    : !config.barcodes.length
                      ? 'Добавьте этикетки для расчёта пар.'
                      : 'Нет пар с выбранными фильтрами.'}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="table-scroll">
              <table className="results-table" data-testid="results-container-table">
                <caption className="sr-only">
                  Подтверждённое покрытие и резервирование по контейнерам
                </caption>
                <thead>
                  <tr>
                    <th>Контейнер</th>
                    <th>Этикетки / уникальные значения</th>
                    <th>Расчётный допуск</th>
                    <th>Уникальные сканеры</th>
                    <th>Резервирование ≥ {config.criteria.redundancyTarget}</th>
                    <th>Геометрическая оценка</th>
                    <th>Стороны А / Б</th>
                  </tr>
                </thead>
                <tbody>
                  {containerRows.map((container) => (
                    <tr key={container.containerId}>
                      <td>
                        <button
                          className="result-object-link"
                          onClick={() => select({ kind: 'container', id: container.containerId })}
                        >
                          {container.name}
                        </button>
                        <small>{container.containerId}</small>
                      </td>
                      <td>
                        <strong>
                          {container.barcodeCount} / {container.uniqueValues.length}
                        </strong>
                        <small className="result-label-value">
                          {container.barcodeCount
                            ? container.uniqueValues.join('; ')
                            : 'Нет этикеток'}
                        </small>
                      </td>
                      <td>
                        <span
                          className={container.covered ? 'result-confirmed' : 'result-unconfirmed'}
                        >
                          {container.covered ? 'Да' : 'Нет'}
                        </span>
                      </td>
                      <td>
                        <strong>{container.scannerIds.length}</strong>
                        <small>
                          {container.scannerIds
                            .map((id) => `${scannersById.get(id)?.name ?? id} (${id})`)
                            .join(', ') || 'Нет расчётного допуска'}
                        </small>
                      </td>
                      <td>
                        <span
                          className={
                            container.redundant ? 'result-confirmed' : 'result-unconfirmed'
                          }
                        >
                          {container.redundant ? 'Есть' : 'Недостаточно'} ·{' '}
                          {container.scannerIds.length} / {container.redundancyTarget}
                        </span>
                      </td>
                      <td className={container.geometricCovered ? 'result-estimate' : 'muted'}>
                        {container.geometricCovered ? 'Проходит предварительно' : 'Не проходит'}
                      </td>
                      <td>
                        <strong>А: {container.sideAScanners.join(', ') || 'нет'}</strong>
                        <small>Б: {container.sideBScanners.join(', ') || 'нет'}</small>
                        <small>Резерв А + Б: {container.twoSideRedundant ? 'есть' : 'нет'}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!containerRows.length ? (
                <div className="empty-results">
                  {config.containers.items.length
                    ? 'Нет контейнеров с выбранными фильтрами.'
                    : 'Добавьте контейнеры для расчёта покрытия.'}
                </div>
              ) : null}
            </div>
          )}
        </div>
        <div className="result-summary-line">
          <span>
            Подтверждённое покрытие:{' '}
            <strong>
              {totalCovered} / {matrix.length}
            </strong>
          </span>
          <span>
            Резервирование:{' '}
            <strong>
              {totalRedundant} / {matrix.length}
            </strong>
          </span>
          <span>
            Контейнеры без этикеток:{' '}
            <strong>{matrix.filter((container) => !container.barcodeCount).length}</strong>
          </span>
        </div>
        <div className="results-footer">
          <span className="result-legend">
            <span className="result-key result-key-confirmed" />
            Подтверждено
            <span className="result-key result-key-estimate" />
            Геометрия / данные неполные
            <span className="result-key result-key-failed" />
            Не проходит
          </span>
          <span>
            {tab === 'pairs'
              ? `${filtered.length} из ${results.length} пар`
              : 'Покрытие и резерв — по всей сцене'}
          </span>
        </div>
      </div>
    </section>
  )
})
