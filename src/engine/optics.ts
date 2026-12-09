import type { CameraIntrinsics, Vec3 } from '../types/config'
import { dot, radians, scale, sub } from './math'

/**
 * Conservative minimum spacing between projected bars, in pixels.
 * For a pinhole homography, perpendicular scale along U is
 * |fx fy dot(U × V, P)| / (Z · |(fx(Vx Z − X Vz), fy(Vy Z − Y Vz))|).
 * Both denominator factors are bounded over the entire rectangle by their
 * corner maxima. This avoids averaging perspective scale or counting shear
 * along the bars as useful resolution. No WebGL or Three.js dependency.
 */
export function minimumPixelsPerModule(
  cameraCorners: Vec3[],
  scanner: CameraIntrinsics,
  width: number,
  height: number,
  moduleWidth: number,
) {
  if (cameraCorners.length !== 4 || cameraCorners.some((point) => point.z <= 1e-5)) return 0
  const origin = cameraCorners[0]!
  const u = scale(sub(cameraCorners[1]!, origin), 1 / width)
  const v = scale(sub(cameraCorners[3]!, origin), 1 / height)
  const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x }
  const fx = scanner.resolutionWidth / (2 * Math.tan(radians(scanner.horizontalFov / 2)))
  const fy = scanner.resolutionHeight / (2 * Math.tan(radians(scanner.verticalFov / 2)))
  const numerator = fx * fy * Math.abs(dot(normal, origin))
  const maxDepth = Math.max(...cameraCorners.map((point) => point.z))
  const maxBarDerivativeNumerator = Math.max(
    ...cameraCorners.map((point) =>
      Math.hypot(fx * (v.x * point.z - point.x * v.z), fy * (v.y * point.z - point.y * v.z)),
    ),
  )
  const denominator = maxDepth * maxBarDerivativeNumerator
  return denominator > 1e-12 ? (numerator / denominator) * moduleWidth : 0
}
