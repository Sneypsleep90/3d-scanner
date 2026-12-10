import {
  saveScene,
  configurationAction,
  expandSection,
  openPreview,
  closePreview,
  openCoverageDetails,
  closeCoverageDetails,
} from './workspace-helpers'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseConfig } from '../src/types/config'

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const messages: string[] = []
  errors.set(page, messages)
  page.on('pageerror', (error) => messages.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') messages.push(message.text())
  })
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible({ timeout: 30000 })
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))
async function commit(page: Page, name: string, value: string) {
  const field = page.getByLabel(name, { exact: true })
  await field.fill(value)
  await field.press('Enter')
}

test('catalog profiles update linked devices across saved scenes and fork independently', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Каталог сканеров', exact: true }).click()
  await page.getByRole('button', { name: 'Создать профиль', exact: true }).click()
  await expect(page.getByLabel('Ширина матрицы', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Поддержка инверсии', { exact: true })).toHaveValue('unknown')
  await commit(page, 'Название профиля', 'Лабораторный профиль')
  await commit(page, 'Название модели сканера', 'Тестовая модель, не коммерческий паспорт')
  await commit(page, 'Производитель', 'Фикстура E2E')
  await commit(page, 'Модель объектива', 'Тестовая оптика')
  await commit(page, 'Ширина матрицы', '5120')
  await commit(page, 'Высота матрицы', '5120')
  await commit(page, 'Сенсор W', '14.13')
  await commit(page, 'Сенсор H', '14.13')
  await commit(page, 'Фокусное расстояние', '14.5')
  await commit(page, 'FOV по горизонтали', '52')
  await commit(page, 'FOV по вертикали', '52')
  await commit(page, 'Мин. дистанция', '400')
  await commit(page, 'Макс. дистанция', '4000')
  await commit(page, 'ГРИП · ближняя граница', '400')
  await commit(page, 'ГРИП · дальняя граница', '4000')
  await commit(page, 'Минимальная ширина штриха', '0.1')
  await commit(page, 'Паспортный минимум PPM', '2')
  await commit(page, 'Допустимый угол считывания', '55')
  await page.getByLabel('Поддержка EAN-13', { exact: true }).selectOption('yes')
  await page.getByLabel('Поддержка инверсии', { exact: true }).selectOption('yes')
  await page.getByLabel('Поддержка MultiCode', { exact: true }).selectOption('yes')
  await commit(page, 'Максимум кодов в кадре', '8')
  await page.getByLabel('Источник характеристик', { exact: true }).selectOption('datasheet')
  await commit(
    page,
    'Документ или ссылка на паспорт',
    'Automated fixture: not manufacturer specifications',
  )
  await commit(page, 'Цена сканера', '125000')
  const exportPending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспортировать профиль JSON', exact: true }).click()
  const profileJson = JSON.parse(await readFile((await (await exportPending).path())!, 'utf8')) as {
    profile: { name: string; resolutionWidth: number }
  }
  expect(profileJson.profile.name).toBe('Лабораторный профиль')
  expect(profileJson.profile.resolutionWidth).toBe(5120)
  await page.getByRole('button', { name: 'Добавить экземпляр в сцену', exact: true }).click()
  const addedScanner = page
    .getByLabel('Объекты и параметры сцены', { exact: true })
    .getByRole('button')
    .filter({ hasText: 'Тестовая модель, не коммерческий паспорт' })
  await expect(addedScanner).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'На центр стопки', exact: true }).click()
  await expect(addedScanner).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('coverage-count')).toHaveText('3 / 3')
  await page.getByRole('button', { name: 'Копировать сканер', exact: true }).click()
  let config = await saveScene(page)
  const copies = config.scanners.filter(
    (scanner) => scanner.model === 'Тестовая модель, не коммерческий паспорт',
  )
  expect(copies).toHaveLength(2)
  expect(copies[0]!.profileId).toBe(copies[1]!.profileId)
  const positions = copies.map((scanner) => scanner.position)
  await configurationAction(page, 'Сохранить как…')
  await page.getByRole('button', { name: 'Сохранить вариант', exact: true }).click()
  await page.getByRole('tab', { name: 'Характеристики', exact: true }).click()
  await expect(
    page.getByText('Изменения общего профиля применятся к', { exact: false }),
  ).toBeVisible()
  await commit(page, 'Ширина матрицы', '4096')
  config = await saveScene(page)
  expect(
    config.scanners
      .filter((scanner) => scanner.profileId === copies[0]!.profileId)
      .every((scanner) => scanner.resolutionWidth === 4096),
  ).toBe(true)
  expect(
    config.scanners
      .filter((scanner) => scanner.profileId === copies[0]!.profileId)
      .map((scanner) => scanner.position),
  ).toEqual(positions)
  await page
    .getByRole('button', { name: 'Создать отдельный профиль на основе текущего', exact: true })
    .click()
  await commit(page, 'Ширина матрицы', '2048')
  config = await saveScene(page)
  expect(
    config.scanners
      .filter((scanner) => scanner.model === copies[0]!.model)
      .map((scanner) => scanner.resolutionWidth),
  ).toEqual([4096, 2048])
  await page.getByRole('button', { name: 'Сравнение', exact: true }).click()
  await expandSection(page, 'Мои варианты, произвольное количество и сравнение моделей')
  await expect(
    page.getByRole('columnheader', { name: 'Коды / мин. PPM / запас', exact: true }),
  ).toBeVisible()
  const workspacePending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'JSON рабочего пространства', exact: true }).click()
  const workspace = JSON.parse(
    await readFile((await (await workspacePending).path())!, 'utf8'),
  ) as { variants: { config: unknown }[]; catalog: unknown[] }
  expect(workspace.catalog.length).toBeGreaterThan(4)
  expect(
    parseConfig(workspace.variants[0]!.config)
      .scanners.filter((scanner) => scanner.model === copies[0]!.model)
      .map((scanner) => scanner.resolutionWidth),
  ).toEqual([4096, 2048])
  await page.getByRole('button', { name: 'Закрыть окно', exact: true }).click()
  await page.reload()
  config = await saveScene(page)
  expect(
    config.scanners
      .filter((scanner) => scanner.model === copies[0]!.model)
      .map((scanner) => scanner.resolutionWidth),
  ).toEqual([4096, 2048])
})

