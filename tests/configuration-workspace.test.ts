import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSceneGeometry } from '../src/engine/geometry'
import { add, rotateVector } from '../src/engine/math'
import { resolveAssembly, resolveScanner } from '../src/engine/mounts'
import { createDefaultConfig } from '../src/store/defaults'
import { parseWorkspace, serializeConfig } from '../src/types/config'

async function browserStore(values = new Map<string, string>()) {
  vi.resetModules()
  const browser = new EventTarget() as EventTarget & {
    localStorage: Pick<Storage, 'getItem' | 'setItem'>
  }
  browser.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
  vi.stubGlobal('window', browser)
  return { ...(await import('../src/store/sceneStore')), values }
}
afterEach(() => vi.unstubAllGlobals())

describe('независимые рабочие конфигурации', () => {
  it('создаёт три связанные только условиями схемы и сохраняет изменения при переключении', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    expect(state.starterConfigurations?.map((item) => item.config.scanners.length)).toEqual([
      2, 4, 6,
    ])
    const [two, four, six] = state.starterConfigurations
    expect(state.activeConfigurationId).toBe(two!.id)
    for (const item of [four!, six!]) {
      expect(item.config.containers).toEqual(two!.config.containers)
      expect(item.config.barcodes).toEqual(two!.config.barcodes)
      expect(item.config).not.toBe(two!.config)
      expect(item.config.stands).toHaveLength(item.config.scanners.length)
    }
    const scanner = state.config.scanners[0]!
    state.updateScanner(scanner.id, { yaw: 17 })
    state.switchConfiguration(four!.id)
    expect(useSceneStore.getState().config.scanners).toHaveLength(4)
    expect(useSceneStore.getState().past).toHaveLength(0)
    state.switchConfiguration(two!.id)
    expect(useSceneStore.getState().config.scanners[0]!.yaw).toBe(17)
    expect(four!.config.scanners[0]!.yaw).not.toBe(17)
  })

  it('создаёт пустую рабочую сцену без удаления каталога и других конфигураций', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const starters = structuredClone(state.starterConfigurations)
    const catalog = state.catalog
    state.createConfiguration('blank')
    const after = useSceneStore.getState()
    expect(after.config.scanners).toEqual([])
    expect(after.config.stands).toEqual([])
    expect(after.config.containers.items).toHaveLength(3)
    expect(after.config.barcodes).toHaveLength(6)
    expect(after.catalog).toBe(catalog)
    expect(after.starterConfigurations).toEqual(starters)
    expect(after.variants).toHaveLength(1)
    expect(after.activeConfigurationId).toBe(after.variants[0]!.id)
    state.createConfiguration('template', 8)
    expect(useSceneStore.getState().config.scanners).toHaveLength(8)
  })

  it('заменяет профиль во всех стартовых схемах и обновляет связанные пользовательские экземпляры', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    state.saveVariant('Мой вариант')
    const newProfile = state.createProfile()
    const before = useSceneStore
      .getState()
      .starterConfigurations.map((item) =>
        item.config.scanners.map((scanner) => resolveScanner(scanner, item.config.stands)),
      )
    state.replaceProfile(newProfile, 'starters')
    const replaced = useSceneStore.getState()
    expect(replaced.config.scanners).toHaveLength(2)
    expect(replaced.config.scanners.every((scanner) => scanner.profileId === newProfile)).toBe(true)
    expect(replaced.config.stands).toEqual(state.config.stands)
    replaced.starterConfigurations.forEach((item, index) => {
      item.config.scanners.forEach((scanner, n) => {
        const old = before[index]![n]!
        const resolved = resolveScanner(scanner, item.config.stands)
        expect(resolved.position).toEqual(old.position)
        expect([resolved.yaw, resolved.pitch, resolved.roll]).toEqual([
          old.yaw,
          old.pitch,
          old.roll,
        ])
        expect(scanner.mountId).toBe(old.mountId)
        expect(scanner.profileId).toBe(newProfile)
        expect(scanner.resolutionWidth).toBeNull()
        expect(scanner.price).toBeNull()
      })
    })
    state.saveVariant('Связанный профиль')
    const frozen = structuredClone(useSceneStore.getState().variants.at(-1)!)
    state.updateProfile(newProfile, { resolutionWidth: 4096 })
    const synced = useSceneStore.getState()
    expect(synced.config.scanners).toHaveLength(2)
    expect(synced.config.scanners.every((scanner) => scanner.resolutionWidth === 4096)).toBe(true)
    expect(
      synced.starterConfigurations.every((item) =>
        item.config.scanners.every((scanner) => scanner.resolutionWidth === 4096),
      ),
    ).toBe(true)
    expect(synced.variants.at(-1)!.config.scanners[0]!.resolutionWidth).toBe(4096)
    expect(frozen.config.scanners[0]!.resolutionWidth).toBeNull()
  })

  it('сохраняет шарниры при замене корпуса и использует паспортный центр объектива во всех расчётах', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const scanner = state.config.scanners[0]!
    const original = resolveAssembly(scanner, state.config.stands)
    const id = state.createProfile()
    state.updateProfile(id, {
      bodyWidth: 0.21,
      bodyHeight: 0.18,
      bodyDepth: 0.13,
      lensOffsetX: 0.03,
      lensOffsetY: 0.01,
      lensOffsetZ: -0.07,
      comment: 'Обмер корпуса',
    })
    state.replaceProfile(id, 'selected', scanner.id)
    const installed = useSceneStore.getState().config
    const next = installed.scanners[0]!
    const pose = resolveAssembly(next, installed.stands)
    expect(pose.bodyPosition).toEqual(original.bodyPosition)
    expect(pose.bodyRotation).toEqual(original.bodyRotation)
    expect(pose.opticalPosition).toEqual(
      add(
        original.bodyPosition,
        rotateVector({ x: 0.03, y: 0.01, z: -0.07 }, original.bodyRotation),
      ),
    )
    expect(
      buildSceneGeometry(installed).obstacles.find((box) => box.id === `scanner:${scanner.id}`)
        ?.size,
    ).toEqual({ x: 0.21, y: 0.18, z: 0.13 })
    const saved = serializeConfig(installed).scannerProfiles.find((profile) => profile.id === id)!
    expect(saved).toMatchObject({
      revision: 2,
      comment: 'Обмер корпуса',
      lensOffsetX: 0.03,
      bodyWidth: 0.21,
    })
    state.replaceProfile(scanner.profileId, 'selected', scanner.id)
    expect(
      resolveAssembly(useSceneStore.getState().config.scanners[0]!, installed.stands)
        .opticalPosition,
    ).toEqual(original.opticalPosition)
  })

  it('копирует общие условия в выбранные сцены, сохраняя оборудование и внутренние ссылки', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const [, four, six] = state.starterConfigurations
    const before = structuredClone(four!.config)
    state.updateContainers({ width: 1.7, gap: 0.05 })
    state.updateForklift({ x: 0.4, forkHeight: 0.35 })
    state.updateBarcodeTemplate('left', { height: 0.06, u: 0.1 })
    const source = useSceneStore.getState().config
    state.applyCommonConditions([four!.id])
    const after = useSceneStore
      .getState()
      .starterConfigurations.find((item) => item.id === four!.id)!.config
    expect(after.forklift).toEqual(source.forklift)
    expect(after.containers).toEqual(source.containers)
    expect(after.barcodes).toEqual(source.barcodes)
    expect(after.scanners).toEqual(before.scanners)
    expect(after.stands).toEqual(before.stands)
    expect(
      useSceneStore.getState().starterConfigurations.find((item) => item.id === six!.id)!.config
        .forklift,
    ).not.toEqual(source.forklift)
    state.undo()
    expect(
      useSceneStore.getState().starterConfigurations.find((item) => item.id === four!.id)!.config,
    ).toEqual(before)
  })

  it('восстанавливает активные правки после перезапуска без дубликатов стартовых схем', async () => {
    const first = await browserStore()
    const state = first.useSceneStore.getState()
    const four = state.starterConfigurations[1]!
    state.switchConfiguration(four.id)
    state.updateProject({ name: 'Четыре изменённых' })
    state.updateScanner(first.useSceneStore.getState().config.scanners[0]!.id, { yaw: 31 })
    state.saveVariant('Снимок')
    const ids = first.useSceneStore.getState().starterConfigurations.map((item) => item.id)
    const reloaded = await browserStore(first.values)
    const restored = reloaded.useSceneStore.getState()
    expect(restored.starterConfigurations.map((item) => item.id)).toEqual(ids)
    expect(restored.activeConfigurationId).toBe(four.id)
    expect(restored.config.name).toBe('Четыре изменённых')
    expect(restored.config.scanners[0]!.yaw).toBe(31)
    expect(restored.variants).toHaveLength(1)
  })

  it('сохраняет старую сцену и варианты при первом запуске нового рабочего пространства', async () => {
    const legacy = createDefaultConfig()
    legacy.name = 'Существующая работа'
    const values = new Map<string, string>([
      ['scanlab:scene:v2', JSON.stringify(serializeConfig(legacy))],
      [
        'scanlab:variants:v1',
        JSON.stringify([{ id: 'legacy', name: 'Ранее сохранён', config: serializeConfig(legacy) }]),
      ],
    ])
    const { useSceneStore } = await browserStore(values)
    const state = useSceneStore.getState()
    expect(state.config.name).toBe(legacy.name)
    expect(state.activeConfigurationId).toBeNull()
    expect(state.variants[0]!.id).toBe('legacy')
    expect(state.starterConfigurations).toHaveLength(3)
    state.switchConfiguration(state.starterConfigurations[0]!.id)
    const savedLegacy = useSceneStore
      .getState()
      .variants.find((item) => item.config.name === legacy.name && item.id !== 'legacy')
    expect(savedLegacy).toBeDefined()
    state.switchConfiguration(savedLegacy!.id)
    expect(serializeConfig(useSceneStore.getState().config)).toEqual(serializeConfig(legacy))
  })

  it('проверяет все ID рабочего пространства до изменения текущего состояния', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const starter = state.starterConfigurations[0]!
    expect(() =>
      parseWorkspace({
        kind: 'scanlab-workspace',
        version: 1,
        config: state.config,
        variants: [],
        starterConfigurations: [starter, starter],
        activeConfigurationId: starter.id,
      }),
    ).toThrow()
    expect(() =>
      state.load({
        kind: 'scanlab-workspace',
        version: 1,
        config: state.config,
        variants: [],
        starterConfigurations: [starter],
        activeConfigurationId: 'missing',
      }),
    ).toThrow()
    expect(useSceneStore.getState().config).toBe(state.config)
  })

  it('не удаляет сохранённые после правок варианты при отмене правки сцены', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    state.updateProject({ name: 'Исправлено' })
    state.saveVariant('Снимок после правки')
    const saved = structuredClone(useSceneStore.getState().variants[0]!)
    state.undo()
    expect(useSceneStore.getState().variants).toEqual([saved])
    expect(useSceneStore.getState().config.name).not.toBe('Исправлено')
  })

  it('обновляет пользовательское сохранение и не отменяет переход к нему через Undo', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    state.updateProject({ name: 'Подбор' })
    state.saveConfiguration('Мой подбор')
    const id = useSceneStore.getState().activeConfigurationId
    state.undo()
    expect(useSceneStore.getState().activeConfigurationId).toBe(id)
    expect(useSceneStore.getState().config.name).toBe('Мой подбор')
    state.updateProject({ name: 'Вторая версия' })
    state.saveConfiguration('Финальный подбор')
    expect(useSceneStore.getState().activeConfigurationId).toBe(id)
    expect(useSceneStore.getState().variants).toHaveLength(1)
    expect(useSceneStore.getState().variants[0]!.config.name).toBe('Финальный подбор')
  })
})

