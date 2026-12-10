import { readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import type { DecoderDetection } from './reports'

export type RasterFrame = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }
export type RasterDecode = {
  width: number
  height: number
  detections: DecoderDetection[]
  durationMs: number
  inversionAttempted: boolean
}

/** No scene identities or expected values cross this raster-only boundary. */
export async function decodeRaster(frame: RasterFrame): Promise<RasterDecode> {
  if (
    !Number.isSafeInteger(frame.width) ||
    !Number.isSafeInteger(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    frame.data.length !== frame.width * frame.height * 4
  )
    throw new Error('Некорректный растровый кадр')
  const start = performance.now()
  const options: ReaderOptions = {
    formats: ['EAN-13', 'Code128', 'QRCode', 'DataMatrix'],
    tryHarder: true,
    tryRotate: true,
    tryInvert: false,
    tryDownscale: false,
    maxNumberOfSymbols: 255,
  }
  const decoded = await readBarcodes({ ...frame, colorSpace: 'srgb' }, options)
  // ZXing's linear reader does not invert EAN-13 itself. Try the inverted raster explicitly.
  const inverse = new Uint8ClampedArray(frame.data)
  for (let i = 0; i < inverse.length; i += 4) {
    inverse[i] = 255 - inverse[i]!
    inverse[i + 1] = 255 - inverse[i + 1]!
    inverse[i + 2] = 255 - inverse[i + 2]!
  }
  const inverted = await readBarcodes({ ...frame, data: inverse, colorSpace: 'srgb' }, options)
  const detections = [
    ...decoded.map((item) => ({ item, inverted: item.isInverted })),
    ...inverted.map((item) => ({ item, inverted: true })),
  ]
    .filter(({ item }) => item.isValid)
    .filter(
      ({ item }, index, items) =>
        !items
          .slice(0, index)
          .some(
            ({ item: previous }) =>
              previous.text === item.text &&
              Math.abs(previous.position.topLeft.x - item.position.topLeft.x) < 8 &&
              Math.abs(previous.position.topLeft.y - item.position.topLeft.y) < 8,
          ),
    )
    .map(({ item, inverted }) => ({
      value: item.text,
      format: item.format,
      inverted,
      corners: [
        item.position.topLeft,
        item.position.topRight,
        item.position.bottomRight,
        item.position.bottomLeft,
      ],
    }))
  return {
    width: frame.width,
    height: frame.height,
    durationMs: performance.now() - start,
    inversionAttempted: true,
    detections,
  }
}

export { flipPixelRows } from './pixels'
