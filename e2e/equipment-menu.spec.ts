import { expect, test } from '@playwright/test'

test('disabled scanner menu stays opaque above neighboring equipment and enables the right scanner', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByTestId('scene-ready')).toBeVisible()
  const panel = page.getByRole('complementary', { name: 'Объекты и параметры сцены' })
  const trigger = panel.getByLabel(/^Действия сканера /).first()
  const menu = trigger.locator('..')
  await trigger.click()
  await menu.getByRole('button', { name: 'Отключить', exact: true }).click()
  await expect(panel.getByText('○ Отключён', { exact: true })).toHaveCount(1)
  await trigger.click()
  const enable = menu.getByRole('button', { name: 'Включить', exact: true })
  await expect(enable).toBeVisible()
  await panel.screenshot({ path: 'test-results/equipment-menu.png' })
  // A white menu is still translucent when an ancestor fades the whole card.
  expect(
    await enable.evaluate((element) => {
      let opacity = 1
      for (let node: Element | null = element; node; node = node.parentElement)
        opacity *= Number(getComputedStyle(node).opacity)
      return opacity
    }),
  ).toBe(1)
  const buttons = menu.getByRole('button')
  for (const button of await buttons.all()) {
    expect(
      await button.evaluate((element) => {
        const box = element.getBoundingClientRect()
        return element.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        )
      }),
    ).toBe(true)
  }
  await enable.click()
  await expect(menu).not.toHaveAttribute('open')
  await expect(panel.getByText('○ Отключён', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('scanner-count')).toHaveText('2')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})
