import { BARCODE_SIDE_NAMES } from '../types/config'
import { Fragment, memo, useEffect, useMemo, useState } from 'react'
import {
  Barcode as BarcodeIcon,
  Box,
  Crosshair,
  Forklift,
  Layers3,
  MoveVertical,
  Plus,
  ScanLine,
  Settings2,
  SlidersHorizontal,
  ChevronDown,
  Power,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useSceneStore } from '../store/sceneStore'
import { CODE_NAMES, type Selection } from '../types/config'
import { BarcodeEditor } from './BarcodeEditor'
import { ContainerEditor, ContainerGroupEditor } from './ContainerEditor'
import { metres, NumberField, PanelSection, Toggle } from './ui'
import './left-panel.css'
import type { PairResult } from '../engine/visibility'

function ForkliftFields() {
  const config = useSceneStore((state) => state.config.forklift)
  const update = useSceneStore((state) => state.updateForklift)
  return (
    <>
      <div className="field-grid two">
        <NumberField
          label="X"
          ariaLabel="Позиция X погрузчика"
          value={config.x * 1000}
          onChange={(x) => update({ x: metres(x) })}
        />
        <NumberField
          label="Z"
          ariaLabel="Позиция Z погрузчика"
          value={config.z * 1000}
          onChange={(z) => update({ z: metres(z) })}
        />
      </div>
      <NumberField
        label="Высота вил"
        value={config.forkHeight * 1000}
        onChange={(value) => update({ forkHeight: metres(value) })}
        min={0}
        step={10}
      />
      <NumberField
        label="Поворот погрузчика"
        value={config.yaw}
        unit="°"
        onChange={(yaw) => update({ yaw })}
      />
      <p className="helper-text">Корпус 1 120 × 2 007 мм · вилы 1 150 мм · крыша 2 050 мм.</p>
    </>
  )
}

function SceneFields() {
  const scene = useSceneStore((state) => state.config.scene)
  const update = useSceneStore((state) => state.updateScene)
  return (
    <>
      <NumberField
        label="Ширина зоны остановки"
        value={scene.stopWidth * 1000}
        min={0.001}
        onChange={(value) => update({ stopWidth: metres(value) })}
      />
      <NumberField
        label="Длина зоны остановки"
        value={scene.stopDepth * 1000}
        min={0.001}
        onChange={(value) => update({ stopDepth: metres(value) })}
      />
      <NumberField
        label="Размер площадки"
        value={scene.floorSize}
        min={0.001}
        unit="м"
        onChange={(floorSize) => update({ floorSize })}
      />
    </>
  )
}

const TITLES: Record<Selection['kind'], string> = {
  none: 'Обзор конфигурации',
  scanner: 'Параметры сканера',
  stand: 'Параметры стойки',
  forklift: 'Параметры погрузчика',
  containers: 'Общие размеры контейнеров',
  container: 'Параметры контейнера',
  barcode: 'Параметры этикетки',
  scene: 'Параметры площадки',
}

