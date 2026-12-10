import { memo, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { Grid, Line, RoundedBox } from '@react-three/drei'
import {
  BufferGeometry,
  Float32BufferAttribute,
  DoubleSide,
  Color,
  InstancedMesh,
  Object3D,
  Vector3,
  type Sprite,
  type Group,
} from 'three'
import type { SceneConfig, Scanner, Selection, Barcode, CalibratedScanner } from '../types/config'
import {
  barcodeIndicatorLayout,
  bracketArmGeometry,
  scannerHousing,
  type BarcodeGeometry,
  type SceneGeometry,
} from '../engine/geometry'
import type { PairResult } from '../engine/visibility'
import { COVERAGE_STYLES, pairVisualStatus, geometryVisualStatus } from '../engine/coverageAnalysis'
import { opticalOffsetFor, resolveAssembly } from '../engine/mounts'
import { radians, tuple } from '../engine/math'
import {
  analysisLabelTexture,
  coverageIconTexture,
  barcodeTexture,
  containerPanelTexture,
  floorTexture,
  sceneLabelTexture,
} from './textures'

type ObjectProps = {
  config: SceneConfig
  geometry: SceneGeometry
  selection?: Selection
  labels?: boolean
  labelMode?: 'compact' | 'selected' | 'hidden'
  onSelect?: (selection: Selection) => void
  scannerView?: boolean
  assessmentMode?: 'readability' | 'visibility'
  bestByBarcode?: ReadonlyMap<string, PairResult>
  geometryByBarcode?: ReadonlyMap<string, PairResult>
  onBarcodeHover?: (id: string | null) => void
}

export const SceneLighting = memo(function SceneLighting({
  shadows = false,
}: {
  shadows?: boolean
}) {
  return (
    <>
      <ambientLight intensity={1.35} />
      <hemisphereLight args={['#f5f8ff', '#abb4bd', 1]} />
      <directionalLight
        position={[4, 8, 4]}
        intensity={2.2}
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-5, 4, -2]} intensity={0.75} />
    </>
  )
})

export const Ground = memo(
  function Ground({ config, grid }: { config: SceneConfig; grid: boolean }) {
    const texture = useMemo(floorTexture, [])
    useEffect(() => () => texture.dispose(), [texture])
    const w = config.scene.stopWidth / 2,
      d = config.scene.stopDepth / 2
    const centerZ = -0.75
    return (
      <>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.012, 0]}>
          <planeGeometry args={[config.scene.floorSize, config.scene.floorSize]} />
          <meshStandardMaterial color="#e9edf3" roughness={1} />
        </mesh>
        {grid ? (
          <Grid
            position={[0, -0.003, 0]}
            args={[config.scene.floorSize, config.scene.floorSize]}
            cellSize={0.5}
            sectionSize={1}
            cellThickness={0.45}
            sectionThickness={0.65}
            cellColor="#b8c5d6"
            sectionColor="#afbdd0"
            fadeDistance={16}
            fadeStrength={1.2}
          />
        ) : null}
        <Line
          points={[
            [-w, 0.008, centerZ - d],
            [-w, 0.008, centerZ + d],
            [w, 0.008, centerZ + d],
            [w, 0.008, centerZ - d],
            [-w, 0.008, centerZ - d],
          ]}
          color="#c6aa58"
          lineWidth={2}
          dashed
          dashSize={0.14}
          gapSize={0.1}
        />
        {[
          [-w, centerZ - d],
          [w, centerZ - d],
          [-w, centerZ + d],
          [w, centerZ + d],
        ].map(([x, z], index) => (
          <group key={index}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[x!, 0.01, z!]}>
              <planeGeometry args={[0.14, 0.14]} />
              <meshBasicMaterial color="#d5b454" transparent opacity={0.8} />
            </mesh>
          </group>
        ))}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.011, centerZ + d - 0.16]}>
          <planeGeometry args={[1.15, 0.18]} />
          <meshBasicMaterial map={texture} transparent depthWrite={false} />
        </mesh>
      </>
    )
  },
  (previous, next) => previous.config.scene === next.config.scene && previous.grid === next.grid,
)

