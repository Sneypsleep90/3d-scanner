import { expect, test, type Page } from '@playwright/test'
import { createBarcode } from '../src/store/defaults'
import { createFixtureConfig } from '../tests/fixtures/scenes'

function coverageFixture() {
  const config = createFixtureConfig()
  // Keep the second device calibrated, but outside working distance of all labels.
  config.scanners[1]!.mountId = null
  config.scanners[1]!.position.x = 8
  // An extra container and multiple physical labels sharing a value catch code
  // that keys coverage or selection by barcode contents instead of instance ID.
  config.containers.items.push({
    id: 'PALLET-X',
    name: 'Паллет X',
    width: 1.2,
    depth: 0.8,
    height: 0.52,
    position: { x: 4.5, y: 0.26, z: 0.575 },
    yaw: 0,
  })
  const duplicate = createBarcode('PALLET-X', 20)
  duplicate.id = 'LABEL-DUPLICATE'
  duplicate.value = config.barcodes[0]!.value
  config.barcodes.push(duplicate)
  const secondDuplicate = { ...duplicate, id: 'LABEL-DUPLICATE-2' }
  config.barcodes.push(secondDuplicate)
  return config
}

async function loadFixture(page: Page) {
  await page.goto('/')
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'coverage-scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(coverageFixture())),
  })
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
  await expect.poll(() => geometricCoverage.innerText()).toMatch(/[1-9]\d* \/ 4/)
  const allModeCoverage = await geometricCoverage.innerText()
  const baselineCoverage = allModeCoverage.replace('Геометрия ', '')
  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  await mode.selectOption('selected')
  await expect(geometricCoverage).toContainText(baselineCoverage)
  await page.getByRole('button', { name: 'Сканер S02 · Сканер 02', exact: true }).click()
  await expect(geometricCoverage).toContainText('0 / 4')
  await mode.selectOption('all')
  await expect(geometricCoverage).toContainText(baselineCoverage)
  await mode.selectOption('selected')
  await expect(geometricCoverage).toContainText('0 / 4')

  await page.getByRole('button', { name: 'Штрихкод LABEL-DUPLICATE', exact: true }).click()
  const labelResult = page.getByLabel('Результат по этикетке')
  await expect(labelResult).toBeVisible()
  await expect(labelResult).toContainText('LABEL-DUPLICATE')
  await expect(labelResult).toContainText('Сканер 02')
  await page.getByRole('button', { name: 'Штрихкод LABEL-DUPLICATE-2', exact: true }).click()
  await expect(labelResult).toContainText('LABEL-DUPLICATE-2')
  await expect(labelResult).not.toContainText('LABEL-DUPLICATE ·')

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
  await page.getByRole('button', { name: 'Посмотреть кадр', exact: true }).click()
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
  await expect(preview.getByText(/PALLET-X · LABEL-DUPLICATE$/)).toBeVisible()

  await page.getByRole('button', { name: 'Сканер S01 · Сканер 01', exact: true }).click()
  await preview.getByText('Коды в кадре · размер, PPM и причины', { exact: true }).click()
  const annotation = preview.locator('.preview-frames text')
  await expect(annotation).toHaveCount(1)
  const firstAnnotation = await annotation.textContent()
  await preview
    .getByRole('button', { name: /BC-\d+/, pressed: false })
    .first()
    .press('Enter')
  await expect(annotation).toHaveCount(1)
  await expect(annotation).not.toHaveText(firstAnnotation ?? '')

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