describe('восстановление связей конфигураций', () => {
  it('undo после удаления активного варианта оставляет валидное рабочее пространство', async () => {
    const { useSceneStore, values, WORKSPACE_STORAGE_KEY } = await browserStore()
    const state = useSceneStore.getState()
    state.saveConfiguration('Удаляемый')
    const id = useSceneStore.getState().activeConfigurationId!
    state.updateProject({ name: 'Правка' })
    state.deleteVariant(id)
    state.undo()
    expect(() => parseWorkspace(JSON.parse(values.get(WORKSPACE_STORAGE_KEY)!))).not.toThrow()
    expect(useSceneStore.getState().activeConfigurationId).toBeNull()
  })
  it('старый пользовательский ID не конфликтует с новой стартовой вкладкой', async () => {
    const { useSceneStore, values, WORKSPACE_STORAGE_KEY } = await browserStore()
    const config = createDefaultConfig()
    useSceneStore.getState().load({
      kind: 'scanlab-workspace',
      version: 1,
      config: serializeConfig(config),
      variants: [{ id: 'starter-2', name: 'Старая сцена', config: serializeConfig(config) }],
    })
    expect(useSceneStore.getState().variants).toHaveLength(1)
    expect(() => parseWorkspace(JSON.parse(values.get(WORKSPACE_STORAGE_KEY)!))).not.toThrow()
  })
  it('новый шаблон использует уже отредактированную общую модель', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const id = state.config.scanners[0]!.profileId
    state.updateProfile(id, { focalLength: 35 })
    state.createConfiguration('template', 4)
    expect(useSceneStore.getState().config.scanners.every((s) => s.focalLength === 35)).toBe(true)
  })
})

