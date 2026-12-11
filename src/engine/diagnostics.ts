import type { SceneConfig } from '../types/config'
import type { PairResult } from './visibility'
import type { SpecificationKey } from './specifications'

export type ProfileDiagnostics = {
  profileId: string
  name: string
  scannerIds: string[]
  missing: SpecificationKey[]
  unverified: SpecificationKey[]
  needsProfileConfirmation: boolean
}
/** Current pair requirements are the single source for the form and the configuration summary. */
export function configurationDiagnostics(
  config: SceneConfig,
  results: PairResult[],
): ProfileDiagnostics[] {
  const groups = new Map<string, ProfileDiagnostics>()
  for (const scanner of config.scanners.filter((item) => item.enabled)) {
    let group = groups.get(scanner.profileId)
    if (!group) {
      group = {
        profileId: scanner.profileId,
        name:
          config.scannerProfiles.find((item) => item.id === scanner.profileId)?.name ??
          scanner.model,
        scannerIds: [],
        missing: [],
        unverified: [],
        needsProfileConfirmation: false,
      }
      groups.set(scanner.profileId, group)
    }
    group.scannerIds.push(scanner.id)
    const pairs = results.filter(
      (pair) =>
        pair.scannerId === scanner.id &&
        pair.status !== 'disabled' &&
        (pair.geometry.status === 'VISIBLE' ||
          pair.geometry.status === 'UNKNOWN' ||
          pair.geometry.status === 'PARTIALLY_VISIBLE'),
    )
    const missing = pairs.flatMap((pair) =>
      (pair.checks ?? [])
        .filter((item) => item.status !== 'NOT_APPLICABLE')
        .flatMap((item) => item.missing),
    )
    group.missing = [...new Set([...group.missing, ...missing])]
    group.unverified = [
      ...new Set([...group.unverified, ...pairs.flatMap((pair) => pair.unverifiedSpecifications)]),
    ].filter((key) => !group.missing.includes(key))
    group.needsProfileConfirmation ||= pairs.length > 0 && scanner.dataSource !== 'datasheet'
  }
  return [...groups.values()].filter(
    (group) => group.missing.length || group.unverified.length || group.needsProfileConfirmation,
  )
}
