import { expect, test, type Page } from '@playwright/test'
import { parseConfig } from '../src/types/config'
import { createFixtureConfig } from '../tests/fixtures/scenes'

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
    createFixtureConfig(),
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

test('container IDs and local positions are independent; CRUD keeps label ownership', async ({
  page,
}) => {
  await page
    .getByRole('complementary')
    .screenshot({ path: test.info().outputPath('label-editor-tree.png') })
  await page.getByRole('button', { name: 'Контейнер C1', exact: true }).click()
  await commit(page, 'ID контейнера', 'BOX-42')
  await commit(page, 'Имя контейнера', 'Отдельный ящик')
  await commit(page, 'Локальная позиция Y контейнера', '880')
  await commit(page, 'Ширина выбранного контейнера', '1400')
  let scene = await readScene(page)
  expect(scene.containers.items.find((item) => item.id === 'BOX-42')).toMatchObject({
    name: 'Отдельный ящик',
    position: { y: 0.88 },
    width: 1.4,
  })
  expect(scene.containers.items.find((item) => item.id === 'C2')?.width).toBe(1.2)
  expect(scene.barcodes.find((item) => item.id === 'BC-1')?.containerId).toBe('BOX-42')
  await page.getByRole('button', { name: 'Дублировать контейнер', exact: true }).click()
  scene = await readScene(page)
  expect(scene.containers.items).toHaveLength(4)
  expect(scene.barcodes.filter((item) => item.value === 'C1')).toHaveLength(2)
  await page.getByRole('button', { name: 'Удалить контейнер', exact: true }).click()
  expect((await readScene(page)).containers.items).toHaveLength(3)
  await page.getByRole('button', { name: 'Добавить контейнер', exact: true }).click()
  await expect(page.getByLabel('Имя контейнера', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Добавить стойку', exact: true }).click()
  await expect(
    page.getByText('Параметры выбранной стойки доступны справа.', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Добавить сканер', exact: true }).click()
  await expect(
    page.getByText('Параметры выбранного сканера доступны справа.', { exact: true }),
  ).toBeVisible()
})

test('label CRUD keeps repeated data separate from IDs and encodes all four code types', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Штрихкод BC-1', exact: true }).click()
  await commit(page, 'ID экземпляра этикетки', 'LABEL-42')
  await commit(page, 'Содержимое кода', 'SAME-VALUE')
  await page.getByRole('button', { name: 'Дублировать этикетку', exact: true }).click()
  let scene = await readScene(page)
  expect(scene.barcodes.filter((item) => item.value === 'SAME-VALUE')).toHaveLength(2)
  expect(new Set(scene.barcodes.map((item) => item.id)).size).toBe(scene.barcodes.length)
  await page.getByLabel('Контейнер этикетки', { exact: true }).selectOption('C3')
  await page.getByLabel('Тип кода', { exact: true }).selectOption('qr')
  await page.getByLabel('Сторона контейнера', { exact: true }).selectOption('left')
  await commit(page, 'Размер модуля', '1')
  await page.getByRole('button', { name: 'Подогнать этикетку', exact: true }).click()
  await expect(page.getByText('Символ готов', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Закодированные строки и столбцы')).toContainText('21 × 21')
  await page.getByLabel('Размер модуля', { exact: true }).scrollIntoViewIfNeeded()
  await page
    .getByRole('complementary')
    .screenshot({ path: test.info().outputPath('label-editor-desktop.png') })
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
  const edited = scene.barcodes.find(
    (item) => item.id !== 'LABEL-42' && item.value === '4006381333931',
  )
  expect(edited).toMatchObject({
    containerId: 'C3',
    side: 'left',
    symbology: 'code128',
    enabled: false,
  })
  await page.getByRole('button', { name: 'Удалить этикетку', exact: true }).click()
  expect((await readScene(page)).barcodes).toHaveLength(3)
})

test('bulk label operations preserve existing data; sizing and restacking are explicit', async ({
  page,
}) => {
  const before = await readScene(page)
  await page.getByRole('button', { name: 'Штрихкод BC-1', exact: true }).click()
  await page.getByLabel('Сторона контейнера', { exact: true }).selectOption('right')
  await page
    .getByRole('button', { name: 'Применить настройки ко всем этикеткам', exact: true })
    .click()
  let scene = await readScene(page)
  expect(scene.barcodes.map(({ id, value, containerId }) => ({ id, value, containerId }))).toEqual(
    before.barcodes.map(({ id, value, containerId }) => ({ id, value, containerId })),
  )
  expect(scene.barcodes.every((item) => item.side === 'right')).toBe(true)
  await page
    .getByRole('button', { name: 'Копировать этикетку на все контейнеры', exact: true })
    .click()
  scene = await readScene(page)
  expect(scene.barcodes).toHaveLength(5)
  expect(scene.barcodes.filter((item) => item.value === 'C1')).toHaveLength(3)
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
  expect((await readScene(page)).containers.items[1]?.position.y).toBeCloseTo(0.855)
})

test('empty container collections can be rebuilt and scanner creation has no former limit', async ({
  page,
}) => {
  const scene = await readScene(page)
  for (const container of scene.containers.items) {
    await page.getByRole('button', { name: `Контейнер ${container.id}`, exact: true }).click()
    await page.getByRole('button', { name: 'Удалить контейнер', exact: true }).click()
  }
  await expect(page.getByRole('button', { name: 'Добавить этикетку', exact: true })).toBeDisabled()
  expect((await readScene(page)).barcodes).toHaveLength(0)
  await page.getByRole('button', { name: 'Добавить контейнер', exact: true }).click()
  await page.getByRole('button', { name: 'Добавить этикетку', exact: true }).click()
  await expect(page.getByLabel('Содержимое кода', { exact: true })).toHaveValue('C1')
  for (let index = 0; index < 25; index++) {
    await page.getByRole('button', { name: 'Добавить сканер', exact: true }).click()
  }
  expect((await readScene(page)).scanners).toHaveLength(scene.scanners.length + 25)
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