describe('профили при восстановлении истории', () => {
  it('сохраняет общие характеристики у снимка, созданного после изменения профиля', async () => {
    const { useSceneStore } = await browserStore()
    const state = useSceneStore.getState()
    const id = state.config.scanners[0]!.profileId
    state.updateProfile(id, { focalLength: 35 })
    state.updateProfile(id, { focalLength: 40 })
    state.saveVariant('Снимок после правки')
    state.undo()
    const result = useSceneStore.getState()
    expect(result.catalog.find((p) => p.id === id)!.focalLength).toBe(35)
    expect(result.variants[0]!.config.scanners.every((s) => s.focalLength === 35)).toBe(true)
  })
  it('активирует старый inline профиль без потери оптики при изменении позы', async () => {
    const config = createDefaultConfig()
    config.scannerProfiles = []
    config.scanners.forEach((s) => {
      s.profileId = 'custom-legacy-profile'
      s.focalLength = 21
    })
    const { useSceneStore } = await browserStore(
      new Map([
        ['scanlab:variants:v1', JSON.stringify([{ id: 'legacy', name: 'Старый', config }])],
      ]),
    )
    const state = useSceneStore.getState()
    state.switchConfiguration('legacy')
    const scanner = useSceneStore.getState().config.scanners[0]!
    state.updateScanner(scanner.id, { yaw: 23 })
    expect(useSceneStore.getState().config.scanners[0]!.yaw).toBe(23)
    expect(useSceneStore.getState().config.scanners[0]!.focalLength).toBe(21)
  })
})

