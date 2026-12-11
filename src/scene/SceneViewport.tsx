import { FrameCaptureBridge, rasterDataUrl, type FrameCapture } from '../decoder/FrameCapture'
import { VirtualBarcodeDecoder } from '../decoder/client'
import { DecoderPanel } from '../decoder/DecoderPanel'
import { createDecoderReport, decoderSourceKey, useDecoderReports } from '../decoder/reports'
import {
  Component,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ComponentRef,
} from 'react'
import { Canvas, useFrame, useThree, type GLProps } from '@react-three/fiber'
import { useShallow } from 'zustand/react/shallow'
import {
  Line,
  GizmoHelper,
  GizmoViewport,
  OrbitControls,
  OrthographicCamera,
  PerspectiveCamera,
  TransformControls,
} from '@react-three/drei'
import {
  Euler,
  Group,
  PerspectiveCamera as ThreePerspectiveCamera,
  WebGLRenderer,
  type WebGLRendererParameters,
} from 'three'
import {
  Box,
  Camera,
  ChevronDown,
  Focus,
  Grid2X2,
  Hand,
  Maximize,
  MousePointer2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { createGeometrySelector, type SceneGeometry } from '../engine/geometry'
import { add, radians, scale, tuple } from '../engine/math'
import { summarize, type PairResult } from '../engine/visibility'
import {
  COVERAGE_STYLES,
  pairVisualStatus,
  geometryVisualStatus,
  type CoverageAnalysis,
  type CoverageAnalysisMode,
} from '../engine/coverageAnalysis'
import './analysis.css'
import { calibrateCamera, calibrateScanner } from '../engine/calibration'
import { resolveScanner, resolveAssembly } from '../engine/mounts'
import { useSceneStore } from '../store/sceneStore'
import {
  BARCODE_SIDE_NAMES,
  type CameraView,
  type SceneConfig,
  type Scanner,
  type Stand,
  type CameraIntrinsics,
} from '../types/config'
import { IconButton } from '../components/ui'
import {
  FrustumMesh,
  Ground,
  ScannerAssembly,
  PreviewHardware,
  SceneLabel,
  SceneLighting,
  SceneObjects,
} from './SceneObjects'

let snapshot: (() => string) | undefined
export const captureScene = () => {
  try {
    return snapshot?.() ?? null
  } catch {
    return null
  }
}

class SceneErrorBoundary extends Component<
  { children: ReactNode; onRetry?: () => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error('Ошибка 3D-сцены:', error)
  }
  render() {
    return this.state.error ? (
      <div className="scene-error">
        <TriangleAlert size={32} />
        <h3>Не удалось отобразить 3D-сцену</h3>
        <p>
          Проверьте поддержку WebGL и аппаратное ускорение браузера. Параметры и таблица расчётов
          доступны.
        </p>
        <p>{this.state.error.message}</p>
        {this.props.onRetry ? (
          <button type="button" onClick={this.props.onRetry}>
            Повторить запуск
          </button>
        ) : null}
      </div>
    ) : (
      this.props.children
    )
  }
}

type Quality = 'auto' | 'low' | 'medium' | 'high'
type RenderQuality = Exclude<Quality, 'auto'>
type RendererFactory = Extract<GLProps, (...args: never[]) => unknown>

function useRendererFactory(onFailure: () => void): RendererFactory {
  return useCallback(
    (props: Parameters<RendererFactory>[0]) => {
      try {
        return new WebGLRenderer(props as WebGLRendererParameters)
      } catch (error) {
        queueMicrotask(onFailure)
        throw error
      }
    },
    [onFailure],
  )
}

function ContextMonitor({ onLost, onRestored }: { onLost: () => void; onRestored: () => void }) {
  const { gl, invalidate } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    const lost = (event: Event) => {
      event.preventDefault()
      onLost()
    }
    const restored = () => {
      onRestored()
      invalidate()
    }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    }
  }, [gl, invalidate, onLost, onRestored])
  return null
}

function AdaptiveQuality({
  enabled,
  onChange,
}: {
  enabled: boolean
  onChange: (quality: RenderQuality) => void
}) {
  const sample = useRef({ count: 0, slow: 0, fast: 0, level: 1 })
  useFrame((_, delta) => {
    if (!enabled || delta > 0.25 || delta <= 0) return
    const current = sample.current
    current.count++
    if (delta > 1 / 35) current.slow++
    if (delta < 1 / 50) current.fast++
    if (current.count < 90) return
    const next =
      current.slow > 45
        ? Math.max(0, current.level - 1)
        : current.fast > 75
          ? Math.min(2, current.level + 1)
          : current.level
    current.count = current.slow = current.fast = 0
    if (next !== current.level) {
      current.level = next
      onChange((['low', 'medium', 'high'] as const)[next]!)
    }
  })
  return null
}

function Runtime({ ready }: { ready: () => void }) {
  const { gl, scene, camera } = useThree()
  const announced = useRef(false)
  useFrame(() => {
    if (!announced.current) {
      announced.current = true
      ready()
    }
  })
  useEffect(() => {
    snapshot = () => {
      gl.render(scene, camera)
      return gl.domElement.toDataURL('image/png')
    }
    return () => {
      snapshot = undefined
    }
  }, [gl, scene, camera])
  return null
}

