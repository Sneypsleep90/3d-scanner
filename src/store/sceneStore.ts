import { create } from 'zustand'
import {
  cloneConfig,
  parseConfig,
  parseVariants,
  parseWorkspace,
  scannerSchema,
  scannerProfileSchema,
  scannerCatalogSchema,
  scannerSpecificationSchema,
  barcodeTemplateSchema,
  applyProfile,
  profileFromScanner,
  registerProfiles,
  serializeConfig,
  parseProfile,
  type Barcode,
  type CameraView,
  type ContainerItem,
  type LayoutOptions,
  type LookAtTarget,
  type SavedConfiguration,
  type SavedModel,
  type SceneConfig,
  type Scanner,
  type ScannerProfile,
  type BarcodeTemplate,
  type Vec3,
  type Selection,
  type Stand,
  type Symbology,
} from '../types/config'
import {
  aimAngles,
  createBarcode,
  createDefaultConfig,
  createLayout,
  createScanner,
  PROFILES,
  opticalFov,
} from './defaults'
import { add, rotateY, scale } from '../engine/math'
import { buildSceneGeometry } from '../engine/geometry'
import { offsetFromWorld, resolveAssembly, scannerForMount, aimScannerAt } from '../engine/mounts'
import {
  applyConfigurationProfile,
  copyCommonConditions,
  createConfigurationScene,
  createStarterConfigurations,
  STARTER_SCHEMES,
} from './configurations'
import { arrangeScannerGroup, scannerIdsInScope, type GroupArrangement } from './groupPlacement'
import { withBuiltinProfiles } from './scannerCatalog'

export const STORAGE_KEY = 'scanlab:scene:v2'
export const WORKSPACE_STORAGE_KEY = 'scanlab:workspace:v1'
export type ConfigurationScope = 'selected' | 'left' | 'right' | 'current' | 'starters'
export type TransformMode = 'inspect' | 'translate' | 'rotate'
const ids = (items: { id: string }[], prefix: string) => {
  let n = 1
  const used = new Set(items.map((item) => item.id))
  while (used.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}
// Place a new assembly alongside its neighbour, across the optical axis.
const neighbourShift = (
  config: SceneConfig,
  scanner: Scanner | undefined,
  spacing: number,
): Vec3 => {
  if (!scanner) return { x: 0, y: 0, z: 0 }
  const assembly = resolveAssembly(scanner, config.stands)
  const sourceStand = config.stands.find((stand) => stand.id === scanner.mountId)
  const origin = sourceStand?.position ?? assembly.mountPosition
  const direction = rotateY({ x: 1, y: 0, z: 0 }, assembly.opticalRotation.yaw)
  let distance = spacing
  while (
    config.stands.some((stand) => {
      const candidate = add(origin, scale(direction, distance))
      return Math.hypot(stand.position.x - candidate.x, stand.position.z - candidate.z) < 0.25
    })
  )
    distance += spacing
  return scale(direction, distance)
}
const uid = (prefix: string) => `${prefix}-${globalThis.crypto.randomUUID()}`
const copyName = (name: string, maximum = 120) => {
  const suffix = ' · копия'
  return name.slice(0, maximum - suffix.length) + suffix
}
function readStorage(key: string): unknown {
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null
    return saved ? JSON.parse(saved) : null
  } catch {
    return null
  }
}
function loadInitial() {
  try {
    return registerProfiles(
      parseConfig(readStorage(STORAGE_KEY) ?? readStorage('scanlab:scene:v1')),
    )
  } catch {
    return registerProfiles(createDefaultConfig())
  }
}
function loadVariants() {
  try {
    return parseVariants(readStorage('scanlab:variants:v1') ?? [])
  } catch {
    return []
  }
}
function completeWorkspace(
  workspace: ReturnType<typeof parseWorkspace>,
  fallback: SavedConfiguration[],
) {
  const starterConfigurations = workspace.starterConfigurations ?? fallback
  const used = new Set(starterConfigurations.map((item) => item.id))
  const remapped = new Map<string, string>()
  const variants = workspace.variants.map((item) => {
    const id = used.has(item.id) ? uid('configuration') : item.id
    used.add(id)
    remapped.set(item.id, id)
    return id === item.id ? item : { ...item, id }
  })
  const active = workspace.activeConfigurationId
  return {
    ...workspace,
    starterConfigurations,
    variants,
    activeConfigurationId: active
      ? workspace.starterConfigurations?.some((item) => item.id === active)
        ? active
        : (remapped.get(active) ?? active)
      : null,
  }
}
function loadInitialWorkspace() {
  try {
    const saved = readStorage(WORKSPACE_STORAGE_KEY)
    if (saved) {
      const workspace = completeWorkspace(parseWorkspace(saved), createStarterConfigurations())
      return {
        ...workspace,
        config: registerProfiles(workspace.config),
        starterConfigurations: workspace.starterConfigurations ?? createStarterConfigurations(),
        activeConfigurationId: workspace.activeConfigurationId ?? null,
      }
    }
  } catch {
    // Keep legacy scene/variant recovery available if a workspace is damaged.
  }
  const starterConfigurations = createStarterConfigurations()
  const hasLegacyScene =
    readStorage(STORAGE_KEY) !== null || readStorage('scanlab:scene:v1') !== null
  return completeWorkspace(
    {
      config: hasLegacyScene ? loadInitial() : cloneConfig(starterConfigurations[0]!.config),
      variants: loadVariants(),
      starterConfigurations,
      activeConfigurationId: hasLegacyScene ? null : starterConfigurations[0]!.id,
      catalog: undefined,
    },
    starterConfigurations,
  )
}
function loadModels(): SavedModel[] {
  try {
    const raw = readStorage('scanlab:models:v1')
    if (!Array.isArray(raw)) return []
    return raw.flatMap((value) => {
      if (
        !value ||
        typeof value !== 'object' ||
        typeof value.id !== 'string' ||
        typeof value.name !== 'string'
      )
        return []
      return [{ id: value.id, name: value.name, scanner: scannerSchema.parse(value.scanner) }]
    })
  } catch {
    return []
  }
}
const initialSelection = (config: SceneConfig): Selection =>
  config.scanners[0] ? { kind: 'scanner', id: config.scanners[0].id } : { kind: 'containers' }

