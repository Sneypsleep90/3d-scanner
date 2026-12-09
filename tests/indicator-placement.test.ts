import { describe, expect, it } from 'vitest'
import { createDefaultConfig } from '../src/store/defaults'
import { buildSceneGeometry, barcodeIndicatorLayout } from '../src/engine/geometry'
import { dot, sub } from '../src/engine/math'

describe('поверхностные индикаторы', () => {
  it.each([0, 37, 143])('смещает всю рамку наружу по нормали при yaw %s', (yaw) => {
    const config = createDefaultConfig()
    config.forklift.yaw = yaw
    config.barcodes[0]!.rotation = 29
    const barcode = buildSceneGeometry(config).barcodes[0]!
    const before = structuredClone(barcode)
    const overlay = barcodeIndicatorLayout(barcode)
    for (let n = 0; n < 4; n++)
      expect(dot(sub(overlay.frame[n]!, barcode.corners[n]!), barcode.normal)).toBeCloseTo(0.024)
    for (const point of overlay.icon)
      expect(dot(sub(point, barcode.center), barcode.normal)).toBeCloseTo(0.024)
    expect(barcode).toEqual(before)
    expect(overlay.icon.every((point) => point.y === barcode.center.y)).toBe(false)
  })
})