function CameraRig({
  view,
  geometry,
  scanners,
}: {
  view: CameraView
  geometry: SceneGeometry
  scanners: Scanner[]
}) {
  const { size } = useThree()
  const [frame] = useState(() => {
    const boxes = geometry.obstacles
    const points = boxes
      .flatMap((box) => [
        {
          x: box.center.x - box.size.x / 2,
          y: box.center.y - box.size.y / 2,
          z: box.center.z - box.size.z / 2,
        },
        {
          x: box.center.x + box.size.x / 2,
          y: box.center.y + box.size.y / 2,
          z: box.center.z + box.size.z / 2,
        },
      ])
      .concat(
        scanners.map((scanner) => scanner.position),
        geometry.barcodes.flatMap((barcode) => barcode.corners),
      )
    const min = {
      x: Math.min(...points.map((p) => p.x)),
      y: Math.min(...points.map((p) => p.y)),
      z: Math.min(...points.map((p) => p.z)),
    }
    const max = {
      x: Math.max(...points.map((p) => p.x)),
      y: Math.max(...points.map((p) => p.y)),
      z: Math.max(...points.map((p) => p.z)),
    }
    const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
    const extent = Math.max(2, max.x - min.x, max.y - min.y, max.z - min.z)
    const distance = (extent / (2 * Math.tan(radians(41 / 2)))) * 1.15
    return { center, extent, distance }
  })
  const { center: c, distance: d } = frame
  const positions: Record<CameraView, [number, number, number]> = {
    perspective: [c.x + d * 0.6, c.y + d * 0.4, c.z + d * 0.8],
    top: [c.x, c.y + d, c.z + 0.001],
    side: [c.x + d, c.y, c.z],
    front: [c.x, c.y, c.z + d],
  }
  return (
    <>
      {view === 'perspective' ? (
        <PerspectiveCamera
          makeDefault
          fov={41}
          position={positions[view]}
          near={0.02}
          far={Math.max(100, d * 5)}
        />
      ) : (
        <OrthographicCamera
          makeDefault
          position={positions[view]}
          zoom={Math.min(size.width, size.height) / (frame.extent * 1.25)}
          near={0.02}
          far={Math.max(100, d * 5)}
        />
      )}
      <OrbitControls
        makeDefault
        target={tuple(c)}
        minDistance={0.15}
        maxDistance={Math.max(40, d * 4)}
        maxPolarAngle={Math.PI / 2 - 0.01}
        enableDamping
        dampingFactor={0.1}
      />
    </>
  )
}