const ContainerMesh = memo(function ContainerMesh({
  box,
  selected,
  labels,
  onSelect,
  panelTexture,
}: {
  box: SceneGeometry['containers'][number]
  selected: boolean
  labels?: boolean
  onSelect?: ObjectProps['onSelect']
  panelTexture: ReturnType<typeof containerPanelTexture>
}) {
  const { x: w, y: h, z: d } = box.size
  return (
    <group
      position={tuple(box.center)}
      rotation={[0, radians(box.yaw), 0]}
      onClick={(event) => {
        if (onSelect) {
          event.stopPropagation()
          onSelect({ kind: 'container', id: box.id })
        }
      }}
    >
      <RoundedBox args={[w, h - 0.008, d]} radius={0.012} smoothness={2} castShadow receiveShadow>
        <meshStandardMaterial
          color={selected ? '#a4b2c0' : '#a9b2b9'}
          roughness={0.72}
          metalness={0.04}
        />
      </RoundedBox>
      {[-1, 1].map((side) => (
        <group key={`panels-${side}`}>
          <mesh position={[0, 0, side * (d / 2 + 0.001)]} rotation={[0, side < 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[w * 0.94, h * 0.76]} />
            <meshStandardMaterial map={panelTexture} roughness={0.85} />
          </mesh>
          <mesh position={[side * (w / 2 + 0.001), 0, 0]} rotation={[0, (side * Math.PI) / 2, 0]}>
            <planeGeometry args={[d * 0.92, h * 0.76]} />
            <meshStandardMaterial map={panelTexture} roughness={0.85} />
          </mesh>
        </group>
      ))}
      <ContainerDetails width={w} height={h} depth={d} />
      {labels ? <SceneLabel id={box.id} position={[-w / 2 - 0.13, h * 0.1, d / 2]} /> : null}
    </group>
  )
})

function ContainerDetails({
  width: w,
  height: h,
  depth: d,
}: {
  width: number
  height: number
  depth: number
}) {
  const mesh = useRef<InstancedMesh>(null!)
  const details = useMemo(() => {
    const items: {
      position: [number, number, number]
      size: [number, number, number]
      color: string
    }[] = []
    const add = (
      position: [number, number, number],
      size: [number, number, number],
      color: string,
    ) => items.push({ position, size, color })
    for (const side of [-1, 1])
      for (const end of [-1, 1]) {
        add([side * (w / 2 - 0.025), 0, end * (d / 2 - 0.025)], [0.06, h, 0.06], '#89969f')
        add([side * w * 0.38, -h / 2 + 0.03, end * d * 0.36], [w * 0.13, 0.06, d * 0.17], '#7b8993')
      }
    for (const y of [h / 2 - 0.026, -h / 2 + 0.026]) {
      for (const z of [d / 2 + 0.008, -d / 2 - 0.008])
        add([0, y, z], [w + 0.018, 0.037, 0.022], '#87939f')
      for (const x of [w / 2 + 0.008, -w / 2 - 0.008])
        add([x, y, 0], [0.022, 0.037, d + 0.018], '#87939f')
    }
    for (const factor of [-0.41, -0.25, 0.25, 0.41])
      for (const side of [-1, 1])
        add([factor * w, 0, side * (d / 2 + 0.008)], [0.018, h - 0.1, 0.016], '#949fa9')
    for (const factor of [-0.28, 0.28])
      for (const side of [-1, 1])
        add([side * (w / 2 + 0.008), 0, factor * d], [0.016, h - 0.1, 0.018], '#949fa9')
    for (const side of [-1, 1])
      add([side * (w / 2 + 0.01), h * 0.27, 0], [0.012, 0.036, d * 0.24], '#6e7c89')
    return items
  }, [w, h, d])
  useLayoutEffect(() => {
    const object = new Object3D()
    const color = new Color()
    details.forEach((detail, index) => {
      object.position.set(...detail.position)
      object.scale.set(...detail.size)
      object.updateMatrix()
      mesh.current.setMatrixAt(index, object.matrix)
      mesh.current.setColorAt(index, color.set(detail.color))
    })
    mesh.current.instanceMatrix.needsUpdate = true
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true
    mesh.current.computeBoundingSphere()
  }, [details])
  return (
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, details.length]}
      castShadow
      raycast={() => null}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.8} />
    </instancedMesh>
  )
}

