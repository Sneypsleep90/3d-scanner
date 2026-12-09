import {
  createBarcode,
  createDefaultConfig,
  createLayout,
  createScanner,
} from '../../src/store/defaults'

/** Historical physical example retained for the original regression counterexamples. */
export function createFixtureConfig() {
  const config = createDefaultConfig()
  config.containers.height = 0.52
  config.containers.markingTemplates = null
  config.containers.items = config.containers.items.map((item, index) => ({
    ...item,
    height: 0.52,
    position: { x: 0, y: 0.52 * (index + 0.5), z: 0.575 },
  }))
  config.barcodes = config.containers.items.map((item, index) => createBarcode(item.id, index))
  config.scannerProfiles = []
  Object.assign(
    config,
    createLayout(config, { count: 2, layout: 'front', distance: 1.75 }, createScanner(0)),
  )
  return config
}
