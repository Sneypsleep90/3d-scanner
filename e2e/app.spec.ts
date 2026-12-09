import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { Matrix4, Vector3, type Camera, type Mesh, type Scene } from 'three'
import { createDefaultConfig } from '../src/store/defaults'
import { resolveAssembly } from '../src/engine/mounts'
import { parseConfig } from '../src/types/config'
import type { SceneConfig } from '../src/types/config'

function fixture(confirmed = false) {
  const config = createDefaultConfig()
  if (confirmed)
    config.scanners.forEach((scanner) => {
      scanner.dataSource = 'datasheet'
      scanner.datasheetReference = 'Automated test fixture, not a commercial specification'
    })
  return config
}
async function load(page: Page, config: SceneConfig) {
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(config)),
  })
}
async function save(page: Page) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить JSON', exact: true }).click()
  const file = (await pending).path()
  return parseConfig(JSON.parse(await readFile((await file)!, 'utf8')))
}
async function pngColorCount(page: Page, png: Buffer) {
  return page.evaluate(async (base64) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const copy = document.createElement('canvas')
    copy.width = 64
    copy.height = 64
    const context = copy.getContext('2d')!
    context.drawImage(image, 0, 0, 64, 64)
    const pixels = context.getImageData(0, 0, 64, 64).data
    const colors = new Set<string>()
    for (let index = 0; index < pixels.length; index += 4)
      colors.add(`${pixels[index]},${pixels[index + 1]},${pixels[index + 2]}`)
    return colors.size
  }, png.toString('base64'))
}
async function pixel(page: Page, position: Vector3) {
  const matrices = await page.evaluate(async () => {
    const url = performance
      .getEntriesByType('resource')
      .find((entry) => entry.name.includes('@react-three_fiber'))!.name
    const fiber = (await import(url)) as {
      _roots: Map<
        HTMLCanvasElement,
        {
          store: {
            getState: () => {
              camera: {
                projectionMatrix: { elements: number[] }
                matrixWorldInverse: { elements: number[] }
              }
            }
          }
        }
      >
    }
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')!
    const camera = fiber._roots.get(canvas)!.store.getState().camera
    return {
      projection: [...camera.projectionMatrix.elements],
      view: [...camera.matrixWorldInverse.elements],
    }
  })
  const rect = (await page.locator('.scene-canvas canvas').boundingBox())!
  const point = position
    .clone()
    .applyMatrix4(new Matrix4().fromArray(matrices.view))
    .applyMatrix4(new Matrix4().fromArray(matrices.projection))
  return {
    x: rect.x + ((point.x + 1) * rect.width) / 2,
    y: rect.y + ((1 - point.y) * rect.height) / 2,
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await load(page, fixture())
})

test('demo geometry is useful but cannot pass without passport data', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  await expect(page.getByTestId('coverage-count')).toHaveText('0 / 3')
  await expect(page.getByTestId('geometric-coverage')).toContainText('3 / 3')
  await page.getByRole('tab', { name: 'Профиль', exact: true }).click()
  await page.getByLabel('Документ или ссылка на паспорт').fill('Test specification from fixture')
  await page.getByLabel('Документ или ссылка на паспорт').press('Tab')
  await page.getByLabel('Источник характеристик').selectOption('datasheet')
  await expect(page.getByTestId('coverage-count')).toHaveText('3 / 3')
  await page.getByLabel('Ширина матрицы', { exact: true }).fill('')
  await page.getByLabel('Ширина матрицы', { exact: true }).press('Tab')
  await expect(page.getByTestId('coverage-count')).toHaveText('0 / 3')
  expect((await save(page)).scanners[0]!.resolutionWidth).toBeNull()
})

test('arbitrary scanner count and side layouts survive JSON round trip', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Шаблоны размещения', { exact: true }).click()
  await page.getByLabel('Количество сканеров в шаблоне').fill('7')
  await page.getByLabel('Количество сканеров в шаблоне').press('Tab')
  await page.getByLabel('Стороны установки', { exact: true }).selectOption('opposite')
  await page.getByRole('button', { name: 'Применить шаблон размещения' }).click()
  const config = await save(page)
  expect(config.version).toBe(2)
  expect(config.scanners).toHaveLength(7)
  expect(config.stands).toHaveLength(7)
  await load(page, config)
  expect((await save(page)).scanners).toEqual(config.scanners)
})