export const SceneObjects = memo(
  function SceneObjects({
    config,
    geometry,
    selection,
    labels = false,
    labelMode = 'compact',
    onSelect,
    scannerView = false,
    assessmentMode = 'readability',
    bestByBarcode,
    geometryByBarcode,
    onBarcodeHover,
  }: ObjectProps) {
    const panelTexture = useMemo(containerPanelTexture, [])
    useEffect(() => () => panelTexture.dispose(), [panelTexture])
    const barcodesById = useMemo(
      () => new Map(config.barcodes.map((item) => [item.id, item])),
      [config.barcodes],
    )
    return (
      <>
        {geometry.forkliftParts.map((part) => (
          <group
            key={part.id}
            position={tuple(part.center)}
            rotation={[0, radians(part.yaw), 0]}
            onClick={(event) => {
              if (onSelect) {
                event.stopPropagation()
                onSelect({ kind: 'forklift' })
              }
            }}
          >
            {part.shape === 'wheel' ? (
              <group rotation={[0, 0, Math.PI / 2]}>
                <mesh castShadow receiveShadow>
                  <cylinderGeometry args={[part.radius, part.radius, part.size.x, 28]} />
                  <meshStandardMaterial color={part.color} roughness={0.9} />
                </mesh>
                <mesh>
                  <cylinderGeometry
                    args={[
                      (part.radius ?? 0.25) * 0.47,
                      (part.radius ?? 0.25) * 0.47,
                      part.size.x + 0.009,
                      20,
                    ]}
                  />
                  <meshStandardMaterial color="#85909b" metalness={0.6} roughness={0.4} />
                </mesh>
                <mesh>
                  <cylinderGeometry args={[0.04, 0.04, part.size.x + 0.012, 12]} />
                  <meshStandardMaterial color="#444e5a" />
                </mesh>
              </group>
            ) : (
              <mesh castShadow receiveShadow>
                <boxGeometry args={tuple(part.size)} />
                <meshStandardMaterial color={part.color} roughness={0.65} metalness={0.15} />
              </mesh>
            )}
          </group>
        ))}
        <group
          position={[config.forklift.x, 0, config.forklift.z]}
          rotation={[0, radians(config.forklift.yaw), 0]}
        >
          <mesh position={[0, 1.22, -0.47]} rotation={[0.75, 0, 0]} castShadow>
            <torusGeometry args={[0.15, 0.022, 8, 24]} />
            <meshStandardMaterial color="#28313a" />
          </mesh>
          <mesh position={[0, 1.09, -0.52]} rotation={[0.35, 0, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 0.3, 10]} />
            <meshStandardMaterial color="#424b55" />
          </mesh>
        </group>
        {geometry.containers.map((box) => (
          <ContainerMesh
            key={box.id}
            box={box}
            panelTexture={panelTexture}
            selected={
              selection?.kind === 'containers' ||
              (selection?.kind === 'container' && selection.id === box.id)
            }
            labels={labels && selection?.kind === 'container' && selection.id === box.id}
            onSelect={onSelect}
          />
        ))}
        {geometry.barcodes.map((barcode) => {
          const result = bestByBarcode?.get(barcode.id)
          const style =
            COVERAGE_STYLES[
              assessmentMode === 'visibility'
                ? geometryVisualStatus(geometryByBarcode?.get(barcode.id) ?? result)
                : pairVisualStatus(result)
            ]
          return (
            <BarcodeMesh
              key={barcode.id}
              barcode={barcode}
              label={barcodesById.get(barcode.id)!}
              color={style.color}
              borderColor={style.color}
              icon={style.icon}
              onHover={onBarcodeHover}
              selected={selection?.kind === 'barcode' && selection.id === barcode.id}
              onSelect={onSelect}
              showBorder={
                !scannerView &&
                labelMode !== 'hidden' &&
                (labelMode === 'compact' ||
                  (selection?.kind === 'barcode' && selection.id === barcode.id))
              }
            />
          )
        })}
      </>
    )
  },
  (previous, next) =>
    previous.geometry === next.geometry &&
    previous.config.forklift === next.config.forklift &&
    previous.config.barcodes === next.config.barcodes &&
    previous.selection?.kind === next.selection?.kind &&
    (previous.selection && 'id' in previous.selection ? previous.selection.id : undefined) ===
      (next.selection && 'id' in next.selection ? next.selection.id : undefined) &&
    previous.labels === next.labels &&
    previous.labelMode === next.labelMode &&
    previous.onSelect === next.onSelect &&
    previous.scannerView === next.scannerView &&
    previous.assessmentMode === next.assessmentMode &&
    previous.bestByBarcode === next.bestByBarcode &&
    previous.geometryByBarcode === next.geometryByBarcode &&
    previous.onBarcodeHover === next.onBarcodeHover,
)

