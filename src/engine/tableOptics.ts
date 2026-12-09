import type { Scanner, Vec3 } from '../types/config'
import { interpolateFovTable } from './calibration'

const EPS = 1e-9
function clip(polygon: Vec3[], plane: (point: Vec3) => number) {
  const result: Vec3[] = []
  polygon.forEach((point, index) => {
    const previous = polygon[(index + polygon.length - 1) % polygon.length]!
    const a = plane(previous),
      b = plane(point)
    if (a <= EPS !== b <= EPS) {
      const t = a / (a - b)
      result.push({
        x: previous.x + (point.x - previous.x) * t,
        y: previous.y + (point.y - previous.y) * t,
        z: previous.z + (point.z - previous.z) * t,
      })
    }
    if (b <= EPS) result.push(point)
  })
  return result
}
/** Piecewise linear table volume; corner depths and table breakpoints bound every edge. */
export function tableOptics(scanner: Scanner, corners: Vec3[]) {
  const near = Math.min(...corners.map((point) => point.z)),
    far = Math.max(...corners.map((point) => point.z))
  const rows = scanner.fovTable.filter(
    (row) => row.distance >= near - EPS && row.distance <= far + EPS,
  )
  const samples = [...corners]
  for (const row of rows)
    corners.forEach((a, index) => {
      const b = corners[(index + 1) % corners.length]!
      if (Math.abs(b.z - a.z) > EPS) {
        const t = (row.distance - a.z) / (b.z - a.z)
        if (t >= 0 && t <= 1)
          samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: row.distance })
      }
    })
  let full = true,
    missing = false
  const minimums: number[] = []
  for (const point of samples) {
    const row = interpolateFovTable(scanner, point.z)
    if (!row) {
      missing = true
      continue
    }
    if (Math.abs(point.x) > row.width / 2 + EPS || Math.abs(point.y) > row.height / 2 + EPS)
      full = false
    if (row.minModule !== null) minimums.push(row.minModule)
  }
  // An interior passport threshold can be worse than all four corner thresholds.
  for (const row of rows) if (row.minModule !== null) minimums.push(row.minModule)
  let intersects = false
  const table = scanner.fovTable
  if (table.length === 1 && !missing) {
    const row = table[0]!
    let polygon = corners
    for (const axis of ['x', 'y'] as const)
      for (const sign of [-1, 1])
        polygon = clip(polygon, (p) => sign * p[axis] - (axis === 'x' ? row.width : row.height) / 2)
    intersects = polygon.length >= 3
  }
  for (let i = 1; i < table.length && !intersects; i++) {
    const a = table[i - 1]!,
      b = table[i]!
    if (b.distance < near - EPS || a.distance > far + EPS) continue
    const slopeW = (b.width - a.width) / (b.distance - a.distance)
    const slopeH = (b.height - a.height) / (b.distance - a.distance)
    let polygon = clip(corners, (p) => a.distance - p.z)
    polygon = clip(polygon, (p) => p.z - b.distance)
    for (const axis of ['x', 'y'] as const)
      for (const sign of [-1, 1]) {
        const slope = axis === 'x' ? slopeW : slopeH,
          base = axis === 'x' ? a.width : a.height
        polygon = clip(polygon, (p) => sign * p[axis] - (base + slope * (p.z - a.distance)) / 2)
      }
    intersects = polygon.length >= 3
  }
  return { full, missing, intersects, minModule: minimums.length ? Math.max(...minimums) : null }
}
