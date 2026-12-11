import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { prepareZXingModule } from 'zxing-wasm/reader'
import { decodeRaster, flipPixelRows } from '../src/decoder/VirtualBarcodeDecoder'
import {
  createDecoderReport,
  decoderSourceKey,
  decodeSummary,
  parseDecoderReports,
  readDecoderReports,
  saveDecoderReports,
} from '../src/decoder/reports'
import { createDefaultConfig } from '../src/store/defaults'
import { registerProfiles } from '../src/types/config'
import { getMarking } from '../src/engine/marking'

beforeAll(async () => {
  prepareZXingModule({
    overrides: {
      wasmBinary: await readFile(
        new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url),
      ),
    },
  })
})

function barcodeRaster(inverted = false) {
  const label = createDefaultConfig().barcodes[0]!
  const marking = getMarking(label)
  const width = 600,
    height = 220,
    module = 4,
    left = 60
  const data = new Uint8ClampedArray(width * height * 4).fill(inverted ? 0 : 255)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  let x = left
  marking.bars!.forEach((bar, index) => {
    if (index % 2 === 0) {
      for (let y = 30; y < 190; y++) {
        for (let dx = 0; dx < bar * module; dx++) {
          const i = (y * width + x + dx) * 4
          data[i] = data[i + 1] = data[i + 2] = inverted ? 255 : 0
        }
      }
    }
    x += bar * module
  })
  return { width, height, data }
}

describe('real virtual barcode decoding', () => {
  it('decodes an EAN-13 raster with coordinates and rejects a blank image', async () => {
    const raster = barcodeRaster()
    const result = await decodeRaster(raster)
    expect(result.detections.map((item) => item.value)).toContain(
      createDefaultConfig().barcodes[0]!.value,
    )
    expect(result.detections[0]!.corners).toHaveLength(4)
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
    raster.data.fill(255)
    expect((await decodeRaster(raster)).detections).toEqual([])
  })

  it('labels successful inverse decoding explicitly', async () => {
    const result = await decodeRaster(barcodeRaster(true))
    expect(result.detections).toHaveLength(1)
    expect(result.detections[0]!.inverted).toBe(true)
    expect(result.inversionAttempted).toBe(true)
  })

  it('flips WebGL pixels vertically without reversing horizontal order', () => {
    const pixels = new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255])
    expect(Array.from(flipPixelRows(pixels, 2, 2))).toEqual([
      7, 8, 9, 255, 10, 11, 12, 255, 1, 2, 3, 255, 4, 5, 6, 255,
    ])
  })
})

