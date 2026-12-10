import {
  applyProfile,
  cloneConfig,
  parseConfig,
  registerProfiles,
  type SavedConfiguration,
  type ScannerProfile,
  type SceneConfig,
} from '../types/config'
import { createDefaultConfig, createLayout } from './defaults'

export const STARTER_SCHEMES = [
  { id: 'starter-2', name: '2 сканера — 1 + 1', count: 2 },
  { id: 'starter-4', name: '4 сканера — 2 + 2', count: 4 },
  { id: 'starter-6', name: '6 сканеров — 3 + 3', count: 6 },
] as const

const freshId = (prefix: string) => `${prefix}-${globalThis.crypto.randomUUID()}`

/** Metadata identifies tabs; physical objects get independent generated identities. */
export function createConfigurationScene(count: number, conditions?: SceneConfig): SceneConfig {
  const config = cloneConfig(conditions ?? createDefaultConfig())
  if (!conditions) {
    const containerIds = new Map(config.containers.items.map((item) => [item.id, freshId('C')]))
    config.containers.items = config.containers.items.map((item) => ({
      ...item,
      id: containerIds.get(item.id)!,
    }))
    config.barcodes = config.barcodes.map((barcode) => ({
      ...barcode,
      id: freshId('BC'),
      containerId: containerIds.get(barcode.containerId)!,
    }))
  }
  const layout = createLayout(
    config,
    { count, layout: 'opposite', distance: 1.75 },
    config.scanners[0],
  )
  const standIds = new Map(layout.stands.map((stand) => [stand.id, freshId('ST')]))
  return parseConfig(
    registerProfiles({
      ...config,
      stands: layout.stands.map((stand) => ({ ...stand, id: standIds.get(stand.id)! })),
      scanners: layout.scanners.map((scanner) => ({
        ...scanner,
        id: freshId('S'),
        mountId: scanner.mountId ? standIds.get(scanner.mountId)! : null,
      })),
    }),
  )
}

export function createStarterConfigurations(): SavedConfiguration[] {
  const conditions = createConfigurationScene(0)
  // Keep the educational default model when building the installations.
  conditions.scanners = createDefaultConfig().scanners.slice(0, 1)
  return STARTER_SCHEMES.map((scheme) => ({
    id: scheme.id,
    name: scheme.name,
    config: { ...createConfigurationScene(scheme.count, conditions), name: scheme.name },
  }))
}

/** Update linked specifications without sharing mutable snapshots or moving any pivot. */
export function applyConfigurationProfile(
  config: SceneConfig,
  profile: ScannerProfile,
  scannerIds?: string[],
): SceneConfig {
  const selected = config.scanners.filter((scanner) =>
    scannerIds ? scannerIds.includes(scanner.id) : scanner.profileId === profile.id,
  )
  if (!selected.length) return config
  const ids = new Set(selected.map((scanner) => scanner.id))
  return parseConfig({
    ...config,
    scannerProfiles: [
      ...config.scannerProfiles.filter((item) => item.id !== profile.id),
      structuredClone(profile),
    ],
    scanners: config.scanners.map((scanner) =>
      ids.has(scanner.id) ? applyProfile(scanner, profile) : scanner,
    ),
  })
}

/** Conditions are copied by semantic owner/side, preserving each target's identities. */
export function copyCommonConditions(source: SceneConfig, target: SceneConfig): SceneConfig {
  const itemIndex = new Map(target.containers.items.map((item, index) => [item.id, index]))
  return parseConfig({
    ...target,
    forklift: structuredClone(source.forklift),
    containers: {
      ...structuredClone(source.containers),
      items: target.containers.items.map((item, index) => ({
        ...structuredClone(source.containers.items[index]!),
        id: item.id,
        name: item.name,
      })),
    },
    barcodes: target.barcodes.map((barcode) => {
      const owner = source.containers.items[itemIndex.get(barcode.containerId)!]
      const model = source.barcodes.find(
        (item) => item.containerId === owner?.id && item.side === barcode.side,
      )
      return model
        ? {
            ...structuredClone(model),
            id: barcode.id,
            containerId: barcode.containerId,
            value: barcode.value,
          }
        : barcode
    }),
  })
}
