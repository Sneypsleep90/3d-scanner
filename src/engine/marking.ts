import bwipjs from 'bwip-js/generic'
import type { Barcode, Symbology } from '../types/config'

export const QUIET_MINIMUMS = {
  ean13: { left: 11, right: 7, top: 0, bottom: 0 },
  code128: { left: 10, right: 10, top: 0, bottom: 0 },
  qr: { left: 4, right: 4, top: 4, bottom: 4 },
  datamatrix: { left: 1, right: 1, top: 1, bottom: 1 },
} as const
const BCID = { ean13: 'ean13', code128: 'code128', qr: 'qrcode', datamatrix: 'datamatrix' } as const
export type EncodedMarking = {
  columns: number
  rows: number
  matrix: number[] | null
  bars: number[] | null
  error: string | null
}
export type Marking = EncodedMarking & {
  valid: boolean
  requiredWidth: number
  requiredHeight: number
  symbolWidth: number
  symbolHeight: number
  offsetX: number
  offsetY: number
}
const cache = new Map<string, EncodedMarking>()
function encode(symbology: Symbology, value: string): EncodedMarking {
  const key = `${symbology}\u0000${value}`
  const existing = cache.get(key)
  if (existing) return existing
  let result: EncodedMarking
  try {
    if (!value) throw new Error('Содержимое маркировки пустое')
    if (symbology === 'ean13' && !/^\d{13}$/.test(value))
      throw new Error('EAN-13 требует 13 цифр с корректной контрольной цифрой')
    const raw = bwipjs.raw({ bcid: BCID[symbology], text: value })[0]
    if (!raw) throw new Error('Кодировщик не сформировал символ')
    if ('pixs' in raw)
      result = { columns: raw.pixx, rows: raw.pixy, matrix: raw.pixs, bars: null, error: null }
    else
      result = {
        columns: raw.sbs.reduce((sum, width) => sum + width, 0),
        rows: 1,
        matrix: null,
        bars: raw.sbs,
        error: null,
      }
  } catch (error) {
    result = {
      columns: 0,
      rows: 0,
      matrix: null,
      bars: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  if (cache.size >= 512) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}
export function getMarking(barcode: Barcode): Marking {
  const encoded = encode(barcode.symbology, barcode.value)
  const q = barcode.quietZone,
    m = barcode.moduleWidth,
    minimum = QUIET_MINIMUMS[barcode.symbology]
  const symbolWidth = encoded.columns * m
  const symbolHeight = encoded.matrix ? encoded.rows * m : barcode.height - (q.top + q.bottom) * m
  const requiredWidth = symbolWidth + (q.left + q.right) * m
  const requiredHeight = encoded.matrix
    ? symbolHeight + (q.top + q.bottom) * m
    : Math.max(m, symbolHeight) + (q.top + q.bottom) * m
  const insufficientQuiet = (['left', 'right', 'top', 'bottom'] as const).some(
    (side) => q[side] < minimum[side],
  )
  const error =
    encoded.error ??
    (insufficientQuiet
      ? 'Недостаточные свободные зоны для выбранного типа кода'
      : requiredWidth > barcode.width + 1e-10 ||
          requiredHeight > barcode.height + 1e-10 ||
          symbolHeight <= 0
        ? 'Символ с заданным модулем и свободными зонами не помещается на этикетке'
        : null)
  return {
    ...encoded,
    error,
    valid: error === null,
    requiredWidth,
    requiredHeight,
    symbolWidth,
    symbolHeight,
    offsetX: (barcode.width - symbolWidth + (q.left - q.right) * m) / 2,
    offsetY: (barcode.height - symbolHeight + (q.top - q.bottom) * m) / 2,
  }
}
