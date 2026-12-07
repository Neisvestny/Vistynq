import { test, expect } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'

/**
 * Регрессия на переполнение вьюпорта в узком окне (≤767px). Три бага,
 * которые раньше уводили элементы за край экрана:
 *
 * 1. Выпадашка поиска в шапке канваса центрировалась по строке поиска
 *    (а не по экрану): медиа-правило в screens.css перебивалось базовым
 *    left: 0 / right: 0, стоящим в файле позже, и уходило за левый край.
 * 2. Подменю «Теги»/«Важность» контекстного меню всегда открывалось вправо
 *    (left: calc(100% − 4px)) без проверки вьюпорта — у правого/нижнего
 *    края экрана вылезало за него (ContextMenu.vue, positionSubmenu).
 * 3. Попап [[...]]-ссылок копировал координаты каретки как есть — у правого
 *    края редактора список (до 360px) вылезал за экран
 *    (wikiLinkSuggestion: shift() из @floating-ui/dom + clamp-функция).
 *
 * Bootstrap как в canvas-resize: register → verify через Mailpit (:8025) →
 * login (куки шарятся с браузерным контекстом) → канвас → заметки → UI-шаги.
 */
test.describe('viewport overflow on narrow screens', () => {
  const API_BASE = process.env.E2E_API_BASE ?? 'http://localhost:8000/api/v1'
  const UI_BASE = process.env.E2E_UI_BASE ?? 'http://localhost:5173'
  const MAILPIT_API = 'http://127.0.0.1:8025'

  // Модуль шарится тестами в одном worker — email делаем свежим перед каждым bootstrap.
  let uniqueEmail = newEmail()
  const password = 'e2e-password-12345'
  const CANVAS_TITLE = 'E2E Overflow Canvas'
  const NOTE_TITLE = 'Overflow-заметка'
  const LINK_TARGET_TITLE = 'Цель ссылки'

  function newEmail(): string {
    return `e2e-overflow-${Date.now()}-${Math.floor(Math.random() * 100000)}@vistynq.test`
  }

  /** Токен подтверждения — из письма в Mailpit (SMTP-приёмник dev/CI). */
  async function fetchVerifyToken(context: BrowserContext): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const search = await context.request.get(
        `${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(`to:${uniqueEmail}`)}&limit=10`
      )
      if (search.ok()) {
        const messages = ((await search.json()).messages ?? []) as Array<{ ID: string }>
        if (messages.length > 0) {
          const message = await context.request.get(
            `${MAILPIT_API}/api/v1/message/${messages[0].ID}`
          )
          const text = String((await message.json()).Text ?? '')
          const match = text.match(/verify-email\?token=([0-9a-f]{64})/)
          if (match) {
            return match[1]
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }

    throw new Error(`нет письма с verify-токеном для ${uniqueEmail} в Mailpit (${MAILPIT_API})`)
  }

  /** register → verify (Mailpit) → login: cookie-jar контекста даёт UI-сессию. */
  async function bootstrap(context: BrowserContext): Promise<void> {
    const reg = await context.request.post(`${API_BASE}/auth/register`, {
      data: { ...{ email: uniqueEmail, password }, displayName: 'E2E Overflow' },
    })
    expect([201, 409], `POST /auth/register → ${reg.status()}`).toContain(reg.status())

    const token = await fetchVerifyToken(context)
    const verified = await context.request.post(`${API_BASE}/auth/verify-email`, {
      data: { token },
    })
    expect(verified.status(), 'POST /auth/verify-email').toBe(200)

    const login = await context.request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    expect(login.status(), 'POST /auth/login').toBe(200)
    expect(
      (await context.cookies()).some((c) => c.name === 'vistynq_refresh'),
      'login обязан выдать refresh-куку — без неё UI не восстановит сессию'
    ).toBe(true)
  }

  async function loginToken(context: BrowserContext): Promise<string> {
    const res = await context.request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    expect(res.status()).toBe(200)

    return (await res.json()).accessToken as string
  }

  async function createCanvas(context: BrowserContext): Promise<string> {
    const token = await loginToken(context)
    const res = await context.request.post(`${API_BASE}/canvases`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: CANVAS_TITLE },
    })
    expect(res.status(), `POST /canvases → ${res.status()}`).toBe(201)

    return ((await res.json()).id as string) ?? ''
  }

  async function createNote(
    context: BrowserContext,
    canvasId: string,
    title: string,
    x: number,
    y: number
  ): Promise<string> {
    const token = await loginToken(context)
    const res = await context.request.post(`${API_BASE}/canvases/${canvasId}/notes`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title, x, y },
    })
    expect(res.status(), `POST /canvases/…/notes → ${res.status()}`).toBe(201)

    return ((await res.json()).id as string) ?? ''
  }

  /** bbox первого совпадения обязан лежать внутри вьюпорта (±1px на субпиксели). */
  async function expectInViewport(page: Page, locator: Locator): Promise<void> {
    const vp = page.viewportSize()
    expect(vp, 'у теста должен быть задан вьюпорт').not.toBeNull()
    const box = await locator.boundingBox()
    expect(box, 'элемент должен отрисоваться').not.toBeNull()
    const where = `${locator} в ${vp!.width}×${vp!.height}`
    expect(box!.x, `${where}: left ≥ 0`).toBeGreaterThanOrEqual(-1)
    expect(box!.y, `${where}: top ≥ 0`).toBeGreaterThanOrEqual(-1)
    expect(box!.x + box!.width, `${where}: right ≤ width`).toBeLessThanOrEqual(vp!.width + 1)
    expect(box!.y + box!.height, `${where}: bottom ≤ height`).toBeLessThanOrEqual(vp!.height + 1)
  }

  test('выпадашка поиска центрируется по экрану, а не по строке поиска', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)
    uniqueEmail = newEmail()

    // Граница медиа-запроса ≤767px + запас: шапка ещё шире 100px, поиск виден.
    await page.setViewportSize({ width: 700, height: 800 })
    await bootstrap(context)
    const canvasId = await createCanvas(context)
    await createNote(context, canvasId, NOTE_TITLE, 80, 60)

    await page.goto(`${UI_BASE}/canvas/${canvasId}`)
    const input = page.locator('.canvas-search__input')
    await expect(input).toBeVisible()
    await input.click()
    await input.fill('а') // открыт сразу по непустому запросу (до ответа поиска)

    const dropdown = page.locator('.canvas-search__dropdown')
    await expect(dropdown).toBeVisible()
    await expectInViewport(page, dropdown)

    // Список отцентрован по экрану (left: 50% от шапки = центр вьюпорта).
    const box = (await dropdown.boundingBox())!
    expect(
      Math.abs(box.x + box.width / 2 - 350),
      'центр выпадашки совпадает с центром экрана 700px'
    ).toBeLessThanOrEqual(1)

    await page.screenshot({ path: 'test-results/viewport-overflow-search.png' })
  })

  test('подменю контекстного меню флипится в экран у правого края', async ({ page, context }) => {
    test.setTimeout(120_000)
    uniqueEmail = newEmail()

    await page.setViewportSize({ width: 700, height: 500 })
    await bootstrap(context)
    const canvasId = await createCanvas(context)
    await createNote(context, canvasId, NOTE_TITLE, 80, 60)

    await page.goto(`${UI_BASE}/canvas/${canvasId}`)
    const node = page.locator('.vue-flow__node-note').filter({ hasText: NOTE_TITLE })
    await expect(node).toBeVisible()

    // ПКМ у правой нижней грани заметки: меню открывается вплотную к краю
    // экрана — ровно там, где раньше подменю «Теги» вылезало вправо.
    const noteBox = (await node.boundingBox())!
    const px = Math.min(noteBox.x + noteBox.width - 8, 700 - 16)
    const py = Math.min(noteBox.y + noteBox.height - 8, 500 - 16)
    await page.mouse.click(px, py, { button: 'right' })

    const rootMenu = page.locator('.canvas-context-menu:not(.canvas-context-menu__submenu)')
    await expect(rootMenu).toBeVisible()
    await expectInViewport(page, rootMenu)

    // Подменю открывается на mouseenter; клик по уже открытому пункту
    // тоггл-закрывает его (onItemClick), поэтому только наведение.
    await page.getByRole('menuitem', { name: 'Теги' }).hover()
    const submenu = page.locator('.canvas-context-menu__submenu')
    await expect(submenu).toBeVisible()
    await expectInViewport(page, submenu)

    // Если без флипа подменю не влезало — оно обязано открыться СЛЕВА от меню.
    const menuBox = (await rootMenu.boundingBox())!
    const subBox = (await submenu.boundingBox())!
    if (menuBox.x + menuBox.width - 4 + subBox.width > 700) {
      expect(subBox.x, 'подменю открылось флипом влево, а не вправо за край').toBeLessThan(
        menuBox.x
      )
    }

    await page.screenshot({ path: 'test-results/viewport-overflow-context-menu.png' })
  })

  test('попап [[-ссылок зажимается в экран у правого края редактора', async ({ page, context }) => {
    test.setTimeout(120_000)
    uniqueEmail = newEmail()

    await page.setViewportSize({ width: 560, height: 700 })
    await bootstrap(context)
    const canvasId = await createCanvas(context)
    await createNote(context, canvasId, NOTE_TITLE, 80, 60)
    // Вторая заметка — кандидат для [[...]]-автодополнения.
    await createNote(context, canvasId, LINK_TARGET_TITLE, 400, 300)

    await page.goto(`${UI_BASE}/canvas/${canvasId}`)
    const node = page.locator('.vue-flow__node-note').filter({ hasText: NOTE_TITLE })
    await expect(node).toBeVisible()
    await node.dblclick()

    // На узком экране редактор — полноэкранный dialog, а не боковой sheet,
    // поэтому берём сам ProseMirror-узел, а не контейнер панели.
    const prose = page.locator('.note-editor__prose')
    await expect(prose).toBeVisible()
    await prose.click()
    // Текст двигает каретку вправо: [[ в конце строки — попап у правого края.
    // Пробел перед [[ обязателен: allowedPrefixes по умолчанию = [' '].
    await page.keyboard.type('слово слово слово слово слово слово слово слово ')
    await page.keyboard.type('[[цел')

    const popup = page.locator('.wiki-link-list')
    await expect(popup).toBeVisible()

    // Диагностика: якорь suggestion — декорация [[цел (а не схлопнутая
    // каретка). Без фикса попап (min-width 220) встал бы от её left и вылез
    // бы за правый край — иначе тест ничего не ловит.
    const diag = await page.evaluate(() => {
      const selection = window.getSelection()
      const caret = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null
      const el = document.querySelector('.wiki-link-list')
      const box = el?.parentElement // контейнер, который позиционирует suggestion
      const deco = document.querySelector('[data-decoration-id]')
      const rect = (r: DOMRect | null | undefined) =>
        r
          ? { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) }
          : null
      return {
        caret: rect(caret),
        popup: rect(el?.getBoundingClientRect()),
        container: box
          ? {
              ...rect(box.getBoundingClientRect())!,
              position: box.style.position, // fixed = ручной путь, absolute = mount/floating-ui
            }
          : null,
        decoration: rect(deco?.getBoundingClientRect()),
        viewport: window.innerWidth,
      }
    })
    console.log('[wikilink-diag]', JSON.stringify(diag))
    expect(diag.decoration, 'декорация [[...]] в редакторе').not.toBeNull()
    expect(
      diag.decoration!.left + 220,
      `без фикса попап (min-width 220) от left=${diag.decoration!.left} вылез бы за ${diag.viewport}`
    ).toBeGreaterThan(diag.viewport)

    await expectInViewport(page, popup)

    await page.screenshot({ path: 'test-results/viewport-overflow-wikilink.png' })
  })
})
