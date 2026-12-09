import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Barcode as BarcodeIcon, Link2, Move, Plus, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useSceneStore } from '../store/sceneStore'
import { getMarking, QUIET_MINIMUMS } from '../engine/marking'
import { dragMarking, markingExtents, resizeMarking } from '../engine/markingEditor'
import { CODE_NAMES, type Barcode, type BarcodeTemplate } from '../types/config'
import { NumberField, SelectField, TextField, Toggle } from './ui'

export const BarcodeWorkbenchDialog = memo(function BarcodeWorkbenchDialog() {
  const open = useSceneStore((state) => state.markingEditorOpen)
  const setOpen = useSceneStore((state) => state.openMarkingEditor)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal()
    else if (!open && ref.current?.open) ref.current.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="app-dialog marking-dialog"
      aria-labelledby="marking-dialog-title"
      onCancel={() => setOpen(false)}
      onClose={() => setOpen(false)}
      onClick={(event) => {
        if (event.target === event.currentTarget) setOpen(false)
      }}
    >
      {open ? (
        <div className="dialog-inner">
          <div className="dialog-top">
            <span className="dialog-kicker">SCANLAB / МАРКИРОВКА</span>
            <button
              className="icon-button"
              aria-label="Закрыть редактор штрихкодов"
              onClick={() => setOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <BarcodeWorkbench />
        </div>
      ) : null}
    </dialog>
  )
})
function BarcodeWorkbench() {
  const state = useSceneStore(
    useShallow((state) => ({
      barcodes: state.config.barcodes,
      containers: state.config.containers,
      selection: state.selection,
      updateBarcode: state.updateBarcode,
      updateBarcodeTemplate: state.updateBarcodeTemplate,
      linkBarcodeTemplate: state.linkBarcodeTemplate,
      beginHistoryGroup: state.beginHistoryGroup,
      endHistoryGroup: state.endHistoryGroup,
      addBarcode: state.addBarcode,
    })),
  )
  const initial = state.barcodes.find(
    (item) => state.selection.kind === 'barcode' && item.id === state.selection.id,
  )
  const [containerId, setContainer] = useState(
    initial?.containerId ?? state.containers.items[0]?.id ?? '',
  )
  const [side, setSide] = useState<'front' | 'right'>(initial?.side === 'right' ? 'right' : 'front')
  const [chosenLabel, setChosenLabel] = useState(initial?.id ?? '')
  const container =
    state.containers.items.find((item) => item.id === containerId) ?? state.containers.items[0]
  const candidates = state.barcodes.filter(
    (item) => item.containerId === container?.id && item.side === side,
  )
  const label = candidates.find((item) => item.id === chosenLabel) ?? candidates[0]
  const [scope, setScope] = useState<'template' | 'instance'>(
    initial && !initial.templateLinked ? 'instance' : 'template',
  )
  const marking = label ? getMarking(label) : null
  const template = state.containers.markingTemplates?.[side]
  const templateLinked = state.barcodes.filter(
    (item) => item.side === side && item.templateLinked,
  ).length
  const update = (patch: Partial<BarcodeTemplate>) => {
    if (!label) return
    if (scope === 'template' && label.templateLinked) state.updateBarcodeTemplate(side, patch)
    else state.updateBarcode(label.id, patch)
  }
  const selectScope = (next: 'template' | 'instance') => {
    if (next === 'template' && label && !label.templateLinked) state.linkBarcodeTemplate(label.id)
    setScope(next)
  }
  const switchSide = (next: 'front' | 'right') => {
    setSide(next)
    setChosenLabel('')
    setScope('template')
  }
  const add = () => {
    if (!container) return
    state.beginHistoryGroup()
    state.addBarcode(container.id, 'ean13')
    const selection = useSceneStore.getState().selection
    if (selection.kind === 'barcode') {
      state.updateBarcode(selection.id, {
        ...(template ?? {}),
        side,
        value:
          state.barcodes.find((item) => item.containerId === container.id)?.value ??
          '2005127121971',
        templateLinked: !!template,
      })
      setChosenLabel(selection.id)
    }
    state.endHistoryGroup()
  }
  return (
    <>
      <h2 id="marking-dialog-title">Штрихкоды · стороны А и Б</h2>
      <p className="dialog-description">
        Перемещайте маркировку на плоскости грани. Точные значения и основная 3D-сцена обновляются
        сразу.
      </p>
      <div className="marking-workspace">
        <section className="face-workspace" aria-label="Плоский редактор маркировки">
          <div className="face-toolbar">
            <div className="face-side-tabs" role="group" aria-label="Сторона маркировки">
              <button aria-pressed={side === 'front'} onClick={() => switchSide('front')}>
                <strong>А</strong> Передняя · +Z
              </button>
              <button aria-pressed={side === 'right'} onClick={() => switchSide('right')}>
                <strong>Б</strong> Правая · +X
              </button>
            </div>
            <SelectField
              label="Контейнер в редакторе"
              value={container?.id ?? ''}
              options={state.containers.items.map((item) => ({
                value: item.id,
                label: `${item.name} · ${item.id}`,
              }))}
              onChange={(id) => {
                setContainer(id)
                setChosenLabel('')
                setScope('template')
              }}
            />
          </div>
          {container && label ? (
            <FaceCanvas
              label={label}
              width={side === 'front' ? container.width : container.depth}
              height={container.height}
              side={side}
              update={update}
            />
          ) : (
            <div className="face-empty">
              <BarcodeIcon size={34} />
              <p>
                {container ? 'На этой стороне пока нет маркировки.' : 'Сначала добавьте контейнер.'}
              </p>
              <button className="primary-button" disabled={!container} onClick={add}>
                <Plus size={14} />
                Добавить код на стороне {side === 'front' ? 'А' : 'Б'}
              </button>
            </div>
          )}
          <div className="face-instructions">
            <Move size={14} />
            <span>
              Перетаскивание — положение · угловой маркер — размер · стрелки — 1 мм, Shift — 10 мм
            </span>
          </div>
        </section>
        <section className="marking-properties" aria-label="Настройки маркировки">
          {label && container ? (
            <>
              {candidates.length > 1 ? (
                <SelectField
                  label="Экземпляр на выбранной стороне"
                  value={label.id}
                  options={candidates.map((item) => ({
                    value: item.id,
                    label: `${item.id} · ${item.value}`,
                  }))}
                  onChange={setChosenLabel}
                />
              ) : null}
              <div
                className="edit-scope"
                role="group"
                aria-label="Область редактирования маркировки"
              >
                <button
                  aria-pressed={scope === 'template' && label.templateLinked}
                  onClick={() => selectScope('template')}
                >
                  <Link2 size={13} />
                  Общий шаблон стороны
                </button>
                <button
                  aria-pressed={scope === 'instance' || !label.templateLinked}
                  onClick={() => selectScope('instance')}
                >
                  Только эта этикетка
                </button>
              </div>
              <p className="helper-text">
                {scope === 'template' && label.templateLinked
                  ? `Изменятся связанные этикетки стороны ${side === 'front' ? 'А' : 'Б'}: ${templateLinked}. ID, содержимое и владельцы сохранятся.`
                  : `Индивидуальные изменения ${label.id}. При первой правке связь с шаблоном отключается.`}
              </p>
              <TextField
                label="Содержимое выбранного кода"
                value={label.value}
                onChange={(value) =>
                  state.updateBarcode(label.id, { value, templateLinked: label.templateLinked })
                }
              />
              <SelectField
                label="Формат маркировки"
                value={label.symbology}
                options={Object.entries(CODE_NAMES).map(([value, name]) => ({
                  value,
                  label: name,
                }))}
                onChange={(value) => {
                  if (
                    value === 'ean13' ||
                    value === 'code128' ||
                    value === 'qr' ||
                    value === 'datamatrix'
                  )
                    update({ symbology: value, quietZone: { ...QUIET_MINIMUMS[value] } })
                }}
              />
              <div className="field-grid two">
                <NumberField
                  label="Штриховая часть · ширина"
                  value={(marking?.symbolWidth ?? 0) * 1000}
                  min={0.001}
                  step={0.1}
                  onChange={(value) => {
                    const columns = marking?.columns ?? 0
                    if (columns) {
                      const m = value / 1000 / columns
                      update({
                        moduleWidth: m,
                        width: (columns + label.quietZone.left + label.quietZone.right) * m,
                      })
                    }
                  }}
                />
                <NumberField
                  label="Высота штрихкода"
                  value={label.height * 1000}
                  min={0.001}
                  step={0.1}
                  onChange={(v) => update({ height: v / 1000 })}
                />
                <NumberField
                  label="Центр от левого края"
                  value={
                    ((side === 'front' ? container.width : container.depth) / 2 + label.u) * 1000
                  }
                  onChange={(v) =>
                    update({
                      u: v / 1000 - (side === 'front' ? container.width : container.depth) / 2,
                    })
                  }
                />
                <NumberField
                  label="Центр от дна контейнера"
                  value={(container.height / 2 + label.v) * 1000}
                  onChange={(v) => update({ v: v / 1000 - container.height / 2 })}
                />
              </div>
              <div className="field-grid two">
                <NumberField
                  label="Угол маркировки"
                  value={label.rotation}
                  unit="°"
                  onChange={(rotation) => update({ rotation })}
                />
                <NumberField
                  label="Минимальный модуль"
                  value={label.moduleWidth * 1000}
                  min={0.001}
                  step={0.001}
                  onChange={(v) => {
                    const m = v / 1000
                    update({
                      moduleWidth: m,
                      width:
                        ((marking?.columns ?? 95) + label.quietZone.left + label.quietZone.right) *
                        m,
                    })
                  }}
                />
              </div>
              <fieldset className="editor-fieldset">
                <legend>Свободные зоны · модули</legend>
                <div className="field-grid two">
                  {(
                    [
                      ['left', 'Слева'],
                      ['right', 'Справа'],
                      ['top', 'Сверху'],
                      ['bottom', 'Снизу'],
                    ] as const
                  ).map(([key, name]) => (
                    <NumberField
                      key={key}
                      label={`Зона ${name.toLowerCase()}`}
                      unit="мод."
                      min={0}
                      value={label.quietZone[key]}
                      onChange={(value) => {
                        const quietZone = { ...label.quietZone, [key]: value }
                        update({
                          quietZone,
                          width:
                            ((marking?.columns ?? 95) + quietZone.left + quietZone.right) *
                            label.moduleWidth,
                        })
                      }}
                    />
                  ))}
                </div>
              </fieldset>
              <Toggle
                label="Белые штрихи на сером фоне"
                checked={label.inverted}
                onChange={() => update({ inverted: !label.inverted })}
              />
              <div className={`marking-status ${marking?.valid ? 'is-valid' : 'is-invalid'}`}>
                <strong>{marking?.valid ? 'Символ закодирован' : 'Проверьте символ'}</strong>
                <p>
                  {marking?.error ??
                    `${marking?.columns} модулей · этикетка ${(label.width * 1000).toFixed(2)} × ${(label.height * 1000).toFixed(2)} мм со свободными зонами`}
                </p>
              </div>
              <button
                className="editor-action"
                onClick={() => {
                  state.beginHistoryGroup()
                  for (const item of state.barcodes.filter((item) => item.side === side)) {
                    state.updateBarcode(item.id, { ...(template ?? {}), templateLinked: true })
                  }
                  state.endHistoryGroup()
                }}
              >
                Связать все коды этой стороны с шаблоном
              </button>
              <p className="helper-text">
                Действие применит текущий общий шаблон стороны ко всем её существующим этикеткам.
                Дополнительные коды и другие стороны сохранятся.
              </p>
            </>
          ) : (
            <p className="helper-text">Выберите контейнер и добавьте маркировку.</p>
          )}
        </section>
      </div>
    </>
  )
}

