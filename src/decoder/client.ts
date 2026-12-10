import { z } from 'zod'
import { DecoderDetectionSchema } from './reports'
import type { RasterDecode, RasterFrame } from './VirtualBarcodeDecoder'

const responseSchema = z.object({
  result: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    durationMs: z.number().finite().nonnegative(),
    inversionAttempted: z.boolean(),
    detections: z.array(DecoderDetectionSchema),
  }),
})

/** Each explicit request owns a worker, which is always terminated on completion/cancellation. */
export class VirtualBarcodeDecoder {
  private worker: Worker | null = null
  private rejectPending: ((reason: Error) => void) | null = null

  decode(frame: RasterFrame): Promise<RasterDecode> {
    this.dispose()
    return new Promise((resolve, reject) => {
      this.rejectPending = reject
      try {
        const worker = new Worker(new URL('./decoder.worker.ts', import.meta.url), {
          type: 'module',
        })
        this.worker = worker
        worker.onmessage = (event: MessageEvent<unknown>) => {
          const parsed = responseSchema.safeParse(event.data)
          if (parsed.success) {
            this.finish()
            resolve(parsed.data.result)
          } else {
            const failure = z.object({ error: z.string() }).safeParse(event.data)
            this.finish()
            reject(new Error(failure.success ? failure.data.error : 'Некорректный ответ декодера'))
          }
        }
        worker.onerror = (event) => {
          this.finish()
          reject(new Error(event.message || 'Ошибка Worker декодера'))
        }
        worker.onmessageerror = () => {
          this.finish()
          reject(new Error('Не удалось передать кадр декодеру'))
        }
        worker.postMessage(frame, [frame.data.buffer])
      } catch (error) {
        this.finish()
        reject(error)
      }
    })
  }

  private finish() {
    this.worker?.terminate()
    this.worker = null
    this.rejectPending = null
  }

  dispose() {
    const reject = this.rejectPending
    this.finish()
    reject?.(new DOMException('Декодирование отменено', 'AbortError'))
  }
}