const BarcodeMesh = memo(function BarcodeMesh({
  barcode,
  label,
  color,
  borderColor,
  icon,
  onHover,
  selected,
  onSelect,
  showBorder,
}: {
  barcode: BarcodeGeometry
  label: Barcode
  color: string
  borderColor: string
  icon: string
  onHover?: (id: string | null) => void
  selected: boolean
  onSelect?: ObjectProps['onSelect']
  showBorder: boolean
}) {
  const textureKey = JSON.stringify([
    label.value,
    label.symbology,
    label.inverted,
    label.width,
    label.height,
    label.moduleWidth,
    label.quietZone,
  ])
  const texture = useMemo(() => barcodeTexture(label), [textureKey])
  const geometry = useMemo(() => {
    const value = new BufferGeometry()
    value.setAttribute('position', new Float32BufferAttribute(barcode.corners.flatMap(tuple), 3))
    value.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    value.setIndex([0, 1, 2, 0, 2, 3])
    value.computeVertexNormals()
    return value
  }, [barcode.corners])
  useEffect(() => () => texture.dispose(), [texture])
  useEffect(() => () => geometry.dispose(), [geometry])
  const overlay = useMemo(() => barcodeIndicatorLayout(barcode), [barcode])
  return (
    <group>
      <mesh
        geometry={geometry}
        onPointerOver={(event) => {
          event.stopPropagation()
          onHover?.(barcode.id)
        }}
        onPointerOut={() => onHover?.(null)}
        onClick={(event) => {
          if (onSelect) {
            event.stopPropagation()
            onSelect({ kind: 'barcode', id: barcode.id })
          }
        }}
      >
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      {showBorder ? (
        <Line
          points={[...overlay.frame.map(tuple), tuple(overlay.frame[0]!)]}
          color={borderColor}
          lineWidth={selected ? 4 : 2}
          depthTest
          raycast={() => null}
        />
      ) : null}
      {showBorder && (
        <CoverageIcon
          barcode={barcode}
          anchor={overlay.icon[2]!}
          color={color}
          icon={icon}
          onSelect={onSelect}
          onHover={onHover}
        />
      )}
    </group>
  )
})

function CoverageIcon({
  barcode,
  anchor,
  color,
  icon,
  onSelect,
  onHover,
}: {
  barcode: BarcodeGeometry
  anchor: BarcodeGeometry['center']
  color: string
  icon: string
  onSelect?: (selection: Selection) => void
  onHover?: (id: string | null) => void
}) {
  const sprite = useRef<Sprite>(null)
  const texture = useMemo(() => coverageIconTexture(icon, color), [icon, color])
  const vectors = useMemo(
    () => ({
      anchor: new Vector3(...tuple(anchor)),
      center: new Vector3(...tuple(barcode.center)),
      normal: new Vector3(...tuple(barcode.normal)),
      work: new Vector3(),
      projectedCenter: new Vector3(),
    }),
    [anchor, barcode.center, barcode.normal],
  )
  useEffect(() => () => texture.dispose(), [texture])
  useFrame(({ camera, size }) => {
    const marker = sprite.current
    if (!marker) return
    const { work, projectedCenter } = vectors
    marker.visible = work.copy(camera.position).sub(vectors.anchor).dot(vectors.normal) > 0
    if (!marker.visible) return
    const depth = -work.copy(vectors.anchor).applyMatrix4(camera.matrixWorldInverse).z
    const span =
      (2 * (camera.type === 'PerspectiveCamera' ? depth : 1)) / camera.projectionMatrix.elements[5]!
    marker.scale.setScalar((Math.max(0, span) * 17) / Math.max(1, size.height))
    work.copy(vectors.anchor).project(camera)
    projectedCenter.copy(vectors.center).project(camera)
    marker.center.set(work.x >= projectedCenter.x ? 0 : 1, work.y >= projectedCenter.y ? 0 : 1)
  })
  return (
    <sprite
      ref={sprite}
      position={tuple(anchor)}
      onPointerOver={(event) => {
        event.stopPropagation()
        onHover?.(barcode.id)
      }}
      onPointerOut={() => onHover?.(null)}
      onClick={(event) => {
        event.stopPropagation()
        onSelect?.({ kind: 'barcode', id: barcode.id })
      }}
    >
      <spriteMaterial map={texture} transparent depthTest depthWrite={false} toneMapped={false} />
    </sprite>
  )
}