test('face editor drags and resizes shared left side, keeps right side independent and supports undo', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Штрихкоды', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByTestId('face-editor')).toBeVisible()
  await page.getByLabel('Минимальный модуль', { exact: true }).focus()
  await page.getByLabel('Минимальный модуль', { exact: true }).press('Tab')
  await expect(page.getByLabel('Штриховая часть · ширина', { exact: true })).toHaveValue('80')
  await commit(page, 'Штриховая часть · ширина', '90')
  const before = await page.getByLabel('Центр от левого края', { exact: true }).inputValue()
  const code = (await page
    .getByRole('button', { name: 'Переместить штрихкод', exact: true })
    .boundingBox())!
  await page.mouse.move(code.x + code.width / 2, code.y + code.height / 2)
  await page.mouse.down()
  await page.mouse.move(code.x + code.width / 2 + 50, code.y + code.height / 2 - 20, { steps: 8 })
  await expect(page.getByLabel('Центр от левого края', { exact: true })).not.toHaveValue(before)
  const moved = await page.getByLabel('Центр от левого края', { exact: true }).inputValue()
  await page.mouse.up()
  const handle = (await page.getByTestId('face-resize').boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 22, handle.y + handle.height / 2 + 7, {
    steps: 8,
  })
  await expect(page.getByLabel('Штриховая часть · ширина', { exact: true })).not.toHaveValue('90')
  await page.mouse.up()
  await page.getByRole('button', { name: 'Закрыть редактор штрихкодов', exact: true }).click()
  let config = await saveScene(page)
  const a = config.barcodes.filter((label) => label.side === 'left')
  expect(new Set(a.map((label) => label.u)).size).toBe(1)
  expect(a.every((label) => label.moduleWidth * 95 > 0.09)).toBe(true)
  expect(
    config.barcodes
      .filter((label) => label.side === 'right')
      .every((label) => Math.abs(label.moduleWidth * 95 - 0.08) < 1e-8),
  ).toBe(true)
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  config = await saveScene(page)
  expect(
    config.barcodes
      .filter((label) => label.side === 'left')
      .every((label) => Math.abs(label.moduleWidth * 95 - 0.09) < 1e-8),
  ).toBe(true)
  await page.getByRole('button', { name: 'Штрихкоды', exact: true }).click()
  await expect(page.getByLabel('Центр от левого края', { exact: true })).toHaveValue(moved)
  await page.getByRole('button', { name: 'Только эта этикетка', exact: true }).click()
  await commit(page, 'Центр от дна контейнера', '250')
  await page.getByRole('button', { name: 'Справа RIGHT · +X', exact: true }).click()
  await expect(page.getByLabel('Штриховая часть · ширина', { exact: true })).toHaveValue('80')
  await commit(page, 'Высота штрихкода', '40')
  await dialog.screenshot({ path: 'test-results/engineering-marking-editor.png' })
  await page.getByRole('button', { name: 'Закрыть редактор штрихкодов', exact: true }).click()
  config = await saveScene(page)
  expect(
    config.barcodes
      .filter((label) => label.side === 'right')
      .every((label) => label.height === 0.04),
  ).toBe(true)
  expect(
    config.barcodes.filter((label) => label.side === 'left' && !label.templateLinked),
  ).toHaveLength(1)
  await page.reload()
  expect((await saveScene(page)).barcodes).toEqual(config.barcodes)
})