const ScannerNode = memo(function ScannerNode({
  scanner,
  result,
}: {
  scanner: Scanner
  result?: PairResult
}) {
  const {
    active,
    selected,
    select,
    updateScanner,
    transformMode,
    mountPart,
    labelMode,
    showLabels,
    snapEnabled,
    translationStep,
    rotationStep,
  } = useSceneStore(
    useShallow((state) => ({
      active: state.selection.kind === 'scanner' && state.selection.id === scanner.id,
      selected:
        (state.selection.kind === 'scanner' && state.selection.id === scanner.id) ||
        state.selectedScannerIds.includes(scanner.id),
      select: state.setScannerSelection,
      updateScanner: state.updateScanner,
      transformMode: state.transformMode,
      mountPart: state.mountPart,
      labelMode: state.labelMode,
      showLabels: state.showLabels,
      snapEnabled: state.snapEnabled,
      translationStep: state.translationStep,
      rotationStep: state.rotationStep,
    })),
  )
  const stands = useSceneStore((state) => state.config.stands)
  const assembly = useMemo(() => resolveAssembly(scanner, stands), [scanner, stands])
  const position = assembly.mountPosition
  const mount = useRef<Group>(null!)
  const bracket = useRef<Group>(null!)
  const tilt = useRef<Group>(null!)
  const body = useRef<Group>(null!)
  // Drei exposes enabled as a prop; three-stdlib marks the runtime property private.
  const primaryControl = useRef<ComponentRef<typeof TransformControls>>(null)
  const pitchControl = useRef<ComponentRef<typeof TransformControls>>(null)
  const dragging = useRef(false)
  const control = mountPart === 'mount' ? mount : mountPart === 'bracket' ? bracket : body
  useEffect(
    () => () => {
      if (dragging.current) {
        dragging.current = false
        if (primaryControl.current) Object.assign(primaryControl.current, { enabled: true })
        if (pitchControl.current) Object.assign(pitchControl.current, { enabled: true })
        useSceneStore.getState().endHistoryGroup()
        useSceneStore.getState().setTransformDragging(false)
      }
    },
    [active, transformMode, mountPart],
  )
  const commit = (pitchJoint = false) => {
    const object = pitchJoint ? tilt.current : control.current
    if (!object || !dragging.current) return
    const rotation = new Euler().setFromQuaternion(object.quaternion, 'YXZ')
    const yaw = (rotation.y * 180) / Math.PI,
      pitch = (rotation.x * 180) / Math.PI,
      roll = (rotation.z * 180) / Math.PI
    updateScanner(
      scanner.id,
      mountPart === 'mount'
        ? { position: { x: object.position.x, y: object.position.y, z: object.position.z } }
        : mountPart === 'bracket'
          ? pitchJoint
            ? {
                bracketPitch:
                  (2 * Math.atan2(object.quaternion.x, object.quaternion.w) * 180) / Math.PI,
              }
            : {
                bracketYaw:
                  (2 * Math.atan2(object.quaternion.y, object.quaternion.w) * 180) / Math.PI,
              }
          : { yaw, pitch, roll },
    )
  }
  const style = COVERAGE_STYLES[pairVisualStatus(result)]
  return (
    <>
      <ScannerAssembly
        scanner={scanner}
        position={position}
        mountYaw={assembly.mountRotation.yaw}
        selected={selected}
        selectedPart={active ? mountPart : undefined}
        refs={{ mount, yaw: bracket, pitch: tilt, body }}
        onSelect={(additive) => select(scanner.id, additive)}
      />
      {active && transformMode !== 'inspect' ? (
        <TransformControls
          ref={primaryControl}
          object={control}
          mode={mountPart === 'mount' ? 'translate' : 'rotate'}
          size={0.75}
          space={mountPart === 'mount' ? 'world' : 'local'}
          showX={mountPart !== 'bracket'}
          showZ={mountPart !== 'bracket'}
          translationSnap={snapEnabled ? translationStep : null}
          rotationSnap={snapEnabled ? radians(rotationStep) : null}
          onMouseDown={() => {
            if (pitchControl.current) Object.assign(pitchControl.current, { enabled: false })
            dragging.current = true
            const state = useSceneStore.getState()
            state.setTransformDragging(true)
            state.beginHistoryGroup()
          }}
          onObjectChange={() => commit()}
          onMouseUp={() => {
            commit()
            dragging.current = false
            if (pitchControl.current) Object.assign(pitchControl.current, { enabled: true })
            const state = useSceneStore.getState()
            state.endHistoryGroup()
            state.setTransformDragging(false)
          }}
        />
      ) : null}
      {active && transformMode !== 'inspect' && mountPart === 'bracket' ? (
        <TransformControls
          ref={pitchControl}
          object={tilt}
          mode="rotate"
          size={0.75}
          space="local"
          showX
          showY={false}
          showZ={false}
          rotationSnap={snapEnabled ? radians(rotationStep) : null}
          onMouseDown={() => {
            if (primaryControl.current) Object.assign(primaryControl.current, { enabled: false })
            dragging.current = true
            const state = useSceneStore.getState()
            state.setTransformDragging(true)
            state.beginHistoryGroup()
          }}
          onObjectChange={() => commit(true)}
          onMouseUp={() => {
            commit(true)
            dragging.current = false
            if (primaryControl.current) Object.assign(primaryControl.current, { enabled: true })
            const state = useSceneStore.getState()
            state.endHistoryGroup()
            state.setTransformDragging(false)
          }}
        />
      ) : null}
      {showLabels && labelMode !== 'hidden' && (labelMode === 'compact' || selected) ? (
        <SceneLabel
          id={`${scanner.id} ${style.icon}`}
          color={style.color}
          selected={selected}
          position={[
            assembly.bodyPosition.x,
            assembly.bodyPosition.y + 0.21,
            assembly.bodyPosition.z,
          ]}
          onClick={() => select(scanner.id)}
        />
      ) : null}
    </>
  )
})
const StandNode = memo(
  function StandNode({ stand, scanners }: { stand: Stand; scanners: Scanner[] }) {
    const {
      selected,
      select,
      updateStand,
      showLabels,
      transformMode,
      beginHistoryGroup,
      endHistoryGroup,
      snapEnabled,
      translationStep,
      rotationStep,
    } = useSceneStore(
      useShallow((state) => ({
        selected: state.selection.kind === 'stand' && state.selection.id === stand.id,
        select: state.select,
        updateStand: state.updateStand,
        showLabels: state.showLabels,
        transformMode: state.transformMode,
        beginHistoryGroup: state.beginHistoryGroup,
        endHistoryGroup: state.endHistoryGroup,
        snapEnabled: state.snapEnabled,
        translationStep: state.translationStep,
        rotationStep: state.rotationStep,
      })),
    )
    const group = useRef<Group>(null!)
    const dragging = useRef(false)
    useEffect(
      () => () => {
        if (dragging.current) {
          dragging.current = false
          useSceneStore.getState().endHistoryGroup()
          useSceneStore.getState().setTransformDragging(false)
        }
      },
      [selected, transformMode],
    )
    const commit = () => {
      if (!group.current || !dragging.current) return
      updateStand(stand.id, {
        position: {
          x: group.current.position.x,
          y: group.current.position.y,
          z: group.current.position.z,
        },
        yaw: (group.current.rotation.y * 180) / Math.PI,
      })
    }
    return (
      <>
        <group
          ref={group}
          position={tuple(stand.position)}
          rotation={[0, radians(stand.yaw), 0]}
          onClick={(event) => {
            event.stopPropagation()
            select({ kind: 'stand', id: stand.id })
          }}
        >
          <mesh position={[0, stand.height / 2, 0]} castShadow>
            <cylinderGeometry args={[0.022, 0.025, stand.height, 12]} />
            <meshStandardMaterial
              color={selected ? '#7091c8' : '#81909f'}
              metalness={0.55}
              roughness={0.5}
            />
          </mesh>
          <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.31, 0.05, 0.31]} />
            <meshStandardMaterial color="#788697" roughness={0.6} metalness={0.3} />
          </mesh>
          {showLabels && selected ? (
            <SceneLabel id={stand.id} position={[0, stand.height / 2, 0.1]} />
          ) : null}
        </group>
        {scanners
          .filter((scanner) => scanner.mountId === stand.id)
          .map((scanner) => (
            <MountArm
              key={scanner.id}
              stand={stand}
              position={resolveAssembly(scanner, [stand]).mountPosition}
            />
          ))}
        {selected && transformMode !== 'inspect' ? (
          <TransformControls
            object={group}
            mode={transformMode}
            showX={transformMode !== 'rotate'}
            showZ={transformMode !== 'rotate'}
            size={0.75}
            translationSnap={snapEnabled ? translationStep : null}
            rotationSnap={snapEnabled ? radians(rotationStep) : null}
            onMouseDown={() => {
              dragging.current = true
              useSceneStore.getState().setTransformDragging(true)
              beginHistoryGroup()
            }}
            onObjectChange={commit}
            onMouseUp={() => {
              commit()
              dragging.current = false
              endHistoryGroup()
              useSceneStore.getState().setTransformDragging(false)
            }}
          />
        ) : null}
      </>
    )
  },
  (previous, next) =>
    previous.stand === next.stand &&
    previous.scanners.filter((scanner) => scanner.mountId === previous.stand.id).length ===
      next.scanners.filter((scanner) => scanner.mountId === next.stand.id).length &&
    previous.scanners
      .filter((scanner) => scanner.mountId === previous.stand.id)
      .every(
        (scanner, index) =>
          scanner === next.scanners.filter((item) => item.mountId === next.stand.id)[index],
      ),
)
function MountArm({ stand, position }: { stand: Stand; position: Scanner['position'] }) {
  return (
    <Line
      points={[
        [stand.position.x, stand.position.y + stand.height, stand.position.z],
        tuple(position),
      ]}
      color="#788697"
      lineWidth={3}
    />
  )
}

