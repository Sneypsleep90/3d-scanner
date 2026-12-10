import { useEffect, type MutableRefObject } from 'react'
import { useThree } from '@react-three/fiber'
import { SRGBColorSpace, Vector4, WebGLRenderTarget } from 'three'
import type { RasterFrame } from './VirtualBarcodeDecoder'
import { flipPixelRows } from './pixels'

export type FrameCapture = () => RasterFrame

/** Renders the very same scene through its calibrated optical camera at sensor resolution. */
export function FrameCaptureBridge({
  width,
  height,
  captureRef,
  onReady,
}: {
  width: number
  height: number
  captureRef: MutableRefObject<FrameCapture | null>
  onReady: (ready: boolean) => void
}) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    captureRef.current = () => {
      if (gl.getContext().isContextLost()) throw new Error('Контекст WebGL потерян')
      if (width > gl.capabilities.maxTextureSize || height > gl.capabilities.maxTextureSize)
        throw new Error(
          `Разрешение ${width} × ${height} превышает возможности WebGL. Кадр не уменьшен.`,
        )
      const target = new WebGLRenderTarget(width, height)
      target.texture.colorSpace = SRGBColorSpace
      const previous = gl.getRenderTarget()
      const viewport = gl.getViewport(new Vector4())
      const scissor = gl.getScissor(new Vector4())
      const scissorTest = gl.getScissorTest()
      try {
        gl.setRenderTarget(target)
        gl.setViewport(0, 0, width, height)
        gl.setScissorTest(false)
        gl.render(scene, camera)
        const pixels = new Uint8Array(width * height * 4)
        gl.readRenderTargetPixels(target, 0, 0, width, height, pixels)
        return { width, height, data: flipPixelRows(pixels, width, height) }
      } finally {
        gl.setRenderTarget(previous)
        gl.setViewport(viewport)
        gl.setScissor(scissor)
        gl.setScissorTest(scissorTest)
        target.dispose()
      }
    }
    onReady(true)
    return () => {
      captureRef.current = null
      onReady(false)
    }
  }, [gl, scene, camera, width, height, captureRef, onReady])
  return null
}

export function rasterDataUrl(frame: RasterFrame) {
  const canvas = document.createElement('canvas')
  canvas.width = frame.width
  canvas.height = frame.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Не удалось сохранить виртуальный кадр')
  context.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0)
  return canvas.toDataURL('image/png')
}