export function ScannerAssembly({
  scanner,
  position,
  mountYaw = 0,
  selected = false,
  showBody = true,
  selectedPart,
  refs,
  onSelect,
}: {
  scanner: Scanner
  position: Scanner['position']
  mountYaw?: number
  selected?: boolean
  showBody?: boolean
  selectedPart?: 'mount' | 'bracket' | 'scanner'
  refs?: {
    mount: RefObject<Group>
    yaw: RefObject<Group>
    pitch: RefObject<Group>
    body: RefObject<Group>
  }
  onSelect?: (additive: boolean) => void
}) {
  const arm = useMemo(() => bracketArmGeometry(scanner.bracketOffset), [scanner.bracketOffset])
  return (
    <group
      name={`mount:${scanner.id}`}
      ref={refs?.mount}
      position={tuple(position)}
      rotation={[0, radians(mountYaw), 0]}
      onClick={(event) => {
        if (onSelect) {
          event.stopPropagation()
          onSelect(event.shiftKey)
        }
      }}
    >
      <mesh position={[0, -0.18, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.035, 16]} />
        <meshStandardMaterial
          color={selected ? '#6088bd' : '#697b8c'}
          metalness={0.65}
          roughness={0.4}
        />
      </mesh>
      <mesh position={[0, -0.105, 0]}>
        <boxGeometry args={[0.055, 0.15, 0.055]} />
        <meshStandardMaterial color="#7b8998" metalness={0.6} roughness={0.45} />
      </mesh>
      <group
        name={`bracket-yaw:${scanner.id}`}
        ref={refs?.yaw}
        rotation={[0, radians(scanner.bracketYaw), 0, 'YXZ']}
      >
        <group
          name={`bracket-pitch:${scanner.id}`}
          ref={refs?.pitch}
          rotation={[radians(scanner.bracketPitch), 0, 0, 'YXZ']}
        >
          <mesh
            position={tuple(arm.center)}
            rotation={[radians(arm.pitch ?? 0), radians(arm.yaw), 0, 'YXZ']}
          >
            <boxGeometry args={tuple(arm.size)} />
            <meshStandardMaterial
              color={selectedPart === 'bracket' ? '#e5ad4f' : '#7b8998'}
              metalness={0.6}
              roughness={0.4}
            />
          </mesh>
          <group position={tuple(scanner.bracketOffset)}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.046, 0.046, 0.23, 16]} />
              <meshStandardMaterial color="#647587" metalness={0.6} roughness={0.4} />
            </mesh>
            <group
              name={`body:${scanner.id}`}
              ref={refs?.body}
              rotation={[
                radians(scanner.pitch),
                radians(scanner.yaw),
                radians(scanner.roll),
                'YXZ',
              ]}
            >
              {showBody && (
                <ScannerBody
                  scanner={{ ...scanner, yaw: 0, pitch: 0, roll: 0 }}
                  selected={selected}
                />
              )}
              <group name={`optical:${scanner.id}`} position={tuple(opticalOffsetFor(scanner))} />
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}