test('deleted unused catalog profiles stay deleted after restart', async ({ page }) => {
  await page.getByRole('button', { name: 'Каталог сканеров', exact: true }).click()
  await page.getByRole('button', { name: /Area 2 MP.*Производитель/ }).click()
  await page.getByRole('button', { name: 'Удалить профиль', exact: true }).click()
  await expect(page.getByRole('button', { name: /Area 2 MP.*Производитель/ })).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Каталог сканеров', exact: true }).click()
  await expect(page.getByRole('button', { name: /Area 2 MP.*Производитель/ })).toHaveCount(0)
})

test('scanner frame, selected pair and mobile editors preserve geometry without overflow', async ({
  page,
}) => {
  await openPreview(page)
  const preview = page.getByTestId('scanner-preview')
  await expect(preview).toBeVisible()
  const frame = (await preview.locator('.preview-image').boundingBox())!
  expect(frame.width / frame.height).toBeCloseTo(1, 2)
  await expandSection(page, 'Коды в кадре · размер, PPM и причины')
  await expect(preview.getByText(/px · .*px\/мод\./).first()).toBeVisible()
  await closePreview(page)
  await openCoverageDetails(page)
  await page.getByRole('tab', { name: 'Все пары с этикетками', exact: false }).click()
  const pairs = page.getByTestId('results-pairs-table')
  await page.getByLabel('Фильтр результатов', { exact: true }).selectOption('unknown')
  await expect(pairs.locator('tbody tr')).toHaveCount(6)
  await expect(pairs.getByText('FAIL', { exact: true })).toHaveCount(0)
  await page.getByLabel('Фильтр результатов', { exact: true }).selectOption('failed')
  await expect(pairs.locator('tbody tr')).toHaveCount(6)
  await expect(pairs.getByText('UNKNOWN', { exact: true })).toHaveCount(0)
  await page.getByLabel('Фильтр результатов', { exact: true }).selectOption('all')
  const row = page.getByTestId('results-pairs-table').locator('tbody tr').first()
  await row.click()
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await closeCoverageDetails(page)
  await expect(page.getByTestId('results-pairs-table')).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Штрихкоды', exact: true }).click()
  await expect(page.getByTestId('face-editor')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('dialog').screenshot({ path: 'test-results/engineering-marking-mobile.png' })
  await page.getByRole('button', { name: 'Закрыть редактор штрихкодов', exact: true }).click()
  await page.getByRole('button', { name: 'Каталог сканеров', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
