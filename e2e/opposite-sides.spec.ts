import { saveScene, expandSection, openPreview, closePreview } from './workspace-helpers'
import { expect, test, type Page } from '@playwright/test'
import { resolveScanner } from '../src/engine/mounts'
import { scannerBasis } from '../src/engine/math'
import type { Scene } from 'three'

async function opticalPose(page: Page, scannerId: string) {
  return page.evaluate(async (scannerId) => {
    const url = performance
      .getEntriesByType('resource')
      .find((entry) => entry.name.includes('@react-three_fiber'))!.name
    const fiber = (await import(url)) as {
      _roots: Map<HTMLCanvasElement, { store: { getState: () => { scene: Scene } } }>
    }
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')!
    const scene = fiber._roots.get(canvas)!.store.getState().scene
    scene.updateMatrixWorld(true)
    const optical = scene.getObjectByName(`optical:${scannerId}`)!
    const position = optical.getWorldPosition(optical.position.clone())
    const forward = optical.position.clone().set(0, 0, -1).transformDirection(optical.matrixWorld)
    return { position: position.toArray(), forward: forward.toArray() }
  }, scannerId)
}

test('фиксированные пары и независимые категории результатов', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const config = await saveScene(page)
  expect(config.barcodes.map((label) => label.side)).toEqual([
    'left',
    'right',
    'left',
    'right',
    'left',
    'right',
  ])
  expect(new Set(config.barcodes.map((label) => label.value)).size).toBe(3)
  await expect(page.getByRole('button', { name: 'Добавить контейнер', exact: true })).toHaveCount(0)
  await expandSection(page, 'Контейнеры и маркировка')
  await page
    .getByRole('button', { name: `Штрихкод ${config.barcodes[0]!.id}`, exact: true })
    .click()
  await expect(page.getByLabel('Сторона контейнера', { exact: true })).toHaveCount(0)
  const detail = page.getByLabel('Результат по этикетке')
  await expect(detail).toContainText('Геометрическая видимость: подтверждена')
  await expect(detail).toContainText('Предварительная оптическая пригодность: PASS')
  for (const criterion of [
    'Совместимость с типом штрихкода',
    'Поддержка инверсной маркировки',
    'Возможности множественного считывания',
  ]) {
    await expect(detail.getByRole('listitem').filter({ hasText: criterion })).toContainText('PASS')
  }
  await expect(detail).toContainText('Паспортная пригодность: не подтверждена')
  await page.getByRole('button', { name: 'Штрихкоды', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Штриховая часть · ширина', { exact: true }).fill('90')
  await dialog.getByLabel('Штриховая часть · ширина', { exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Закрыть редактор штрихкодов', exact: true }).click()
  const changed = await saveScene(page)
  expect(
    changed.barcodes
      .filter((label) => label.side === 'left')
      .every((label) => Math.abs(label.moduleWidth * 95 - 0.09) < 1e-8),
  ).toBe(true)
  expect(
    changed.barcodes
      .filter((label) => label.side === 'right')
      .every((label) => Math.abs(label.moduleWidth * 95 - 0.08) < 1e-8),
  ).toBe(true)
})

test('боковые сканеры не показывают рамки и линии скрытой противоположной стороны', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const config = await saveScene(page)
  for (const scanner of config.scanners) {
    const labels = config.barcodes
      .filter((label) => label.side === (scanner === config.scanners[0] ? 'left' : 'right'))
      .map((label) => label.id)
    await page
      .getByRole('button', {
        name: `Сканер ${scanner.id} · ${scanner.name}`,
        exact: true,
      })
      .click()
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const url = performance
            .getEntriesByType('resource')
            .find((entry) => entry.name.includes('@react-three_fiber'))!.name
          const fiber = (await import(url)) as {
            _roots: Map<HTMLCanvasElement, { store: { getState: () => { scene: Scene } } }>
          }
          const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')!
          const names: string[] = []
          fiber._roots
            .get(canvas)!
            .store.getState()
            .scene.traverse((object) => {
              if (object.name.startsWith('coverage:')) names.push(object.name)
            })
          return names.sort()
        }),
      )
      .toEqual(labels.map((label) => `coverage:${scanner.id}:${label}`).sort())
    await openPreview(page)
    const preview = page.getByTestId('scanner-preview')
    await expect(preview.locator('.preview-frames polygon')).toHaveCount(3)
    for (const polygon of await preview.locator('.preview-frames polygon').all())
      await expect(polygon).toHaveAttribute('stroke', '#24a57a')
    await expect(preview.getByText('Недоступные цели · 3', { exact: true })).toBeVisible()
    await closePreview(page)
  }
})

test('мировой оптический центр и ось совпадают с движком после вращения стойки', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const initial = await saveScene(page)
  const scannerId = initial.scanners[0]!.id
  const before = await opticalPose(page, scannerId)
  await expandSection(page, 'Стойки')
  await page.getByRole('button', { name: `Стойка ${initial.stands[0]!.id}`, exact: true }).click()
  await page.getByLabel('Поворот стойки', { exact: true }).fill('90')
  await page.getByLabel('Поворот стойки', { exact: true }).press('Enter')
  await expect
    .poll(async () => (await opticalPose(page, scannerId)).forward)
    .not.toEqual(before.forward)
  const config = await saveScene(page)
  const world = resolveScanner(config.scanners[0]!, config.stands)
  const actual = await opticalPose(page, scannerId)
  const expected = scannerBasis(world).forward
  for (const [i, axis] of ['x', 'y', 'z'].entries()) {
    const key = axis as 'x' | 'y' | 'z'
    expect(actual.position[i]).toBeCloseTo(world.position[key], 7)
    expect(actual.forward[i]).toBeCloseTo(expected[key], 7)
  }
  await page.reload()
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const reloaded = await opticalPose(page, scannerId)
  for (let i = 0; i < 3; i++) expect(reloaded.position[i]).toBeCloseTo(actual.position[i]!, 7)
  expect(errors).toEqual([])
})