test('mount height, detach and Look At target preserve the correct world pose', async ({
  page,
}) => {
  await page.goto('/')
  const config = fixture(true)
  await load(page, config)
  await page.getByRole('button', { name: 'Стойка ST-1', exact: true }).click()
  const stand = config.stands[0]!
  await page.getByLabel('Высота стойки', { exact: true }).fill(String((stand.height + 0.4) * 1000))
  await page.getByLabel('Высота стойки', { exact: true }).press('Tab')
  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  await page.getByText('Расширенные параметры', { exact: true }).click()
  await expect
    .poll(async () => Number(await page.getByLabel('Позиция Y сканера').inputValue()))
    .toBeCloseTo(
      (resolveAssembly(config.scanners[0]!, config.stands).mountPosition.y + 0.4) * 1000,
      3,
    )
  await page.getByLabel('Монтажная стойка', { exact: true }).selectOption('')
  await page.getByLabel('Цель Look At').selectOption('barcode:BC-5')
  await page.getByRole('button', { name: 'Направить на выбранный объект' }).click()
  expect(
    Number(await page.getByLabel('pitch сканера', { exact: true }).inputValue()),
  ).toBeGreaterThan(0)
  const saved = await save(page)
  expect(saved.scanners[0]!.mountId).toBeNull()
  expect(saved.scanners[0]!.position.y).toBeCloseTo(
    resolveAssembly(config.scanners[0]!, config.stands).mountPosition.y + 0.4,
  )
})

test('scanner gizmo updates state during dragging and persists after mouse up', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Инструмент перемещения', exact: true }).click()
  await page.getByText('Расширенные параметры', { exact: true }).click()
  const before = await page.getByLabel('Позиция X сканера').inputValue()
  const config = fixture()
  const mount = resolveAssembly(config.scanners[0]!, config.stands).mountPosition
  const point = await pixel(page, new Vector3(mount.x + 0.1, mount.y, mount.z))
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 55, point.y + 12, { steps: 10 })
  await expect(page.getByLabel('Позиция X сканера')).not.toHaveValue(before)
  const during = await page.getByLabel('Позиция X сканера').inputValue()
  await page.mouse.up()
  await page.reload()
  await page.getByText('Расширенные параметры', { exact: true }).click()
  await expect(page.getByLabel('Позиция X сканера')).toHaveValue(during)
})

test('scanner rotation is live, forms one undo action and persists after reload', async ({
  page,
}) => {
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Инструмент вращения', exact: true }).click()
  const point = await page.evaluate(async () => {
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
    const state = fiber._roots.get(canvas)!.store.getState(),
      rect = canvas.getBoundingClientRect()
    const points: { x: number; y: number }[] = []
    state.scene.traverse((object) => {
      // The Y rotation picker is a torus mesh; use its current world transform.
      if (object.type !== 'Mesh' || object.name !== 'Y') return
      const mesh = object as Mesh
      if (mesh.geometry.type !== 'TorusGeometry') return
      for (let i = 0; i < 64; i++) {
        const angle = (i * Math.PI) / 32
        const p = object.position.clone().set(Math.cos(angle), 0, Math.sin(angle))
        object.localToWorld(p)
        p.project(state.camera)
        points.push({
          x: rect.x + ((p.x + 1) * rect.width) / 2,
          y: rect.y + ((1 - p.y) * rect.height) / 2,
        })
      }
    })
    const point = points.sort((a, b) => a.x - b.x)[0]
    if (!point) throw new Error('Не найден манипулятор вращения')
    return point
  })
  const before = await page.getByLabel('yaw сканера', { exact: true }).inputValue()
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 35, point.y + 20, { steps: 10 })
  await expect(page.getByLabel('yaw сканера', { exact: true })).not.toHaveValue(before)
  const during = await page.getByLabel('yaw сканера', { exact: true }).inputValue()
  await page.mouse.up()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(page.getByLabel('yaw сканера', { exact: true })).toHaveValue(before)
  await page.getByRole('button', { name: 'Повторить действие', exact: true }).click()
  await expect(page.getByLabel('yaw сканера', { exact: true })).toHaveValue(during)
  await page.reload()
  await expect(page.getByLabel('yaw сканера', { exact: true })).toHaveValue(during)
})

test('configuration copy is independent and report and CSV are downloadable', async ({ page }) => {
  await page.goto('/')
  await load(page, fixture(true))
  await expect(page.getByTestId('coverage-count')).toHaveText('3 / 3')
  await page.getByText('Варианты конфигурации', { exact: true }).click()
  await page.getByRole('button', { name: 'Дублировать конфигурацию', exact: true }).click()
  expect((await save(page)).name).toContain('копия')
  await page.getByRole('button', { name: 'Сравнение', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Закрыть окно', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт отчёта' }).click()
  const report = await pending
  const html = await readFile((await report.path())!, 'utf8')
  expect(html).toContain('data:image/png;base64,')
  const pngBase64 = html.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/)?.[1]
  expect(pngBase64).toBeTruthy()
  expect(await pngColorCount(page, Buffer.from(pngBase64!, 'base64'))).toBeGreaterThan(30)
  expect(html).toContain('Резерв')
  await page.getByText('Подробная таблица расчётов', { exact: true }).click()
  const csvPending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать CSV', exact: true }).click()
  await csvPending
})

