import { expect, test } from '@playwright/test'

test('visual quality changes leave engineering coverage unchanged and resize the canvas', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })

  const coverage = page.getByTestId('coverage-count')
  const initialCoverage = await coverage.innerText()
  const quality = page.getByLabel('Качество визуализации', { exact: true })
  for (const value of ['low', 'medium', 'high', 'auto']) {
    await quality.selectOption(value)
    await expect(quality).toHaveValue(value)
    await expect(coverage).toHaveText(initialCoverage)
    await expect(page.getByTestId('scene-ready')).toBeVisible()
  }

  const canvas = page.locator('.scene-canvas canvas')
  const initial = await canvas.evaluate((element: HTMLCanvasElement) => ({
    rectWidth: element.getBoundingClientRect().width,
    rectHeight: element.getBoundingClientRect().height,
    width: element.width,
    height: element.height,
  }))
  await page.setViewportSize({ width: 1120, height: 900 })
  await expect
    .poll(() =>
      canvas.evaluate((element: HTMLCanvasElement) => element.getBoundingClientRect().width),
    )
    .not.toBe(initial.rectWidth)
  const resized = await canvas.evaluate((element: HTMLCanvasElement) => ({
    rectWidth: element.getBoundingClientRect().width,
    rectHeight: element.getBoundingClientRect().height,
    width: element.width,
    height: element.height,
  }))
  expect(resized.rectWidth).toBeGreaterThan(0)
  expect(resized.rectHeight).toBeGreaterThan(0)
  expect(resized.width).toBeGreaterThan(0)
  expect(resized.height).toBeGreaterThan(0)
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await expect(coverage).toHaveText(initialCoverage)
})

test('lost WebGL context is restored and renders again', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  const canvas = page.locator('.scene-canvas canvas')
  await canvas.evaluate((element: HTMLCanvasElement) => {
    const gl = element.getContext('webgl2') ?? element.getContext('webgl')
    const extension = gl?.getExtension('WEBGL_lose_context')
    if (!extension) throw new Error('WEBGL_lose_context extension is unavailable')
    ;(window as Window & { __webglLoseExtension?: WEBGL_lose_context }).__webglLoseExtension =
      extension
    extension.loseContext()
  })
  const alert = page.getByRole('alert').filter({ hasText: 'Контекст WebGL потерян' })
  await expect(alert).toBeVisible()
  await expect(alert.getByRole('button', { name: 'Перезапустить 3D-сцену' })).toBeVisible()

  await page.evaluate(() => {
    const extension = (window as Window & { __webglLoseExtension?: WEBGL_lose_context })
      .__webglLoseExtension
    if (!extension) throw new Error('WEBGL_lose_context extension disappeared')
    extension.restoreContext()
  })
  await expect(alert).toBeHidden()
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await page.screenshot({ path: 'test-results/restored-context.png' })
  await expect
    .poll(() =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const gl = element.getContext('webgl2') ?? element.getContext('webgl')
        return !!gl && !gl.isContextLost()
      }),
    )
    .toBe(true)
  // Check the composited image: a non-preserved WebGL drawing buffer can be
  // cleared after presentation even when the visible canvas has rendered.
  await expect
    .poll(async () => {
      const png = await canvas.screenshot()
      return page.evaluate(async (base64) => {
        const image = new Image()
        image.src = `data:image/png;base64,${base64}`
        await image.decode()
        const copy = document.createElement('canvas')
        copy.width = copy.height = 48
        const context = copy.getContext('2d')!
        context.drawImage(image, 0, 0, 48, 48)
        const pixels = context.getImageData(0, 0, 48, 48).data
        const colors = new Set<string>()
        for (let index = 0; index < pixels.length; index += 4)
          colors.add(`${pixels[index]},${pixels[index + 1]},${pixels[index + 2]}`)
        return colors.size
      }, png.toString('base64'))
    })
    .toBeGreaterThan(30)
})

test('unavailable WebGL shows an explanatory message instead of a blank viewport', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) => RenderingContext | null
    ;(
      window as Window & {
        __originalCanvasGetContext?: typeof HTMLCanvasElement.prototype.getContext
      }
    ).__originalCanvasGetContext = getContext as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (typeof type === 'string' && /^(webgl2?|experimental-webgl)$/i.test(type)) return null
      return getContext.call(this, type, ...args)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await page.goto('/')
  const alert = page.getByRole('alert').filter({ hasText: 'WebGL недоступен' })
  await expect(alert).toBeVisible({ timeout: 30000 })
  const retry = alert.getByRole('button', { name: 'Повторить запуск' })
  await expect(retry).toBeVisible()
  await page.evaluate(() => {
    const windowWithOriginal = window as Window & {
      __originalCanvasGetContext?: typeof HTMLCanvasElement.prototype.getContext
    }
    if (windowWithOriginal.__originalCanvasGetContext)
      HTMLCanvasElement.prototype.getContext = windowWithOriginal.__originalCanvasGetContext
  })
  await retry.click()
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
})

test('scanner preview stays a single canvas when switching between inspector and viewport', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  await page.getByRole('tab', { name: 'Кадр', exact: true }).click()
  const previewCanvases = page.locator('[data-testid="scanner-preview"] canvas')
  await expect(previewCanvases).toHaveCount(1)

  await page.getByRole('button', { name: 'Посмотреть кадр', exact: true }).click()
  await expect(page.getByTestId('scanner-preview')).toBeVisible()
  await expect(previewCanvases).toHaveCount(1)
  await page.getByRole('button', { name: 'Закрыть вид сканера', exact: true }).click()
  await expect(previewCanvases).toHaveCount(1)
  await page.getByRole('button', { name: 'Посмотреть кадр', exact: true }).click()
  await expect(previewCanvases).toHaveCount(1)
})
