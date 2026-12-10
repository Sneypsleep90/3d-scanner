import { saveScene, openPreview, scannerPart } from './workspace-helpers'
import { expect, test, type Page } from '@playwright/test'
import type { Camera, Mesh, Scene, Object3D } from 'three'
import { createDefaultConfig } from '../src/store/defaults'
import { buildSceneGeometry } from '../src/engine/geometry'

test('чистая сцена, выбор профиля и независимые шарниры сохраняются в JSON', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await expect(page.getByLabel('Режим полей зрения', { exact: true }).first()).toHaveValue(
    'selected',
  )
  await expect(page.getByLabel('Режим меток', { exact: true })).toHaveValue('compact')
  await expect(page.getByLabel('Позиция X сканера', { exact: true })).toBeHidden()
  await page
    .getByLabel('Действия редактора')
    .getByRole('button', { name: 'Добавить сканер', exact: true })
    .click()
  const picker = page.getByRole('dialog', { name: 'Добавить сканер', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'Добавить выбранный сканер' }).click()
  await expect(picker).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Инструмент перемещения', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Кронштейн', exact: true }).click()
  const bracket = page.getByLabel('Горизонтальный поворот кронштейна', { exact: true })
  await bracket.fill('35')
  await bracket.press('Enter')
  await page.getByRole('button', { name: 'Сканер', exact: true }).click()
  const body = page.getByLabel('yaw сканера', { exact: true })
  await body.fill('12')
  await body.press('Enter')
  await scannerPart(page, 'Кронштейн')
  await expect(bracket).toHaveValue('35')
  const config = await saveScene(page)
  const added = config.scanners.at(-1)!
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'round-trip.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(config)),
  })
  await page
    .getByRole('button', { name: `Сканер ${added.id} · ${added.name}`, exact: true })
    .click()
  await scannerPart(page, 'Кронштейн')
  await expect(page.getByLabel('Горизонтальный поворот кронштейна', { exact: true })).toHaveValue(
    '35',
  )
  await scannerPart(page, 'Сканер')
  await expect(body).toHaveValue('12')
  await page.screenshot({ path: 'test-results/clean-workspace.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true)
  await page.screenshot({ path: 'test-results/clean-workspace-mobile.png', fullPage: true })
  expect(errors).toEqual([])
})

async function rotationHandle(page: Page, axis: 'X' | 'Y' = 'Y', overlap = false) {
  return page.evaluate(
    async ({ axis, overlap }) => {
      const url = performance
        .getEntriesByType('resource')
        .find((entry) => entry.name.includes('@react-three_fiber'))!.name
      const fiber = (await import(url)) as {
        _roots: Map<
          HTMLCanvasElement,
          { store: { getState: () => { scene: Scene; camera: Camera } } }
        >
      }
      const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')!
      const { scene, camera } = fiber._roots.get(canvas)!.store.getState()
      scene.updateMatrixWorld(true)
      type Control = Object3D & {
        isTransformControls: boolean
        showX: boolean
        showY: boolean
        mode: string
        gizmo: { picker: { rotate: Object3D } }
        raycaster: {
          setFromCamera: (p: { x: number; y: number }, c: Camera) => void
          intersectObject: (object: Object3D, recursive: boolean) => { object: Object3D }[]
        }
      }
      const controls: Control[] = []
      scene.traverse((object) => {
        if ('isTransformControls' in object && object.isTransformControls)
          controls.push(object as Control)
      })
      const yawControl = controls.find(
        (control) => control[axis === 'X' ? 'showX' : 'showY'] && control.mode === 'rotate',
      )
      if (!yawControl) throw new Error('Не найден контроллер Y')
      const rect = canvas.getBoundingClientRect()
      const points: { x: number; y: number }[] = []
      scene.traverse((object) => {
        if (object.type !== 'Mesh' || object.name !== axis || !object.visible) return
        if ((object as Mesh).geometry.type !== 'TorusGeometry') return
        for (let i = 0; i < 64; i++) {
          const p = object.position
            .clone()
            .set(
              axis === 'X' ? 0 : Math.cos((i * Math.PI) / 32),
              axis === 'X' ? Math.cos((i * Math.PI) / 32) : 0,
              Math.sin((i * Math.PI) / 32),
            )
          object.localToWorld(p)
          p.project(camera)
          points.push({
            x: rect.x + ((p.x + 1) * rect.width) / 2,
            y: rect.y + ((1 - p.y) * rect.height) / 2,
          })
        }
      })
      const point = points
        .sort((a, b) => a.x - b.x)
        .find((point) => {
          const ndc = {
            x: ((point.x - rect.x) / rect.width) * 2 - 1,
            y: 1 - ((point.y - rect.y) / rect.height) * 2,
          }
          const hits = controls.map((control) => {
            control.raycaster.setFromCamera(ndc, camera)
            return {
              control,
              hit: control.raycaster
                .intersectObject(control.gizmo.picker.rotate, true)
                .find((hit) => hit.object.visible),
            }
          })
          return (
            hits.some(({ control, hit }) => control === yawControl && hit?.object.name === axis) &&
            (overlap
              ? hits.filter(({ hit }) => !!hit).length > 1
              : hits.every(({ control, hit }) => control === yawControl || !hit))
          )
        })
      if (!point) throw new Error('Не найден манипулятор Y')
      return point
    },
    { axis, overlap },
  )
}

