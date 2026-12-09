import { useMemo, useState } from 'react'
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
import { summarize, type PairResult } from '../engine/visibility'
import {
  COVERAGE_STYLES,
  pairVisualStatus,
  type CoverageAnalysis,
} from '../engine/coverageAnalysis'
import { resolveScanner } from '../engine/mounts'
import { buildSceneGeometry } from '../engine/geometry'
import { distance } from '../engine/math'
import { calibrateScanner } from '../engine/calibration'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { profileSettings, type LookAtTarget, type Scanner, type SceneConfig } from '../types/config'
import { ScannerProfileEditor } from './ScannerProfileEditor'
import { BarcodeEditor } from './BarcodeEditor'
import { ContainerEditor, ContainerGroupEditor } from './ContainerEditor'
import { ScannerPreview } from '../scene/SceneViewport'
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
function StandInspector({ id }: { id: string }) {
  const { config, updateStand, duplicateStand, removeStand } = useSceneStore()
  const stand = config.stands.find((item) => item.id === id)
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
          <span>
            {config.scanners.filter((scanner) => scanner.mountId === id).length} привязанных
            устройств
          </span>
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
          unit={config.currency}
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
}
function CoverageResultDetails({
  barcodeId,
  config,
  pair,
}: {
  barcodeId: string
  config: SceneConfig
  pair?: PairResult
}) {
  const barcode = config.barcodes.find((item) => item.id === barcodeId)
  if (!barcode) return null
  const scanner = config.scanners.find((item) => item.id === pair?.scannerId)
  const container = config.containers.items.find((item) => item.id === barcode.containerId)
  const status = pairVisualStatus(pair)
  const presentation = COVERAGE_STYLES[status]
  return (
    <section className="label-coverage-detail" aria-label="Результат по этикетке">
      <strong data-coverage-status={status}>
        <span aria-hidden="true">{presentation.icon}</span> {presentation.label}
      </strong>
      <p>
        {container?.name ?? barcode.containerId} · {barcode.id}
      </p>
      {pair ? (
        <>
          <p>
            {scanner?.name || pair.scannerId}
            {scanner?.name && scanner.name !== pair.scannerId ? ` · ${pair.scannerId}` : ''}
          </p>
          <p>
            {mm(pair.distance)} мм · {pair.angle.toFixed(1)}°
            {pair.projectedCorners.length === 4
              ? ` · ${pair.pixelsPerModule.toFixed(2)} PPM при пороге ${pair.ppmThreshold}${pair.ppmThresholdAssumed ? ' (допущение)' : ''}`
              : ''}
          </p>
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
export function Inspector({
  results,
  analysis,
}: {
  results: PairResult[]
  analysis: CoverageAnalysis
}) {
  const { config, selection, addScanner } = useSceneStore()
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
                config={config}
                pair={analysis.bestByBarcode.get(selection.id)}
              />
              <BarcodeEditor key={selection.id} id={selection.id} />
            </>
          ) : selection.kind === 'container' ? (
            <ContainerEditor key={selection.id} id={selection.id} />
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
  const scanner =
    config.scanners.find((item) => selection.kind === 'scanner' && selection.id === item.id) ??
    config.scanners[0]
  return scanner ? (
    <ScannerInspector key={scanner.id} scanner={scanner} results={results} />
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
}
function ScenePropertyFields({ forklift }: { forklift: boolean }) {
  const { config, updateForklift, updateScene } = useSceneStore()
  return forklift ? (
    <>
      <div className="field-grid two">
        {(['x', 'z'] as const).map((axis) => (
          <NumberField
            key={axis}
            label={`Позиция ${axis.toUpperCase()} погрузчика`}
            value={config.forklift[axis] * 1000}
            onChange={(v) => updateForklift({ [axis]: v / 1000 })}
          />
        ))}
      </div>
      <NumberField
        label="Высота вил"
        value={config.forklift.forkHeight * 1000}
        min={0}
        step={10}
        onChange={(v) => updateForklift({ forkHeight: v / 1000 })}
      />
      <NumberField
        label="Поворот погрузчика"
        value={config.forklift.yaw}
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
          value={config.scene[key] * 1000}
          min={1}
          onChange={(v) => updateScene({ [key]: v / 1000 })}
        />
      ))}
    </>
  )
}
const scannerTabs = [
  { id: 'placement', label: 'Расположение' },
  { id: 'profile', label: 'Профиль' },
  { id: 'preview', label: 'Кадр' },
  { id: 'results', label: 'Расчёт' },
] as const
type ScannerTab = (typeof scannerTabs)[number]['id']
function ScannerInspector({ scanner, results }: { scanner: Scanner; results: PairResult[] }) {
  const state = useSceneStore()
  const {
    config,
    catalog,
    updateScanner,
    duplicateScanner,
    removeScanner,
    attachScanner,
    aimScanner,
    updateProfile,
    forkScannerProfile,
    saveModel,
  } = state
  const [tab, setTab] = useState<ScannerTab>('placement')
  const [targetValue, setTargetValue] = useState('')
  const world = resolveScanner(scanner, config.stands)
  const geometry = useMemo(() => buildSceneGeometry(config), [config])
  const profiles = availableProfiles(config, catalog)
  const profile = config.scannerProfiles.find((item) => item.id === scanner.profileId)
  const calibrated = calibrateScanner(world)
  const update = (patch: Partial<Scanner>) => updateScanner(scanner.id, patch)
  const ownResults = results.filter((pair) => pair.scannerId === scanner.id)
  const selectedPair =
    state.pairSelection?.scannerId === scanner.id
      ? ownResults.find((pair) => pair.barcodeId === state.pairSelection?.barcodeId)
      : undefined
  const coverage = summarize(ownResults, config.containers.items, config.criteria.redundancyTarget)
  const targets = [
    ...config.containers.items.map((item) => ({
      value: `container:${item.id}`,
      label: `${item.name} · ${item.id}`,
    })),
    ...config.barcodes.map((item) => ({
      value: `barcode:${item.id}`,
      label: `${item.id} · ${item.containerId} · ${item.side === 'front' ? 'А' : item.side === 'right' ? 'Б' : item.side} · ${item.value}`,
    })),
  ]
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
      ? geometry.barcodes.find((item) => item.id === chosenTarget.id)
      : geometry.containers.find((item) => item.id === chosenTarget?.id)
  const ordered = [...config.containers.items].sort((a, b) => a.position.y - b.position.y)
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
          <span>
            {scanner.id} · {scanner.mountId ? 'На стойке' : 'Свободный'}
          </span>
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
        <TextField
          label="Название сканера"
          value={scanner.name}
          onChange={(name) => update({ name })}
        />
        <SelectField
          label="Профиль оптики"
          value={scanner.profileId}
          options={profiles.map((item) => ({
            value: item.id,
            label: `${item.name}${item.dataSource === 'demo' ? ' · учебный' : ''}`,
          }))}
          onChange={(id) => state.assignProfile([scanner.id], id)}
        />
        <div className="data-assessment">
          <Info size={13} />
          <span>
            {profile?.dataSource === 'demo'
              ? 'Учебный профиль · только геометрия'
              : ownResults.some((pair) => pair.verdict === 'UNKNOWN')
                ? 'Недостаточно данных · UNKNOWN'
                : 'Расчётная проверка · требуется натурный тест'}
          </span>
        </div>
      </div>
      {selectedPair ? (
        <div className="properties-block">
          <CoverageResultDetails
            barcodeId={selectedPair.barcodeId}
            config={config}
            pair={selectedPair}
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
              if (item.id === 'preview' && state.showPreview) state.toggle('showPreview')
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
            <PanelSection title="Положение и ориентация">
              <div className="field-grid three">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <NumberField
                    key={axis}
                    label={axis === 'y' ? 'Y · высота' : axis.toUpperCase()}
                    ariaLabel={`Позиция ${axis.toUpperCase()} сканера`}
                    value={world.position[axis] * 1000}
                    onChange={(v) => update({ position: { ...world.position, [axis]: v / 1000 } })}
                    compact
                  />
                ))}
              </div>
              <label className="position-slider">
                Высота установки
                <input
                  type="range"
                  aria-label="Слайдер высоты сканера"
                  min={Math.min(0, world.position.y)}
                  max={Math.max(4, world.position.y + 1)}
                  step={state.translationStep}
                  value={world.position.y}
                  onPointerDown={state.beginHistoryGroup}
                  onPointerUp={state.endHistoryGroup}
                  onBlur={state.endHistoryGroup}
                  onKeyDown={state.beginHistoryGroup}
                  onKeyUp={state.endHistoryGroup}
                  onChange={(event) =>
                    update({ position: { ...world.position, y: Number(event.target.value) } })
                  }
                />
              </label>
              <div className="field-grid three">
                {(['yaw', 'pitch', 'roll'] as const).map((angle) => (
                  <NumberField
                    key={angle}
                    label={angle === 'yaw' ? 'Поворот' : angle === 'pitch' ? 'Наклон' : 'Крен'}
                    ariaLabel={`${angle} сканера`}
                    value={scanner[angle]}
                    unit="°"
                    onChange={(value) => update({ [angle]: value })}
                    compact
                  />
                ))}
              </div>
              <p className="helper-text">
                Y ↑ · погрузчик смотрит вдоль +Z · оптическая ось −Z. Порядок поворотов YXZ.
              </p>
              <div className="quick-actions">
                <button
                  className="outline-button"
                  onClick={() => state.placeScanner(scanner.id, 'front')}
                >
                  Со стороны А
                </button>
                <button
                  className="outline-button"
                  onClick={() => state.placeScanner(scanner.id, 'right')}
                >
                  Со стороны Б
                </button>
                <button className="outline-button" onClick={() => aimScanner(scanner.id)}>
                  На центр стопки
                </button>
                <button
                  className="outline-button"
                  onClick={() => {
                    state.beginHistoryGroup()
                    state.placeScanner(scanner.id, 'front')
                    state.endHistoryGroup()
                  }}
                >
                  Сбросить положение
                </button>
              </div>
              <div className="quick-actions">
                {[
                  { name: 'На нижний', item: ordered[0] },
                  { name: 'На средний', item: ordered[Math.floor(ordered.length / 2)] },
                  { name: 'На верхний', item: ordered.at(-1) },
                ].map(({ name, item }) => (
                  <button
                    key={name}
                    className="text-button"
                    disabled={!item}
                    onClick={() =>
                      item && aimScanner(scanner.id, { kind: 'container', id: item.id })
                    }
                  >
                    {name}
                  </button>
                ))}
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
              <button
                className="text-button"
                disabled={!targetObject}
                onClick={() =>
                  targetObject &&
                  update({ position: { ...world.position, y: targetObject.center.y } })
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
                  ...config.stands.map((stand) => ({ value: stand.id, label: stand.name })),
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
              usage={config.scanners.filter((item) => item.profileId === profile.id).length}
              currency={config.currency}
              onChange={(patch) => updateProfile(profile.id, patch)}
            />
            <button className="editor-action" onClick={() => saveModel(scanner.id)}>
              <Save size={13} />
              Сохранить модель для сравнения
            </button>
          </>
        ) : tab === 'preview' ? (
          <div className="inspector-frame">
            {calibrated ? (
              <ScannerPreview
                scanner={calibrated}
                config={config}
                geometry={geometry}
                results={results}
                embedded
              />
            ) : (
              <p className="helper-text">
                Нет калибровки: заполните разрешение, выбранный источник FOV и рабочие дистанции.
              </p>
            )}
            <p className="helper-text">
              Соотношение сторон соответствует матрице. Изображение показывает геометрию, без
              моделирования освещения и искажений объектива.
            </p>
          </div>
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
                      {pair.verdict} ·{' '}
                      {pair.side === 'front' ? 'А' : pair.side === 'right' ? 'Б' : pair.side}
                    </span>
                    <small>{pair.reason}</small>
                  </div>
                  <span className="mono">
                    {pair.status === 'unknown_optics' ? '—' : pair.pixelsPerModule.toFixed(2)}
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
}
function CriteriaFields() {
  const { config, updateCriteria } = useSceneStore()
  return (
    <PanelSection title="Критерии проверки" defaultOpen={false}>
      <NumberField
        label="Максимальный угол"
        value={config.criteria.maxAngle}
        unit="°"
        min={0.1}
        max={89.9}
        onChange={(maxAngle) => updateCriteria({ maxAngle })}
      />
      <NumberField
        label="Минимум пикселей на модуль"
        value={config.criteria.minPixelsPerModule}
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
        value={config.criteria.minPixelHeight}
        unit="px"
        min={1}
        onChange={(minPixelHeight) => updateCriteria({ minPixelHeight })}
      />
      <NumberField
        label="Сканеров для резервирования"
        value={config.criteria.redundancyTarget}
        unit="шт."
        min={2}
        onChange={(value) => updateCriteria({ redundancyTarget: Math.round(value) })}
      />
    </PanelSection>
  )
}
