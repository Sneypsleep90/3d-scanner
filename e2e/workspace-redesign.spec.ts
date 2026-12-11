import { expect, test } from '@playwright/test'

test('starter configurations preserve independent edits and blank scenes guide the first scanner', async ({
  page,
}) => {
  await page.goto('/')
  const configurations = page.getByRole('group', { name: 'Стартовые конфигурации' })
  await expect(configurations.getByRole('button', { name: /2 сканера/ })).toBeVisible()
  await configurations.getByRole('button', { name: /4 сканера/ }).click()
  await expect(page.getByTestId('scanner-count')).toHaveText('4')
  await page.getByLabel('Название конфигурации', { exact: true }).fill('Четыре — мой вариант')
  await page.getByLabel('Название конфигурации', { exact: true }).press('Enter')
  await configurations.getByRole('button', { name: /6 сканеров/ }).click()
  await expect(page.getByTestId('scanner-count')).toHaveText('6')
  await configurations.getByRole('button', { name: /4 сканера/ }).click()
  await expect(page.getByLabel('Название конфигурации', { exact: true })).toHaveValue(
    'Четыре — мой вариант',
  )
  await page.reload()
  await expect(page.getByLabel('Название конфигурации', { exact: true })).toHaveValue(
    'Четыре — мой вариант',
  )
  await page.getByRole('button', { name: 'Новая конфигурация', exact: true }).click()
  await page.getByRole('button', { name: 'Создать с нуля', exact: true }).click()
  await expect(page.getByTestId('scanner-count')).toHaveText('0')
  await expect(
    page
      .getByRole('complementary', { name: 'Объекты и параметры сцены' })
      .getByText('Добавьте первый сканер', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Покрытие контейнеров' })).toContainText(
    'Не покрыт',
  )
})

test('workspace keeps a rendered scene, readable controls and a bounded page', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Заменить модель', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Заменить модель', exact: true }).click()
  await expect(page.getByLabel('Область замены модели')).toBeVisible()
  await page.getByLabel('Область замены модели').selectOption('starters')
  await page.getByRole('button', { name: 'Применить модель', exact: true }).click()
  await page.getByRole('button', { name: 'Свернуть панели', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Показать панели', exact: true })).toBeVisible()
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - innerWidth,
    y: document.documentElement.scrollHeight - innerHeight,
  }))
  expect(overflow.x).toBeLessThanOrEqual(1)
  expect(overflow.y).toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})
