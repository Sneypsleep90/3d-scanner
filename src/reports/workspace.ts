import { useSceneStore } from '../store/sceneStore'
import { serializeConfig, type SceneConfig } from '../types/config'
import { useDecoderReports } from '../decoder/reports'
import { evaluateScene, summarize } from '../engine/visibility'
import { downloadText } from './export'

/** Calculations saved alongside the inputs are informational. Imports evaluate the inputs again. */
function calculationSnapshot(config: SceneConfig) {
  const results = evaluateScene(config)
  const summary = summarize(
    results,
    config.containers.items,
    config.criteria.redundancyTarget,
    config.criteria.coverageMode,
  )
  return {
    coveredContainers: summary.covered,
    redundantContainers: summary.redundant,
    pairs: results.map(
      ({ scannerId, barcodeId, verdict, eligible, geometricPass, pixelsPerModule, reason }) => ({
        scannerId,
        barcodeId,
        verdict,
        eligible,
        geometricPass,
        pixelsPerModule,
        reason,
      }),
    ),
  }
}

export function downloadWorkspace() {
  const { config, variants, starterConfigurations, activeConfigurationId, catalog } =
    useSceneStore.getState()
  const snapshots = [...starterConfigurations, ...variants]
  const serializeSaved = (item: (typeof snapshots)[number]) => ({
    ...item,
    config: serializeConfig(item.id === activeConfigurationId ? config : item.config),
  })
  const data = {
    kind: 'scanlab-workspace',
    version: 1,
    config: serializeConfig(config),
    variants: variants.map(serializeSaved),
    starterConfigurations: starterConfigurations.map(serializeSaved),
    activeConfigurationId,
    catalog,
    decoderReports: useDecoderReports.getState().reports,
    calculations: [
      ...snapshots.map((item) => ({
        configurationId: item.id,
        ...calculationSnapshot(item.id === activeConfigurationId ? config : item.config),
      })),
      ...(activeConfigurationId === null
        ? [{ configurationId: null, ...calculationSnapshot(config) }]
        : []),
    ],
  }
  downloadText('scanlab-workspace.json', JSON.stringify(data, null, 2), 'application/json')
}
