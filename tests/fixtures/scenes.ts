import {
  createBarcode,
  createDefaultConfig,
  aimAngles,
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
  config.barcodes = config.containers.items.map((item, index) => ({ ...createBarcode(item.id, index), side: 'front' as const }))
  delete config.modelRevision
  config.scannerProfiles = []
  // Historical optical poses for the original projection/shear counterexamples.
  const positions = [{ x: -0.15, y: 0.8, z: 2.15 }, { x: 0.15, y: 1.58, z: 2.15 }]
  config.stands = positions.map((position, i) => ({ id: `ST-${i+1}`, name: `Стойка ${i+1}`, position: { x: position.x, y: 0, z: position.z }, height: position.y - 0.12, yaw: 0, price: null }))
  config.scanners = positions.map((position, i) => ({ ...createScanner(i), position, ...aimAngles(position, { x: 0, y: position.y - 0.04, z: 0.4 }), mountId: `ST-${i+1}`, mountOffset: { x: 0, y: 0.12, z: 0 }, bracketOffset: { x: 0, y: 0, z: 0 }, opticalOffset: { x: 0, y: 0, z: 0 } }))
  return config
}
