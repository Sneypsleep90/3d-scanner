import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, PanelLeftClose, PanelLeftOpen, ScanLine, ShieldCheck, X } from 'lucide-react'
import { Inspector } from './components/Inspector'
import { ResultsTable } from './components/ResultsTable'
import { Dialogs } from './components/Dialogs'
import { GroupPlacementDialog } from './components/GroupPlacementDialog'
import { SceneViewport, captureScene } from './scene/SceneViewport'
import { useSceneStore } from './store/sceneStore'
import { createSceneEvaluator, evaluateScene } from './engine/visibility'
import type { SceneConfig } from './types/config'
import { buildCoverageAnalysis, type CoverageAnalysisMode } from './engine/coverageAnalysis'
import { equipmentCost, formatCost } from './engine/comparison'
import { createHtmlReport, downloadText } from './reports/export'
import { EditorActions } from './components/EditorActions'
import { ConfigurationSummary } from './components/ConfigurationSummary'
import { BarcodeWorkbenchDialog } from './components/BarcodeWorkbench'
import { ScannerPicker } from './components/ScannerPicker'
import { CompactSummary } from './components/CompactSummary'
import { SpecificationDialog } from './components/SpecificationDialog'
import { ConfigurationDiagnostics } from './components/ConfigurationDiagnostics'
import { configurationDiagnostics } from './engine/diagnostics'
import { parseDecoderReports, reportsForScene, useDecoderReports } from './decoder/reports'
import { EquipmentPanel } from './components/EquipmentPanel'
import {
  ReplaceModelDialog,
  WorkspaceControls,
  WorkspaceModal,
} from './components/WorkspaceControls'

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
  const config = useSceneStore((s) => s.config)
  const transformDragging = useSceneStore((s) => s.transformDragging)
  const selection = useSceneStore((s) => s.selection)
  const notice = useSceneStore((s) => s.notice)
  const notify = useSceneStore((s) => s.notify)
  const analysisConfig = useAnalysisConfig(config, transformDragging)
  const evaluateCached = useMemo(() => createSceneEvaluator(), [])
  const results = useMemo(() => evaluateCached(analysisConfig), [evaluateCached, analysisConfig])
  const [analysisMode, setAnalysisMode] = useState<CoverageAnalysisMode>('all')
  const [lastScannerId, setLastScannerId] = useState<string | null>(null)
  const selectedScannerId = selection.kind === 'scanner' ? selection.id : null
  useEffect(() => {
    if (selection.kind !== 'barcode' && selection.kind !== 'container')
      setLastScannerId(selectedScannerId)
  }, [selection.kind, selectedScannerId])
  const targetScannerId =
    selection.kind === 'barcode' || selection.kind === 'container'
      ? lastScannerId
      : selectedScannerId
  const analysisScannerId =
    analysisConfig.scanners.find((item) => item.enabled && item.id === targetScannerId)?.id ?? null
  const analysis = useMemo(
    () => buildCoverageAnalysis(analysisConfig, results, analysisMode, analysisScannerId),
    [analysisConfig, results, analysisMode, analysisScannerId],
  )
  const cost = useMemo(() => equipmentCost(config), [config])
  const [dialog, setDialog] = useState<'compare' | 'help' | 'catalog' | null>(null)
  const [catalogProfileId, setCatalogProfileId] = useState<string>()
  const [specificationProfileId, setSpecificationProfileId] = useState<string>()
  const diagnostics = useMemo(() => configurationDiagnostics(config, results), [config, results])
  const specificationProfile = config.scannerProfiles.find(
    (profile) => profile.id === specificationProfileId,
  )
  const closeDialog = useCallback(() => {
    setDialog(null)
    setCatalogProfileId(undefined)
  }, [])
  const [addingScanner, setAddingScanner] = useState(false)
  const [replacingModel, setReplacingModel] = useState(false)
  const [panels, setPanels] = useState(true)
  const [details, setDetails] = useState(false)
  const [layout, setLayout] = useState(false)
  const openCatalog = useCallback(() => setAddingScanner(true), [])
  const editProfile = (id: string) => {
    setAddingScanner(false)
    setCatalogProfileId(id)
    setDialog('catalog')
  }
  const fileInput = useRef<HTMLInputElement>(null)
  const scanner =
    config.scanners.find((item) => item.id === selectedScannerId) ?? config.scanners[0]
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(null), 6500)
    return () => clearTimeout(timer)
  }, [notice, notify])
  const exportReport = () => {
    const state = useSceneStore.getState()
    const variants = [...state.starterConfigurations, ...state.variants].filter(
      (item) => item.id !== state.activeConfigurationId,
    )
    downloadText(
      'scanlab-report.html',
      createHtmlReport(config, evaluateScene(config), captureScene(), scanner, {
        variants,
        decoderReports: reportsForScene(config),
      }),
      'text/html;charset=utf-8',
    )
    notify('HTML-отчёт экспортирован')
  }
  return (
    <div className={`app-shell studio-shell ${panels ? '' : 'panels-hidden'}`}>
      <header className="app-header">
        <a
          className="brand"
          href="#"
          aria-label="Scanlab, конфигуратор"
          onClick={(e) => {
            e.preventDefault()
            setDialog(null)
          }}
        >
          <span className="brand-symbol">
            <ScanLine size={23} />
          </span>
          <span>
            scanlab<span className="brand-period">.</span>
          </span>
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
        <span className="workspace-local">
          <span className="live-dot" />
          Локальный проект
        </span>
      </header>
      <main className="app-main">
        <h1 className="sr-only">Зона сканирования</h1>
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
              const value: unknown = JSON.parse(await file.text())
              const decoded =
                typeof value === 'object' && value !== null && 'decoderReports' in value
                  ? parseDecoderReports(value.decoderReports)
                  : []
              useSceneStore.getState().load(value)
              useDecoderReports.getState().importReports(decoded)
            } catch {
              notify(
                'Не удалось загрузить: нужен корректный JSON сцены v1/v2 или рабочего пространства, размером до 10 МБ.',
              )
            } finally {
              input.value = ''
            }
          }}
        />
        <WorkspaceControls openFile={() => fileInput.current?.click()} report={exportReport} />
        <EditorActions catalog={openCatalog}>
          <button className="quiet-button" onClick={() => setReplacingModel(true)}>
            Заменить модель
          </button>
          <button className="quiet-button" onClick={() => setLayout(true)}>
            Разместить группу
          </button>
          <button
            className="quiet-button panel-toggle"
            aria-label={panels ? 'Свернуть панели' : 'Показать панели'}
            onClick={() => setPanels((value) => !value)}
          >
            {panels ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            <span>{panels ? 'Свернуть панели' : 'Показать панели'}</span>
          </button>
        </EditorActions>
        <div className="workspace">
          {panels ? (
            <EquipmentPanel
              results={results}
              add={openCatalog}
              replace={() => setReplacingModel(true)}
            />
          ) : null}
          <SceneViewport
            config={config}
            results={results}
            analysis={analysis}
            mode={analysisMode}
            onModeChange={setAnalysisMode}
            analysisScannerId={analysisScannerId}
            previewScannerId={targetScannerId}
          />
          {panels ? (
            <Inspector
              results={results}
              analysis={analysis}
              onEditProfile={setSpecificationProfileId}
              onReplaceModel={() => setReplacingModel(true)}
            />
          ) : null}
        </div>
        <CompactSummary
          config={analysisConfig}
          analysis={analysis}
          inspect={() => setPanels(true)}
          details={() => setDetails(true)}
          edit={setSpecificationProfileId}
        />
        <footer className="app-footer">
          <span>
            <ShieldCheck size={13} />
            Предварительная инженерная оценка<span>·</span>
            <span data-testid="scanner-count">{config.scanners.length}</span> сканеров
          </span>
          <span data-testid="equipment-cost">
            {cost.total === null ? 'Известный подытог: ' : ''}
            {formatCost(cost)}
          </span>
        </footer>
      </main>
      <ScannerPicker
        open={addingScanner}
        close={() => setAddingScanner(false)}
        onEditProfile={editProfile}
      />
      {replacingModel ? <ReplaceModelDialog close={() => setReplacingModel(false)} /> : null}
      <Dialogs mode={dialog} close={closeDialog} initialProfileId={catalogProfileId} />
      <BarcodeWorkbenchDialog />
      {details ? (
        <WorkspaceModal title="Подробная проверка покрытия" close={() => setDetails(false)} wide>
          <ConfigurationSummary
            config={analysisConfig}
            analysis={analysis}
            mode={analysisMode}
            scannerId={analysisScannerId}
          />
          <ConfigurationDiagnostics
            config={analysisConfig}
            results={analysis.results}
            edit={setSpecificationProfileId}
          />
          <ResultsTable
            config={analysisConfig}
            results={results}
            edit={setSpecificationProfileId}
          />
        </WorkspaceModal>
      ) : null}
      {specificationProfile ? (
        <SpecificationDialog
          key={specificationProfile.id}
          profile={specificationProfile}
          diagnostics={diagnostics.find((group) => group.profileId === specificationProfile.id)}
          usage={[
            config,
            ...useSceneStore
              .getState()
              .starterConfigurations.filter(
                (item) => item.id !== useSceneStore.getState().activeConfigurationId,
              )
              .map((item) => item.config),
            ...useSceneStore
              .getState()
              .variants.filter((item) => item.id !== useSceneStore.getState().activeConfigurationId)
              .map((item) => item.config),
          ].reduce(
            (count, scene) =>
              count +
              scene.scanners.filter((scanner) => scanner.profileId === specificationProfile.id)
                .length,
            0,
          )}
          close={() => setSpecificationProfileId(undefined)}
          editFull={() => {
            setSpecificationProfileId(undefined)
            setDetails(false)
            editProfile(specificationProfile.id)
          }}
        />
      ) : null}
      {layout ? (
        <GroupPlacementDialog
          close={() => setLayout(false)}
          compare={() => {
            setLayout(false)
            setDialog('compare')
          }}
        />
      ) : null}
      {notice ? (
        <div className="toast" role="status">
          <Check size={16} />
          <span>{notice}</span>
          <button aria-label="Закрыть уведомление" onClick={() => notify(null)}>
            <X size={14} />
          </button>
        </div>
      ) : null}
    </div>
  )
}
export default App