async function renderedBodyYaw(page: Page, scannerId: string) {
  return page.evaluate(async (scannerId) => {
    const url = performance
      .getEntriesByType('resource')
      .find((entry) => entry.name.includes('@react-three_fiber'))!.name
    const fiber = (await import(url)) as {
      _roots: Map<HTMLCanvasElement, { store: { getState: () => { scene: Scene } } }>
    }
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')!
    const body = fiber._roots
      .get(canvas)!
      .store.getState()
      .scene.getObjectByName(`body:${scannerId}`)
    if (!body) throw new Error('Не найден корпус выбранного сканера')
    return (body.rotation.y * 180) / Math.PI
  }, scannerId)
}

test('поворот кронштейна в 3D сохраняет наклон и локальные углы корпуса', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const scannerId = (await saveScene(page)).scanners[0]!.id
  await scannerPart(page, 'Кронштейн')
  const pitch = page.getByLabel('Вертикальный наклон кронштейна', { exact: true })
  await pitch.fill('45')
  await pitch.press('Enter')
  await scannerPart(page, 'Сканер')
  const body = page.getByLabel('yaw сканера', { exact: true })
  await body.fill('45')
  await body.press('Enter')
  await page.getByRole('button', { name: 'Кронштейн', exact: true }).click()
  const yaw = page.getByLabel('Горизонтальный поворот кронштейна', { exact: true })
  const before = await yaw.inputValue()
  const point = await rotationHandle(page)
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 35, point.y + 20, { steps: 10 })
  await expect(yaw).not.toHaveValue(before)
  await expect(pitch).toHaveValue('45')
  await expect.poll(() => renderedBodyYaw(page, scannerId)).toBeCloseTo(45, 7)
  const during = await yaw.inputValue()
  await page.mouse.up()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(yaw).toHaveValue(before)
  await page.getByRole('button', { name: 'Повторить действие', exact: true }).click()
  await expect(yaw).toHaveValue(during)
  await page.reload()
  await scannerPart(page, 'Кронштейн')
  await expect(yaw).toHaveValue(during)
  await expect(pitch).toHaveValue('45')
  await scannerPart(page, 'Сканер')
  await expect(body).toHaveValue('45')
})

test('кадр сканера показывает перекрывающий чужой корпус', async ({ page }) => {
  const config = createDefaultConfig()
  config.stands = []
  config.barcodes.forEach((label, index) => {
    label.enabled = index === 0
  })
  const target = buildSceneGeometry(config).barcodes[0]!.center
  config.scanners = config.scanners.map((scanner, i) => ({
    ...scanner,
    mountId: null,
    color: i ? '#cc33aa' : scanner.color,
    position: { ...target, x: target.x - (i ? 0.75 : 1.5) },
    bracketOffset: { x: 0, y: 0, z: 0 },
    opticalOffset: { x: 0, y: 0, z: 0 },
    yaw: -90,
    pitch: 0,
    roll: 0,
  }))
  await page.goto('/')
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'blocked-camera.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(config)),
  })
  await expect(page.getByRole('status').filter({ hasText: 'Конфигурация загружена' })).toBeVisible()
  await openPreview(page)
  const preview = page.getByTestId('scanner-preview')
  await expect(preview).toBeVisible()
  const coloredPixels = async () => {
    const png = await preview.locator('canvas').screenshot()
    return page.evaluate(async (base64) => {
      const image = new Image()
      image.src = `data:image/png;base64,${base64}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 40
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0, 40, 40)
      const pixels = context.getImageData(16, 16, 8, 8).data
      let purple = 0
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i]! > 100 && pixels[i + 1]! < 110 && pixels[i + 2]! > 100) purple++
      return purple
    }, png.toString('base64'))
  }
  await expect.poll(coloredPixels).toBeGreaterThan(10)
  await preview.screenshot({ path: 'test-results/scanner-blocked-by-body.png' })
})

test('наклон кронштейна за 90 градусов не отражается при 3D-повороте', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await scannerPart(page, 'Кронштейн')
  const pitch = page.getByLabel('Вертикальный наклон кронштейна', { exact: true })
  await pitch.fill('140')
  await pitch.press('Enter')
  await page.getByRole('button', { name: 'Кронштейн', exact: true }).click()
  const point = await rotationHandle(page, 'X')
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 12, point.y + 8, { steps: 8 })
  await expect(pitch).not.toHaveValue('140')
  expect(Number(await pitch.inputValue())).toBeGreaterThan(90)
  await page.mouse.up()
  const after = await pitch.inputValue()
  await page.reload()
  await scannerPart(page, 'Кронштейн')
  await expect(pitch).toHaveValue(after)
})

test('пересечение колец не захватывает два шарнира одновременно', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await scannerPart(page, 'Кронштейн')
  const pitch = page.getByLabel('Вертикальный наклон кронштейна', { exact: true })
  await pitch.fill('45')
  await pitch.press('Enter')
  await page.getByRole('button', { name: 'Кронштейн', exact: true }).click()
  const point = await rotationHandle(page, 'Y', true)
  const yaw = page.getByLabel('Горизонтальный поворот кронштейна', { exact: true })
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 25, point.y + 15, { steps: 10 })
  await expect(yaw).not.toHaveValue('0')
  await expect(pitch).toHaveValue('45')
  await page.mouse.up()
})
