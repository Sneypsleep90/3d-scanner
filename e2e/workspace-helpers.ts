import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseConfig } from '../src/types/config'

export async function configurationAction(page: Page, name: string) {
  const action = page.getByRole('button', { name, exact: true })
  if (!(await action.isVisible()))
    await page.getByLabel('Другие действия конфигурации', { exact: true }).click()
  await action.click()
}

export async function saveScene(page: Page) {
  const pending = page.waitForEvent('download')
  await configurationAction(page, 'Сохранить JSON')
  const path = await (await pending).path()
  if (!path) throw new Error('JSON сцены не скачан')
  const config = parseConfig(JSON.parse(await readFile(path, 'utf8')))
  const menu = page.getByLabel('Другие действия конфигурации', { exact: true })
  if ((await menu.locator('..').getAttribute('open')) !== null) await menu.click()
  return config
}

export async function expandSection(page: Page, title: string) {
  const summary = page.locator('summary').filter({ hasText: title }).first()
  if ((await summary.locator('..').getAttribute('open')) === null) await summary.click()
}

export async function openPreview(page: Page) {
  await page.getByRole('button', { name: 'Посмотреть кадр', exact: true }).first().click()
  await expect(page.getByRole('dialog', { name: /Вид глазами сканера/ })).toBeVisible()
  await expect(page.getByTestId('scanner-preview')).toBeVisible()
}

export async function closePreview(page: Page) {
  await page.getByRole('button', { name: 'Закрыть вид сканера', exact: true }).click()
  await expect(page.getByTestId('scanner-preview')).toHaveCount(0)
}

export async function scannerPart(page: Page, part: 'Узел' | 'Кронштейн' | 'Сканер') {
  await page.getByRole('tab', { name: 'Расположение', exact: true }).click()
  await page.getByRole('button', { name: part, exact: true }).click()
}

export async function openCoverageDetails(page: Page) {
  await page.getByRole('button', { name: 'Причины и подробные расчёты →', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Подробная проверка покрытия', exact: true }),
  ).toBeVisible()
}

export async function closeCoverageDetails(page: Page) {
  await page
    .getByRole('button', { name: 'Закрыть: Подробная проверка покрытия', exact: true })
    .click()
}