type FaceProps = {
  label: Barcode
  width: number
  height: number
  side: 'front' | 'right'
  update: (patch: Partial<BarcodeTemplate>) => void
}
function FaceCanvas({ label, width, height, side, update }: FaceProps) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{
    pointerId: number
    start: { x: number; y: number }
    label: Barcode
    mode: 'move' | 'resize'
  } | null>(null)
  const finish = useCallback((event?: PointerEvent<SVGSVGElement>) => {
    if (!drag.current || (event && drag.current.pointerId !== event.pointerId)) return
    drag.current = null
    const state = useSceneStore.getState()
    state.endHistoryGroup()
    state.setTransformDragging(false)
  }, [])
  useEffect(() => () => finish(), [finish])
  const w = width * 1000,
    h = height * 1000,
    lw = label.width * 1000,
    lh = label.height * 1000
  const cx = w / 2 + label.u * 1000,
    cy = h / 2 - label.v * 1000
  const extents = markingExtents(label)
  const fits =
    Math.abs(label.u) + extents.width / 2 + label.margin <= width / 2 + 1e-9 &&
    Math.abs(label.v) + extents.height / 2 + label.margin <= height / 2 + 1e-9
  const point = (event: PointerEvent<SVGElement>) => {
    const matrix = svg.current?.getScreenCTM()
    return matrix
      ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      : { x: event.clientX, y: event.clientY }
  }
  const begin = (event: PointerEvent<SVGElement>, mode: 'move' | 'resize') => {
    if (event.button !== 0 || drag.current) return
    event.preventDefault()
    event.stopPropagation()
    svg.current?.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, start: point(event), label, mode }
    const state = useSceneStore.getState()
    state.beginHistoryGroup()
    state.setTransformDragging(true)
  }
  const font = Math.max(w, h) * 0.019
  return (
    <div className="face-canvas-wrap">
      <svg
        ref={svg}
        className="face-canvas"
        data-testid="face-editor"
        viewBox={`${-w * 0.13} ${-h * 0.17} ${w * 1.26} ${h * 1.34}`}
        role="img"
        aria-label={`Плоская проекция стороны ${side === 'front' ? 'А' : 'Б'}`}
        style={{ fontSize: font }}
        onPointerMove={(event) => {
          const current = drag.current
          if (!current || current.pointerId !== event.pointerId) return
          const p = point(event)
          const dx = (p.x - current.start.x) / 1000,
            dy = (p.y - current.start.y) / 1000
          update(
            current.mode === 'move'
              ? dragMarking(current.label, { width, height }, dx, -dy)
              : resizeMarking(current.label, dx, dy),
          )
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      >
        <defs>
          <pattern
            id="face-perforation"
            width={w / 25}
            height={h / 15}
            patternUnits="userSpaceOnUse"
          >
            <rect
              x={w / 120}
              y={h / 70}
              width={w / 55}
              height={h / 38}
              rx={2}
              fill="#69747d"
              opacity=".4"
            />
          </pattern>
        </defs>
        <rect width={w} height={h} fill="#acb4b9" stroke="#697780" strokeWidth={3} rx={10} />
        <rect
          x={w * 0.025}
          y={h * 0.045}
          width={w * 0.95}
          height={h * 0.91}
          fill="url(#face-perforation)"
        />
        {[0.02, 0.98].map((x) => (
          <rect key={x} x={w * x - 9} width={18} height={h} fill="#88959d" />
        ))}
        {[0.06, 0.94].map((y) => (
          <rect key={y} y={h * y - 6} width={w} height={12} fill="#8d9aa2" />
        ))}
        <text x={w * 0.07} y={h * 0.15} fill="#4e606a" fontSize={font * 2.4} fontWeight={700}>
          {side === 'front' ? 'А' : 'Б'}
        </text>
        <g
          className="face-code"
          transform={`translate(${cx} ${cy}) rotate(${-label.rotation})`}
          role="button"
          tabIndex={0}
          aria-label="Переместить штрихкод"
          onPointerDown={(event) => begin(event, 'move')}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 0.01 : 0.001
            const delta = (
              {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, step],
                ArrowDown: [0, -step],
              } as Record<string, number[]>
            )[event.key]
            if (delta) {
              event.preventDefault()
              update(dragMarking(label, { width, height }, delta[0]!, delta[1]!))
            }
          }}
        >
          <rect
            x={-lw / 2 - 7}
            y={-lh / 2 - 7}
            width={lw + 14}
            height={lh + 14}
            fill="#c4cbd0"
            rx={3}
          />
          <g transform={`translate(${-lw / 2} ${-lh / 2})`}>
            <MarkingArtwork label={label} />
          </g>
          <rect
            x={-lw / 2 - 2}
            y={-lh / 2 - 2}
            width={lw + 4}
            height={lh + 4}
            fill="none"
            stroke={fits ? '#3564eb' : '#c8584d'}
            strokeWidth={3}
          />
          <rect
            className="face-resize"
            data-testid="face-resize"
            aria-label="Изменить размер штрихкода"
            x={lw / 2 - 8}
            y={lh / 2 - 8}
            width={16}
            height={16}
            rx={2}
            fill="#3564eb"
            stroke="white"
            strokeWidth={2}
            onPointerDown={(event) => begin(event, 'resize')}
          />
        </g>
        <g className="face-dimensions" fill="#526b83" stroke="#71899e" strokeWidth={1.5}>
          <path
            d={`M 0 ${-h * 0.07} H ${w} M 0 ${-h * 0.095} V ${-h * 0.045} M ${w} ${-h * 0.095} V ${-h * 0.045}`}
          />
          <text x={w / 2} y={-h * 0.09} textAnchor="middle" stroke="none">
            {w.toFixed(0)} мм
          </text>
          <path
            d={`M ${-w * 0.06} 0 V ${h} M ${-w * 0.08} 0 H ${-w * 0.04} M ${-w * 0.08} ${h} H ${-w * 0.04}`}
          />
          <text
            x={-w * 0.08}
            y={h / 2}
            textAnchor="middle"
            stroke="none"
            transform={`rotate(-90 ${-w * 0.08} ${h / 2})`}
          >
            {h.toFixed(0)} мм
          </text>
          <path d={`M 0 ${cy} H ${cx} M ${cx} ${cy} V ${h}`} strokeDasharray="7 5" />
          <text x={cx / 2} y={cy - 14} textAnchor="middle" stroke="none">
            {cx.toFixed(1)} мм до центра
          </text>
          <text x={cx + 15} y={(cy + h) / 2} stroke="none">
            {(h - cy).toFixed(1)} мм от дна
          </text>
          <text
            x={cx}
            y={cy + Math.max(lh, extents.height * 1000) / 2 + font * 1.6}
            textAnchor="middle"
            stroke="none"
          >
            {lw.toFixed(2)} × {lh.toFixed(2)} мм · {label.rotation}°
          </text>
          <text x={w / 2} y={h + h * 0.11} textAnchor="middle" stroke="none">
            {fits
              ? `Отступы слева / справа: ${(cx - extents.width * 500).toFixed(1)} / ${(w - cx - extents.width * 500).toFixed(1)} мм`
              : 'Маркировка выходит за край грани или заданный отступ'}
          </text>
        </g>
      </svg>
    </div>
  )
}
function MarkingArtwork({ label }: { label: Barcode }) {
  const marking = useMemo(() => getMarking(label), [label])
  const m = label.moduleWidth * 1000
  const path = useMemo(() => {
    const rect = (x: number, y: number, width: number, height: number) =>
      `M${x} ${y}h${width}v${height}h${-width}z`
    if (marking.matrix)
      return marking.matrix
        .flatMap((v, i) =>
          v
            ? [
                rect(
                  marking.offsetX * 1000 + (i % marking.columns) * m,
                  marking.offsetY * 1000 + Math.floor(i / marking.columns) * m,
                  m,
                  m,
                ),
              ]
            : [],
        )
        .join('')
    let x = marking.offsetX * 1000
    return (
      marking.bars
        ?.map((width, i) => {
          const d =
            i % 2 === 0
              ? rect(x, marking.offsetY * 1000, width * m, marking.symbolHeight * 1000)
              : ''
          x += width * m
          return d
        })
        .join('') ?? ''
    )
  }, [marking, m])
  return (
    <>
      <rect
        width={label.width * 1000}
        height={label.height * 1000}
        fill={label.inverted ? '#737a80' : '#fcfcfa'}
      />
      <path d={path} fill={label.inverted ? '#fff' : '#161c22'} />
      {marking.error ? (
        <text x={2} y={label.height * 500} fontSize={5} fill="#bb392f">
          Проверьте код
        </text>
      ) : null}
    </>
  )
}