export const LeftPanel = memo(function LeftPanel({
  treeOnly = false,
  results = [],
  onAddScanner,
}: {
  treeOnly?: boolean
  results?: PairResult[]
  onAddScanner?: () => void
}) {
  const {
    containers,
    barcodes,
    scanners,
    stands,
    scannerProfiles,
    selection,
    select,
    addScanner,
    addStand,
    showGrid,
    showLabels,
    toggle,
    setScannerSelection,
    selectedScannerIds,
  } = useSceneStore(
    useShallow((state) => ({
      containers: state.config.containers.items,
      barcodes: state.config.barcodes,
      scanners: state.config.scanners,
      stands: state.config.stands,
      scannerProfiles: state.config.scannerProfiles,
      selection: state.selection,
      select: state.select,
      addScanner: state.addScanner,
      addStand: state.addStand,
      showGrid: state.showGrid,
      showLabels: state.showLabels,
      toggle: state.toggle,
      setScannerSelection: state.setScannerSelection,
      selectedScannerIds: state.selectedScannerIds,
    })),
  )
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const collapse = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  useEffect(() => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (selection.kind === 'scanner') next.delete('scanners')
      if (selection.kind === 'stand') next.delete('stands')
      if (selection.kind === 'container' || selection.kind === 'barcode') {
        next.delete('containers')
        const owner =
          selection.kind === 'container'
            ? selection.id
            : barcodes.find((item) => item.id === selection.id)?.containerId
        if (owner) next.delete(owner)
      }
      return next.size === current.size ? current : next
    })
  }, [selection, barcodes])
  const selected = (kind: Selection['kind'], id?: string) =>
    selection.kind === kind && (id === undefined || ('id' in selection && selection.id === id))
  const objectCount = 2 + containers.length + barcodes.length + scanners.length + stands.length
  const labelsByContainer = useMemo(() => {
    const groups = new Map<string, typeof barcodes>()
    for (const barcode of barcodes) {
      const labels = groups.get(barcode.containerId)
      if (labels) labels.push(barcode)
      else groups.set(barcode.containerId, [barcode])
    }
    return groups
  }, [barcodes])
  const coverageByScanner = useMemo(() => {
    const groups = new Map<string, Set<string>>()
    for (const pair of results) {
      if (!pair.eligible) continue
      const covered = groups.get(pair.scannerId)
      if (covered) covered.add(pair.containerId)
      else groups.set(pair.scannerId, new Set([pair.containerId]))
    }
    return groups
  }, [results])
  const scannerCountsByStand = new Map<string, number>()
  for (const scanner of scanners) {
    if (scanner.mountId)
      scannerCountsByStand.set(
        scanner.mountId,
        (scannerCountsByStand.get(scanner.mountId) ?? 0) + 1,
      )
  }

  return (
    <aside
      className="left-panel surface-panel parametric-panel"
      aria-label="Объекты и параметры сцены"
    >
      <div className="panel-heading">
        <Layers3 size={16} aria-hidden="true" />
        <h2>Объекты сцены</h2>
        <span className="count-pill" title="Всего объектов сцены">
          {objectCount}
        </span>
      </div>
      <nav className="object-tree" aria-label="Дерево объектов сцены">
        <button
          className={`tree-row ${selection.kind === 'none' ? 'selected' : ''}`}
          onClick={() => select({ kind: 'none' })}
        >
          Обзор конфигурации
        </button>
        <div className="scene-add-actions" role="group" aria-label="Добавить объект сцены">
          <button
            type="button"
            className="add-object"
            onClick={() => (onAddScanner ? onAddScanner() : addScanner())}
            aria-label="Добавить сканер"
          >
            <Plus size={13} aria-hidden="true" />
            <span>Сканер</span>
          </button>
          <button
            type="button"
            className="add-object"
            onClick={addStand}
            aria-label="Добавить стойку"
          >
            <Plus size={13} aria-hidden="true" />
            <span>Стойка</span>
          </button>
        </div>
        <button
          type="button"
          aria-label="Погрузчик"
          aria-pressed={selected('forklift')}
          className={`tree-row ${selected('forklift') ? 'selected' : ''}`}
          onClick={() => select({ kind: 'forklift' })}
        >
          <Forklift size={16} aria-hidden="true" />
          <span>Погрузчик</span>
          <span className="tree-meta">1</span>
        </button>
        <button
          type="button"
          aria-label="Контейнеры"
          aria-pressed={selected('containers')}
          className={`tree-row ${selected('containers') ? 'selected' : ''}`}
          onClick={() => select({ kind: 'containers' })}
        >
          <Box size={16} aria-hidden="true" />
          <span>Контейнеры</span>
          <span className="tree-meta">{containers.length}</span>
        </button>
        <button
          className="tree-collapse"
          aria-label="Свернуть группу контейнеров"
          aria-expanded={!collapsed.has('containers')}
          onClick={() => collapse('containers')}
        >
          <ChevronDown size={12} />
          Группа контейнеров
        </button>
        <div className="tree-children container-tree" hidden={collapsed.has('containers')}>
          <button
            className={`tree-row small ${selected('containers') ? 'selected' : ''}`}
            onClick={() => select({ kind: 'containers' })}
          >
            <Layers3 size={14} />
            <span>Общий шаблон</span>
          </button>
          {containers.map((item) => {
            const labels = labelsByContainer.get(item.id) ?? []
            return (
              <Fragment key={item.id}>
                <button
                  type="button"
                  aria-label={`Контейнер ${item.id}`}
                  aria-pressed={selected('container', item.id)}
                  className={`tree-row small ${selected('container', item.id) ? 'selected' : ''}`}
                  onClick={() => select({ kind: 'container', id: item.id })}
                >
                  <Box size={14} aria-hidden="true" />
                  <span className="tree-object-name" title={`${item.name} · ${item.id}`}>
                    {item.name}
                    <small>{item.id}</small>
                  </span>
                  <span className="tree-meta" title="Этикеток на контейнере">
                    {labels.length} эт.
                  </span>
                </button>
                {labels.length ? (
                  <button
                    className="tree-collapse label-group-toggle"
                    aria-label={`Свернуть маркировку ${item.id}`}
                    aria-expanded={!collapsed.has(item.id)}
                    onClick={() => collapse(item.id)}
                  >
                    <ChevronDown size={11} />
                    Маркировка · {labels.length}
                  </button>
                ) : null}
                {labels.length ? (
                  <div className="tree-children barcode-tree" hidden={collapsed.has(item.id)}>
                    {labels.map((barcode) => (
                      <button
                        type="button"
                        key={barcode.id}
                        aria-label={`Штрихкод ${barcode.id}`}
                        aria-pressed={selected('barcode', barcode.id)}
                        className={`tree-row small ${selected('barcode', barcode.id) ? 'selected' : ''} ${barcode.enabled ? '' : 'object-is-disabled'}`}
                        onClick={() => select({ kind: 'barcode', id: barcode.id })}
                      >
                        <BarcodeIcon size={14} aria-hidden="true" />
                        <span
                          className="tree-object-name"
                          title={barcode.value || 'Пустое содержимое'}
                        >
                          {BARCODE_SIDE_NAMES[barcode.side]} · {barcode.id}
                          <small>{barcode.value || 'Пустое содержимое'}</small>
                        </span>
                        <span className="tree-meta">
                          {barcode.enabled ? CODE_NAMES[barcode.symbology] : 'выкл.'}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </Fragment>
            )
          })}
          {!containers.length ? (
            <p className="tree-empty">Добавьте контейнер, затем разместите на нём этикетки.</p>
          ) : null}
        </div>
        <button
          type="button"
          className="tree-category tree-category-toggle"
          aria-expanded={!collapsed.has('scanners')}
          onClick={() => collapse('scanners')}
        >
          <ScanLine size={16} aria-hidden="true" />
          <span>Сканеры</span>
          <span className="tree-meta">{scanners.length}</span>
          <ChevronDown size={12} />
        </button>
        <div className="tree-children scanner-tree" hidden={collapsed.has('scanners')}>
          {scanners.map((scanner) => (
            <div className="scanner-tree-entry" key={scanner.id}>
              <input
                type="checkbox"
                aria-label={`Включить ${scanner.id} в группу`}
                checked={selectedScannerIds.includes(scanner.id)}
                onChange={() => setScannerSelection(scanner.id, true)}
              />
              <button
                type="button"
                aria-label={`Сканер ${scanner.id} · ${scanner.name}`}
                aria-pressed={selected('scanner', scanner.id)}
                className={`tree-row small ${selected('scanner', scanner.id) ? 'selected' : ''} ${scanner.enabled ? '' : 'object-is-disabled'}`}
                onClick={(event) => setScannerSelection(scanner.id, event.shiftKey)}
              >
                <span
                  className="color-dot"
                  style={{ background: scanner.enabled ? scanner.color : '#a9b0ba' }}
                  aria-hidden="true"
                />
                <span className="tree-object-name" title={`${scanner.name} · ${scanner.id}`}>
                  {scanner.name}
                  <small>
                    {scanner.id} ·{' '}
                    {scannerProfiles.find((profile) => profile.id === scanner.profileId)?.name ??
                      scanner.model}
                  </small>
                </span>
                <span className="tree-meta" title={scanner.model}>
                  {scanner.enabled
                    ? `${containers.length > 0 && coverageByScanner.get(scanner.id)?.size === containers.length ? '✓' : results.some((pair) => pair.scannerId === scanner.id && pair.verdict === 'UNKNOWN') ? '?' : '×'} ${coverageByScanner.get(scanner.id)?.size ?? 0}/${containers.length}`
                    : 'выкл.'}
                </span>
              </button>
              <button
                className="scanner-power"
                aria-label={`${scanner.enabled ? 'Отключить' : 'Включить'} сканер ${scanner.id}`}
                aria-pressed={scanner.enabled}
                title={`${scanner.enabled ? 'Отключить' : 'Включить'} сканер ${scanner.id}`}
                onClick={() =>
                  useSceneStore.getState().updateScanner(scanner.id, { enabled: !scanner.enabled })
                }
              >
                <Power size={12} />
              </button>
            </div>
          ))}
          {!scanners.length ? <p className="tree-empty">Сканеров пока нет.</p> : null}
        </div>
        <button
          type="button"
          className="tree-category tree-category-toggle"
          aria-expanded={!collapsed.has('stands')}
          onClick={() => collapse('stands')}
        >
          <MoveVertical size={16} aria-hidden="true" />
          <span>Стойки</span>
          <span className="tree-meta">{stands.length}</span>
          <ChevronDown size={12} />
        </button>
        <div className="tree-children stand-tree" hidden={collapsed.has('stands')}>
          {stands.map((stand) => (
            <button
              type="button"
              key={stand.id}
              aria-label={`Стойка ${stand.id}`}
              aria-pressed={selected('stand', stand.id)}
              className={`tree-row small ${selected('stand', stand.id) ? 'selected' : ''}`}
              onClick={() => select({ kind: 'stand', id: stand.id })}
            >
              <MoveVertical size={14} aria-hidden="true" />
              <span className="tree-object-name" title={`${stand.name} · ${stand.id}`}>
                {stand.name}
                <small>{stand.id}</small>
              </span>
              <span className="tree-meta" title="Сканеров на стойке">
                {scannerCountsByStand.get(stand.id) ?? 0} ск.
              </span>
            </button>
          ))}
          {!stands.length ? <p className="tree-empty">Стоек пока нет.</p> : null}
        </div>
        <button
          type="button"
          aria-label="Зона остановки"
          aria-pressed={selected('scene')}
          className={`tree-row ${selected('scene') ? 'selected' : ''}`}
          onClick={() => select({ kind: 'scene' })}
        >
          <Crosshair size={16} aria-hidden="true" />
          <span>Зона остановки</span>
          <span className="tree-meta">мм</span>
        </button>
      </nav>
      {!treeOnly ? (
        <>
          <div className="panel-subheading">
            <SlidersHorizontal size={15} aria-hidden="true" />
            {TITLES[selection.kind]}
          </div>
          <div className="properties-block">
            {selection.kind === 'containers' ? (
              <ContainerGroupEditor />
            ) : selection.kind === 'container' ? (
              <ContainerEditor id={selection.id} key={selection.id} />
            ) : selection.kind === 'barcode' ? (
              <BarcodeEditor id={selection.id} key={selection.id} />
            ) : selection.kind === 'scene' ? (
              <SceneFields />
            ) : selection.kind === 'forklift' ? (
              <ForkliftFields />
            ) : (
              <p className="helper-text">
                {selection.kind === 'stand'
                  ? 'Параметры выбранной стойки доступны справа.'
                  : 'Параметры выбранного сканера доступны справа.'}
              </p>
            )}
          </div>
        </>
      ) : null}
      <PanelSection
        title="Отображение"
        defaultOpen={false}
        badge={<Settings2 size={13} aria-hidden="true" />}
      >
        <Toggle label="Координатная сетка" checked={showGrid} onChange={() => toggle('showGrid')} />
        <Toggle
          label="Подписи объектов"
          checked={showLabels}
          onChange={() => toggle('showLabels')}
        />
      </PanelSection>
      <div className="unit-note">
        <span className="tiny-cross" aria-hidden="true">
          ⊞
        </span>{' '}
        Размеры в миллиметрах<span>Y ↑</span>
      </div>
    </aside>
  )
})