export const availableProfiles = (
  config: Pick<SceneConfig, 'scannerProfiles'>,
  catalog: ScannerProfile[],
) => [
  ...new Map(
    [...config.scannerProfiles, ...catalog].map((profile) => [profile.id, profile]),
  ).values(),
]
function initialCatalog(config: SceneConfig) {
  const demos = PROFILES.map((profile) =>
    profileFromScanner(
      scannerSchema.parse({
        ...createScanner(0),
        ...profile,
        profileId: profile.id,
        model: profile.name,
        horizontalFov: opticalFov(profile.sensorWidth, profile.focalLength),
        verticalFov: opticalFov(profile.sensorHeight, profile.focalLength),
      }),
    ),
  )
  const parsed = scannerCatalogSchema.safeParse(readStorage('scanlab:profiles:v1'))
  if (parsed.success) return withBuiltinProfiles(availableProfiles(config, parsed.data))
  return withBuiltinProfiles(
    availableProfiles(config, [
      ...demos,
      ...loadModels().map((model) => profileFromScanner(model.scanner, model.id, model.name)),
    ]),
  )
}
// Zod returns a deep copy; retain references for values that validation did not change.
function shareUnchanged(previous: unknown, next: unknown): unknown {
  if (Object.is(previous, next)) return previous
  if (!previous || !next || typeof previous !== 'object' || typeof next !== 'object') return next
  if (Array.isArray(previous) !== Array.isArray(next)) return next
  const oldObject = previous as Record<string, unknown>
  const newObject = next as Record<string, unknown>
  const oldKeys = Object.keys(oldObject)
  const newKeys = Object.keys(newObject)
  let equal = oldKeys.length === newKeys.length
  for (const key of newKeys) {
    newObject[key] = shareUnchanged(oldObject[key], newObject[key])
    if (!Object.hasOwn(oldObject, key) || newObject[key] !== oldObject[key]) equal = false
  }
  return equal ? previous : next
}

type HistorySnapshot = {
  config: SceneConfig
  catalog: ScannerProfile[]
  starterConfigurations: SavedConfiguration[]
  variants: SavedConfiguration[]
  activeConfigurationId: string | null
}

type SceneStore = {
  config: SceneConfig
  variants: SavedConfiguration[]
  starterConfigurations: SavedConfiguration[]
  activeConfigurationId: string | null
  switchConfiguration: (id: string) => void
  createConfiguration: (kind: 'blank' | 'template' | 'copy', count?: number) => void
  saveConfiguration: (name?: string, asNew?: boolean) => void
  restoreConfiguration: () => void
  replaceProfile: (profileId: string, scope: ConfigurationScope, scannerId?: string) => void
  applyCommonConditions: (ids: string[]) => void
  savedModels: SavedModel[]
  catalog: ScannerProfile[]
  past: HistorySnapshot[]
  future: HistorySnapshot[]
  undo: () => void
  redo: () => void
  transformDragging: boolean
  setTransformDragging: (dragging: boolean) => void
  beginHistoryGroup: () => void
  endHistoryGroup: () => void
  createProfile: () => string
  updateProfile: (id: string, patch: Partial<ScannerProfile>, source?: 'scene' | 'catalog') => void
  duplicateProfile: (id: string) => string | null
  removeProfile: (id: string) => void
  importProfile: (value: unknown) => string
  forkScannerProfile: (id: string) => void
  assignProfile: (ids: string[], profileId: string) => void
  updateBarcodeTemplate: (side: 'left' | 'right', patch: Partial<BarcodeTemplate>) => void
  linkBarcodeTemplate: (id: string) => void
  selectedScannerIds: string[]
  setScannerSelection: (id: string, additive?: boolean) => void
  pairSelection: { scannerId: string; barcodeId: string } | null
  selectPair: (scannerId: string, barcodeId: string) => void
  shiftScannerGroup: (ids: string[], delta: Vec3) => void
  arrangeScannerGroup: (ids: string[], operation: GroupArrangement) => void
  placeScanner: (id: string, side: 'left' | 'right') => void
  snapEnabled: boolean
  translationStep: number
  rotationStep: number
  setSnap: (
    patch: Partial<Pick<SceneStore, 'snapEnabled' | 'translationStep' | 'rotationStep'>>,
  ) => void
  frustumMode: 'all' | 'selected' | 'hidden'
  labelMode: 'compact' | 'selected' | 'hidden'
  setLabelMode: (mode: SceneStore['labelMode']) => void
  mountPart: 'mount' | 'bracket' | 'scanner'
  setMountPart: (part: SceneStore['mountPart']) => void
  cameraRevision: number
  resetCamera: () => void
  setFrustumMode: (mode: SceneStore['frustumMode']) => void
  markingEditorOpen: boolean
  openMarkingEditor: (open: boolean) => void
  selection: Selection
  view: CameraView
  showFrustums: boolean
  showGrid: boolean
  showLabels: boolean
  showPreview: boolean
  transformMode: TransformMode
  notice: string | null
  select: (selection: Selection) => void
  setView: (view: CameraView) => void
  toggle: (key: 'showFrustums' | 'showGrid' | 'showLabels' | 'showPreview') => void
  setTransformMode: (mode: TransformMode) => void
  notify: (message: string | null) => void
  updateScanner: (id: string, patch: Partial<Scanner>) => void
  updateBarcode: (id: string, patch: Partial<Barcode>) => void
  updateForklift: (patch: Partial<SceneConfig['forklift']>) => void
  updateContainers: (patch: Partial<SceneConfig['containers']>) => void
  updateContainerItem: (id: string, patch: Partial<ContainerItem>) => void
  updateCriteria: (patch: Partial<SceneConfig['criteria']>) => void
  updateScene: (patch: Partial<SceneConfig['scene']>) => void
  updateProject: (patch: Pick<Partial<SceneConfig>, 'name' | 'currency'>) => void
  addScanner: (profileId?: string) => void
  duplicateScanner: (id: string) => void
  removeScanner: (id: string) => void
  aimScanner: (id: string, target?: LookAtTarget, part?: 'assembly' | 'bracket') => void
  attachScanner: (scannerId: string, standId: string | null) => void
  addBarcode: (containerId?: string, symbology?: Symbology) => void
  duplicateBarcode: (id: string) => void
  removeBarcode: (id: string) => void
  applyBarcodeToAll: (id: string) => void
  copyBarcodeToAll: (id: string) => void
  addStand: () => void
  updateStand: (id: string, patch: Partial<Stand>) => void
  duplicateStand: (id: string) => void
  removeStand: (id: string) => void
  addContainer: () => void
  duplicateContainer: (id: string) => void
  removeContainer: (id: string) => void
  restackContainers: () => void
  setLayout: (options: LayoutOptions, profileId?: string) => void
  setPreset: (count: number) => void
  saveVariant: (name?: string) => void
  loadVariant: (id: string) => void
  deleteVariant: (id: string) => void
  duplicateConfiguration: () => void
  saveModel: (scannerId: string) => void
  deleteModel: (id: string) => void
  load: (config: unknown) => void
  reset: () => void
}

