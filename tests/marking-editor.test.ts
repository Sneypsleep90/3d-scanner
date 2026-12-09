import { expect, it } from 'vitest'
import { dragMarking, resizeMarking, markingExtents } from '../src/engine/markingEditor'
import { createBarcode } from '../src/store/defaults'

it('keeps a rotated label and its margins on the face during dragging', () => {
  const label = { ...createBarcode('box', 0), width: 0.2, height: 0.1, rotation: 90, margin: 0.01 }
  const patch = dragMarking(label, { width: 1, height: 0.6 }, 2, 2)
  expect(patch.u).toBeCloseTo(0.44)
  expect(patch.v).toBeCloseTo(0.19)
  expect(markingExtents(label).width).toBeCloseTo(0.1)
})
it('resizes a linear symbol with its module width and keeps the opposite corner fixed', () => {
  const label = { ...createBarcode('box', 0), width: 0.16, height: 0.09 }
  const next = { ...label, ...resizeMarking(label, 0.08, 0.03) }
  expect(next.width).toBeCloseTo(0.24)
  expect(next.height).toBeCloseTo(0.12)
  expect(next.moduleWidth).toBeCloseTo(label.moduleWidth * 1.5)
  expect(next.u - next.width / 2).toBeCloseTo(label.u - label.width / 2)
  expect(next.v + next.height / 2).toBeCloseTo(label.v + label.height / 2)
})
