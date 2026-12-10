import { useShallow } from 'zustand/react/shallow'
import { useSceneStore } from '../store/sceneStore'
import type { LookAtTarget, Scanner, Vec3 } from '../types/config'
import { add, distance, normalize, scale, sub } from '../engine/math'
import { NumberField, PanelSection } from './ui'

export function MountControls({
  scanner,
  position,
  opticalPosition,
  target,
  targetPoint,
}: {
  scanner: Scanner
  position: Vec3
  opticalPosition?: Vec3
  target?: LookAtTarget
  targetPoint?: Vec3
}) {
  const { mountPart, setMountPart, updateScanner, aimScanner } = useSceneStore(
    useShallow((state) => ({
      mountPart: state.mountPart,
      setMountPart: state.setMountPart,
      updateScanner: state.updateScanner,
      aimScanner: state.aimScanner,
    })),
  )
  const update = (patch: Partial<Scanner>) => updateScanner(scanner.id, patch)
  const optical = opticalPosition ?? position
  const stand = useSceneStore((s) => s.config.stands.find((item) => item.id === scanner.mountId))
  const separation = targetPoint ? distance(optical, targetPoint) : 0
  return (
    <section className="mount-controls" aria-label="Узел крепления сканера">
      <div className="mount-part-switch" role="group" aria-label="Часть узла для манипулятора">
        {(
          [
            { id: 'mount', label: stand ? 'Стойка' : 'Узел' },
            { id: 'bracket', label: 'Кронштейн' },
            { id: 'scanner', label: 'Сканер' },
          ] as const
        ).map((part) => (
          <button
            key={part.id}
            aria-pressed={mountPart === part.id}
            onClick={() => setMountPart(part.id)}
          >
            {part.label}
          </button>
        ))}
      </div>
      <div className="field-grid two">
        <NumberField
          label="Дистанция до цели"
          value={separation * 1000}
          min={1}
          onChange={(value) => {
            if (targetPoint && separation > 0)
              update({
                position: add(
                  position,
                  sub(
                    add(targetPoint, scale(normalize(sub(optical, targetPoint)), value / 1000)),
                    optical,
                  ),
                ),
              })
          }}
        />
        <NumberField
          label="Высота узла"
          value={position.y * 1000}
          onChange={(value) => update({ position: { ...position, y: value / 1000 } })}
        />
      </div>
      {mountPart === 'mount' ? (
        <div className="field-grid two">
          <NumberField
            label="Поворот стойки"
            value={stand?.yaw ?? scanner.yaw}
            unit="°"
            onChange={(yaw) => {
              if (stand) useSceneStore.getState().updateStand(stand.id, { yaw })
              else update({ yaw })
            }}
          />
          <NumberField
            label="Наклон сканера"
            value={scanner.pitch}
            unit="°"
            onChange={(pitch) => update({ pitch })}
          />
        </div>
      ) : null}
      {mountPart === 'bracket' ? (
        <PanelSection title="Кронштейн">
          <div className="field-grid two">
            <NumberField
              label="Поворот"
              ariaLabel="Горизонтальный поворот кронштейна"
              value={scanner.bracketYaw}
              unit="°"
              onChange={(bracketYaw) => update({ bracketYaw })}
            />
            <NumberField
              label="Наклон"
              ariaLabel="Вертикальный наклон кронштейна"
              value={scanner.bracketPitch}
              unit="°"
              onChange={(bracketPitch) => update({ bracketPitch })}
            />
          </div>
          <div className="quick-actions">
            <button
              className="text-button"
              onClick={() => update({ bracketYaw: 0, bracketPitch: 0 })}
            >
              Выровнять кронштейн
            </button>
            <button
              className="text-button"
              disabled={!targetPoint}
              onClick={() => aimScanner(scanner.id, target, 'bracket')}
            >
              Кронштейн на цель
            </button>
          </div>
        </PanelSection>
      ) : null}
      {mountPart === 'scanner' ? (
        <PanelSection title="Корпус относительно кронштейна">
          <div className="field-grid three">
            {(['yaw', 'pitch', 'roll'] as const).map((key) => (
              <NumberField
                key={key}
                label={key === 'yaw' ? 'Поворот' : key === 'pitch' ? 'Наклон' : 'Крен'}
                ariaLabel={`${key} сканера`}
                value={scanner[key]}
                unit="°"
                onChange={(value) => update({ [key]: value })}
                compact
              />
            ))}
          </div>
          <button className="text-button" onClick={() => update({ yaw: 0, pitch: 0, roll: 0 })}>
            Сбросить поворот сканера
          </button>
        </PanelSection>
      ) : null}
    </section>
  )
}