export const useSceneStore = create<SceneStore>((set, get) => {
  let historyBase: HistorySnapshot | null = null
  const snapshot = (): HistorySnapshot => ({
    config: cloneConfig(get().config),
    catalog: structuredClone(get().catalog),
    starterConfigurations: structuredClone(get().starterConfigurations),
    variants: structuredClone(get().variants),
    activeConfigurationId: get().activeConfigurationId,
  })
  const commit = (
    config: SceneConfig,
    catalog = get().catalog,
    collections?: Pick<SceneStore, 'starterConfigurations' | 'variants'>,
  ): boolean => {
    try {
      const parsed = parseConfig(registerProfiles(config))
      const state = get()
      const next = shareUnchanged(state.config, parsed) as SceneConfig
      if (next === state.config && catalog === state.catalog && !collections) return true
      const changedProfiles =
        catalog === state.catalog
          ? []
          : catalog.filter(
              (profile) =>
                JSON.stringify(profile) !==
                JSON.stringify(state.catalog.find((old) => old.id === profile.id)),
            )
      const sync = (items: SavedConfiguration[]) => {
        const updatedItems = items.map((item) => {
          let updated =
            item.id === state.activeConfigurationId && next !== state.config
              ? cloneConfig(next)
              : item.config
          for (const profile of changedProfiles)
            updated = applyConfigurationProfile(updated, profile)
          return updated === item.config ? item : { ...item, name: updated.name, config: updated }
        })
        return updatedItems.every((item, index) => item === items[index]) ? items : updatedItems
      }
      const starterConfigurations = sync(
        collections?.starterConfigurations ?? state.starterConfigurations,
      )
      const variants = sync(collections?.variants ?? state.variants)
      set({
        config: next,
        catalog,
        starterConfigurations,
        variants,
        ...(historyBase ? {} : { past: [...state.past.slice(-99), snapshot()], future: [] }),
      })
      return true
    } catch {
      set({
        notice: 'Параметры не сохранены: проверьте диапазоны, уникальность ID и ссылки объектов.',
      })
      return false
    }
  }
  const workspace = loadInitialWorkspace()
  let initial = workspace.config
  const catalog = workspace.catalog
    ? withBuiltinProfiles(availableProfiles(initial, workspace.catalog))
    : initialCatalog(initial)
  const storedWorkspace = readStorage(WORKSPACE_STORAGE_KEY)
  const hasSavedStarters =
    typeof storedWorkspace === 'object' &&
    storedWorkspace !== null &&
    'starterConfigurations' in storedWorkspace
  if (!hasSavedStarters) {
    const seedProfiles = [
      ...new Map(
        [
          ...catalog,
          ...(workspace.activeConfigurationId === null ? initial.scannerProfiles : []),
        ].map((profile) => [profile.id, profile]),
      ).values(),
    ]
    workspace.starterConfigurations = workspace.starterConfigurations.map((item) => ({
      ...item,
      config: seedProfiles.reduce(
        (scene, profile) => applyConfigurationProfile(scene, profile),
        item.config,
      ),
    }))
    const activeStarter = workspace.starterConfigurations.find(
      (item) => item.id === workspace.activeConfigurationId,
    )
    if (activeStarter) initial = cloneConfig(activeStarter.config)
  }
  const preserveDetached = () => {
    const state = get()
    if (state.activeConfigurationId !== null) return
    set({
      variants: [
        ...state.variants,
        {
          id: uid('configuration'),
          name: state.config.name,
          config: cloneConfig(state.config),
        },
      ],
    })
  }
  const activate = (config: SceneConfig, id: string | null) => {
    get().endHistoryGroup()
    historyBase = null
    set({
      config: registerProfiles(cloneConfig(config)),
      activeConfigurationId: id,
      past: [],
      future: [],
      transformDragging: false,
      selection: initialSelection(config),
      pairSelection: null,
      selectedScannerIds: [],
      view: 'perspective',
      cameraRevision: get().cameraRevision + 1,
    })
  }
  return {
    config: initial,
    catalog,
    starterConfigurations: workspace.starterConfigurations,
    activeConfigurationId: workspace.activeConfigurationId,
    past: [],
    future: [],
    undo: () => {
      get().endHistoryGroup()
      const state = get(),
        previous = state.past.at(-1)
      if (!previous) return
      const restored = structuredClone(previous)
      set({
        ...restored,
        activeConfigurationId: [...restored.starterConfigurations, ...state.variants].some(
          (item) => item.id === restored.activeConfigurationId,
        )
          ? restored.activeConfigurationId
          : null,
        variants: state.variants.map((item) => {
          let variant = restored.variants.find((old) => old.id === item.id) ?? item
          for (const profile of restored.catalog)
            variant = { ...variant, config: applyConfigurationProfile(variant.config, profile) }
          return variant
        }),
        past: state.past.slice(0, -1),
        future: [snapshot(), ...state.future],
        selection: initialSelection(previous.config),
        pairSelection: null,
        selectedScannerIds: [],
      })
    },
    redo: () => {
      const state = get(),
        next = state.future[0]
      if (!next) return
      const restored = structuredClone(next)
      set({
        ...restored,
        activeConfigurationId: [...restored.starterConfigurations, ...state.variants].some(
          (item) => item.id === restored.activeConfigurationId,
        )
          ? restored.activeConfigurationId
          : null,
        variants: state.variants.map((item) => {
          let variant = restored.variants.find((old) => old.id === item.id) ?? item
          for (const profile of restored.catalog)
            variant = { ...variant, config: applyConfigurationProfile(variant.config, profile) }
          return variant
        }),
        past: [...state.past, snapshot()],
        future: state.future.slice(1),
        selection: initialSelection(next.config),
        pairSelection: null,
        selectedScannerIds: [],
      })
    },
    transformDragging: false,
    setTransformDragging: (dragging) => set({ transformDragging: dragging }),
    beginHistoryGroup: () => {
      historyBase ??= snapshot()
    },
    endHistoryGroup: () => {
      if (!historyBase) return
      if (JSON.stringify(historyBase) !== JSON.stringify(snapshot()))
        set({ past: [...get().past.slice(-99), historyBase], future: [] })
      historyBase = null
    },
    createProfile: () => {
      const profile = scannerProfileSchema.parse({
        id: uid('profile'),
        name: 'Новый профиль',
        model: 'Без модели',
        fovSource: 'angles',
      })
      commit(get().config, [...get().catalog, profile])
      return profile.id
    },
    updateProfile: (id, patch, source = 'scene') => {
      const state = get()
      const active = state.config.scannerProfiles.find((item) => item.id === id)
      const library = state.catalog.find((item) => item.id === id)
      const profile = source === 'catalog' ? (library ?? active) : (active ?? library)
      if (!profile) return
      const result = scannerProfileSchema.safeParse({
        ...profile,
        ...patch,
        id,
        revision: profile.revision,
      })
      if (!result.success) {
        set({ notice: result.error.issues[0]?.message ?? 'Проверьте характеристики профиля.' })
        return
      }
      if (JSON.stringify(result.data) === JSON.stringify(profile)) return
      const next = { ...result.data, revision: profile.revision + 1 }
      const config = {
        ...state.config,
        scannerProfiles: state.config.scannerProfiles.map((item) => (item.id === id ? next : item)),
        scanners: state.config.scanners.map((scanner) =>
          scanner.profileId === id ? applyProfile(scanner, next) : scanner,
        ),
      }
      commit(config, [...state.catalog.filter((item) => item.id !== id), next])
    },
    duplicateProfile: (id) => {
      const state = get(),
        source = availableProfiles(state.config, state.catalog).find((item) => item.id === id)
      if (!source) return null
      const profile = {
        ...structuredClone(source),
        id: uid('profile'),
        name: copyName(source.name),
      }
      commit(state.config, [...state.catalog, profile])
      return profile.id
    },
    removeProfile: (id) => {
      const state = get()
      if (
        [
          state.config,
          ...[...state.starterConfigurations, ...state.variants].map((item) => item.config),
        ].some((scene) => scene.scanners.some((scanner) => scanner.profileId === id))
      ) {
        set({
          notice:
            'Профиль используется в конфигурациях. Сначала замените его у связанных сканеров.',
        })
        return
      }
      commit(
        {
          ...state.config,
          scannerProfiles: state.config.scannerProfiles.filter((item) => item.id !== id),
        },
        state.catalog.filter((item) => item.id !== id),
      )
    },
    importProfile: (value) => {
      const source = parseProfile(value)
      const state = get()
      const profile = {
        ...source,
        id: availableProfiles(state.config, state.catalog).some((item) => item.id === source.id)
          ? uid('profile')
          : source.id,
      }
      commit(state.config, [...state.catalog, profile])
      set({ notice: `Импортирован профиль «${profile.name}».` })
      return profile.id
    },
    forkScannerProfile: (id) => {
      const state = get(),
        scanner = state.config.scanners.find((item) => item.id === id)
      if (!scanner) return
      const source = state.config.scannerProfiles.find((item) => item.id === scanner.profileId)
      const profile = profileFromScanner(
        scanner,
        uid('profile'),
        copyName(source?.name ?? scanner.model),
      )
      commit(
        {
          ...state.config,
          scannerProfiles: [...state.config.scannerProfiles, profile],
          scanners: state.config.scanners.map((item) =>
            item.id === id ? applyProfile(item, profile) : item,
          ),
        },
        [...state.catalog, profile],
      )
    },
    assignProfile: (scannerIds, profileId) => {
      const state = get(),
        profile = availableProfiles(state.config, state.catalog).find(
          (item) => item.id === profileId,
        )
      if (!profile) return
      const profiles = [
        ...state.config.scannerProfiles.filter((item) => item.id !== profileId),
        structuredClone(profile),
      ]
      commit({
        ...state.config,
        scannerProfiles: profiles,
        scanners: state.config.scanners.map((scanner) =>
          scannerIds.includes(scanner.id) ? applyProfile(scanner, profile) : scanner,
        ),
      })
    },
    selectedScannerIds: [],
    pairSelection: null,
    setScannerSelection: (id, additive = false) => {
      const current = get().selectedScannerIds
      set({
        selection: { kind: 'scanner', id },
        pairSelection: null,
        selectedScannerIds: additive
          ? current.includes(id)
            ? current.filter((value) => value !== id)
            : [...current, id]
          : [id],
      })
    },
    selectPair: (scannerId, barcodeId) =>
      set({
        selection: { kind: 'scanner', id: scannerId },
        selectedScannerIds: [scannerId],
        pairSelection: { scannerId, barcodeId },
      }),
    shiftScannerGroup: (scannerIds, delta) => {
      const state = get()
      const scanners = state.config.scanners.map((scanner) => {
        if (!scannerIds.includes(scanner.id)) return scanner
        const world = resolveAssembly(scanner, state.config.stands).mountPosition
        const position = { x: world.x + delta.x, y: world.y + delta.y, z: world.z + delta.z }
        const stand = state.config.stands.find((item) => item.id === scanner.mountId)
        return {
          ...scanner,
          position,
          mountOffset: stand ? offsetFromWorld(position, stand) : scanner.mountOffset,
        }
      })
      commit({ ...state.config, scanners })
    },
    arrangeScannerGroup: (scannerIds, operation) => {
      try {
        commit(arrangeScannerGroup(get().config, scannerIds, operation))
      } catch {
        set({ notice: 'Проверьте смещения: высота стойки должна оставаться положительной.' })
      }
    },
    placeScanner: (id, side) => {
      const state = get(),
        scanner = state.config.scanners.find((item) => item.id === id)
      if (!scanner) return
      const placement = createLayout(
        state.config,
        { count: 1, layout: side, distance: 1.75 },
        scanner,
      )
      const free = scannerForMount(placement.scanners[0]!, placement.stands, null)
      const currentStand = state.config.stands.find((item) => item.id === scanner.mountId)
      const installed = scannerForMount(free, [], currentStand ?? null)
      get().updateScanner(id, {
        position: installed.position,
        bracketYaw: installed.bracketYaw,
        bracketPitch: installed.bracketPitch,
        yaw: installed.yaw,
        pitch: installed.pitch,
        roll: installed.roll,
        bracketOffset: installed.bracketOffset,
        opticalOffset: installed.opticalOffset,
      })
    },
    snapEnabled: false,
    translationStep: 0.05,
    rotationStep: 5,
    setSnap: (patch) => set(patch),
    frustumMode: 'selected',
    labelMode: 'compact',
    setLabelMode: (labelMode) => set({ labelMode, showLabels: labelMode !== 'hidden' }),
    mountPart: 'mount',
    setMountPart: (mountPart) =>
      set({ mountPart, transformMode: mountPart === 'mount' ? 'translate' : 'rotate' }),
    cameraRevision: 0,
    resetCamera: () =>
      set((state) => ({ cameraRevision: state.cameraRevision + 1, view: 'perspective' })),
    setFrustumMode: (frustumMode) => set({ frustumMode, showFrustums: frustumMode !== 'hidden' }),
    markingEditorOpen: false,
    openMarkingEditor: (markingEditorOpen) => set({ markingEditorOpen }),
    variants: workspace.variants,
    savedModels: loadModels(),
    selection: initialSelection(initial),
    view: 'perspective',
    showFrustums: true,
    showGrid: true,
    showLabels: true,
    showPreview: false,
    transformMode: 'inspect',
    notice: null,
    select: (selection) =>
      set({
        selection,
        pairSelection: null,
        selectedScannerIds: selection.kind === 'scanner' ? [selection.id] : [],
      }),
    setView: (view) => set({ view }),
    toggle: (key) => set((state) => ({ [key]: !state[key] })),
    setTransformMode: (transformMode) =>
      set((state) => ({
        transformMode,
        mountPart:
          transformMode === 'translate'
            ? 'mount'
            : transformMode === 'rotate' && state.mountPart === 'mount'
              ? 'scanner'
              : state.mountPart,
      })),
    notify: (notice) => set({ notice }),
    updateProject: (patch) => commit({ ...get().config, ...patch }),
    updateScanner: (id, patch) => {
      const state = get(),
        config = state.config
      const current = config.scanners.find((scanner) => scanner.id === id)
      if (!current) return
      if (
        patch.profileId &&
        !availableProfiles(config, state.catalog).some((item) => item.id === patch.profileId)
      ) {
        set({ notice: 'Профиль не найден. Сначала импортируйте или создайте его в каталоге.' })
        return
      }
      const profile =
        patch.profileId && patch.profileId !== current.profileId
          ? (availableProfiles(config, state.catalog).find((item) => item.id === patch.profileId) ??
            config.scannerProfiles.find((item) => item.id === current.profileId))
          : (config.scannerProfiles.find((item) => item.id === current.profileId) ??
            state.catalog.find((item) => item.id === current.profileId))
      const specKeys = new Set(Object.keys(scannerSpecificationSchema.shape))
      const specs = Object.fromEntries(Object.entries(patch).filter(([key]) => specKeys.has(key)))
      const validated = scannerProfileSchema.safeParse({
        ...profile,
        ...specs,
        revision: profile?.revision,
      })
      if (!validated.success) {
        set({ notice: validated.error.issues[0]?.message ?? 'Проверьте характеристики профиля.' })
        return
      }
      const profileChanged = JSON.stringify(validated.data) !== JSON.stringify(profile)
      const nextProfile = profileChanged
        ? { ...validated.data, revision: validated.data.revision + 1 }
        : validated.data
      const scanners = config.scanners.map((scanner) => {
        let next =
          scanner.profileId === nextProfile.id ? applyProfile(scanner, nextProfile) : scanner
        if (scanner.id !== id) return scanner
        next = applyProfile({ ...next, ...patch, profileId: nextProfile.id }, nextProfile)
        const stand = config.stands.find((item) => item.id === next.mountId)
        if (patch.position && stand) next.mountOffset = offsetFromWorld(patch.position, stand)
        return next
      })
      // All devices sharing the edited profile receive the same resolved specifications.
      const synced = scanners.map((scanner) =>
        scanner.profileId === nextProfile.id ? applyProfile(scanner, nextProfile) : scanner,
      )
      const scannerProfiles = [
        ...config.scannerProfiles.filter((item) => item.id !== nextProfile.id),
        nextProfile,
      ]
      const catalog = profileChanged
        ? [...state.catalog.filter((item) => item.id !== nextProfile.id), nextProfile]
        : state.catalog
      commit({ ...config, scanners: synced, scannerProfiles }, catalog)
    },
    updateBarcode: (id, patch) => {
      const config = get().config
      const source = config.barcodes.find((barcode) => barcode.id === id)
      if (!source) return
      if (
        (patch.side && patch.side !== source.side) ||
        (patch.containerId && patch.containerId !== source.containerId)
      ) {
        set({ notice: 'Сторона LEFT/RIGHT и контейнер закреплены за экземпляром маркировки.' })
        return
      }
      commit({
        ...config,
        barcodes: config.barcodes.map((barcode) =>
          barcode.id === id
            ? { ...barcode, templateLinked: false, ...patch }
            : barcode.containerId === source.containerId && patch.value !== undefined
              ? { ...barcode, value: patch.value }
              : barcode,
        ),
      })
    },
    updateBarcodeTemplate: (side, patch) => {
      const config = get().config
      const source =
        config.containers.markingTemplates?.[side] ??
        config.barcodes.find((item) => item.side === side) ??
        createBarcode('template', 0, 'ean13')
      const next = barcodeTemplateSchema.safeParse({ ...source, ...patch })
      if (!next.success) {
        set({ notice: 'Проверьте размеры и параметры шаблона маркировки.' })
        return
      }
      const templates = config.containers.markingTemplates ?? {
        left: barcodeTemplateSchema.parse(
          config.barcodes.find((item) => item.side === 'left') ?? source,
        ),
        right: barcodeTemplateSchema.parse(
          config.barcodes.find((item) => item.side === 'right') ?? source,
        ),
      }
      commit({
        ...config,
        containers: { ...config.containers, markingTemplates: { ...templates, [side]: next.data } },
        barcodes: config.barcodes.map((barcode) =>
          barcode.side === side ? { ...barcode, ...structuredClone(next.data) } : barcode,
        ),
      })
    },
    linkBarcodeTemplate: (id) => {
      const config = get().config,
        barcode = config.barcodes.find((item) => item.id === id)
      if (!barcode || (barcode.side !== 'left' && barcode.side !== 'right')) return
      const template = config.containers.markingTemplates?.[barcode.side]
      get().updateBarcode(id, { ...(template ?? {}), templateLinked: true })
    },
    updateForklift: (patch) =>
      commit({ ...get().config, forklift: { ...get().config.forklift, ...patch } }),
    updateContainers: (patch) => {
      const config = get().config
      const { width, depth, height } = patch
      const items =
        patch.items ??
        config.containers.items.map((item) => ({
          ...item,
          ...(width !== undefined ? { width } : {}),
          ...(depth !== undefined ? { depth } : {}),
          ...(height !== undefined ? { height } : {}),
        }))
      commit({ ...config, containers: { ...config.containers, ...patch, items } })
    },
    updateContainerItem: (id, patch) => {
      const config = get().config
      const shared = {
        ...(patch.width === undefined ? {} : { width: patch.width }),
        ...(patch.depth === undefined ? {} : { depth: patch.depth }),
        ...(patch.height === undefined ? {} : { height: patch.height }),
      }
      if (
        commit({
          ...config,
          containers: {
            ...config.containers,
            ...shared,
            items: config.containers.items.map((item) =>
              item.id === id ? { ...item, ...patch } : { ...item, ...shared },
            ),
          },
          barcodes: config.barcodes.map((barcode) =>
            barcode.containerId === id && patch.id
              ? { ...barcode, containerId: patch.id }
              : barcode,
          ),
        }) &&
        patch.id
      )
        set({ selection: { kind: 'container', id: patch.id } })
    },
    updateCriteria: (patch) =>
      commit({ ...get().config, criteria: { ...get().config.criteria, ...patch } }),
    updateScene: (patch) => commit({ ...get().config, scene: { ...get().config.scene, ...patch } }),
    addScanner: (profileId) => {
      const config = get().config,
        base = createScanner(config.scanners.length)
      const profile =
        availableProfiles(config, get().catalog).find((item) => item.id === profileId) ??
        config.scannerProfiles.find((item) => item.id === config.scanners[0]?.profileId)
      const scanner = profile ? applyProfile(base, profile) : base
      const selected = get().selection
      const neighbour =
        config.scanners.find((item) => selected.kind === 'scanner' && item.id === selected.id) ??
        config.scanners[0]
      const neighbourStand = config.stands.find((item) => item.id === neighbour?.mountId)
      const mountPosition = neighbour
        ? resolveAssembly(neighbour, config.stands).mountPosition
        : { x: -2.35, y: 1.36, z: 0 }
      const delta = neighbourShift(config, neighbour, 0.35)
      const position = add(mountPosition, delta)
      const stand: Stand = neighbourStand
        ? {
            ...structuredClone(neighbourStand),
            id: ids(config.stands, 'ST-'),
            name: `Стойка ${scanner.id}`,
            position: add(neighbourStand.position, delta),
          }
        : {
            id: ids(config.stands, 'ST-'),
            name: `Стойка ${scanner.id}`,
            position: { x: position.x, y: 0, z: position.z },
            height: Math.max(0.01, position.y - 0.12),
            yaw: 0,
            price: null,
          }
      Object.assign(
        scanner,
        neighbour
          ? {
              yaw: neighbour.yaw,
              pitch: neighbour.pitch,
              roll: neighbour.roll,
              bracketYaw: neighbour.bracketYaw,
              bracketPitch: neighbour.bracketPitch,
            }
          : { yaw: -90, pitch: 0, roll: 0 },
        {
          position,
          mountId: stand.id,
          mountOffset: offsetFromWorld(position, stand),
          bracketOffset: { x: 0, y: 0, z: -0.18 },
          opticalOffset: { x: -0.012, y: 0, z: -0.092 },
        },
      )
      scanner.id = ids(config.scanners, 'S')
      scanner.name = `Сканер ${scanner.id}`
      if (
        commit({
          ...config,
          scannerProfiles: profile
            ? [
                ...config.scannerProfiles.filter((item) => item.id !== profile.id),
                structuredClone(profile),
              ]
            : config.scannerProfiles,
          scanners: [...config.scanners, scanner],
          stands: [...config.stands, stand],
        })
      )
        set({
          selection: { kind: 'scanner', id: scanner.id },
          selectedScannerIds: [scanner.id],
          pairSelection: null,
          transformMode: 'translate',
          mountPart: 'mount',
        })
    },
    duplicateScanner: (id) => {
      const config = get().config,
        source = config.scanners.find((item) => item.id === id)
      if (!source) return
      const sourceStand = config.stands.find((item) => item.id === source.mountId)
      const scanner = sourceStand
        ? structuredClone(source)
        : scannerForMount(source, config.stands, null)
      const worldMount = resolveAssembly(source, config.stands).mountPosition
      scanner.id = ids(config.scanners, 'S')
      scanner.name = copyName(source.name)
      const delta = neighbourShift(config, source, 0.3)
      scanner.position = add(worldMount, delta)
      const stand: Stand = sourceStand
        ? {
            ...structuredClone(sourceStand),
            id: ids(config.stands, 'ST-'),
            name: copyName(sourceStand.name),
            position: add(sourceStand.position, delta),
          }
        : {
            id: ids(config.stands, 'ST-'),
            name: `Стойка ${scanner.id}`,
            position: { x: scanner.position.x, y: 0, z: scanner.position.z },
            height: Math.max(0.01, scanner.position.y - 0.12),
            yaw: 0,
            price: null,
          }
      scanner.mountId = stand.id
      scanner.mountOffset = offsetFromWorld(scanner.position, stand)
      if (
        commit({
          ...config,
          scanners: [...config.scanners, scanner],
          stands: [...config.stands, stand],
        })
      )
        set({
          selection: { kind: 'scanner', id: scanner.id },
          selectedScannerIds: [scanner.id],
          pairSelection: null,
          transformMode: 'translate',
          mountPart: 'mount',
        })
    },
    removeScanner: (id) => {
      const config = {
        ...get().config,
        scanners: get().config.scanners.filter((item) => item.id !== id),
      }
      if (commit(config)) set({ selection: initialSelection(config) })
    },
    attachScanner: (scannerId, standId) => {
      const config = get().config,
        scanner = config.scanners.find((item) => item.id === scannerId)
      if (!scanner) return
      const stand = config.stands.find((item) => item.id === standId)
      if (standId && !stand) return
      const next = scannerForMount(scanner, config.stands, stand ?? null)
      commit({
        ...config,
        scanners: config.scanners.map((item) => (item.id === scannerId ? next : item)),
      })
    },
    aimScanner: (id, target, part = 'assembly') => {
      const config = get().config,
        scanner = config.scanners.find((item) => item.id === id)
      if (!scanner) return
      const geometry = buildSceneGeometry(config)
      const object =
        target?.kind === 'barcode'
          ? geometry.barcodes.find((item) => item.id === target.id)
          : target
            ? geometry.containers.find((item) => item.id === target.id)
            : geometry.containers.length
              ? {
                  center: {
                    x:
                      geometry.containers.reduce((sum, item) => sum + item.center.x, 0) /
                      geometry.containers.length,
                    y:
                      geometry.containers.reduce((sum, item) => sum + item.center.y, 0) /
                      geometry.containers.length,
                    z:
                      geometry.containers.reduce((sum, item) => sum + item.center.z, 0) /
                      geometry.containers.length,
                  },
                }
              : undefined
      if (object) {
        if (part === 'bracket') {
          const pose = resolveAssembly(scanner, config.stands)
          const angles = aimAngles(pose.mountPosition, object.center)
          get().updateScanner(id, {
            bracketYaw: angles.yaw - pose.mountRotation.yaw,
            bracketPitch: angles.pitch,
          })
        } else {
          const aimed = aimScannerAt(scanner, config.stands, object.center)
          get().updateScanner(id, { yaw: aimed.yaw, pitch: aimed.pitch, roll: aimed.roll })
        }
      }
    },
    addBarcode: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    duplicateBarcode: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    removeBarcode: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    applyBarcodeToAll: (id) => {
      const config = get().config,
        source = config.barcodes.find((item) => item.id === id)
      if (!source) return
      const { id: _id, containerId: _container, value: _value, side: _side, ...settings } = source
      commit({
        ...config,
        barcodes: config.barcodes.map((barcode) => ({ ...barcode, ...structuredClone(settings) })),
      })
      set({
        notice: 'Настройки применены ко всем этикеткам. Содержимое и принадлежность сохранены.',
      })
    },
    copyBarcodeToAll: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    addStand: () => {
      const config = get().config,
        id = ids(config.stands, 'ST-')
      const stand: Stand = {
        id,
        name: `Стойка ${id}`,
        position: { x: 1, y: 0, z: 1 },
        height: 1.2,
        yaw: 0,
        price: null,
      }
      if (commit({ ...config, stands: [...config.stands, stand] }))
        set({ selection: { kind: 'stand', id } })
    },
    updateStand: (id, patch) =>
      commit({
        ...get().config,
        stands: get().config.stands.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      }),
    duplicateStand: (id) => {
      const config = get().config,
        source = config.stands.find((item) => item.id === id)
      if (!source) return
      const stand = {
        ...structuredClone(source),
        id: ids(config.stands, 'ST-'),
        name: copyName(source.name),
        position: { ...source.position, x: source.position.x + 0.4 },
      }
      if (commit({ ...config, stands: [...config.stands, stand] }))
        set({ selection: { kind: 'stand', id: stand.id } })
    },
    removeStand: (id) => {
      const config = get().config
      const scanners = config.scanners.map((scanner) =>
        scanner.mountId === id ? scannerForMount(scanner, config.stands, null) : scanner,
      )
      commit({ ...config, scanners, stands: config.stands.filter((item) => item.id !== id) })
      set({ selection: { kind: 'containers' } })
    },
    addContainer: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    duplicateContainer: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    removeContainer: () =>
      set({
        notice:
          'В рабочей сцене три контейнера и по две фиксированные этикетки LEFT/RIGHT. Количество сохраняется.',
      }),
    restackContainers: () => {
      const config = get().config
      const offset = config.containers.stackOffset
      let y = offset.y
      const items = config.containers.items.map((item) => {
        const position = { x: offset.x, y: y + item.height / 2, z: offset.z }
        y += item.height + config.containers.gap
        return { ...item, position, yaw: 0 }
      })
      commit({ ...config, containers: { ...config.containers, items } })
    },
    setLayout: (options, profileId) => {
      const state = get()
      if (
        !Number.isSafeInteger(options.count) ||
        options.count < 0 ||
        !Number.isFinite(options.distance) ||
        options.distance <= 0
      ) {
        set({ notice: 'Укажите неотрицательное целое количество и положительный отступ.' })
        return
      }
      const template =
        state.config.scanners.find(
          (item) => state.selection.kind === 'scanner' && item.id === state.selection.id,
        ) ?? state.config.scanners[0]
      const profile = availableProfiles(state.config, state.catalog).find(
        (item) => item.id === profileId,
      )
      const next = {
        ...state.config,
        ...createLayout(
          state.config,
          options,
          profile ? applyProfile(template ?? createScanner(0), profile) : template,
        ),
      }
      if (commit(next))
        set({
          selection: initialSelection(next),
          notice: `Создана схема: ${options.count} устройств. Предыдущие сканеры и стойки заменены.`,
        })
    },
    setPreset: (count) => get().setLayout({ count, layout: 'left', distance: 1.75 }),
    switchConfiguration: (id) => {
      const state = get()
      const target = [...state.starterConfigurations, ...state.variants].find(
        (item) => item.id === id,
      )
      if (!target || id === state.activeConfigurationId) return
      preserveDetached()
      activate(target.config, target.id)
      set({ notice: `Открыта конфигурация «${target.name}»` })
    },
    createConfiguration: (kind, count = 2) => {
      const state = get()
      if (kind === 'template' && (!Number.isSafeInteger(count) || count < 0)) {
        set({ notice: 'Укажите неотрицательное целое количество сканеров.' })
        return
      }
      const name =
        kind === 'copy'
          ? copyName(state.config.name, 160)
          : kind === 'blank'
            ? 'Новая конфигурация'
            : `${count} сканеров — новая схема`
      let config =
        kind === 'copy'
          ? cloneConfig(state.config)
          : createConfigurationScene(kind === 'blank' ? 0 : count)
      if (kind !== 'copy')
        for (const profile of state.catalog) config = applyConfigurationProfile(config, profile)
      config.name = name
      const item = { id: uid('configuration'), name, config }
      preserveDetached()
      set({ variants: [...get().variants, item] })
      activate(config, item.id)
      set({
        notice: kind === 'blank' ? 'Добавьте первый сканер' : 'Создана независимая конфигурация',
      })
    },
    saveConfiguration: (name, asNew = false) => {
      get().endHistoryGroup()
      historyBase = null
      const state = get()
      const title = (name?.trim() || state.config.name).slice(0, 160)
      const current = state.variants.find((item) => item.id === state.activeConfigurationId)
      const id = !asNew && current ? current.id : uid('configuration')
      const config = { ...cloneConfig(state.config), name: title }
      const item = { id, name: title, config }
      set({
        config,
        variants:
          current && !asNew
            ? state.variants.map((old) => (old.id === id ? item : old))
            : [...state.variants, item],
        activeConfigurationId: id,
        past: [],
        future: [],
        notice: 'Конфигурация сохранена',
      })
    },
    restoreConfiguration: () => {
      const state = get()
      const scheme = STARTER_SCHEMES.find((item) => item.id === state.activeConfigurationId)
      let config = createConfigurationScene(scheme?.count ?? state.config.scanners.length)
      for (const profile of state.catalog) config = applyConfigurationProfile(config, profile)
      config.name = scheme?.name ?? state.config.name
      if (commit(config))
        set({
          selection: initialSelection(config),
          pairSelection: null,
          selectedScannerIds: [],
          notice: 'Исходная схема восстановлена',
        })
    },
    replaceProfile: (profileId, scope, scannerId) => {
      const state = get()
      const profile = availableProfiles(state.config, state.catalog).find(
        (item) => item.id === profileId,
      )
      if (!profile) return
      const selected = scannerId
        ? [scannerId]
        : state.selectedScannerIds.length
          ? state.selectedScannerIds
          : state.selection.kind === 'scanner'
            ? [state.selection.id]
            : []
      const replace = (config: SceneConfig) =>
        applyConfigurationProfile(
          config,
          profile,
          scope === 'selected'
            ? selected
            : scannerIdsInScope(config, scope === 'starters' ? 'current' : scope),
        )
      if (scope === 'starters') {
        const starterConfigurations = state.starterConfigurations.map((item) => ({
          ...item,
          config: replace(item.id === state.activeConfigurationId ? state.config : item.config),
        }))
        const active = starterConfigurations.find((item) => item.id === state.activeConfigurationId)
        commit(active?.config ?? state.config, state.catalog, {
          starterConfigurations,
          variants: state.variants,
        })
      } else commit(replace(state.config))
    },
    applyCommonConditions: (configurationIds) => {
      const state = get()
      const copy = (items: SavedConfiguration[]) =>
        items.map((item) =>
          configurationIds.includes(item.id) && item.id !== state.activeConfigurationId
            ? { ...item, config: copyCommonConditions(state.config, item.config) }
            : item,
        )
      if (
        commit(state.config, state.catalog, {
          starterConfigurations: copy(state.starterConfigurations),
          variants: copy(state.variants),
        })
      )
        set({ notice: 'Общие условия применены; установки сканеров сохранены' })
    },
    saveVariant: (name) => {
      const config = cloneConfig(get().config),
        title = (name?.trim() || config.name).slice(0, 160)
      set((state) => ({
        variants: [
          ...state.variants,
          { id: uid('variant'), name: title, config: { ...config, name: title } },
        ],
        notice: 'Вариант сохранён независимо от текущей сцены',
      }))
    },
    loadVariant: (id) => {
      get().switchConfiguration(id)
    },
    deleteVariant: (id) =>
      set((state) => ({
        variants: state.variants.filter((item) => item.id !== id),
        activeConfigurationId:
          state.activeConfigurationId === id ? null : state.activeConfigurationId,
      })),
    duplicateConfiguration: () => get().createConfiguration('copy'),
    saveModel: (scannerId) => {
      const scanner = get().config.scanners.find((item) => item.id === scannerId)
      if (!scanner) return
      const copy = scannerForMount(scanner, get().config.stands, null)
      const profile = profileFromScanner(copy, uid('model'), copy.model)
      const resolved = applyProfile(copy, profile)
      commit(get().config, [...get().catalog, profile])
      set((state) => ({
        savedModels: [
          ...state.savedModels,
          { id: profile.id, name: profile.name, scanner: resolved },
        ],
        notice: 'Модель сохранена для сравнения',
      }))
    },
    deleteModel: (id) => {
      if (get().config.scanners.some((scanner) => scanner.profileId === id)) {
        set({ notice: 'Модель используется в текущей сцене.' })
        return
      }
      get().removeProfile(id)
      set((state) => ({ savedModels: state.savedModels.filter((item) => item.id !== id) }))
    },
    load: (value) => {
      if (
        typeof value === 'object' &&
        value !== null &&
        'kind' in value &&
        value.kind === 'scanlab-workspace'
      ) {
        const workspace = completeWorkspace(parseWorkspace(value), get().starterConfigurations)
        get().endHistoryGroup()
        historyBase = null
        set({
          config: registerProfiles(workspace.config),
          catalog: workspace.catalog
            ? withBuiltinProfiles(availableProfiles(workspace.config, workspace.catalog))
            : get().catalog,
          variants: workspace.variants,
          starterConfigurations: workspace.starterConfigurations ?? get().starterConfigurations,
          activeConfigurationId: workspace.activeConfigurationId ?? null,
          past: [],
          future: [],
          selection: initialSelection(workspace.config),
          pairSelection: null,
          selectedScannerIds: [],
          notice: 'Рабочее пространство загружено',
        })
      } else {
        const config = registerProfiles(parseConfig(value))
        activate(config, null)
        set({ notice: 'Конфигурация загружена' })
      }
    },
    reset: () => {
      const config = registerProfiles(createDefaultConfig())
      historyBase = null
      set({
        config,
        activeConfigurationId: null,
        catalog: availableProfiles(config, get().catalog),
        past: [],
        future: [],
        pairSelection: null,
        selectedScannerIds: [],
        selection: initialSelection(config),
        view: 'perspective',
        notice: 'Исходная сцена восстановлена',
      })
    },
  }
})
let previous = useSceneStore.getState()
let scenePending = false
let workspacePending = true
function flushWorkspace() {
  if (!workspacePending || typeof window === 'undefined') return
  const state = useSceneStore.getState()
  const serialize = (items: SavedConfiguration[]) =>
    items.map((item) => ({
      ...item,
      config: serializeConfig(item.id === state.activeConfigurationId ? state.config : item.config),
    }))
  try {
    window.localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        kind: 'scanlab-workspace',
        version: 1,
        config: serializeConfig(state.config),
        catalog: state.catalog,
        starterConfigurations: serialize(state.starterConfigurations),
        variants: serialize(state.variants),
        activeConfigurationId: state.activeConfigurationId,
      }),
    )
    workspacePending = false
  } catch {
    // Keep an atomic workspace pending until storage becomes available again.
  }
}
function flushScene() {
  if (!scenePending || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(serializeConfig(useSceneStore.getState().config)),
    )
    scenePending = false
  } catch {
    // Keep the pending flag for a later attempt; JSON export remains available.
  }
}
function writeStorage(key: string, value: () => string) {
  try {
    window.localStorage.setItem(key, value())
  } catch {
    // Other collections and JSON export remain available with disabled storage.
  }
}
useSceneStore.subscribe((state) => {
  if (state.config !== previous.config) scenePending = true
  if (
    state.config !== previous.config ||
    state.starterConfigurations !== previous.starterConfigurations ||
    state.variants !== previous.variants ||
    state.catalog !== previous.catalog ||
    state.activeConfigurationId !== previous.activeConfigurationId
  )
    workspacePending = true
  if (typeof window !== 'undefined') {
    if (!state.transformDragging) {
      flushScene()
      flushWorkspace()
    }
    if (state.variants !== previous.variants)
      writeStorage('scanlab:variants:v1', () =>
        JSON.stringify(
          state.variants.map((variant) => ({
            ...variant,
            config: serializeConfig(variant.config),
          })),
        ),
      )
    if (state.savedModels !== previous.savedModels)
      writeStorage('scanlab:models:v1', () => JSON.stringify(state.savedModels))
    if (state.catalog !== previous.catalog)
      writeStorage('scanlab:profiles:v1', () => JSON.stringify(state.catalog))
  }
  previous = state
})
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    flushScene()
    flushWorkspace()
  })
  flushWorkspace()
}