function PreviewCamera({
  scanner,
  geometry,
}: {
  scanner: Scanner & CameraIntrinsics
  geometry: SceneGeometry
}) {
  const { camera, invalidate } = useThree()
  useEffect(() => {
    if (!(camera instanceof ThreePerspectiveCamera)) return
    // Keep the calibrated H/V projection when R3F resizes the canvas.
    camera.manual = true
    camera.position.set(...tuple(scanner.position))
    camera.rotation.set(radians(scanner.pitch), radians(scanner.yaw), radians(scanner.roll), 'YXZ')
    const near = 0.0001
    const far = geometry.obstacles.reduce(
      (limit, obstacle) =>
        Math.max(
          limit,
          Math.hypot(
            obstacle.center.x - scanner.position.x,
            obstacle.center.y - scanner.position.y,
            obstacle.center.z - scanner.position.z,
          ) +
            Math.hypot(obstacle.size.x, obstacle.size.y, obstacle.size.z) / 2 +
            1,
        ),
      1,
    )
    const h = near * Math.tan(radians(scanner.verticalFov / 2)),
      w = near * Math.tan(radians(scanner.horizontalFov / 2))
    camera.projectionMatrix.makePerspective(-w, w, h, -h, near, far)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    camera.updateMatrixWorld()
    invalidate()
  }, [camera, scanner, geometry, invalidate])
  return null
}

const ScannerFrustum = memo(function ScannerFrustum({
  scanner,
  selected,
}: {
  scanner: Scanner
  selected: boolean
}) {
  const calibrated = useMemo(() => calibrateScanner(scanner), [scanner])
  return calibrated ? <FrustumMesh scanner={calibrated} selected={selected} /> : null
})