test('invalid reference import leaves the existing scene intact', async ({ page }) => {
  await page.goto('/')
  const invalid = fixture()
  invalid.barcodes[0]!.containerId = 'non-existent-container'
  await load(page, invalid)
  await expect(page.getByRole('status').filter({ hasText: 'Не удалось загрузить' })).toBeVisible()
  const config = await save(page)
  expect(config.barcodes[0]!.containerId).toBe('C1')
})

test('WebGL renders visible geometry without runtime or React errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  const diagnostics = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')
    if (!canvas) throw new Error('Canvas 3D-сцены не найден')
    const fiberUrl = performance
      .getEntriesByType('resource')
      .find((entry) => entry.name.includes('@react-three_fiber'))?.name
    if (!fiberUrl) throw new Error('Модуль React Three Fiber не загружен')
    const fiber = (await import(fiberUrl)) as {
      _roots: Map<
        HTMLCanvasElement,
        {
          store: {
            getState: () => {
              camera: { aspect: number; near: number; far: number }
              gl: { getPixelRatio: () => number; info: { render: { calls: number } } }
              size: { width: number; height: number }
            }
          }
        }
      >
    }
    const state = fiber._roots.get(canvas)?.store.getState()
    const rect = canvas.getBoundingClientRect()
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    return {
      contextInitialized: Boolean(gl && !gl.isContextLost()),
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      parentWidth: rect.width,
      parentHeight: rect.height,
      actualPixelRatio: state?.gl.getPixelRatio() ?? 0,
      drawCalls: state?.gl.info.render.calls ?? 0,
      aspect: state?.camera.aspect ?? 0,
      near: state?.camera.near ?? 0,
      far: state?.camera.far ?? 0,
      stateWidth: state?.size.width ?? 0,
      stateHeight: state?.size.height ?? 0,
    }
  })
  expect(diagnostics.contextInitialized).toBe(true)
  expect(diagnostics.canvasWidth).toBeGreaterThan(0)
  expect(diagnostics.canvasHeight).toBeGreaterThan(0)
  expect(diagnostics.parentWidth).toBeGreaterThan(0)
  expect(diagnostics.parentHeight).toBeGreaterThan(0)
  expect(diagnostics.actualPixelRatio).toBeLessThanOrEqual(1.5)
  expect(diagnostics.drawCalls).toBeGreaterThan(0)
  expect(diagnostics.aspect).toBeCloseTo(diagnostics.stateWidth / diagnostics.stateHeight, 5)
  expect(diagnostics.near).toBeGreaterThan(0)
  expect(diagnostics.far).toBeGreaterThan(diagnostics.near)
  const canvas = page.locator('.scene-canvas canvas')
  await expect.poll(async () => pngColorCount(page, await canvas.screenshot())).toBeGreaterThan(50)
  expect(errors).toEqual([])
  await page.screenshot({ path: 'test-results/parametric-desktop.png', fullPage: true })
})

test('mobile workspace has no horizontal page overflow and calibrated preview survives resize', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Посмотреть кадр', exact: true }).click()
  await expect(page.getByTestId('scanner-preview')).toBeVisible()
  const projection = () =>
    page.evaluate(async () => {
      const url = performance
        .getEntriesByType('resource')
        .find((entry) => entry.name.includes('@react-three_fiber'))!.name
      const fiber = (await import(url)) as {
        _roots: Map<
          HTMLCanvasElement,
          {
            store: {
              getState: () => {
                camera: { projectionMatrix: { elements: number[] } }
                size: { width: number }
              }
            }
          }
        >
      }
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid="scanner-preview"] canvas',
      )!
      const state = fiber._roots.get(canvas)?.store.getState()
      return {
        width: state?.size.width ?? 0,
        horizontal: state?.camera.projectionMatrix.elements[0] ?? 0,
        vertical: state?.camera.projectionMatrix.elements[5] ?? 0,
      }
    })
  await expect
    .poll(async () => (await projection()).horizontal)
    .toBeCloseTo(1 / Math.tan((fixture().scanners[0]!.horizontalFov! * Math.PI) / 360), 10)
  const before = await projection()
  for (const width of [800, 390, 1440]) {
    const previous = await projection()
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(async () => (await projection()).width).not.toBe(previous.width)
    const after = await projection()
    expect(after.horizontal).toBeCloseTo(before.horizontal, 10)
    expect(after.vertical).toBeCloseTo(before.vertical, 10)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/parametric-mobile.png', fullPage: true })
})
