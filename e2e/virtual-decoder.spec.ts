import { expect, test } from '@playwright/test'
import { buildSceneGeometry } from '../src/engine/geometry'
import { aimScannerAt } from '../src/engine/mounts'
import { createDefaultConfig } from '../src/store/defaults'

const config = createDefaultConfig()
const target = buildSceneGeometry(config).barcodes[0]!
const position = {
  x: target.center.x + target.normal.x * 0.45,
  y: target.center.y + target.normal.y * 0.45,
  z: target.center.z + target.normal.z * 0.45,
}
config.scanners = [
  aimScannerAt(
    {
      ...config.scanners[0]!,
      mountId: null,
      position,
      bracketYaw: 0,
      bracketPitch: 0,
      roll: 0,
      minDistance: null,
      maxDistance: null,
      resolutionWidth: 1600,
      resolutionHeight: 1200,
      fovSource: 'angles',
      horizontalFov: 40,
      verticalFov: 30.536,
    },
    [],
    target.center,
  ),
]
config.stands = []

test('virtual decoder reads actual calibrated scene pixels, persists and invalidates report', async ({
  page,
}) => {
  const errors: string[] = []
  const externalRequests: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:5173'))
      externalRequests.push(request.url())
  })
  await page.route('**/__virtual-decoder', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="ru"><head>
    <meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/src/styles.css">
    <style>body{margin:0}#root {width: 1080px; max-width:100%; min-height:900px;} .embedded-preview{width:100%!important;position:relative!important;max-height:none!important} .preview-image{width:100%!important;height:500px!important}</style>
    </head><body><div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    </script><script type="module" src="/@vite/client"></script><script type="module">
    import React from '/node_modules/.vite/deps/react.js';
    import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
    import { ScannerPreview } from '/src/scene/SceneViewport.tsx';
    import { buildSceneGeometry } from '/src/engine/geometry.ts';
    import { calibrateCamera } from '/src/engine/calibration.ts';
    import { evaluateScene } from '/src/engine/visibility.ts';
    import { resolveScanner } from '/src/engine/mounts.ts';
    const config = ${JSON.stringify(config)};
    const root = ReactDOM.createRoot(document.getElementById('root'));
    const render = () => root.render(React.createElement(ScannerPreview, {scanner: calibrateCamera(resolveScanner(config.scanners[0], config.stands)), config: structuredClone(config), geometry:buildSceneGeometry(config), results:evaluateScene(config), embedded:true}));
    render();
    window.changeDecoderPose = () => {config.scanners[0].yaw += 5;render()};
    </script></body></html>`,
    }),
  )
  await page.goto('/__virtual-decoder')
  await expect(page.getByTestId('scanner-preview')).toBeVisible()
  await expect(page.locator('.preview-image canvas')).toBeVisible()
  await expect(page.getByTestId('decoder-status')).toHaveText('Декодирование не выполнялось')
  await page.getByRole('button', { name: 'Распознать штрихкоды', exact: true }).click()
  await expect(page.getByTestId('decoder-status')).toHaveText('Распознан виртуальным декодером', {
    timeout: 30000,
  })
  await expect(page.getByTestId('decoder-results')).toContainText(config.barcodes[0]!.value)
  await expect(page.getByTestId('decoder-results')).toContainText('1 из 3')
  await expect(page.getByTestId('decoder-results')).toContainText('1600 × 1200 px')
  await expect(page.locator('.decoder-detection-frame')).toHaveCount(1)
  const matchedLabels = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('scanlab:decoder-reports:v1') ?? '[]')[0]?.matchedBarcodeIds,
  )
  expect(matchedLabels).toEqual([target.id])
  await page.screenshot({ path: 'test-results/virtual-decoder-capture.png' })
  await page.reload()
  await expect(page.getByTestId('decoder-status')).toHaveText('Распознан виртуальным декодером')
  await page.evaluate(() =>
    (window as Window & { changeDecoderPose?: () => void }).changeDecoderPose?.(),
  )
  await expect(page.getByTestId('decoder-status')).toContainText('неактуален')
  expect(externalRequests).toEqual([])
  expect(errors).toEqual([])
})
