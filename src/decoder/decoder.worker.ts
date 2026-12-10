import { prepareZXingModule } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { decodeRaster, type RasterFrame } from './VirtualBarcodeDecoder'

// Vite copies this npm asset into the production bundle. No external URL is used.
prepareZXingModule({ overrides: { locateFile: () => wasmUrl } })
self.onmessage = async (event: MessageEvent<RasterFrame>) => {
  try {
    self.postMessage({ result: await decodeRaster(event.data) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Ошибка декодера' })
  }
}