describe('миграция пользовательских ID', () => {
  it('не заменяет старый снимок новой стартовой сценой при совпадении ID', async () => {
    const config = createDefaultConfig()
    config.name = 'Мой сохранённый'
    const { useSceneStore, values, WORKSPACE_STORAGE_KEY } = await browserStore(
      new Map([
        ['scanlab:variants:v1', JSON.stringify([{ id: 'starter-2', name: config.name, config }])],
      ]),
    )
    const state = useSceneStore.getState()
    expect(state.activeConfigurationId).toBe('starter-2')
    expect(state.variants[0]!.config.name).toBe('Мой сохранённый')
    expect(
      parseWorkspace(JSON.parse(values.get(WORKSPACE_STORAGE_KEY)!)).variants[0]!.config.name,
    ).toBe('Мой сохранённый')
  })
})

describe('каталог при первом обновлении приложения', () => {
  it('использует сохранённую оптику в новых стартовых схемах', async () => {
    const config = createDefaultConfig()
    config.scanners.forEach((s) => {
      s.focalLength = 35
    })
    const { useSceneStore } = await browserStore(
      new Map([['scanlab:scene:v2', JSON.stringify(config)]]),
    )
    expect(
      useSceneStore
        .getState()
        .starterConfigurations.every((item) =>
          item.config.scanners.every((s) => s.focalLength === 35),
        ),
    ).toBe(true)
  })
})
