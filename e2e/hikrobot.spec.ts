import { expect, test } from '@playwright/test'
import { saveScene } from './workspace-helpers'

test('Hikrobot catalog preserves unknowns, applies specifications and survives reload', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const before = await saveScene(page)
  await page.getByRole('button', { name: 'Каталог сканеров', exact: true }).click()
  await page.getByLabel('Найти профиль', { exact: true }).fill('Hikrobot')
  await page.getByRole('button', { name: /Hikrobot MV-ID3016XM-12M-RBN/ }).click()
  await expect(page.getByLabel('Ширина матрицы', { exact: true })).toHaveValue('1408')
  await expect(page.getByLabel('Высота матрицы', { exact: true })).toHaveValue('1024')
  await expect(page.getByLabel('Фокусное расстояние', { exact: true })).toHaveValue('12')
  await expect(page.getByLabel('Цена сканера', { exact: true })).toHaveValue('145000')
  await expect(page.getByLabel('Поддержка инверсии', { exact: true })).toHaveValue('unknown')
  await expect(page.getByLabel('Источник расчёта FOV', { exact: true })).toHaveValue('table')
  await page.getByRole('dialog').screenshot({ path: 'test-results/hikrobot-catalog.png' })
  await page.getByRole('button', { name: 'Заменить у всех · 2', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть окно', exact: true }).click()
  const installed = await saveScene(page)
  expect(installed.scanners.every((scanner) => scanner.model === 'MV-ID3016XM-12M-RBN')).toBe(true)
  expect(installed.stands).toEqual(before.stands)
  expect(installed.scanners.map((scanner) => scanner.position)).toEqual(
    before.scanners.map((scanner) => scanner.position),
  )
  await page.reload()
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  expect((await saveScene(page)).scanners.map((scanner) => scanner.profileId)).toEqual(
    installed.scanners.map((scanner) => scanner.profileId),
  )
  await page.getByRole('button', { name: 'Каталог сканеров', exact: true }).click()
  await page.getByLabel('Найти профиль', { exact: true }).fill('ID5200')
  await page.getByRole('button', { name: /Hikrobot MV-ID5200M-00C-NNN/ }).click()
  await expect(page.getByLabel('Ширина матрицы', { exact: true })).toHaveValue('5440')
  await expect(page.getByLabel('Высота матрицы', { exact: true })).toHaveValue('3648')
  await expect(page.getByLabel('Фокусное расстояние', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Цена сканера', { exact: true })).toHaveValue('')
  expect(errors).toEqual([])
})

test('Hikrobot workspace opens candidate installations and exports them unchanged', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await page
    .getByLabel('Загрузить JSON', { exact: true })
    .setInputFiles('examples/hikrobot-workspace.json')
  await expect(page.getByLabel('Название конфигурации', { exact: true })).toHaveValue(
    'ID5200 + 12 мм · 2 шт. · 1,75 м · поворот 90° · кандидат',
  )
  await expect(page.getByTestId('scanner-count')).toHaveText('2')
  const imported = await saveScene(page)
  expect(
    imported.scanners.every((scanner) => scanner.roll === 90 && scanner.focalLength === 12),
  ).toBe(true)
  expect(imported.scanners.every((scanner) => scanner.supportsInverse === null)).toBe(true)
  await page.screenshot({ path: 'test-results/hikrobot-20mp-candidate.png' })
  await page.reload()
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  expect(await saveScene(page)).toEqual(imported)
  expect(errors).toEqual([])
})
