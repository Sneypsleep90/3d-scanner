import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  Check,
  Copy,
  CircleHelp,
  FileDown,
  FolderOpen,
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
import { createSceneEvaluator, evaluateScene } from './engine/visibility'
import type { SceneConfig } from './types/config'
import { buildCoverageAnalysis, type CoverageAnalysisMode } from './engine/coverageAnalysis'
import { equipmentCost, formatCost } from './engine/comparison'
import { createHtmlReport, downloadText } from './reports/export'
import { IconButton } from './components/ui'
import { EditorActions } from './components/EditorActions'
import { ConfigurationSummary } from './components/ConfigurationSummary'
import { BarcodeWorkbenchDialog } from './components/BarcodeWorkbench'
import { serializeConfig } from './types/config'
import { ScannerPicker } from './components/ScannerPicker'
import { CompactSummary } from './components/CompactSummary'

// Keep the last complete analysis visible during a drag and refresh at most ten
// times per second. Releasing the control immediately uses the current scene.
function useAnalysisConfig(config: SceneConfig, dragging: boolean) {
  const [sample, setSample] = useState(config)
  const latest = useRef(config)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  latest.current = config
  useEffect(() => {
    if (!dragging) {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      setSample(config)
    } else if (timer.current === null) {
      timer.current = setTimeout(() => {
        timer.current = null
        setSample(latest.current)
      }, 100)
    }
  }, [config, dragging])
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  return dragging ? sample : config
}

function App() {
  const config = useSceneStore((state) => state.config)
  const transformDragging = useSceneStore((state) => state.transformDragging)
  const variants = useSceneStore((state) => state.variants)
  const selection = useSceneStore((state) => state.selection)
  const load = useSceneStore((state) => state.load)
  const reset = useSceneStore((state) => state.reset)
  const notice = useSceneStore((state) => state.notice)
  const notify = useSceneStore((state) => state.notify)
  const saveVariant = useSceneStore((state) => state.saveVariant)
  const duplicateConfiguration = useSceneStore((state) => state.duplicateConfiguration)
  const analysisConfig = useAnalysisConfig(config, transformDragging)
  const evaluateCached = useMemo(() => createSceneEvaluator(), [])
  const results = useMemo(() => evaluateCached(analysisConfig), [evaluateCached, analysisConfig])
  const [analysisMode, setAnalysisMode] = useState<CoverageAnalysisMode>('all')
  const [lastScannerId, setLastScannerId] = useState<string | null>(null)
  const selectedScannerId = selection.kind === 'scanner' ? selection.id : null
  useEffect(() => {
    if (selection.kind !== 'barcode') setLastScannerId(selectedScannerId)
  }, [selection.kind, selectedScannerId])
  const targetScannerId = selection.kind === 'barcode' ? lastScannerId : selectedScannerId
  const analysisScannerId =
    analysisConfig.scanners.find((item) => item.enabled && item.id === targetScannerId)?.id ?? null
  const analysis = useMemo(
    () => buildCoverageAnalysis(analysisConfig, results, analysisMode, analysisScannerId),
    [analysisConfig, results, analysisMode, analysisScannerId],
  )
  const cost = useMemo(() => equipmentCost(config), [config])
  const [dialog, setDialog] = useState<'compare' | 'help' | 'catalog' | null>(null)
  const closeDialog = useCallback(() => setDialog(null), [])
  const [addingScanner, setAddingScanner] = useState(false)
  const openCatalog = useCallback(() => setAddingScanner(true), [])
  const openComparison = useCallback(() => setDialog('compare'), [])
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
        <h1 className="sr-only" aria-label="Зона сканирования">
          Зона сканирования
        </h1>
        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          accept=".json,application/json"
          aria-label="Загрузить JSON"
          onChange={async (event) => {
            const input = event.currentTarget,
              file = input.files?.[0]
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
        <EditorActions catalog={openCatalog}>
          <IconButton
            icon={FolderOpen}
            label="Открыть конфигурацию"
            onClick={() => fileInput.current?.click()}
          />
          <IconButton
            icon={Save}
            label="Сохранить JSON"
            onClick={() => {
              downloadText(
                'scanlab-scene.json',
                JSON.stringify(serializeConfig(config), null, 2),
                'application/json',
              )
              notify('Конфигурация сохранена в JSON')
            }}
          />
          <IconButton
            icon={FileDown}
            label="Экспорт отчёта"
            onClick={() => {
              downloadText(
                'scanlab-report.html',
                createHtmlReport(config, evaluateScene(config), captureScene(), scanner, {
                  variants,
                }),
                'text/html;charset=utf-8',
              )
              notify('HTML-отчёт экспортирован')
            }}
          />
        </EditorActions>
        <CompactSummary config={analysisConfig} analysis={analysis} />
        <div className="workspace">
          <LeftPanel treeOnly results={results} onAddScanner={openCatalog} />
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
        <details className="workspace-details">
          <summary>Покрытие контейнеров и рекомендации</summary>
          <ConfigurationSummary
            config={analysisConfig}
            analysis={analysis}
            mode={analysisMode}
            scannerId={analysisScannerId}
          />
        </details>
        <details className="workspace-details">
          <summary>Подробная таблица расчётов</summary>
          <ResultsTable config={analysisConfig} results={results} />
        </details>
        <details className="workspace-details">
          <summary>Шаблоны размещения</summary>
          <LayoutToolbar compare={openComparison} />
        </details>
        <details className="workspace-details">
          <summary>Варианты конфигурации</summary>
          <div className="configuration-actions">
            <button
              className="outline-button"
              aria-label="Сохранить вариант"
              onClick={() => saveVariant(config.name)}
            >
              <Save size={14} />
              Сохранить вариант
            </button>
            <button
              className="outline-button"
              aria-label="Дублировать конфигурацию"
              onClick={duplicateConfiguration}
            >
              <Copy size={14} />
              Дублировать конфигурацию
            </button>
          </div>
        </details>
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
      <ScannerPicker open={addingScanner} close={() => setAddingScanner(false)} />
      <Dialogs mode={dialog} close={closeDialog} />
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
