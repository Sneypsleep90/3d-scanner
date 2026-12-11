import { expandSection, openPreview, closePreview } from './workspace-helpers'
import { expect, test, type Page } from '@playwright/test'
import { createDefaultConfig } from '../src/store/defaults'

function coverageFixture() {
  const config = createDefaultConfig()
  config.scanners[1]!.mountId = null
  config.scanners[1]!.position.x = 8
  config.scanners[1]!.yaw = 0
  config.scanners[1]!.bracketOffset = { x: 0, y: 0, z: 0 }
  config.scanners[1]!.opticalOffset = { x: 0, y: 0, z: 0 }
  const container = config.containers.items[2]!
  const labels = config.barcodes.filter((label) => label.containerId === container.id)
  labels.forEach((label, index) => {
    label.containerId = 'PALLET-X'
    label.id = index ? 'LABEL-DUPLICATE-2' : 'LABEL-DUPLICATE'
  })
  container.id = 'PALLET-X'
  return config
}

async function loadFixture(page: Page) {
  await page.goto('/')
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'coverage-scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(coverageFixture())),
  })
  await expect(page.getByRole('status').filter({ hasText: 'Конфигурация загружена' })).toBeVisible()
}

test('coverage analysis follows label instance IDs, selected scanner and camera frame', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await loadFixture(page)
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })

  const mode = page.getByLabel('Режим анализа покрытия', { exact: true })
  await expect(mode).toHaveValue('all')
  const geometricCoverage = page.getByTestId('geometric-coverage')
  await expect.poll(() => geometricCoverage.innerText()).toMatch(/[1-9]\d* \/ 3/)
  const allModeCoverage = await geometricCoverage.innerText()
  const baselineCoverage = allModeCoverage.replace('Геометрия ', '')
  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  await mode.selectOption('selected')
  await expect(geometricCoverage).toContainText(baselineCoverage)
  await page.getByRole('button', { name: 'Сканер S02 · Сканер 02', exact: true }).click()
  await expect(geometricCoverage).toContainText('0 / 3')
  await mode.selectOption('all')
  await expect(geometricCoverage).toContainText(baselineCoverage)
  await mode.selectOption('selected')
  await expect(geometricCoverage).toContainText('0 / 3')

  await expandSection(page, 'Контейнеры и маркировка')
  await page.getByRole('button', { name: 'Штрихкод LABEL-DUPLICATE', exact: true }).click()
  const labelResult = page.getByLabel('Результат по этикетке')
  await expect(labelResult).toBeVisible()
  await expect(labelResult).toContainText('Контейнер 3 · Слева')
  await expect(labelResult).toContainText('Сканер 02')
  await page.getByRole('button', { name: 'Штрихкод LABEL-DUPLICATE-2', exact: true }).click()
  await expect(labelResult).toContainText('Контейнер 3 · Справа')
  await expect(labelResult).not.toContainText('Контейнер 3 · Слева')

  // Outside-frame links are intentionally hidden. Use the scanner with visible targets.
  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  const lines = page.getByLabel('Линии к этикеткам', { exact: true })
  await expect(lines).toBeVisible()
  await expect(lines).toBeChecked()
  const sceneImage = async () =>
    (await page.locator('.scene-canvas canvas').screenshot()).toString('base64')
  const withLines = await sceneImage()
  await lines.uncheck()
  await expect(lines).not.toBeChecked()
  await expect.poll(sceneImage).not.toBe(withLines)
  const withoutLines = await sceneImage()
  await lines.check()
  await expect.poll(sceneImage).not.toBe(withoutLines)

  await page.getByRole('button', { name: 'Сканер S02 · Сканер 02', exact: true }).click()
  const preview = page.getByTestId('scanner-preview')
  await expect(preview).toBeHidden()
  await openPreview(page)
  await expect(preview).toBeVisible()
  const { resolutionWidth, resolutionHeight } = coverageFixture().scanners[1]!
  if (resolutionWidth === null || resolutionHeight === null)
    throw new Error('В тестовой сцене задана матрица сканера')
  const expectedRatio = resolutionWidth / resolutionHeight
  await expect
    .poll(() =>
      preview.locator('canvas').evaluate((element) => {
        const { width, height } = element.getBoundingClientRect()
        return width / height
      }),
    )
    .toBeCloseTo(expectedRatio, 2)
  const unavailable = preview.getByText('Недоступные цели')
  await expect(unavailable).toBeVisible()
  await unavailable.click()
  await expect(preview.getByText(/Контейнер 3 · Слева$/)).toBeVisible()

  await closePreview(page)
  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  await openPreview(page)
  await preview.getByText('Коды в кадре · размер, PPM и причины', { exact: true }).click()
  const annotation = preview.locator('.preview-frames text')
  await expect(annotation).toHaveCount(1)
  const firstAnnotation = await annotation.textContent()
  await preview
    .getByRole('button', { name: /Контейнер \d+ · (Слева|Справа)/, pressed: false })
    .first()
    .press('Enter')
  await expect(annotation).toHaveCount(1)
  await expect(annotation).not.toHaveText(firstAnnotation ?? '')
  await closePreview(page)

  await expect
    .poll(async () => {
      const png = await page.locator('.scene-canvas canvas').screenshot()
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
    .toBeGreaterThan(20)

  expect(errors).toEqual([])
})
