import { expect, test, type Page } from '@playwright/test'
import { parseConfig } from '../src/types/config'
import { createDefaultConfig } from '../src/store/defaults'

const pageErrors = new WeakMap<Page, string[]>()

// Render the real panel and store through Vite while the rest of the 3D workspace
// can be developed independently. No store actions or encoders are mocked.
test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/__label-editor', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="ru"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/src/styles.css">
      <style>#root { width: 310px; max-width: 100%; height: 100vh; display: grid; }</style>
    </head><body><div id="root"></div><script type="module">
      import RefreshRuntime from '/@react-refresh';
      RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (type) => type;
      window.__vite_plugin_react_preamble_installed__ = true;
    </script><script type="module" src="/@vite/client"></script><script type="module">
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import { LeftPanel } from '/src/components/LeftPanel.tsx';
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(LeftPanel));
    </script></body></html>`,
    }),
  )
  await page.addInitScript(
    (config) => window.localStorage.setItem('scanlab:scene:v2', JSON.stringify(config)),
    createDefaultConfig(),
  )
  await page.goto('/__label-editor')
  await expect(page.getByRole('complementary', { name: 'Объекты и параметры сцены' })).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([])
})

async function readScene(page: Page) {
  const scene: unknown = await page.evaluate(async () => {
    // Use Vite's exact URL, including its HMR timestamp, to read the same module
    // instance as the rendered panel instead of creating a second Zustand store.
    const url = performance
      .getEntriesByType('resource')
      .find((entry) => new URL(entry.name).pathname === '/src/store/sceneStore.ts')?.name
    if (!url) throw new Error('Панель не загрузила store сцены')
    const module: { useSceneStore: { getState: () => { config: unknown } } } = await import(url)
    return module.useSceneStore.getState().config
  })
  return parseConfig(scene)
}

async function commit(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true })
  await input.fill(value)
  await input.press('Tab')
}

test('container identities and positions remain independent while dimensions apply to all three', async ({
  page,
}) => {
  const before = await readScene(page)
  await page.getByRole('button', { name: 'Контейнер C1', exact: true }).click()
  await page.getByText('Идентификатор контейнера', { exact: true }).click()
  await commit(page, 'ID контейнера', 'BOX-42')
  await commit(page, 'Имя контейнера', 'Отдельный ящик')
  await commit(page, 'Локальная позиция Y контейнера', '880')
  await commit(page, 'Ширина выбранного контейнера', '1400')
  const scene = await readScene(page)
  expect(scene.containers.items.find((item) => item.id === 'BOX-42')).toMatchObject({
    name: 'Отдельный ящик',
    position: { y: 0.88 },
    width: 1.4,
  })
  expect(scene.containers.items.every((item) => item.width === 1.4)).toBe(true)
  expect(scene.containers.items[1]!.position).toEqual(before.containers.items[1]!.position)
  expect(scene.barcodes.filter((item) => item.containerId === 'BOX-42')).toHaveLength(2)
  await expect(page.getByRole('button', { name: 'Добавить контейнер', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Удалить контейнер', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Добавить стойку', exact: true }).click()
  await expect(
    page.getByText('Параметры выбранной стойки доступны справа.', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Добавить сканер', exact: true }).click()
  await expect(
    page.getByText('Параметры выбранного сканера доступны справа.', { exact: true }),
  ).toBeVisible()
})

test('label IDs remain unique, pair contents stay equal and all four code types encode', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Штрихкод BC-1', exact: true }).click()
  await commit(page, 'ID экземпляра этикетки', 'LABEL-42')
  await commit(page, 'Содержимое кода', 'SAME-VALUE')
  let scene = await readScene(page)
  expect(scene.barcodes.filter((item) => item.value === 'SAME-VALUE')).toHaveLength(2)
  expect(new Set(scene.barcodes.map((item) => item.id)).size).toBe(6)
  await expect(page.getByLabel('Сторона контейнера', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Контейнер этикетки', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Дублировать этикетку', exact: true })).toHaveCount(
    0,
  )
  await page.getByLabel('Тип кода', { exact: true }).selectOption('qr')
  await commit(page, 'Размер модуля', '1')
  await page.getByRole('button', { name: 'Подогнать этикетку', exact: true }).click()
  await expect(page.getByText('Символ готов', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Закодированные строки и столбцы')).toContainText('21 × 21')
  await page.getByLabel('Тип кода', { exact: true }).selectOption('datamatrix')
  await page.getByRole('button', { name: 'Подогнать этикетку', exact: true }).click()
  await expect(page.getByText('Символ готов', { exact: true })).toBeVisible()
  await page.getByLabel('Тип кода', { exact: true }).selectOption('ean13')
  await expect(
    page.getByText('EAN-13 требует 13 цифр с корректной контрольной цифрой'),
  ).toBeVisible()
  await commit(page, 'Содержимое кода', '4006381333931')
  await page.getByRole('button', { name: 'Подогнать этикетку', exact: true }).click()
  await expect(page.getByText('Символ готов', { exact: true })).toBeVisible()
  await page.getByLabel('Тип кода', { exact: true }).selectOption('code128')
  await page.getByLabel('Этикетка включена', { exact: true }).uncheck()
  scene = await readScene(page)
  expect(scene.barcodes.find((item) => item.id === 'LABEL-42')).toMatchObject({
    containerId: 'C1',
    side: 'left',
    symbology: 'code128',
    enabled: false,
  })
  expect(
    scene.barcodes
      .filter((item) => item.containerId === 'C1')
      .every((item) => item.value === '4006381333931'),
  ).toBe(true)
  expect(scene.barcodes).toHaveLength(6)
})

test('bulk label operations preserve IDs, contents, owners and opposite sides', async ({
  page,
}) => {
  const before = await readScene(page)
  await page.getByRole('button', { name: 'Штрихкод BC-1', exact: true }).click()
  await commit(page, 'Ширина этикетки', '110')
  await page
    .getByRole('button', { name: 'Применить настройки ко всем этикеткам', exact: true })
    .click()
  let scene = await readScene(page)
  expect(
    scene.barcodes.map(({ id, value, containerId, side }) => ({ id, value, containerId, side })),
  ).toEqual(
    before.barcodes.map(({ id, value, containerId, side }) => ({ id, value, containerId, side })),
  )
  expect(scene.barcodes.every((item) => item.width === 0.11)).toBe(true)
  await page.getByRole('button', { name: 'Контейнеры', exact: true }).click()
  await commit(page, 'Ширина контейнера', '1550')
  expect((await readScene(page)).containers.items.every((item) => item.width === 1.2)).toBe(true)
  await page.getByRole('button', { name: 'Применить размеры ко всем', exact: true }).click()
  scene = await readScene(page)
  expect(scene.containers.items.every((item) => item.width === 1.55)).toBe(true)
  expect(scene.containers.items.map((item) => item.position)).toEqual(
    before.containers.items.map((item) => item.position),
  )
  await commit(page, 'Зазор между контейнерами', '75')
  expect((await readScene(page)).containers.items[1]?.position.y).toBe(
    before.containers.items[1]?.position.y,
  )
  await page.getByRole('button', { name: 'Выстроить контейнеры в стопку', exact: true }).click()
  expect((await readScene(page)).containers.items[1]?.position.y).toBeCloseTo(
    before.containers.items[0]!.height * 1.5 + 0.075,
  )
})

test('fixed container and label counts do not limit scanner creation', async ({ page }) => {
  const scene = await readScene(page)
  await expect(page.getByRole('button', { name: 'Добавить этикетку', exact: true })).toHaveCount(0)
  for (let index = 0; index < 25; index++)
    await page.getByRole('button', { name: 'Добавить сканер', exact: true }).click()
  const after = await readScene(page)
  expect(after.scanners).toHaveLength(scene.scanners.length + 25)
  expect(after.containers.items).toHaveLength(3)
  expect(after.barcodes).toHaveLength(6)
  await expect(page.getByRole('button', { name: 'Добавить сканер', exact: true })).toBeEnabled()
})

test('long label data and numeric controls stay within the mobile panel', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Штрихкод BC-1', exact: true }).click()
  await commit(page, 'Содержимое кода', 'LONG-CODE-'.repeat(20))
  await page.getByLabel('Тип кода', { exact: true }).selectOption('qr')
  await commit(page, 'Размер модуля', '0.125')
  await page.getByRole('button', { name: 'Подогнать этикетку', exact: true }).click()
  await expect(page.getByText('Символ готов', { exact: true })).toBeVisible()
  expect((await readScene(page)).barcodes[0]?.moduleWidth).toBe(0.000125)
  const panel = page.getByRole('complementary', { name: 'Объекты и параметры сцены' })
  expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  await panel.screenshot({ path: test.info().outputPath('label-editor-mobile.png') })
})
