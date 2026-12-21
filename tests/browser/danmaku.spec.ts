import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }, testInfo) => {
  await page.route('**/danmaku-test', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<html><head><meta charset="utf-8"></head><body><h1>Danmaku test</h1><script src="/${testInfo.project.name}.js" data-webtalk-scope="origin"></script></body></html>`
    })
  )
})

test('preserves danmaku transition duration under prefers-reduced-motion: reduce and formats on resize', async ({
  page
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/danmaku-test')

  const danmuContainer = page.locator('[data-danmu-container]')
  await danmuContainer.waitFor({ state: 'attached' })

  const result = await page.evaluate(() => {
    const host = document.querySelector('webtalk-widget')
    const shadow = host?.shadowRoot
    const root = shadow?.querySelector('#root')
    const container = shadow?.querySelector('[data-danmu-container]')
    if (!root || !container) {
      return null
    }

    const dmNode = document.createElement('div')
    dmNode.style.transition = 'transform linear 8000ms'
    container.appendChild(dmNode)

    const uiNode = document.createElement('div')
    uiNode.style.transition = 'opacity linear 300ms'
    root.appendChild(uiNode)

    const dmDuration = getComputedStyle(dmNode).transitionDuration
    const uiDuration = getComputedStyle(uiNode).transitionDuration
    const containerRect = container.getBoundingClientRect()

    dmNode.remove()
    uiNode.remove()

    return {
      dmDuration,
      uiDuration,
      width: Math.round(containerRect.width),
      height: Math.round(containerRect.height)
    }
  })

  expect(result).toEqual({
    dmDuration: '8s',
    uiDuration: '0.05s',
    width: 1200,
    height: 900
  })

  await page.setViewportSize({ width: 800, height: 600 })
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const container = document.querySelector('webtalk-widget')?.shadowRoot?.querySelector('[data-danmu-container]')
        if (!container) return null
        const styles = getComputedStyle(container)
        return {
          width: Math.round(parseFloat(styles.width)),
          height: Math.round(parseFloat(styles.height))
        }
      })
    )
    .toEqual({ width: 800, height: 600 })
})
