import { PairDiagnostics } from './PairDiagnostics'
import { BARCODE_SIDE_NAMES } from '../types/config'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Copy,
  Crosshair,
  Info,
  Save,
  ScanLine,
  Settings2,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { summarize, pairOutcomeLabel, type PairResult } from '../engine/visibility'
import {
  COVERAGE_STYLES,
  pairVisualStatus,
  type CoverageAnalysis,
} from '../engine/coverageAnalysis'
import { resolveScanner, resolveAssembly } from '../engine/mounts'
import { createGeometrySelector } from '../engine/geometry'
import { distance } from '../engine/math'
import { scannerFov } from '../engine/calibration'
import { specificationInfo } from '../engine/specifications'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { profileSettings, type LookAtTarget, type Scanner } from '../types/config'
import { MountControls } from './MountControls'
import { ScannerProfileEditor } from './ScannerProfileEditor'
import { BarcodeEditor } from './BarcodeEditor'
import { ContainerEditor, ContainerGroupEditor } from './ContainerEditor'
import {
  IconButton,
  mm,
  metres,
  NullableNumberField,
  NumberField,
  PanelSection,
  SelectField,
  TextField,
  Toggle,
} from './ui'

export const modelPatch = (model: Scanner): Partial<Scanner> => profileSettings(model)
const StandInspector = memo(function StandInspector({ id }: { id: string }) {
  const { stand, usage, currency, updateStand, duplicateStand, removeStand } = useSceneStore(
    useShallow((state) => ({
      stand: state.config.stands.find((item) => item.id === id),
      usage: state.config.scanners.filter((scanner) => scanner.mountId === id).length,
      currency: state.config.currency,
      updateStand: state.updateStand,
      duplicateStand: state.duplicateStand,
      removeStand: state.removeStand,
    })),
  )
  if (!stand) return null
  return (
    <aside className="right-panel surface-panel" aria-label="Инспектор стойки">
      <div className="panel-heading">
        <Settings2 size={16} />
        <h2>Монтажная стойка</h2>
      </div>
      <div className="scanner-identity">
        <div>
          <h3>{stand.name}</h3>
          <span>{usage} привязанных устройств</span>
        </div>
        <IconButton icon={Copy} label="Копировать стойку" onClick={() => duplicateStand(id)} />
        <IconButton icon={Trash2} label="Удалить стойку" onClick={() => removeStand(id)} />
      </div>
      <div className="properties-block">
        <TextField
          label="Название стойки"
          value={stand.name}
          onChange={(name) => updateStand(id, { name })}
        />
        <div className="field-grid three">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <NumberField
              key={axis}
              label={axis.toUpperCase()}
              ariaLabel={`Позиция ${axis.toUpperCase()} стойки`}
              value={mm(stand.position[axis])}
              onChange={(value) =>
                updateStand(id, { position: { ...stand.position, [axis]: metres(value) } })
              }
              compact
            />
          ))}
        </div>
        <NumberField
          label="Высота стойки"
          value={mm(stand.height)}
          min={1}
          onChange={(height) => updateStand(id, { height: metres(height) })}
        />
        <NumberField
          label="Поворот стойки"
          value={stand.yaw}
          unit="°"
          onChange={(yaw) => updateStand(id, { yaw })}
        />
        <NullableNumberField
          label="Цена стойки"
          value={stand.price}
          unit={currency}
          min={0}
          step={100}
          onChange={(price) => updateStand(id, { price })}
        />
        <p className="helper-text">
          X/Y/Z — основание стойки. Перенос и высота изменяют мировую позицию всех привязанных
          сканеров. Удаление стойки оставляет сканеры на их текущих местах.
        </p>
      </div>
    </aside>
  )
})
function CoverageResultDetails({
  barcodeId,
  pair,
  onEdit,
}: {
  barcodeId: string
  pair?: PairResult
  onEdit?: (profileId: string) => void
}) {
  const barcode = useSceneStore((state) =>
    state.config.barcodes.find((item) => item.id === barcodeId),
  )
  const scanner = useSceneStore((state) =>
    state.config.scanners.find((item) => item.id === pair?.scannerId),
  )
  const container = useSceneStore(
    (state) => state.config.containers.items.find((item) => item.id === barcode?.containerId)?.name,
  )
  if (!barcode) return null
  const status = pairVisualStatus(pair)
  const presentation = COVERAGE_STYLES[status]
  return (
    <section className="label-coverage-detail" aria-label="Результат по этикетке">
      <strong data-coverage-status={status}>
        <span aria-hidden="true">{presentation.icon}</span> {presentation.label}
      </strong>
      <p>
        {container ?? barcode.containerId} · {BARCODE_SIDE_NAMES[barcode.side]} · {barcode.id}
      </p>
      {pair ? (
        <>
          <p>{scanner?.name || pair.scannerId}</p>
          <p>
            {mm(pair.distance)} мм · {pair.angle.toFixed(1)}°
            {pair.projectedCorners.length === 4
              ? ` · ${pair.pixelsPerModule.toFixed(2)} PPM${pair.checks?.find((check) => check.id === 'ppm')?.status === 'NOT_APPLICABLE' ? ' · оценка по карте чтения' : ` при пороге ${pair.ppmThreshold}${pair.ppmThresholdAssumed ? ' (допущение)' : ''}`}`
              : ''}
          </p>
          {onEdit && scanner && (!pair.eligible || pair.unverifiedSpecifications.length > 0) && (
            <button className="text-button" onClick={() => onEdit(scanner.profileId)}>
              Заполнить характеристики
            </button>
          )}
          <PairDiagnostics pair={pair} />
          <p>{pair.reason}</p>
          {pair.eligible && pair.marginal ? (
            <p>Расчётный допуск с малым запасом по оптическим критериям.</p>
          ) : null}
        </>
      ) : (
        <p>
          {barcode.enabled
            ? 'В этом режиме нет результата активного сканера.'
            : 'Этикетка отключена.'}
        </p>
      )}
    </section>
  )
}
function ContainerCoverage({ id, analysis }: { id: string; analysis: CoverageAnalysis }) {
  const config = useSceneStore((state) => state.config)
  const select = useSceneStore((state) => state.select)
  const selectPair = useSceneStore((state) => state.selectPair)
  return (
    <section className="container-coverage" aria-label="Маркировка и покрытие контейнера">
      <h3>Маркировка и покрытие</h3>
      {config.barcodes
        .filter((label) => label.containerId === id)
        .map((label) => {
          const pair = analysis.bestByBarcode.get(label.id)
          const names = analysis.results
            .filter((item) => item.barcodeId === label.id && item.eligible)
            .map(
              (item) =>
                config.scanners.find((scanner) => scanner.id === item.scannerId)?.name ??
                item.scannerId,
            )
          const status = COVERAGE_STYLES[pairVisualStatus(pair)]
          return (
            <div key={label.id}>
              <button
                className="text-button"
                onClick={() =>
                  pair
                    ? selectPair(pair.scannerId, label.id)
                    : select({ kind: 'barcode', id: label.id })
                }
              >
                {status.icon} {BARCODE_SIDE_NAMES[label.side]} · {label.value}
              </button>
              <p>
                {names.length
                  ? names.join(', ')
                  : (pair?.reason ?? 'Активных сканеров для этой маркировки нет')}
              </p>
            </div>
          )
        })}
    </section>
  )
}
export const Inspector = memo(function Inspector({
  results,
  analysis,
  onReplaceModel,
  onEditProfile,
}: {
  results: PairResult[]
  analysis: CoverageAnalysis
  onEditProfile?: (id: string) => void
  onReplaceModel?: () => void
}) {
  const selection = useSceneStore((state) => state.selection)
  const addScanner = useSceneStore((state) => state.addScanner)
  const scanner = useSceneStore((state) => {
    if (selection.kind !== 'scanner') return undefined
    return (
      state.config.scanners.find((item) => item.id === selection.id) ?? state.config.scanners[0]
    )
  })
  if (selection.kind === 'none')
    return (
      <aside className="right-panel surface-panel" aria-label="Обзор конфигурации">
        <div className="panel-heading">
          <ScanLine size={16} />
          <h2>Конфигурация</h2>
        </div>
        <div className="properties-block">
          <h3>
            Расчётно покрыто {analysis.summary.covered} / {analysis.summary.total} контейнеров
          </h3>
          <p className="helper-text">
            Геометрия: {analysis.summary.geometricCovered} / {analysis.summary.total}. Резерв:{' '}
            {analysis.summary.redundant} / {analysis.summary.total}.
          </p>
          <p className="helper-text">
            Выберите объект в сцене или списке для настройки. Подробности покрытия и причины отказов
            — под сценой.
          </p>
        </div>
        <CriteriaFields />
      </aside>
    )
  if (selection.kind === 'stand') return <StandInspector id={selection.id} />
  if (
    selection.kind === 'container' ||
    selection.kind === 'containers' ||
    selection.kind === 'barcode'
  )
    return (
      <aside className="right-panel surface-panel" aria-label="Свойства выбранного объекта">
        <div className="panel-heading">
          <Settings2 size={16} />
          <h2>
            {selection.kind === 'barcode'
              ? 'Маркировка'
              : selection.kind === 'containers'
                ? 'Общий шаблон'
                : 'Контейнер'}
          </h2>
        </div>
        <div className="properties-block">
          {selection.kind === 'barcode' ? (
            <>
              <CoverageResultDetails
                barcodeId={selection.id}
                pair={analysis.bestByBarcode.get(selection.id)}
                onEdit={onEditProfile}
              />
              <BarcodeEditor key={selection.id} id={selection.id} />
            </>
          ) : selection.kind === 'container' ? (
            <>
              <ContainerCoverage id={selection.id} analysis={analysis} />
              <ContainerEditor key={selection.id} id={selection.id} />
            </>
          ) : (
            <ContainerGroupEditor />
          )}
        </div>
      </aside>
    )
  if (selection.kind === 'forklift' || selection.kind === 'scene')
    return (
      <aside className="right-panel surface-panel" aria-label="Свойства сцены">
        <div className="panel-heading">
          <Settings2 size={16} />
          <h2>{selection.kind === 'forklift' ? 'Погрузчик и стопка' : 'Площадка'}</h2>
        </div>
        <div className="properties-block">
          <ScenePropertyFields forklift={selection.kind === 'forklift'} />
        </div>
        <CriteriaFields />
      </aside>
    )
  return scanner ? (
    <ScannerInspector
      key={scanner.id}
      scanner={scanner}
      results={results}
      onReplaceModel={onReplaceModel}
      onEditProfile={onEditProfile}
    />
  ) : (
    <aside className="right-panel surface-panel">
      <div className="panel-heading">
        <ScanLine size={16} />
        <h2>Инспектор сканера</h2>
      </div>
      <div className="empty-scanner">
        <ScanLine size={30} />
        <h3>Добавьте сканер</h3>
        <button className="primary-button" onClick={() => addScanner()}>
          Добавить сканер
        </button>
      </div>
      <CriteriaFields />
    </aside>
  )
})
const ScenePropertyFields = memo(function ScenePropertyFields({ forklift }: { forklift: boolean }) {
  const { forkliftConfig, scene, updateForklift, updateScene } = useSceneStore(
    useShallow((state) => ({
      forkliftConfig: state.config.forklift,
      scene: state.config.scene,
      updateForklift: state.updateForklift,
      updateScene: state.updateScene,
    })),
  )
  return forklift ? (
    <>
      <div className="field-grid two">
        {(['x', 'z'] as const).map((axis) => (
          <NumberField
            key={axis}
            label={`Позиция ${axis.toUpperCase()} погрузчика`}
            value={forkliftConfig[axis] * 1000}
            onChange={(v) => updateForklift({ [axis]: v / 1000 })}
          />
        ))}
      </div>
      <NumberField
        label="Высота вил"
        value={forkliftConfig.forkHeight * 1000}
        min={0}
        step={10}
        onChange={(v) => updateForklift({ forkHeight: v / 1000 })}
      />
      <NumberField
        label="Поворот погрузчика"
        value={forkliftConfig.yaw}
        unit="°"
        onChange={(yaw) => updateForklift({ yaw })}
      />
      <p className="helper-text">
        Погрузчик переносит и поворачивает всю стопку. Смещение стопки относительно вил задаётся в
        общем шаблоне контейнеров.
      </p>
    </>
  ) : (
    <>
      {(
        [
          ['stopWidth', 'Ширина зоны остановки'],
          ['stopDepth', 'Длина зоны остановки'],
          ['floorSize', 'Размер площадки'],
        ] as const
      ).map(([key, label]) => (
        <NumberField
          key={key}
          label={label}
          value={scene[key] * 1000}
          min={1}
          onChange={(v) => updateScene({ [key]: v / 1000 })}
        />
      ))}
    </>
  )
})
const scannerTabs = [
  { id: 'placement', label: 'Расположение' },
  { id: 'profile', label: 'Характеристики' },
  { id: 'results', label: 'Результаты' },
] as const
type ScannerTab = (typeof scannerTabs)[number]['id']
const ScannerInspector = memo(function ScannerInspector({
  scanner,
  results,
  onReplaceModel,
  onEditProfile,
}: {
  scanner: Scanner
  results: PairResult[]
  onReplaceModel?: () => void
  onEditProfile?: (id: string) => void
}) {
  const [tab, setTab] = useState<ScannerTab>('placement')
  const [targetValue, setTargetValue] = useState('')
  const state = useSceneStore(
    useShallow((state) => ({
      containers: state.config.containers,
      barcodes: state.config.barcodes,
      stands: state.config.stands,
      forklift: state.config.forklift,
      scannerProfiles: state.config.scannerProfiles,
      currency: state.config.currency,
      profileUsage: [
        state.config,
        ...[...state.starterConfigurations, ...state.variants]
          .filter((item) => item.id !== state.activeConfigurationId)
          .map((item) => item.config),
      ].reduce(
        (count, scene) =>
          count + scene.scanners.filter((item) => item.profileId === scanner.profileId).length,
        0,
      ),
      redundancyTarget: state.config.criteria.redundancyTarget,
      coverageMode: state.config.criteria.coverageMode,
      catalog: state.catalog,
      updateScanner: state.updateScanner,
      duplicateScanner: state.duplicateScanner,
      removeScanner: state.removeScanner,
      attachScanner: state.attachScanner,
      aimScanner: state.aimScanner,
      updateProfile: state.updateProfile,
      forkScannerProfile: state.forkScannerProfile,
      saveModel: state.saveModel,
      pairSelection: state.pairSelection,
      selectedScannerIds: state.selectedScannerIds,
      assignProfile: state.assignProfile,
      showPreview: state.showPreview,
      toggle: state.toggle,
      translationStep: state.translationStep,
      beginHistoryGroup: state.beginHistoryGroup,
      endHistoryGroup: state.endHistoryGroup,
      placeScanner: state.placeScanner,
      shiftScannerGroup: state.shiftScannerGroup,
      snapEnabled: state.snapEnabled,
      setSnap: state.setSnap,
      rotationStep: state.rotationStep,
      frustumMode: state.frustumMode,
      setFrustumMode: state.setFrustumMode,
      selectPair: state.selectPair,
    })),
  )
  const {
    containers,
    barcodes,
    stands,
    forklift,
    scannerProfiles,
    updateScanner,
    duplicateScanner,
    removeScanner,
    attachScanner,
    aimScanner,
    updateProfile,
    forkScannerProfile,
    saveModel,
  } = state
  const world = useMemo(() => resolveScanner(scanner, stands), [scanner, stands])
  const installation = useMemo(() => resolveAssembly(scanner, stands), [scanner, stands])
  const selectGeometry = useMemo(createGeometrySelector, [])
  const geometry =
    tab === 'placement' ? selectGeometry({ forklift, containers, barcodes, stands }) : null
  const profile = scannerProfiles.find((item) => item.id === scanner.profileId)
  const profiles = availableProfiles({ scannerProfiles }, state.catalog)
  const opticalSummary = useMemo(() => scannerFov(world), [world])
  const changingHeight = useRef(false)
  const beginHeightChange = () => {
    if (changingHeight.current) return
    changingHeight.current = true
    const state = useSceneStore.getState()
    state.beginHistoryGroup()
    state.setTransformDragging(true)
  }
  const endHeightChange = useCallback(() => {
    if (!changingHeight.current) return
    changingHeight.current = false
    const state = useSceneStore.getState()
    state.endHistoryGroup()
    state.setTransformDragging(false)
  }, [])
  useEffect(() => () => endHeightChange(), [endHeightChange, tab])
  const update = (patch: Partial<Scanner>) => updateScanner(scanner.id, patch)
  const ownResults = useMemo(
    () => results.filter((pair) => pair.scannerId === scanner.id),
    [results, scanner.id],
  )
  const requiredGaps = useMemo(
    () => [
      ...new Set(
        ownResults
          .filter(
            (pair) =>
              pair.status !== 'disabled' &&
              (pair.geometricPass ||
                pair.geometry.status === 'UNKNOWN' ||
                pair.geometry.status === 'PARTIALLY_VISIBLE'),
          )
          .flatMap((pair) =>
            (pair.checks ?? [])
              .filter((check) => check.status !== 'NOT_APPLICABLE')
              .flatMap((check) => check.missing),
          ),
      ),
    ],
    [ownResults],
  )
  const unverified = [
    ...new Set(
      ownResults
        .filter((pair) => pair.geometricPass)
        .flatMap((pair) => pair.unverifiedSpecifications),
    ),
  ].filter((key) => !requiredGaps.includes(key))
  const selectedPair =
    state.pairSelection?.scannerId === scanner.id
      ? ownResults.find((pair) => pair.barcodeId === state.pairSelection?.barcodeId)
      : undefined
  const coverage = useMemo(
    () => summarize(ownResults, containers.items, state.redundancyTarget, state.coverageMode),
    [ownResults, containers.items, state.redundancyTarget, state.coverageMode],
  )
  const targets = useMemo(
    () => [
      ...containers.items.map((item) => ({
        value: `container:${item.id}`,
        label: `${item.name} · цель ${containers.items.indexOf(item) + 1}`,
      })),
      ...barcodes.map((item) => ({
        value: `barcode:${item.id}`,
        label: `${containers.items.find((container) => container.id === item.containerId)?.name ?? item.containerId} · ${BARCODE_SIDE_NAMES[item.side]} · код ${barcodes.indexOf(item) + 1}`,
      })),
    ],
    [containers.items, barcodes],
  )
  const targetKey = targets.some((item) => item.value === targetValue)
    ? targetValue
    : (targets[0]?.value ?? '')
  const target = (): LookAtTarget | undefined => {
    const split = targetKey.indexOf(':')
    if (split < 0) return undefined
    return {
      kind: targetKey.slice(0, split) === 'barcode' ? 'barcode' : 'container',
      id: targetKey.slice(split + 1),
    }
  }
  const chosenTarget = target()
  const targetObject =
    chosenTarget?.kind === 'barcode'
      ? geometry?.barcodes.find((item) => item.id === chosenTarget.id)
      : geometry?.containers.find((item) => item.id === chosenTarget?.id)
  const groupIds = state.selectedScannerIds.length ? state.selectedScannerIds : [scanner.id]
  return (
    <aside className="right-panel surface-panel" aria-label="Инспектор выбранного сканера">
      <div className="panel-heading">
        <Settings2 size={16} />
        <h2>Инспектор сканера</h2>
        <span className="live-dot" />
      </div>
      <div className="scanner-identity">
        <span
          className="scanner-icon"
          style={{ color: scanner.color, background: `${scanner.color}12` }}
        >
          <ScanLine size={24} />
        </span>
        <div>
          <h3 title={scanner.name}>{scanner.name}</h3>
          <span>{scanner.mountId ? 'На стойке · с кронштейном' : 'Свободное размещение'}</span>
        </div>
        <IconButton
          icon={Copy}
          label="Копировать сканер"
          onClick={() => duplicateScanner(scanner.id)}
        />
        <IconButton
          icon={Trash2}
          label="Удалить сканер"
          onClick={() => removeScanner(scanner.id)}
        />
      </div>
      <div className="properties-block profile-fields">
        <div className="inspector-model">
          <strong>{profile?.name ?? scanner.model}</strong>
          <button className="text-button" onClick={onReplaceModel}>
            Изменить модель
          </button>
        </div>
        {requiredGaps.length > 0 && (
          <details className="rename-device">
            <summary>Недостающие характеристики ({requiredGaps.length})</summary>
            <ul>
              {requiredGaps.map((key) => (
                <li key={key}>{specificationInfo(key).label}</li>
              ))}
            </ul>
          </details>
        )}
        {unverified.length || profile?.dataSource !== 'datasheet' ? (
          <details className="rename-device">
            <summary>Паспортное подтверждение</summary>
            <p>
              {profile?.dataSource === 'demo'
                ? 'Учебный профиль; результаты остаются предварительными.'
                : 'Уточните источники используемых характеристик.'}
            </p>
            <ul>
              {unverified.map((key) => (
                <li key={key}>{specificationInfo(key).label}</li>
              ))}
            </ul>
          </details>
        ) : null}
        <details className="rename-device">
          <summary>Название устройства</summary>
          <TextField
            label="Название сканера"
            value={scanner.name}
            onChange={(name) => update({ name })}
          />
        </details>
        <div className="data-assessment">
          <Info size={13} />
          <span>
            {profile?.dataSource === 'demo'
              ? 'Учебный профиль · доступен предварительный расчёт, паспортный допуск не подтверждён'
              : requiredGaps.length
                ? 'Неполные паспортные данные'
                : 'Данных достаточно для расчётной оценки'}
          </span>
        </div>
      </div>
      <div className="inspector-result-brief">
        <span>
          {coverage.covered} из {coverage.total} контейнеров расчётно покрыто · предварительно{' '}
          {coverage.preliminaryCovered}
        </span>
        <button className="text-button" onClick={() => onEditProfile?.(scanner.profileId)}>
          Заполнить характеристики
        </button>
        <button
          className="outline-button"
          onClick={() => {
            if (!state.showPreview) state.toggle('showPreview')
          }}
        >
          Посмотреть кадр
        </button>
      </div>
      <div className="scanner-optical-summary">
        <span>
          FOV{' '}
          {opticalSummary
            ? `${opticalSummary.horizontalFov.toFixed(1)}° × ${opticalSummary.verticalFov.toFixed(1)}°`
            : 'неизвестен'}
        </span>
        <span>
          MultiCode:{' '}
          {scanner.supportsMulticode === null
            ? 'неизвестно'
            : scanner.supportsMulticode
              ? 'да'
              : 'нет'}
        </span>
      </div>
      {selectedPair ? (
        <div className="properties-block">
          <CoverageResultDetails
            barcodeId={selectedPair.barcodeId}
            pair={selectedPair}
            onEdit={onEditProfile}
          />
        </div>
      ) : null}
      <div className="inspector-tabs" role="tablist" aria-label="Свойства сканера">
        {scannerTabs.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`scanner-tab-${item.id}`}
            onClick={() => {
              setTab(item.id)
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`scanner-tab-${tab}`}
        aria-label={scannerTabs.find((item) => item.id === tab)?.label}
      >
        {tab === 'placement' ? (
          <>
            <MountControls
              scanner={scanner}
              position={installation.mountPosition}
              opticalPosition={world.position}
              target={chosenTarget}
              targetPoint={targetObject?.center}
            />
            <div className="quick-actions placement-shortcuts">
              <button
                className="outline-button"
                onClick={() => state.placeScanner(scanner.id, 'left')}
              >
                Поставить слева
              </button>
              <button
                className="outline-button"
                onClick={() => state.placeScanner(scanner.id, 'right')}
              >
                Поставить справа
              </button>
              <button className="outline-button" onClick={() => aimScanner(scanner.id)}>
                На центр стопки
              </button>
            </div>
            <SelectField
              label="Цель Look At"
              value={targetKey}
              onChange={setTargetValue}
              options={targets.length ? targets : [{ value: '', label: 'Нет целей' }]}
            />
            <button
              className="outline-button full-width aim-button"
              disabled={!targetKey}
              onClick={() => aimScanner(scanner.id, target())}
            >
              <Crosshair size={14} />
              Направить на выбранный объект
            </button>
            <PanelSection title="Расширенные параметры" defaultOpen={false}>
              <div className="field-grid three">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <NumberField
                    key={axis}
                    label={axis === 'y' ? 'Y · высота' : axis.toUpperCase()}
                    ariaLabel={`Позиция ${axis.toUpperCase()} сканера`}
                    value={installation.mountPosition[axis] * 1000}
                    onChange={(v) =>
                      update({ position: { ...installation.mountPosition, [axis]: v / 1000 } })
                    }
                    compact
                  />
                ))}
              </div>
              <label className="position-slider">
                Высота установки
                <input
                  type="range"
                  aria-label="Слайдер высоты сканера"
                  min={Math.min(0, installation.mountPosition.y)}
                  max={Math.max(4, installation.mountPosition.y + 1)}
                  step={state.translationStep}
                  value={installation.mountPosition.y}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    event.currentTarget.setPointerCapture(event.pointerId)
                    beginHeightChange()
                  }}
                  onPointerUp={endHeightChange}
                  onPointerCancel={endHeightChange}
                  onLostPointerCapture={endHeightChange}
                  onBlur={endHeightChange}
                  onKeyDown={(event) => {
                    if (/^(Arrow(Left|Right|Up|Down)|Home|End|Page(Up|Down))$/.test(event.key))
                      beginHeightChange()
                  }}
                  onKeyUp={endHeightChange}
                  onChange={(event) =>
                    update({
                      position: { ...installation.mountPosition, y: Number(event.target.value) },
                    })
                  }
                />
              </label>
              <p className="helper-text">
                Y ↑ · погрузчик смотрит вдоль +Z · оптическая ось −Z. Порядок поворотов YXZ.
              </p>
              <button
                className="text-button"
                disabled={!targetObject}
                onClick={() =>
                  targetObject &&
                  update({
                    position: {
                      ...installation.mountPosition,
                      y: installation.mountPosition.y + targetObject.center.y - world.position.y,
                    },
                  })
                }
              >
                Выровнять по высоте цели
              </button>
              <output className="target-distance">
                До выбранной цели:{' '}
                {targetObject
                  ? `${(distance(world.position, targetObject.center) * 1000).toFixed(1)} мм`
                  : '—'}
              </output>
              <SelectField
                label="Монтажная стойка"
                value={scanner.mountId ?? ''}
                options={[
                  { value: '', label: 'Без привязки' },
                  ...stands.map((stand) => ({ value: stand.id, label: stand.name })),
                ]}
                onChange={(id) => attachScanner(scanner.id, id || null)}
              />
              {scanner.mountId ? (
                <div className="field-grid three">
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <NumberField
                      key={axis}
                      label={`Δ${axis.toUpperCase()}`}
                      ariaLabel={`Смещение ${axis.toUpperCase()} от стойки`}
                      value={scanner.mountOffset[axis] * 1000}
                      onChange={(v) =>
                        update({ mountOffset: { ...scanner.mountOffset, [axis]: v / 1000 } })
                      }
                      compact
                    />
                  ))}
                </div>
              ) : null}
              <Toggle
                label="Сканер включён"
                checked={scanner.enabled}
                onChange={() => update({ enabled: !scanner.enabled })}
              />
              <Toggle
                label="Поле зрения этого сканера"
                checked={scanner.showFrustum}
                onChange={() => update({ showFrustum: !scanner.showFrustum })}
              />
            </PanelSection>
            <PanelSection title={`Группа · ${groupIds.length} скан.`} defaultOpen={false}>
              <p className="helper-text">
                Выбирайте устройства флажками в дереве или Shift + щелчок. Замена профиля сохраняет
                позы.
              </p>
              <SelectField
                label="Профиль для выбранной группы"
                value={scanner.profileId}
                options={profiles.map((item) => ({ value: item.id, label: item.name }))}
                onChange={(id) => state.assignProfile(groupIds, id)}
              />
              <div className="quick-actions">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <div key={axis}>
                    <span>{axis.toUpperCase()}</span>
                    {([-1, 1] as const).map((sign) => (
                      <button
                        key={sign}
                        className="outline-button"
                        aria-label={`Сдвиг группы ${axis.toUpperCase()} ${sign < 0 ? 'минус' : 'плюс'}`}
                        onClick={() =>
                          state.shiftScannerGroup(groupIds, {
                            x: 0,
                            y: 0,
                            z: 0,
                            [axis]: sign * state.translationStep,
                          })
                        }
                      >
                        {sign < 0 ? '−' : '+'} {state.translationStep * 1000}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </PanelSection>
            <PanelSection title="Привязка и поля зрения" defaultOpen={false}>
              <Toggle
                label="Привязка к шагу"
                checked={state.snapEnabled}
                onChange={() => state.setSnap({ snapEnabled: !state.snapEnabled })}
              />
              <NumberField
                label="Шаг перемещения"
                value={state.translationStep * 1000}
                min={0.001}
                onChange={(v) => state.setSnap({ translationStep: v / 1000 })}
              />
              <NumberField
                label="Шаг вращения"
                value={state.rotationStep}
                unit="°"
                min={0.001}
                onChange={(rotationStep) => state.setSnap({ rotationStep })}
              />
              <SelectField
                label="Режим полей зрения"
                value={state.frustumMode}
                options={[
                  { value: 'all', label: 'Все поля зрения' },
                  { value: 'selected', label: 'Только выбранный сканер' },
                  { value: 'hidden', label: 'Поля зрения скрыты' },
                ]}
                onChange={(mode) => {
                  if (mode === 'all' || mode === 'selected' || mode === 'hidden')
                    state.setFrustumMode(mode)
                }}
              />
            </PanelSection>
          </>
        ) : tab === 'profile' && profile ? (
          <>
            <button
              className="editor-action separate-profile"
              onClick={() => forkScannerProfile(scanner.id)}
            >
              <Copy size={14} />
              Создать отдельный профиль на основе текущего
            </button>
            <ScannerProfileEditor
              profile={profile}
              usage={state.profileUsage}
              currency={state.currency}
              onChange={(patch) => updateProfile(profile.id, patch)}
            />
            <button className="editor-action" onClick={() => saveModel(scanner.id)}>
              <Save size={13} />
              Сохранить модель для сравнения
            </button>
          </>
        ) : (
          <PanelSection
            title="Результаты расчёта"
            badge={`${coverage.covered} / ${coverage.total}`}
          >
            <div className="scanner-results">
              {ownResults.map((pair) => (
                <button
                  key={pair.barcodeId}
                  className={`scanner-result ${pair.eligible ? 'result-pass' : 'result-fail'}`}
                  title={pair.reason}
                  onClick={() => state.selectPair(pair.scannerId, pair.barcodeId)}
                >
                  <span className="result-icon">
                    {pair.eligible ? <Check size={13} /> : <TriangleAlert size={12} />}
                  </span>
                  <div>
                    <strong>
                      {pair.containerId} · {pair.barcodeId}
                    </strong>
                    <span>
                      {pairOutcomeLabel(pair)} · {BARCODE_SIDE_NAMES[pair.side]}
                    </span>
                    <small>{pair.reason}</small>
                  </div>
                  <span className="mono">
                    {pair.projectedCorners.length === 4 ? pair.pixelsPerModule.toFixed(2) : '—'}
                    <small>px/мод.</small>
                  </span>
                </button>
              ))}
            </div>
            <p className="helper-text">
              PASS — расчётный допуск; FAIL — известный отказ; UNKNOWN — недостаточно данных.
            </p>
            <Toggle
              label="Вид глазами сканера"
              checked={state.showPreview}
              onChange={() => state.toggle('showPreview')}
            />
          </PanelSection>
        )}
      </div>
      <CriteriaFields />
    </aside>
  )
})
const CriteriaFields = memo(function CriteriaFields() {
  const criteria = useSceneStore((state) => state.config.criteria)
  const updateCriteria = useSceneStore((state) => state.updateCriteria)
  return (
    <PanelSection title="Критерии проверки" defaultOpen={false}>
      <NumberField
        label="Максимальный угол"
        value={criteria.maxAngle}
        unit="°"
        min={0.1}
        max={89.9}
        onChange={(maxAngle) => updateCriteria({ maxAngle })}
      />
      <NumberField
        label="Минимум пикселей на модуль"
        value={criteria.minPixelsPerModule}
        unit="px"
        min={0.1}
        step={0.1}
        onChange={(minPixelsPerModule) => updateCriteria({ minPixelsPerModule })}
      />
      <p className="helper-text">
        Инженерный порог применяется при неизвестном паспортном PPM. Такой результат остаётся
        UNKNOWN.
      </p>
      <NumberField
        label="Минимальная высота кода"
        value={criteria.minPixelHeight}
        unit="px"
        min={1}
        onChange={(minPixelHeight) => updateCriteria({ minPixelHeight })}
      />
      <NumberField
        label="Сканеров для резервирования"
        value={criteria.redundancyTarget}
        unit="шт."
        min={2}
        onChange={(value) => updateCriteria({ redundancyTarget: Math.round(value) })}
      />
    </PanelSection>
  )
})