export function ScannerPreview({
  scanner,
  config,
  geometry,
  results,
  embedded = false,
}: {
  scanner: Scanner & CameraIntrinsics
  config: SceneConfig
  geometry: SceneGeometry
  results: PairResult[]
  embedded?: boolean
}) {
  const [contextLost, setContextLost] = useState(false)
  const captureRef = useRef<FrameCapture | null>(null)
  const [captureReady, setCaptureReady] = useState(false)
  const decoderRef = useRef<VirtualBarcodeDecoder | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [decodeError, setDecodeError] = useState<string | null>(null)
  const [capturedFrame, setCapturedFrame] = useState<string | null>(null)
  const sourceKey = useMemo(() => decoderSourceKey(config, scanner.id), [config, scanner.id])
  const activeSource = useRef(sourceKey)
  activeSource.current = sourceKey
  const savedReports = useDecoderReports((state) => state.reports)
  const storageAvailable = useDecoderReports((state) => state.storageAvailable)
  const currentReport = savedReports.find(
    (report) => report.scannerId === scanner.id && report.sourceKey === sourceKey,
  )
  const report =
    currentReport ?? [...savedReports].reverse().find((item) => item.scannerId === scanner.id)
  useEffect(() => {
    activeSource.current = sourceKey
    decoderRef.current?.dispose()
    setBusy(false)
    setDecodeError(null)
    setCapturedFrame(null)
    return () => {
      activeSource.current = ''
      decoderRef.current?.dispose()
    }
  }, [sourceKey])
  useEffect(() => {
    const dialog = dialogRef.current
    if (!embedded && dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [embedded])
  const decode = async () => {
    if (!captureRef.current || busy) return
    const capturedSource = sourceKey
    setBusy(true)
    setDecodeError(null)
    try {
      const frame = captureRef.current()
      setCapturedFrame(rasterDataUrl(frame))
      const decoder = new VirtualBarcodeDecoder()
      decoderRef.current?.dispose()
      decoderRef.current = decoder
      const result = await decoder.decode(frame)
      if (activeSource.current !== capturedSource) return
      const report = createDecoderReport(
        config,
        scanner.id,
        result,
        results.filter((pair) => pair.scannerId === scanner.id),
      )
      useDecoderReports.getState().persistReport(report)
    } catch (error) {
      if (
        activeSource.current === capturedSource &&
        !(error instanceof DOMException && error.name === 'AbortError')
      )
        setDecodeError(error instanceof Error ? error.message : 'Не удалось распознать кадр')
    } finally {
      if (activeSource.current === capturedSource) setBusy(false)
    }
  }
  const [initFailed, setInitFailed] = useState(false)
  const rendererFailed = useCallback(() => setInitFailed(true), [])
  const createRenderer = useRendererFactory(rendererFailed)
  const onContextLost = useCallback(() => setContextLost(true), [])
  const onContextRestored = useCallback(() => setContextLost(false), [])
  const ownResults = results.filter((result) => result.scannerId === scanner.id)
  const [selectedTarget, setSelectedTarget] = useState<{
    scannerId: string
    barcodeId: string
  } | null>(null)
  const frameResults = ownResults.filter(
    (result) =>
      result.visibleSamples > 0 &&
      (result.geometry.status === 'VISIBLE' || result.geometry.status === 'PARTIALLY_VISIBLE') &&
      result.inFrame &&
      (result.projectedFramePolygon?.length ?? 0) >= 3,
  )
  const activeTarget =
    frameResults.find(
      (result) =>
        selectedTarget?.scannerId === scanner.id && result.barcodeId === selectedTarget.barcodeId,
    ) ?? frameResults[0]
  const targetName = (pair: PairResult) =>
    `${config.containers.items.find((container) => container.id === pair.containerId)?.name ?? pair.containerId} · ${BARCODE_SIDE_NAMES[pair.side]}`
  const annotationSize = Math.min(scanner.resolutionWidth * 0.035, scanner.resolutionHeight * 0.09)
  const close = useSceneStore((state) => state.toggle)
  const coverage = summarize(
    ownResults,
    config.containers.items,
    config.criteria.redundancyTarget,
    config.criteria.coverageMode,
  )
  const content = (
    <div
      className={`scanner-preview ${embedded ? 'embedded-preview' : 'scanner-preview-modal'}`}
      data-testid="scanner-preview"
    >
      <div className="preview-title">
        <Camera size={13} />
        <strong>{scanner.name}</strong>
        <span>{scanner.fovSource === 'table' ? 'Огибающая таблицы' : 'Вид сканера'}</span>
        {!embedded ? (
          <button aria-label="Закрыть вид сканера" onClick={() => close('showPreview')}>
            <X size={13} />
          </button>
        ) : null}
      </div>
      <div
        className="preview-image"
        style={{
          aspectRatio: `${scanner.resolutionWidth} / ${scanner.resolutionHeight}`,
          width: `min(100%, ${((embedded ? 30 : 54) * scanner.resolutionWidth) / scanner.resolutionHeight}vh)`,
        }}
      >
        {initFailed ? (
          <div className="scene-context-error" role="alert">
            WebGL недоступен. Проверьте аппаратное ускорение браузера.
          </div>
        ) : (
          <SceneErrorBoundary>
            <Canvas
              dpr={1}
              frameloop="demand"
              camera={{ near: 0.035, far: 50 }}
              gl={createRenderer}
            >
              <color attach="background" args={['#e3e7ed']} />
              <SceneLighting />
              <Ground config={config} grid={false} />
              <SceneObjects config={config} geometry={geometry} scannerView />
              <PreviewHardware config={config} geometry={geometry} scannerId={scanner.id} />
              <PreviewCamera scanner={scanner} geometry={geometry} />
              <FrameCaptureBridge
                width={scanner.resolutionWidth}
                height={scanner.resolutionHeight}
                captureRef={captureRef}
                onReady={setCaptureReady}
              />
              <ContextMonitor onLost={onContextLost} onRestored={onContextRestored} />
            </Canvas>
          </SceneErrorBoundary>
        )}
        {contextLost ? (
          <div className="scene-context-error" role="alert">
            Контекст WebGL потерян. Ожидается восстановление.
          </div>
        ) : null}
        {capturedFrame ? (
          <img
            className="decoder-captured-image"
            src={capturedFrame}
            alt="Растровый кадр, переданный виртуальному декодеру"
          />
        ) : null}
        <svg
          className="preview-frames"
          viewBox={`0 0 ${scanner.resolutionWidth} ${scanner.resolutionHeight}`}
          aria-label="Рамки кодов в поле зрения"
          preserveAspectRatio="xMidYMid meet"
        >
          {currentReport?.detections.map((detection, index) =>
            detection.corners.length === 4 ? (
              <polygon
                key={`decoded-${index}`}
                className="decoder-detection-frame"
                points={detection.corners.map((point) => `${point.x},${point.y}`).join(' ')}
                strokeWidth={scanner.resolutionWidth * 0.003}
              >
                <title>
                  {detection.value}
                  {detection.inverted ? ' · программная инверсия' : ''}
                </title>
              </polygon>
            ) : null,
          )}
          {frameResults.map((result) => (
            <g key={result.barcodeId}>
              <polygon
                points={result
                  .projectedFramePolygon!.map((point) => `${point.x},${point.y}`)
                  .join(' ')}
                fill="none"
                stroke={COVERAGE_STYLES[geometryVisualStatus(result)].color}
                strokeWidth={scanner.resolutionWidth * 0.0025}
              />
              {result.barcodeId === activeTarget?.barcodeId ? (
                <text
                  x={Math.max(
                    4,
                    Math.min(scanner.resolutionWidth * 0.2, result.projectedFramePolygon![0]!.x),
                  )}
                  y={Math.max(
                    annotationSize * 1.1,
                    Math.min(
                      scanner.resolutionHeight * 0.8,
                      result.projectedFramePolygon![0]!.y - 5,
                    ),
                  )}
                  fill="#172b3b"
                  stroke="#fff"
                  strokeWidth={annotationSize * 0.2}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize={annotationSize}
                  fontFamily="monospace"
                  fontWeight="700"
                >
                  <tspan
                    x={Math.max(
                      4,
                      Math.min(scanner.resolutionWidth * 0.2, result.projectedFramePolygon![0]!.x),
                    )}
                  >
                    {COVERAGE_STYLES[pairVisualStatus(result)].icon} {targetName(result)}
                  </tspan>
                  <tspan
                    x={Math.max(
                      4,
                      Math.min(scanner.resolutionWidth * 0.2, result.projectedFramePolygon![0]!.x),
                    )}
                    dy="1.15em"
                  >
                    {result.projectedCorners.length === 4
                      ? `${result.pixelWidth.toFixed(0)}×${result.pixelHeight.toFixed(0)} px · ${result.pixelsPerModule.toFixed(2)} PPM`
                      : '—'}
                  </tspan>
                </text>
              ) : null}
            </g>
          ))}
        </svg>
        <span className="preview-crosshair" aria-hidden="true">
          +
        </span>
      </div>
      <div className="preview-footer">
        <span>
          <span className="live-dot" />
          {coverage.covered} / {coverage.total} подтверждено
        </span>
        <span>
          <span className="preview-image-meta">
            {scanner.resolutionWidth} × {scanner.resolutionHeight} px
          </span>
          <span>
            {scanner.horizontalFov.toFixed(1)}° × {scanner.verticalFov.toFixed(1)}°
          </span>
        </span>
      </div>
      <DecoderPanel
        config={config}
        report={report}
        stale={!!report && !currentReport}
        busy={busy}
        error={decodeError}
        disabled={contextLost || initFailed || !captureReady}
        storageAvailable={storageAvailable}
        onDecode={() => void decode()}
      />
      <details className="preview-pair-details" open={embedded}>
        <summary>Коды в кадре · размер, PPM и причины</summary>
        <div>
          {frameResults.map((pair) => (
            <p key={pair.barcodeId}>
              <button
                type="button"
                className="preview-target-button"
                disabled={(pair.projectedFramePolygon?.length ?? 0) < 3}
                aria-pressed={activeTarget?.barcodeId === pair.barcodeId}
                onClick={() =>
                  setSelectedTarget({ scannerId: scanner.id, barcodeId: pair.barcodeId })
                }
              >
                {COVERAGE_STYLES[pairVisualStatus(pair)].icon} {targetName(pair)} ·{' '}
                {COVERAGE_STYLES[pairVisualStatus(pair)].label}
              </button>
              <span>
                {pair.projectedCorners.length === 4 ? (
                  <>
                    {pair.pixelWidth.toFixed(0)} × {pair.pixelHeight.toFixed(0)} px ·{' '}
                    {pair.pixelsPerModule.toFixed(2)} px/мод.
                    {pair.ppmThresholdAssumed ? ' · порог — допущение' : ''}
                  </>
                ) : (
                  'Размер и PPM не рассчитаны'
                )}
              </span>
              <small>{pair.reason}</small>
            </p>
          ))}
        </div>
      </details>
      <details className="preview-pair-details">
        <summary>Недоступные цели · {ownResults.length - frameResults.length}</summary>
        <div>
          {ownResults
            .filter((pair) => !frameResults.includes(pair))
            .map((pair) => (
              <p key={pair.barcodeId}>
                <strong>
                  {COVERAGE_STYLES[pairVisualStatus(pair)].icon} {targetName(pair)}
                </strong>
                <small>
                  {pair.reason} · расстояние {(pair.distance * 1000).toFixed(0)} мм
                </small>
              </p>
            ))}
        </div>
      </details>
    </div>
  )
  return embedded ? (
    content
  ) : (
    <dialog
      ref={dialogRef}
      className="scanner-preview-dialog"
      aria-label={`Вид глазами сканера ${scanner.name}`}
      onCancel={(event) => {
        event.preventDefault()
        close('showPreview')
      }}
    >
      {content}
    </dialog>
  )
}

export function SceneViewport({
  config,
  results,
  analysis,
  mode,
  onModeChange,
  analysisScannerId,
  previewScannerId,
}: {
  config: SceneConfig
  results: PairResult[]
  analysis: CoverageAnalysis
  mode: CoverageAnalysisMode
  onModeChange: (mode: CoverageAnalysisMode) => void
  analysisScannerId: string | null
  previewScannerId: string | null
}) {
  const {
    selection,
    select,
    view,
    setView,
    showGrid,
    showFrustums,
    showLabels,
    showPreview,
    toggle,
    transformMode,
    setTransformMode,
    frustumMode,
    pairSelection,
  } = useSceneStore(
    useShallow((state) => ({
      selection: state.selection,
      select: state.select,
      view: state.view,
      setView: state.setView,
      showGrid: state.showGrid,
      showFrustums: state.showFrustums,
      showLabels: state.showLabels,
      showPreview: state.showPreview,
      toggle: state.toggle,
      transformMode: state.transformMode,
      setTransformMode: state.setTransformMode,
      frustumMode: state.frustumMode,
      pairSelection: state.pairSelection,
    })),
  )
  const [assessmentMode, setAssessmentMode] = useState<'readability' | 'visibility'>('readability')
  const [reset, setReset] = useState(0)
  const cameraRevision = useSceneStore((state) => state.cameraRevision)
  const labelMode = useSceneStore((state) => state.labelMode)
  const [ready, setReady] = useState(false)
  const [contextLost, setContextLost] = useState(false)
  const [initFailed, setInitFailed] = useState(false)
  const rendererFailed = useCallback(() => {
    setReady(false)
    setInitFailed(true)
  }, [])
  const createRenderer = useRendererFactory(rendererFailed)
  const onContextLost = useCallback(() => {
    setReady(false)
    setContextLost(true)
  }, [])
  const onContextRestored = useCallback(() => {
    setContextLost(false)
    setReady(true)
  }, [])
  const [canvasGeneration, setCanvasGeneration] = useState(0)
  const [quality, setQuality] = useState<Quality>('auto')
  const [automaticQuality, setAutomaticQuality] = useState<RenderQuality>('medium')
  const renderQuality = quality === 'auto' ? automaticQuality : quality
  const pixelRatio = { low: 0.75, medium: 1, high: 1.5 }[renderQuality]
  const [showLines, setShowLines] = useState(true)
  const [hoveredBarcode, setHoveredBarcode] = useState<string | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const selectGeometry = useMemo(createGeometrySelector, [])
  const geometry = selectGeometry(config)
  const resolvedCache = useRef(
    new Map<string, { scanner: Scanner; stand: Stand | undefined; resolved: Scanner }>(),
  )
  const scanners = useMemo(() => {
    const cache = resolvedCache.current
    const next = new Map<
      string,
      { scanner: Scanner; stand: Stand | undefined; resolved: Scanner }
    >()
    const resolved = config.scanners.map((scanner) => {
      const stand = config.stands.find((item) => item.id === scanner.mountId)
      const previous = cache.get(scanner.id)
      const item =
        previous && previous.scanner === scanner && previous.stand === stand
          ? previous
          : { scanner, stand, resolved: resolveScanner(scanner, config.stands) }
      next.set(scanner.id, item)
      return item.resolved
    })
    resolvedCache.current = next
    return resolved
  }, [config.scanners, config.stands])
  const scanner = scanners.find((item) => item.id === analysisScannerId)
  const previewScanner = scanners.find((item) => item.id === previewScannerId)
  const scannerResults = useMemo(
    () =>
      new Map(
        results
          .filter((pair) => pair.scannerId === analysisScannerId)
          .map((pair) => [pair.barcodeId, pair]),
      ),
    [results, analysisScannerId],
  )
  const calibrated = useMemo(
    () => (previewScanner ? calibrateCamera(previewScanner) : null),
    [previewScanner],
  )
  const hoveredPair = hoveredBarcode ? analysis.bestByBarcode.get(hoveredBarcode) : undefined
  const hoveredScanner = scanners.find((item) => item.id === hoveredPair?.scannerId)
  const viewLabels = { perspective: 'Перспектива', top: 'Сверху', side: 'Сбоку', front: 'Спереди' }
  return (
    <section className="viewport-section" aria-label="Интерактивная 3D-сцена" ref={viewport}>
      <div className="viewport-toolbar">
        <IconButton
          icon={MousePointer2}
          label="Выбор объектов"
          active={transformMode === 'inspect'}
          onClick={() => setTransformMode('inspect')}
        />
        <IconButton
          icon={Grid2X2}
          label="Сетка площадки"
          active={showGrid}
          onClick={() => toggle('showGrid')}
        />
        <div className="toolbar-view-label">
          <Box size={14} />
          {viewLabels[view]}
          <ChevronDown size={12} />
          <select
            aria-label="Ракурс камеры"
            value={view}
            onChange={(event) => setView(event.target.value as CameraView)}
          >
            <option value="perspective">Перспектива</option>
            <option value="top">Сверху</option>
            <option value="side">Сбоку</option>
            <option value="front">Спереди</option>
          </select>
        </div>
        <div className="toolbar-divider" />
        <IconButton
          icon={Focus}
          label="Вписать сцену"
          onClick={() => setReset((value) => value + 1)}
        />
        <IconButton
          icon={Maximize}
          label="Полный экран сцены"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen()
            else
              void viewport.current
                ?.requestFullscreen()
                .catch(() =>
                  useSceneStore.getState().notify('Браузер не разрешил полноэкранный режим.'),
                )
          }}
        />
      </div>
      <div className="analysis-controls">
        <div className="assessment-switch" role="group" aria-label="Видимость или считываемость">
          <button
            aria-pressed={assessmentMode === 'readability'}
            onClick={() => setAssessmentMode('readability')}
          >
            Считываемость
          </button>
          <button
            aria-pressed={assessmentMode === 'visibility'}
            title="Геометрическая доступность маркировки"
            onClick={() => setAssessmentMode('visibility')}
          >
            Видимость
          </button>
        </div>
        <label className="analysis-mode">
          Анализ:{' '}
          <select
            aria-label="Режим анализа покрытия"
            value={mode}
            onChange={(event) => onModeChange(event.target.value as CoverageAnalysisMode)}
          >
            <option value="all">Все активные сканеры</option>
            <option value="selected">Только выбранный сканер</option>
          </select>
        </label>
        <label className="analysis-lines">
          <input
            type="checkbox"
            checked={showLines}
            onChange={(event) => setShowLines(event.target.checked)}
          />{' '}
          Линии к этикеткам
        </label>
        <details className="action-menu display-settings">
          <summary>
            Отображение <ChevronDown size={12} />
          </summary>
          <div>
            <label>
              Поля зрения{' '}
              <select
                aria-label="Режим полей зрения"
                title="Поля зрения"
                value={frustumMode}
                onChange={(event) => {
                  const mode = event.target.value
                  if (mode === 'all' || mode === 'selected' || mode === 'hidden')
                    useSceneStore.getState().setFrustumMode(mode)
                }}
              >
                <option value="selected">FOV: выбранный</option>
                <option value="all">FOV: все</option>
                <option value="hidden">FOV: скрыть</option>
              </select>
            </label>
            <label>
              Метки объектов
              <select
                aria-label="Режим меток"
                title="Метки объектов"
                value={labelMode}
                onChange={(event) => {
                  const mode = event.target.value
                  if (mode === 'compact' || mode === 'selected' || mode === 'hidden')
                    useSceneStore.getState().setLabelMode(mode)
                }}
              >
                <option value="compact">Метки: компактно</option>
                <option value="selected">Метки: выбранные</option>
                <option value="hidden">Метки: скрыть</option>
              </select>
            </label>
            <label className="analysis-mode">
              Качество:{' '}
              <select
                aria-label="Качество визуализации"
                value={quality}
                onChange={(event) => setQuality(event.target.value as Quality)}
              >
                <option value="auto">Автоматическое</option>
                <option value="low">Низкое</option>
                <option value="medium">Среднее</option>
                <option value="high">Высокое</option>
              </select>
            </label>
          </div>
        </details>
        <button
          className="analysis-preview-button"
          disabled={!previewScanner}
          onClick={() => {
            if (!showPreview) toggle('showPreview')
          }}
        >
          Посмотреть кадр
        </button>
      </div>
      {assessmentMode === 'visibility' && (
        <p className="visibility-mode-note">
          Рамка показывает только геометрическую доступность. Расчётная пригодность — в таблице
          покрытия.
        </p>
      )}
      <div className="scene-canvas">
        {!initFailed ? (
          <SceneErrorBoundary
            key={canvasGeneration}
            onRetry={() => {
              setReady(false)
              setCanvasGeneration((value) => value + 1)
            }}
          >
            <Canvas
              key={canvasGeneration}
              onPointerMissed={(event) => {
                if (event.type === 'click') select({ kind: 'none' })
              }}
              shadows={renderQuality === 'high'}
              frameloop="demand"
              dpr={Math.min(window.devicePixelRatio || 1, pixelRatio)}
              gl={createRenderer}
              camera={{ position: [5.4, 4.1, 6.6], fov: 41 }}
            >
              <color attach="background" args={['#eff2f7']} />
              <fog attach="fog" args={['#eff2f7', 14, 30]} />
              <SceneLighting shadows={renderQuality === 'high'} />
              <Ground config={config} grid={showGrid} />
              <SceneObjects
                assessmentMode={assessmentMode}
                config={config}
                geometry={geometry}
                bestByBarcode={analysis.bestByBarcode}
                geometryByBarcode={analysis.bestGeometryByBarcode}
                onBarcodeHover={setHoveredBarcode}
                selection={
                  pairSelection ? { kind: 'barcode', id: pairSelection.barcodeId } : selection
                }
                labels={showLabels && labelMode === 'selected'}
                labelMode={showLabels ? labelMode : 'hidden'}
                onSelect={select}
              />
              {showLines && scanner
                ? geometry.barcodes.map((barcode) => {
                    const pair = scannerResults.get(barcode.id)
                    if (!pair || pair.geometry.status !== 'VISIBLE') return null
                    const status = pairVisualStatus(pair)
                    if (status === 'unavailable' || status === 'outside') return null
                    const style = COVERAGE_STYLES[status]
                    return (
                      <group key={barcode.id} name={`coverage:${scanner.id}:${barcode.id}`}>
                        <Line
                          points={[
                            tuple(scanner.position),
                            tuple(add(barcode.center, scale(barcode.normal, 0.006))),
                          ]}
                          color={style.color}
                          lineWidth={1.5}
                          dashed={status === 'fail' || status === 'review'}
                          dashSize={0.07}
                          gapSize={0.045}
                          raycast={() => null}
                        />
                      </group>
                    )
                  })
                : null}
              {config.stands.map((stand) => (
                <StandNode key={stand.id} stand={stand} scanners={scanners} />
              ))}
              {config.scanners.map((scanner) => (
                <ScannerNode
                  key={scanner.id}
                  scanner={scanner}
                  result={
                    results.find((pair) => pair.scannerId === scanner.id && pair.eligible) ??
                    results.find(
                      (pair) => pair.scannerId === scanner.id && pair.verdict === 'UNKNOWN',
                    ) ??
                    results.find((pair) => pair.scannerId === scanner.id)
                  }
                />
              ))}
              {showFrustums
                ? scanners
                    .filter(
                      (scanner) =>
                        scanner.showFrustum &&
                        (frustumMode !== 'selected' ||
                          (selection.kind === 'scanner' && selection.id === scanner.id)),
                    )
                    .map((scanner) => (
                      <ScannerFrustum
                        key={scanner.id}
                        scanner={scanner}
                        selected={selection.kind === 'scanner' && selection.id === scanner.id}
                      />
                    ))
                : null}
              <CameraRig
                key={`${view}-${reset}-${cameraRevision}`}
                view={view}
                geometry={geometry}
                scanners={scanners}
              />
              <GizmoHelper alignment="bottom-left" margin={[48, 48]}>
                <GizmoViewport axisColors={['#ce797a', '#74a788', '#648bd2']} labelColor="#fff" />
              </GizmoHelper>
              <Runtime ready={() => setReady(true)} />
              <ContextMonitor onLost={onContextLost} onRestored={onContextRestored} />
              <AdaptiveQuality enabled={quality === 'auto'} onChange={setAutomaticQuality} />
            </Canvas>
          </SceneErrorBoundary>
        ) : (
          <div className="scene-context-error" role="alert">
            <strong>WebGL недоступен. Проверьте аппаратное ускорение браузера.</strong>
            <span>Параметры и результаты расчёта доступны.</span>
            <button
              type="button"
              onClick={() => {
                setInitFailed(false)
                setCanvasGeneration((value) => value + 1)
              }}
            >
              Повторить запуск
            </button>
          </div>
        )}
        {contextLost ? (
          <div className="scene-context-error" role="alert">
            <strong>Контекст WebGL потерян</strong>
            <span>
              Ожидается восстановление браузером. Параметры и результаты расчёта сохранены.
            </span>
            <button
              type="button"
              onClick={() => {
                setContextLost(false)
                setCanvasGeneration((value) => value + 1)
              }}
            >
              Перезапустить 3D-сцену
            </button>
          </div>
        ) : null}
      </div>
      {hoveredBarcode ? (
        <div className="analysis-tooltip" role="status">
          <strong>
            {hoveredPair?.containerId} / {hoveredPair ? BARCODE_SIDE_NAMES[hoveredPair.side] : ''} ·{' '}
            {COVERAGE_STYLES[pairVisualStatus(hoveredPair)].label}
          </strong>
          <span>
            {hoveredScanner
              ? `${hoveredScanner.id} · ${hoveredScanner.model}`
              : 'Нет результата сканера'}
          </span>
          {hoveredPair ? (
            <span>
              Дистанция {(hoveredPair.distance * 1000).toFixed(0)} мм
              {hoveredPair.projectedCorners.length === 4
                ? ` · ${hoveredPair.pixelsPerModule.toFixed(2)} PPM (${hoveredPair.checks?.find((check) => check.id === 'ppm')?.status === 'NOT_APPLICABLE' ? 'оценка по карте чтения' : `порог ${hoveredPair.ppmThreshold}`})`
                : ''}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="scene-topline">
        <span className="scene-live-badge" data-testid={ready ? 'scene-ready' : undefined}>
          <span className="live-dot" />
          {ready
            ? '3D-сцена'
            : initFailed || contextLost
              ? '3D-сцена недоступна'
              : 'Загрузка сцены'}
        </span>
        <span className="scene-coordinate">
          X / Y / Z <span>·</span> мм
        </span>
      </div>
      {showPreview && calibrated ? (
        <ScannerPreview
          scanner={calibrated}
          config={config}
          geometry={geometry}
          results={results}
        />
      ) : null}
      {showPreview && previewScanner && !calibrated ? (
        <div className="scanner-preview missing-preview" data-testid="scanner-preview">
          <button aria-label="Закрыть вид сканера" onClick={() => toggle('showPreview')}>
            <X size={13} />
          </button>
          <Camera size={20} />
          <strong>Нет калибровки камеры</strong>
          <p>Задайте разрешение матрицы и поле зрения выбранного сканера.</p>
        </div>
      ) : null}
      <div className="scene-bottomline">
        <span>
          <MousePointer2 size={12} /> Вращение — ЛКМ <span className="bottom-divider">·</span>
          <Hand size={12} /> Панорама — ПКМ <span className="bottom-divider">·</span> Зум — колесо
        </span>
        <span>Шаг сетки 500 мм</span>
      </div>
    </section>
  )
}