describe('decoder provenance and persistence', () => {
  it('invalidates results for geometry, pose and profile changes but permits renaming', () => {
    const config = registerProfiles(createDefaultConfig())
    const scanner = config.scanners[0]!
    const key = decoderSourceKey(config, scanner.id)
    const renamed = structuredClone(config)
    renamed.name = 'Новое название'
    expect(decoderSourceKey(renamed, scanner.id)).toBe(key)
    for (const change of [
      (next: typeof config) => (next.forklift.forkHeight += 0.1),
      (next: typeof config) => (next.scanners[0]!.yaw += 1),
      (next: typeof config) => (next.scanners[0]!.resolutionWidth = 4096),
      (next: typeof config) =>
        (next.scannerProfiles[0]!.datasheetReference = 'Новая редакция паспорта'),
      (next: typeof config) => (next.barcodes[0]!.moduleWidth += 0.001),
    ]) {
      const next = structuredClone(config)
      change(next)
      expect(decoderSourceKey(next, scanner.id)).not.toBe(key)
    }
  })

  it('maps actual values after decoding, preserves independent reports and marks old data stale', () => {
    const config = createDefaultConfig()
    const scanner = config.scanners[0]!
    const report = createDecoderReport(config, scanner.id, {
      width: 1920,
      height: 1080,
      durationMs: 10,
      inversionAttempted: true,
      detections: [
        { value: config.barcodes[0]!.value, format: 'EAN-13', corners: [], inverted: false },
        { value: config.barcodes[1]!.value, format: 'EAN-13', corners: [], inverted: false },
      ],
    })
    expect(report.matchedContainerIds).toHaveLength(1)
    const storage = new Map<string, string>()
    const adapter = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value)
      },
    }
    expect(saveDecoderReports([report], adapter)).toBe(true)
    const reloaded = readDecoderReports(adapter)
    expect(reloaded).toEqual([report])
    expect(decodeSummary(config, reloaded)).toMatchObject({
      matched: 1,
      expected: 3,
      stale: 0,
      performed: 1,
    })
    config.forklift.forkHeight += 0.1
    expect(decodeSummary(config, reloaded)).toMatchObject({
      matched: 0,
      expected: 3,
      stale: 1,
      performed: 0,
    })
    expect(() => parseDecoderReports([{ ...report, durationMs: -1 }])).toThrow()
  })

  it('uses decoded coordinates to distinguish sides with the same container value', () => {
    const config = createDefaultConfig()
    const label = config.barcodes[0]!
    const polygon = [
      { x: 10, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 70 },
      { x: 10, y: 70 },
    ]
    const report = createDecoderReport(
      config,
      config.scanners[0]!.id,
      {
        width: 1920,
        height: 1080,
        durationMs: 1,
        inversionAttempted: true,
        detections: [{ value: label.value, format: 'EAN-13', corners: polygon, inverted: false }],
      },
      [
        { barcodeId: label.id, projectedFramePolygon: polygon },
        {
          barcodeId: config.barcodes[1]!.id,
          projectedFramePolygon: polygon.map((point) => ({ ...point, x: point.x + 200 })),
        },
      ],
    )
    expect(report.matchedBarcodeIds).toEqual([label.id])
  })

  it('rejects invalid saved results atomically and tolerates unavailable storage', () => {
    expect(() => parseDecoderReports([{ scannerId: 'made-up' }])).toThrow()
    expect(readDecoderReports({ getItem: () => '{invalid' })).toEqual([])
    expect(
      saveDecoderReports([], {
        setItem: () => {
          throw new Error('quota')
        },
      }),
    ).toBe(false)
  })

  it('keeps saved decoder reports current when old profiles gain only empty diagnostic defaults', () => {
    const config = registerProfiles(createDefaultConfig())
    const scanner = config.scanners[0]!
    const report = createDecoderReport(config, scanner.id, {
      width: 5120,
      height: 5120,
      durationMs: 1,
      inversionAttempted: false,
      detections: [
        { value: config.barcodes[0]!.value, format: 'EAN-13', corners: [], inverted: false },
      ],
    })
    const oldInput: unknown = JSON.parse(report.sourceKey)
    if (typeof oldInput !== 'object' || oldInput === null) throw new Error('Invalid source key')
    for (const list of Object.values(oldInput)) {
      if (!Array.isArray(list)) continue
      const profiles: unknown[] = list
      for (const profile of profiles) {
        if (typeof profile !== 'object' || profile === null) continue
        Reflect.deleteProperty(profile, 'specificationSources')
        Reflect.deleteProperty(profile, 'readingMapSymbologies')
      }
    }
    report.sourceKey = JSON.stringify(oldInput)
    expect(decodeSummary(config, [report])).toMatchObject({ performed: 1, matched: 1, stale: 0 })
    const changed = structuredClone(config)
    changed.scanners[0]!.specificationSources.minDistance = {
      kind: 'measured',
      reference: 'New measurement',
    }
    expect(decodeSummary(changed, [report])).toMatchObject({ performed: 0, stale: 1 })
    const newMap = structuredClone(config)
    newMap.scanners[0]!.readingMapSymbologies = ['ean13']
    expect(decoderSourceKey(newMap, scanner.id)).not.toBe(report.sourceKey)
  })
})