export const PreviewHardware = memo(function PreviewHardware({
  config,
  geometry,
  scannerId,
}: {
  config: SceneConfig
  geometry: SceneGeometry
  scannerId: string
}) {
  return (
    <>
      {geometry.obstacles
        .filter((box) => box.id.startsWith('stand:') || box.id.startsWith('stand-base:'))
        .map((box) => (
          <mesh key={box.id} position={tuple(box.center)} rotation={[0, radians(box.yaw), 0]}>
            <boxGeometry args={tuple(box.size)} />
            <meshStandardMaterial color="#81909f" roughness={0.5} metalness={0.5} />
          </mesh>
        ))}
      {config.scanners.map((scanner) => {
        const pose = resolveAssembly(scanner, config.stands)
        return (
          <ScannerAssembly
            key={scanner.id}
            scanner={scanner}
            position={pose.mountPosition}
            mountYaw={pose.mountRotation.yaw}
            showBody={scanner.id !== scannerId}
          />
        )
      })}
    </>
  )
})

export function ScannerBody({
  scanner,
  selected = false,
}: {
  scanner: Scanner
  selected?: boolean
}) {
  const { size, center } = scannerHousing(scanner)
  const lens = opticalOffsetFor(scanner)
  const radius = Math.min(size.x, size.y) * 0.25
  const front = center.z - size.z / 2
  return (
    <group rotation={[radians(scanner.pitch), radians(scanner.yaw), radians(scanner.roll), 'YXZ']}>
      <RoundedBox
        args={tuple(size)}
        radius={Math.min(size.x, size.y, size.z) * 0.09}
        smoothness={2}
        position={tuple(center)}
        castShadow
      >
        <meshStandardMaterial
          color={scanner.enabled ? scanner.color : '#8692a1'}
          roughness={0.45}
          metalness={0.2}
        />
      </RoundedBox>
      <mesh position={[0, 0, front - 0.003]}>
        <boxGeometry args={[size.x * 0.84, size.y * 0.8, size.z * 0.05]} />
        <meshStandardMaterial color="#253344" roughness={0.4} />
      </mesh>
      <mesh position={[lens.x, lens.y, lens.z + radius * 0.4]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius, radius, radius * 0.8, 24]} />
        <meshStandardMaterial color="#0f2030" metalness={0.65} roughness={0.2} />
      </mesh>
      <mesh position={tuple(lens)}>
        <circleGeometry args={[radius * 0.68, 24]} />
        <meshStandardMaterial
          color="#559ac0"
          emissive="#214968"
          emissiveIntensity={0.5}
          metalness={0.7}
          roughness={0.1}
          side={DoubleSide}
        />
      </mesh>
      <mesh position={[size.x * 0.3, size.y * 0.23, front - size.z * 0.07]}>
        <sphereGeometry args={[0.007, 10, 10]} />
        <meshBasicMaterial color={scanner.enabled ? '#9dedb5' : '#7b8592'} />
      </mesh>
      {selected ? (
        <Line
          points={[
            [-size.x * 0.58, -size.y * 0.6, center.z + size.z * 0.56],
            [size.x * 0.58, -size.y * 0.6, center.z + size.z * 0.56],
            [size.x * 0.58, size.y * 0.6, center.z + size.z * 0.56],
            [-size.x * 0.58, size.y * 0.6, center.z + size.z * 0.56],
            [-size.x * 0.58, -size.y * 0.6, center.z + size.z * 0.56],
          ]}
          color={scanner.color}
          lineWidth={1}
          transparent
          opacity={0.6}
        />
      ) : null}
    </group>
  )
}

