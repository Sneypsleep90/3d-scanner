import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  FileDown,
  FolderOpen,
  Layers3,
  RotateCcw,
  Save,
  ScanLine,
  ShieldCheck,
  X,
} from 'lucide-react'
import { LeftPanel } from './components/LeftPanel'
import { Inspector } from './components/Inspector'
import { ResultsTable } from './components/ResultsTable'
import { Dialogs } from './components/Dialogs'
import { LayoutToolbar } from './components/LayoutToolbar'
import { SceneViewport, captureScene } from './scene/SceneViewport'
import { useSceneStore } from './store/sceneStore'
import { evaluateScene } from './engine/visibility'
import {
  buildCoverageAnalysis,
  COVERAGE_VERDICTS,
  type CoverageAnalysisMode,
} from './engine/coverageAnalysis'
import { equipmentCost, formatCost } from './engine/comparison'
import { createHtmlReport, downloadText } from './reports/export'
import { IconButton } from './components/ui'
import { EditorActions } from './components/EditorActions'
import { ConfigurationSummary } from './components/ConfigurationSummary'
import { BarcodeWorkbenchDialog } from './components/BarcodeWorkbench'
import { serializeConfig } from './types/config'

function App() {
  const {
    config,
    variants,
    selection,
    load,
    reset,
    notice,
    notify,
    duplicateConfiguration,
    saveVariant,
  } = useSceneStore()
  const results = useMemo(() => evaluateScene(config), [config])
  const [analysisMode, setAnalysisMode] = useState<CoverageAnalysisMode>('all')
  const [lastScannerId, setLastScannerId] = useState<string | null>(null)
  const selectedScannerId = selection.kind === 'scanner' ? selection.id : null
  useEffect(() => {
    if (selection.kind !== 'barcode') setLastScannerId(selectedScannerId)
  }, [selection.kind, selectedScannerId])
  const targetScannerId = selection.kind === 'barcode' ? lastScannerId : selectedScannerId
  const analysisScannerId =
    config.scanners.find((item) => item.enabled && item.id === targetScannerId)?.id ?? null
  const analysis = useMemo(
    () => buildCoverageAnalysis(config, results, analysisMode, analysisScannerId),
    [config, results, analysisMode, analysisScannerId],
  )
  const { summary } = analysis
  const cost = useMemo(() => equipmentCost(config), [config])
  const [dialog, setDialog] = useState<'compare' | 'help' | 'catalog' | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [resetPending, setResetPending] = useState(false)
  const scanner =
    config.scanners.find((item) => selection.kind === 'scanner' && selection.id === item.id) ??
    config.scanners[0]
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(null), 6500)
    return () => clearTimeout(timer)
  }, [notice, notify])
  return (
    <div className="app-shell">
      <header className="app-header">
        <a
          className="brand"
          href="#"
          aria-label="Scanlab, конфигуратор"
          onClick={(event) => {
            event.preventDefault()
            setDialog(null)
          }}
        >
          <span className="brand-symbol">
            <ScanLine size={23} strokeWidth={2} />
          </span>
          <span>
            scanlab<span className="brand-period">.</span>
          </span>
          <span className="brand-divider" />
          <span className="brand-caption">3D SCANNER STUDIO</span>
        </a>
        <nav className="main-nav" aria-label="Главная навигация">
          <button className={!dialog ? 'nav-active' : ''} onClick={() => setDialog(null)}>
            Конфигуратор
          </button>
          <button
            className={dialog === 'catalog' ? 'nav-active' : ''}
            onClick={() => setDialog('catalog')}
          >
            Каталог сканеров
          </button>
          <button onClick={() => useSceneStore.getState().openMarkingEditor(true)}>
            Штрихкоды
          </button>
          <button
            className={dialog === 'compare' ? 'nav-active' : ''}
            onClick={() => setDialog('compare')}
          >
            Сравнение
          </button>
          <button
            className={dialog === 'help' ? 'nav-active' : ''}
            onClick={() => setDialog('help')}
          >
            Руководство
          </button>
        </nav>
        <div className="header-right">
          <span className="local-badge">
            <span className="live-dot" />
            Локальный проект
          </span>
          <IconButton icon={CircleHelp} label="Открыть справку" onClick={() => setDialog('help')} />
          <span className="avatar">И</span>
        </div>
      </header>
      <main className="app-main">
        <div className="page-heading">
          <div className="page-title">
            <div className="breadcrumb">
              <span>Рабочее пространство</span>
              <ChevronRight size={12} />
              <span>Параметрическая сцена</span>
            </div>
            <h1 aria-label="Зона сканирования">
              Зона сканирования<span className="mvp-badge">ИНЖЕНЕРНАЯ МОДЕЛЬ</span>
            </h1>
            <p>Свободное размещение, оптика, покрытие и резервирование</p>
          </div>
          <div className="project-actions">
            <input
              ref={fileInput}
              className="sr-only"
              type="file"
              accept=".json,application/json"
              aria-label="Загрузить JSON"
              onChange={async (event) => {
                const input = event.currentTarget
                const file = input.files?.[0]
                if (!file) return
                try {
                  if (file.size > 10_000_000) throw new Error('Файл больше 10 МБ')
                  load(JSON.parse(await file.text()))
                } catch {
                  notify(
                    'Не удалось загрузить: нужен корректный JSON сцены v1/v2 или рабочего пространства, размером до 10 МБ.',
                  )
                } finally {
                  input.value = ''
                }
              }}
            />
            <button className="outline-button" onClick={() => fileInput.current?.click()}>
              <FolderOpen size={15} />
              <span>Открыть</span>
            </button>
            <button
              className="outline-button"
              aria-label="Сохранить JSON"
              onClick={() => {
                downloadText(
                  'scanlab-scene.json',
                  JSON.stringify(serializeConfig(config), null, 2),
                  'application/json',
                )
                notify('Конфигурация сохранена в JSON')
              }}
            >
              <Save size={15} />
              <span>Сохранить</span>
            </button>
            <button
              className="outline-button"
              aria-label="Дублировать конфигурацию"
              onClick={duplicateConfiguration}
            >
              <Copy size={14} />
            </button>
            <button
              className="primary-button"
              aria-label="Экспорт отчёта"
              onClick={() => {
                downloadText(
                  'scanlab-report.html',
                  createHtmlReport(config, results, captureScene(), scanner, { variants }),
                  'text/html;charset=utf-8',
                )
                notify('HTML-отчёт экспортирован')
              }}
            >
              <FileDown size={15} />
              <span>Экспорт отчёта</span>
            </button>
          </div>
        </div>
        <div className="workspace-summary">
          <div className="workspace-name">
            <span className="project-symbol">
              <Layers3 size={16} />
            </span>
            <strong title={config.name}>{config.name}</strong>
            <span className="summary-dimension">
              {config.containers.items.length} конт. · {config.barcodes.length} этик. ·{' '}
              {config.scanners.filter((item) => item.enabled).length}/{config.scanners.length} скан.
            </span>
          </div>
          <div
            className={`summary-coverage ${summary.passed ? 'text-green' : 'text-orange'}`}
            title={COVERAGE_VERDICTS[analysis.verdict]}
          >
            <span className={`summary-check ${summary.passed ? 'checked' : ''}`}>
              {summary.passed ? <Check size={12} /> : <ScanLine size={12} />}
            </span>
            <strong data-testid="coverage-count">
              {summary.covered} / {summary.total}
            </strong>
            <span>контейнеров · допуск</span>
          </div>
          <div className="secondary-coverage" data-testid="geometric-coverage">
            Геометрия{' '}
            <strong>
              {summary.geometricCovered} / {summary.total}
            </strong>
          </div>
          <div className="secondary-coverage" data-testid="redundancy-count">
            Резерв{' '}
            <strong>
              {summary.redundant} / {summary.total}
            </strong>
          </div>
          <button
            className="compare-button"
            aria-label="Сохранить вариант"
            onClick={() => saveVariant(config.name)}
          >
            <Save size={13} />
            <span>Вариант</span>
          </button>
        </div>
        <EditorActions catalog={() => setDialog('catalog')} />
        <LayoutToolbar compare={() => setDialog('compare')} />
        <div className="workspace">
          <LeftPanel treeOnly results={results} />
          <SceneViewport
            config={config}
            results={results}
            analysis={analysis}
            mode={analysisMode}
            onModeChange={setAnalysisMode}
            analysisScannerId={analysisScannerId}
            previewScannerId={targetScannerId}
          />
          <Inspector results={results} analysis={analysis} />
        </div>
        <ConfigurationSummary
          config={config}
          analysis={analysis}
          mode={analysisMode}
          scannerId={analysisScannerId}
        />
        <ResultsTable results={results} />
        <footer className="app-footer">
          <span>
            <ShieldCheck size={13} />
            Паспорт + геометрия <span>·</span>
            <span data-testid="equipment-cost">{formatCost(cost)}</span>
          </span>
          <button className="footer-variants" onClick={() => setDialog('compare')}>
            {variants.length} сохранённых вариантов
          </button>
          <div className="footer-tools">
            <button onClick={() => setDialog('help')}>
              <BookOpen size={12} />
              Ограничения модели
            </button>
            {resetPending ? (
              <span className="reset-confirm">
                <button
                  onClick={() => {
                    reset()
                    setResetPending(false)
                  }}
                >
                  Сбросить сцену
                </button>
                <button onClick={() => setResetPending(false)}>Отмена</button>
              </span>
            ) : (
              <button onClick={() => setResetPending(true)}>
                <RotateCcw size={12} />
                Начать заново
              </button>
            )}
          </div>
        </footer>
      </main>
      <Dialogs mode={dialog} close={() => setDialog(null)} />
      <BarcodeWorkbenchDialog />
      {notice ? (
        <div className="toast" role="status">
          <InfoNotice />
          <span>{notice}</span>
          <button aria-label="Закрыть уведомление" onClick={() => notify(null)}>
            <X size={14} />
          </button>
        </div>
      ) : null}
      <a className="skip-link" href="#results-title">
        <ArrowDownToLine size={14} />К результатам проверки
      </a>
    </div>
  )
}
function InfoNotice() {
  return <Check size={16} />
}
export default App
