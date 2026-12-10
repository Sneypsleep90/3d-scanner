export function flipPixelRows(pixels: Uint8Array, width: number, height: number) {
  const data = new Uint8ClampedArray(pixels.length)
  const stride = width * 4
  for (let y = 0; y < height; y++)
    data.set(pixels.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride)
  return data
}