export function FrustumMesh({
  scanner,
  selected,
}: {
  scanner: CalibratedScanner
  selected: boolean
}) {
  const { geometry, rings } = useMemo(() => {
    const ring = (d: number): [number, number, number][] => {
      const w = d * Math.tan(radians(scanner.horizontalFov / 2)),
        h = d * Math.tan(radians(scanner.verticalFov / 2))
      return [
        [-w, -h, -d],
        [w, -h, -d],
        [w, h, -d],
        [-w, h, -d],
      ]
    }
    const near = ring(scanner.minDistance),
      far = ring(scanner.maxDistance)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([...near, ...far].flat(), 3))
    geometry.setIndex([0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0])
    return { geometry, rings: [near, far] }
  }, [scanner.minDistance, scanner.maxDistance, scanner.horizontalFov, scanner.verticalFov])
  useEffect(() => () => geometry.dispose(), [geometry])
  if (!scanner.enabled) return null
  return (
    <group
      position={tuple(scanner.position)}
      rotation={[radians(scanner.pitch), radians(scanner.yaw), radians(scanner.roll), 'YXZ']}
    >
      <mesh geometry={geometry} raycast={() => null}>
        <meshBasicMaterial
          color={scanner.color}
          transparent
          opacity={selected ? 0.045 : 0.025}
          side={DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {rings.map((ring, index) => (
        <Line
          key={index}
          points={[...ring, ring[0]!]}
          color={scanner.color}
          lineWidth={selected ? 1.3 : 0.85}
          transparent
          opacity={selected ? 0.55 : 0.3}
          raycast={() => null}
        />
      ))}
      {[0, 1, 2, 3].map((index) => (
        <Line
          key={index}
          points={[rings[0]![index]!, rings[1]![index]!]}
          color={scanner.color}
          lineWidth={0.8}
          transparent
          opacity={selected ? 0.45 : 0.25}
          raycast={() => null}
        />
      ))}
      <Line
        points={[
          [0, 0, -0.12],
          [0, 0, -scanner.maxDistance],
        ]}
        color={scanner.color}
        lineWidth={1}
        dashed
        dashSize={0.07}
        gapSize={0.06}
        transparent
        opacity={0.6}
        raycast={() => null}
      />
      {scanner.focusDistance !== null ? (
        <Line
          points={[
            [
              -scanner.focusDistance * Math.tan(radians(scanner.horizontalFov / 2)),
              -scanner.focusDistance * Math.tan(radians(scanner.verticalFov / 2)),
              -scanner.focusDistance,
            ],
            [
              scanner.focusDistance * Math.tan(radians(scanner.horizontalFov / 2)),
              -scanner.focusDistance * Math.tan(radians(scanner.verticalFov / 2)),
              -scanner.focusDistance,
            ],
            [
              scanner.focusDistance * Math.tan(radians(scanner.horizontalFov / 2)),
              scanner.focusDistance * Math.tan(radians(scanner.verticalFov / 2)),
              -scanner.focusDistance,
            ],
            [
              -scanner.focusDistance * Math.tan(radians(scanner.horizontalFov / 2)),
              scanner.focusDistance * Math.tan(radians(scanner.verticalFov / 2)),
              -scanner.focusDistance,
            ],
            [
              -scanner.focusDistance * Math.tan(radians(scanner.horizontalFov / 2)),
              -scanner.focusDistance * Math.tan(radians(scanner.verticalFov / 2)),
              -scanner.focusDistance,
            ],
          ]}
          color={scanner.color}
          lineWidth={selected ? 1.5 : 0.6}
          dashed
          transparent
          opacity={selected ? 0.8 : 0.3}
          raycast={() => null}
        />
      ) : null}
    </group>
  )
}

export function SceneLabel({
  id,
  subtitle = '',
  color = '#6e85a5',
  selected = false,
  position,
  onClick,
}: {
  id: string
  subtitle?: string
  color?: string
  selected?: boolean
  position: [number, number, number]
  onClick?: () => void
}) {
  const texture = useMemo(
    () => sceneLabelTexture(id, subtitle, color, selected),
    [id, subtitle, color, selected],
  )
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <sprite
      position={position}
      raycast={onClick ? undefined : () => null}
      scale={subtitle ? [0.83, 0.187, 1] : [0.2, 0.15, 1]}
      renderOrder={20}
      onClick={(event) => {
        if (onClick) {
          event.stopPropagation()
          onClick()
        }
      }}
    >
      <spriteMaterial map={texture} transparent depthTest depthWrite={false} toneMapped={false} />
    </sprite>
  )
}

export function SceneAnalysisLabel({
  title,
  subtitle,
  color,
  position,
  onClick,
}: {
  title: string
  subtitle: string
  color: string
  position: [number, number, number]
  onClick: () => void
}) {
  const texture = useMemo(
    () => analysisLabelTexture(title, subtitle, color),
    [title, subtitle, color],
  )
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <sprite
      position={position}
      scale={[0.9, 0.3, 1]}
      renderOrder={20}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      <spriteMaterial map={texture} transparent depthTest depthWrite={false} toneMapped={false} />
    </sprite>
  )
}
