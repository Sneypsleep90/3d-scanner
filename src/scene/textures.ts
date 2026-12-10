import type { Barcode } from '../types/config'
import { getMarking } from '../engine/marking'
import { CanvasTexture, SRGBColorSpace } from 'three'

export function barcodeTexture(label: Barcode) {
  const canvas = document.createElement('canvas')
  const factor = 1024 / Math.max(label.width, label.height)
  canvas.width = Math.max(32, Math.ceil(label.width * factor))
  canvas.height = Math.max(32, Math.ceil(label.height * factor))
  const context = canvas.getContext('2d')!
  const marking = getMarking(label)
  const bg = label.inverted ? '#737a80' : '#fcfcfa'
  const fg = label.inverted ? '#ffffff' : '#161c22'
  context.fillStyle = bg
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = fg
  const sx = canvas.width / label.width,
    sy = canvas.height / label.height
  if (marking.matrix) {
    marking.matrix.forEach((value, i) => {
      if (value)
        context.fillRect(
          (marking.offsetX + (i % marking.columns) * label.moduleWidth) * sx,
          (marking.offsetY + Math.floor(i / marking.columns) * label.moduleWidth) * sy,
          label.moduleWidth * sx,
          label.moduleWidth * sy,
        )
    })
  } else if (marking.bars) {
    let x = marking.offsetX
    marking.bars.forEach((width, i) => {
      if (i % 2 === 0)
        context.fillRect(
          x * sx,
          marking.offsetY * sy,
          width * label.moduleWidth * sx,
          marking.symbolHeight * sy,
        )
      x += width * label.moduleWidth
    })
  } else {
    context.fillStyle = '#c76b58'
    context.font = `${Math.max(14, canvas.height / 5)}px monospace`
    context.textAlign = 'center'
    context.fillText('INVALID', canvas.width / 2, canvas.height / 2)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

export function floorTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 160
  const context = canvas.getContext('2d')!
  context.font = '600 78px system-ui'
  context.fillStyle = '#9b8a52'
  context.textAlign = 'center'
  context.fillText('ЗОНА СКАНИРОВАНИЯ', 512, 112)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export function containerPanelTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 384
  const context = canvas.getContext('2d')!
  context.fillStyle = '#a9b2b9'
  context.fillRect(0, 0, canvas.width, canvas.height)
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 24; x++) {
      context.fillStyle = '#7e8992'
      context.fillRect(12 + x * 31, 16 + y * 40, 17, 18)
      context.fillStyle = '#6f7a83'
      context.fillRect(12 + x * 31, 16 + y * 40, 17, 3)
    }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export function coverageIconTexture(icon: string, color: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.strokeStyle = color
  context.lineWidth = 6
  context.beginPath()
  context.arc(48, 48, 43, 0, Math.PI * 2)
  context.fill()
  context.stroke()
  context.font = 'bold 69px system-ui'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = color
  context.fillText(icon, 48, 49)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export function sceneLabelTexture(id: string, subtitle: string, color: string, selected: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = subtitle ? 640 : 192
  canvas.height = 144
  const context = canvas.getContext('2d')!
  context.fillStyle = selected ? '#f0f5ff' : '#fcfdff'
  context.strokeStyle = selected ? '#9ebbf0' : '#d4dfed'
  context.lineWidth = 5
  context.beginPath()
  context.roundRect(3, 3, canvas.width - 6, 138, 19)
  context.fill()
  context.stroke()
  if (subtitle) {
    context.fillStyle = color
    context.beginPath()
    context.arc(41, 72, 12, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = selected ? '#426fbe' : '#627eaa'
    context.font = '600 41px monospace'
    context.textAlign = 'left'
    context.fillText(id, 74, 87)
    context.fillStyle = '#9baac0'
    context.font = '32px system-ui'
    context.fillText(subtitle, 198, 83)
  } else {
    context.fillStyle = color
    context.font = '600 45px monospace'
    context.textAlign = 'center'
    context.fillText(id, canvas.width / 2, 88)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export function analysisLabelTexture(title: string, subtitle: string, color: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 256
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.strokeStyle = color
  context.lineWidth = 9
  context.beginPath()
  context.roundRect(5, 5, 758, 246, 26)
  context.fill()
  context.stroke()
  context.textAlign = 'left'
  context.fillStyle = '#182a3a'
  context.font = '700 82px system-ui'
  context.fillText(title, 28, 105, 710)
  context.font = '600 67px system-ui'
  context.fillText(subtitle, 28, 205, 710)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
