import type { Barcode } from '../types/config'
import { radians } from './math'

export function markingExtents(label: Barcode) {
  const c = Math.abs(Math.cos(radians(label.rotation))),
    s = Math.abs(Math.sin(radians(label.rotation)))
  return { width: c * label.width + s * label.height, height: s * label.width + c * label.height }
}
/** Face-space deltas use metres, +U right and +V up. */
export function dragMarking(
  label: Barcode,
  face: { width: number; height: number },
  dx: number,
  dy: number,
) {
  const extent = markingExtents(label)
  const uMax = Math.max(0, (face.width - extent.width) / 2 - label.margin)
  const vMax = Math.max(0, (face.height - extent.height) / 2 - label.margin)
  return {
    u: Math.max(-uMax, Math.min(uMax, label.u + dx)),
    v: Math.max(-vMax, Math.min(vMax, label.v + dy)),
  }
}
/** Deltas are in SVG face space (+X right, +Y down). Opposite corner stays fixed. */
export function resizeMarking(label: Barcode, dx: number, dy: number) {
  const a = -radians(label.rotation),
    c = Math.cos(a),
    s = Math.sin(a)
  const width = Math.max(0.001, label.width + c * dx + s * dy)
  const height = Math.max(0.001, label.height - s * dx + c * dy)
  const dw = width - label.width,
    dh = height - label.height
  return {
    width,
    height,
    moduleWidth: (label.moduleWidth * width) / label.width,
    u: label.u + (c * dw - s * dh) / 2,
    v: label.v - (s * dw + c * dh) / 2,
  }
}
