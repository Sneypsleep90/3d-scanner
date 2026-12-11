import { expect, test } from '@playwright/test'
import { createStarterConfigurations } from '../src/store/configurations'
import { serializeConfig } from '../src/types/config'
import { saveScene } from './workspace-helpers'

test('недостающие параметры заполняются один раз и сохраняют источники общего профиля', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const scene = createStarterConfigurations()[2]!.config
  scene.scanners = scene.scanners.map((scanner) => ({ ...scanner, minPixelsPerModule: null }))
  const profileId = scene.scanners[0]!.profileId
  scene.scannerProfiles = scene.scannerProfiles.map((profile) => ({
    ...profile,
    minPixelsPerModule: null,
  }))
  await page.goto('/')
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'missing-ppm.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(serializeConfig(scene))),
  })
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await page.getByRole('button', { name: 'Заполнить характеристики', exact: true }).first().click()
  const dialog = page.getByRole('dialog', {
    name: 'Заполнить недостающие характеристики',
    exact: true,
  })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Minimum pixels per module', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Минимальный допустимый PPM', { exact: true })).toBeEmpty()
  await expect(dialog.getByLabel('Фокусное расстояние', { exact: true })).toHaveCount(0)
  await dialog.getByLabel('Минимальный допустимый PPM', { exact: true }).fill('2.5')
  await dialog.getByLabel('Минимальный допустимый PPM', { exact: true }).press('Enter')
  await dialog.getByLabel('Источник для полей формы', { exact: true }).selectOption('assumption')
  await dialog
    .getByLabel('Документ, ссылка или описание источника', { exact: true })
    .fill('Предварительный расчёт инженера')
  await dialog.getByLabel('Документ, ссылка или описание источника', { exact: true }).press('Tab')
  await dialog
    .getByRole('button', { name: 'Применить источник к полям формы', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Сохранить характеристики', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const dock = page.getByRole('region', { name: 'Покрытие контейнеров', exact: true })
  await expect(dock).toContainText('Предварительно подходит')
  await dock.getByText('Уровни покрытия', { exact: true }).click()
  await expect(page.getByTestId('preliminary-coverage')).toHaveText('3 / 3')
  await expect(page.getByTestId('coverage-count')).toHaveText('0 / 3')
  const saved = await saveScene(page)
  const related = saved.scanners.filter((scanner) => scanner.profileId === profileId)
  expect(related).toHaveLength(6)
  expect(related.every((scanner) => scanner.minPixelsPerModule === 2.5)).toBe(true)
  expect(related[0]!.specificationSources.minPixelsPerModule).toEqual({
    kind: 'assumption',
    reference: 'Предварительный расчёт инженера',
  })
  await page.reload()
  await expect(page.getByTestId('preliminary-coverage')).toHaveCount(1)
  await expect(dock).toContainText('Предварительно подходит')
  expect(errors).toEqual([])
})

test('происхождение полей не превращает учебный профиль в промышленное оборудование автоматически', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Заполнить характеристики', exact: true }).first().click()
  const dialog = page.getByRole('dialog', {
    name: 'Заполнить недостающие характеристики',
    exact: true,
  })
  await dialog.getByLabel('Источник для полей формы', { exact: true }).selectOption('datasheet')
  await dialog
    .getByRole('button', { name: 'Применить источник к полям формы', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Сохранить характеристики', exact: true }).click()
  const saved = await saveScene(page)
  expect(saved.scanners[0]!.dataSource).toBe('demo')
  await expect(page.getByTestId('coverage-count')).toHaveText('0 / 3')
})

test('три состояния инверсии сохраняют UNKNOWN и отделяют известный отказ', async ({ page }) => {
  const scene = createStarterConfigurations()[2]!.config
  scene.scanners = scene.scanners.map((scanner) => ({ ...scanner, supportsInverse: null }))
  scene.scannerProfiles = scene.scannerProfiles.map((profile) => ({
    ...profile,
    supportsInverse: null,
  }))
  scene.barcodes = scene.barcodes.map((barcode) => ({ ...barcode, inverted: true }))
  await page.goto('/')
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'inverse-unknown.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(serializeConfig(scene))),
  })
  await expect(page.getByTestId('scanner-count')).toHaveText('6')
  await page.getByRole('button', { name: 'Заполнить характеристики', exact: true }).first().click()
  const dialog = page.getByRole('dialog', {
    name: 'Заполнить недостающие характеристики',
    exact: true,
  })
  const inverse = dialog.getByLabel('Поддержка инверсной маркировки', { exact: true })
  await expect(inverse).toHaveValue('unknown')
  await inverse.selectOption('no')
  await dialog.getByRole('button', { name: 'Сохранить характеристики', exact: true }).click()
  const saved = await saveScene(page)
  expect(saved.scanners.every((scanner) => scanner.supportsInverse === false)).toBe(true)
  const dock = page.getByRole('region', { name: 'Покрытие контейнеров', exact: true })
  await expect(dock).toContainText('Предварительно не подходит')
  await dock
    .getByRole('button', { name: /слева:/ })
    .first()
    .click()
  await expect(page.getByLabel('Результат по этикетке')).toContainText(
    'Инверсная маркировка не поддерживается',
  )
  await expect(page.getByLabel('Результат по этикетке')).toContainText('FAIL')
})

test('форма проверяет диапазон и сохраняет пустую границу как null', async ({ page }) => {
  const scene = createStarterConfigurations()[2]!.config
  scene.scanners = scene.scanners.map((scanner) => ({
    ...scanner,
    minDistance: null,
    maxDistance: null,
  }))
  scene.scannerProfiles = scene.scannerProfiles.map((profile) => ({
    ...profile,
    minDistance: null,
    maxDistance: null,
  }))
  await page.goto('/')
  await page.getByLabel('Загрузить JSON').setInputFiles({
    name: 'unknown-range.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(serializeConfig(scene))),
  })
  await expect(page.getByTestId('scanner-count')).toHaveText('6')
  await page.getByRole('tab', { name: 'Характеристики', exact: true }).click()
  await expect(page.getByText(/Расчётное поле:\s+\d+\.\d+° × \d+\.\d+°/)).toBeVisible()
  await page.getByRole('button', { name: 'Заполнить характеристики', exact: true }).first().click()
  const dialog = page.getByRole('dialog', {
    name: 'Заполнить недостающие характеристики',
    exact: true,
  })
  await dialog.getByLabel('Минимальная рабочая дистанция', { exact: true }).fill('2000')
  await dialog.getByLabel('Минимальная рабочая дистанция', { exact: true }).press('Enter')
  await dialog.getByLabel('Максимальная рабочая дистанция', { exact: true }).fill('1000')
  await dialog.getByRole('button', { name: 'Сохранить характеристики', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText(
    'Максимальная дистанция должна быть больше минимальной',
  )
  await dialog.getByLabel('Максимальная рабочая дистанция', { exact: true }).fill('')
  await dialog.getByLabel('Максимальная рабочая дистанция', { exact: true }).press('Tab')
  await dialog.getByRole('button', { name: 'Сохранить характеристики', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const saved = await saveScene(page)
  expect(
    saved.scanners.every((scanner) => scanner.minDistance === 2 && scanner.maxDistance === null),
  ).toBe(true)
  await page.getByRole('tab', { name: 'Характеристики', exact: true }).click()
  await expect(page.getByText(/Расчётное поле:\s+\d+\.\d+° × \d+\.\d+°/)).toBeVisible()
})
