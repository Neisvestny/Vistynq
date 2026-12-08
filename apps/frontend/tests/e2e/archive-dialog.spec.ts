import { test, expect } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test'

/**
 * Archive dialog: centered modal with real-time search by title.
 * Replaces the old side-panel archive (R29).
 */
test.describe('archive dialog', () => {
  const API_BASE = 'http://localhost:8000/api/v1'
  const MAILPIT_API = 'http://127.0.0.1:8025'

  const uniqueEmail = `e2e-archive-${Date.now()}-${Math.floor(Math.random() * 100000)}@vistynq.test`
  const password = 'e2e-password-12345'

  let accessToken: string | null = null

  function authHeaders(): { Authorization: string } {
    expect(accessToken, 'access-token должен быть получен при логине').toBeTruthy()
    return { Authorization: `Bearer ${accessToken as string}` }
  }

  async function fetchVerifyToken(request: APIRequestContext): Promise<string> {
    const search = await request.get(
      `${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(`to:${uniqueEmail}`)}&limit=10`
    )
    expect(search.ok(), 'Mailpit API должен отвечать на :8025').toBe(true)
    const messages = ((await search.json()).messages ?? []) as Array<{ ID: string }>
    expect(messages.length, 'письмо с подтверждением должно быть в Mailpit').toBeGreaterThan(0)

    const message = await request.get(`${MAILPIT_API}/api/v1/message/${messages[0].ID}`)
    expect(message.ok()).toBe(true)
    const text = ((await message.json()).Text ?? '') as string
    const match = text.match(/verify-email\?token=([0-9a-f]{64})/)
    expect(match, 'в письме нет ссылки /verify-email?token=…').not.toBeNull()
    return match![1]
  }

  async function ensureVerified(request: APIRequestContext): Promise<void> {
    const reg = await request.post(`${API_BASE}/auth/register`, {
      data: { email: uniqueEmail, password, displayName: 'E2E Archive Dialog' },
    })
    expect([201, 409], `POST /auth/register → ${reg.status()}`).toContain(reg.status())

    const login = await request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    if (login.status() === 403) {
      const verified = await request.post(`${API_BASE}/auth/verify-email`, {
        data: { token: await fetchVerifyToken(request) },
      })
      expect(verified.status()).toBe(200)
    } else {
      expect(login.status(), `POST /auth/login → ${login.status()}`).toBe(200)
    }
  }

  async function loginViaApi(context: BrowserContext): Promise<void> {
    await ensureVerified(context.request)
    const res = await context.request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    expect(res.status()).toBe(200)
    accessToken = ((await res.json()).accessToken as string) ?? null
    expect(accessToken).toBeTruthy()
  }

  async function createCanvas(request: APIRequestContext, title: string): Promise<string> {
    const res = await request.post(`${API_BASE}/canvases`, {
      headers: authHeaders(),
      data: { title },
    })
    expect(res.status(), `POST /canvases → ${res.status()}`).toBe(201)
    const id = ((await res.json()).id as string) ?? ''
    expect(id).toBeTruthy()
    return id
  }

  async function createNote(
    request: APIRequestContext,
    canvasId: string,
    title: string,
    x = 100
  ): Promise<string> {
    const res = await request.post(`${API_BASE}/canvases/${canvasId}/notes`, {
      headers: authHeaders(),
      data: { title, x, y: 100 },
    })
    expect(res.status(), `POST /notes → ${res.status()}`).toBe(201)
    const id = ((await res.json()).id as string) ?? ''
    expect(id).toBeTruthy()
    return id
  }

  async function archiveNote(request: APIRequestContext, noteId: string): Promise<void> {
    const res = await request.post(`${API_BASE}/notes/${noteId}/archive`, {
      headers: authHeaders(),
    })
    expect(res.status(), `POST /notes/${noteId}/archive → ${res.status()}`).toBe(200)
  }

  async function openArchive(page: Page): Promise<Locator> {
    await page.getByRole('button', { name: 'Архив' }).click()
    const dialog = page.locator('.archive-dialog__content')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Архив заметок' })).toBeVisible()
    return dialog
  }

  function item(dialog: Locator, title: string): Locator {
    return dialog.locator('.archive-dialog__item').filter({ hasText: title })
  }

  /** Открыть контекстное меню (⋯) карточки. */
  async function openCardMenu(dialog: Locator, title: string): Promise<void> {
    await item(dialog, title).getByRole('button', { name: 'Действия' }).click()
  }

  /** Popup подтверждения удаления — отдельный диалог поверх архива. */
  function purgeConfirm(page: Page): Locator {
    return page
      .locator('.ui-dialog__content')
      .filter({ has: page.locator('.archive-dialog__confirm') })
  }

  async function waitForSearch(page: Page, dialog: Locator, query: string): Promise<void> {
    const input = dialog.locator('#archive-search')
    // Запрос уходит после дебаунса 300 мс — ждём именно его ответ, а не сон.
    const response = page.waitForResponse(
      (r) => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/archive')
    )
    await input.fill(query)
    await response
    await expect(dialog.locator('.archive-dialog__list')).toHaveAttribute('aria-busy', 'false')
  }

  test('открывается как модальное окно с поиском', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Dialog')

    // Create some archived notes
    for (let i = 0; i < 5; i += 1) {
      const id = await createNote(request, canvasId, `Заметка ${i}`)
      await archiveNote(request, id)
    }

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    // Dialog should be centered modal (not side panel)
    await expect(dialog).toHaveClass(/ui-dialog__content/)
    await expect(dialog.locator('#archive-search')).toBeVisible()
    await expect(dialog.locator('#archive-search')).toHaveAttribute(
      'placeholder',
      'Поиск по названию…'
    )

    // All 5 notes visible initially
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(5)
  })

  test('фильтрует список в реальном времени по названию', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Search')

    // Create archived notes with different titles
    await archiveNote(request, await createNote(request, canvasId, 'Alpha Task'))
    await archiveNote(request, await createNote(request, canvasId, 'Beta Task'))
    await archiveNote(request, await createNote(request, canvasId, 'Gamma Report'))
    await archiveNote(request, await createNote(request, canvasId, 'Delta Plan'))

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    // Search for "Task" - should match Alpha Task and Beta Task
    await waitForSearch(page, dialog, 'Task')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(2)
    await expect(item(dialog, 'Alpha Task')).toBeVisible()
    await expect(item(dialog, 'Beta Task')).toBeVisible()
    await expect(item(dialog, 'Gamma Report')).toHaveCount(0)

    // Search case-insensitive
    await waitForSearch(page, dialog, 'TASK')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(2)

    // Search with no matches
    await waitForSearch(page, dialog, 'xyzzy')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(0)
    await expect(dialog.locator('.archive-dialog__empty')).toContainText('В архиве пусто')

    // Clear search - all notes back
    await waitForSearch(page, dialog, '')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(4)
  })

  test('поиск обрабатывает специальные символы буквально', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Wildcards')

    await archiveNote(request, await createNote(request, canvasId, '100% done'))
    await archiveNote(request, await createNote(request, canvasId, 'A_B test'))

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    // % should be literal
    await waitForSearch(page, dialog, '100%')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(1)
    await expect(item(dialog, '100% done')).toBeVisible()

    // _ should be literal
    await waitForSearch(page, dialog, 'A_B')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(1)
    await expect(item(dialog, 'A_B test')).toBeVisible()
  })

  test('«Восстановить» поднимает заметку обратно на канвас', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Restore')
    const title = 'Возвращаемая заметка'
    const noteId = await createNote(request, canvasId, title)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    // No notes on canvas before restore
    await expect(page.locator('.note-node')).toHaveCount(0)

    const dialog = await openArchive(page)
    await openCardMenu(dialog, title)
    await page.getByRole('menuitem', { name: 'Восстановить' }).click()
    await expect(item(dialog, title)).toHaveCount(0)

    // Note restored on canvas
    const detail = await request.get(`${API_BASE}/notes/${noteId}`, { headers: authHeaders() })
    expect((await detail.json()).isRelevant as boolean).toBe(true)
    await expect(page.locator('.note-node').filter({ hasText: title })).toBeVisible()
  })

  test('«Восстановить» сохраняет прежнюю позицию заметки', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Restore Position')
    const title = 'Восстанавливаемая заметка'
    const noteId = await createNote(request, canvasId, title, 260)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    const row = item(dialog, title)
    await expect(row).toBeVisible()
    await openCardMenu(dialog, title)
    await page.getByRole('menuitem', { name: 'Восстановить' }).click()
    await expect(row).toHaveCount(0)

    const graph = await request.get(`${API_BASE}/canvases/${canvasId}/graph`, {
      headers: authHeaders(),
    })
    const node = ((await graph.json()).nodes as Array<{ id: string; x: number; y: number }>).find(
      (n) => n.id === noteId
    )
    expect(node, 'восстановленная нода должна быть в графе').toBeTruthy()
    expect(node!.x).toBe(260)
    expect(node!.y).toBe(100)
  })

  test('«Стереть навсегда» требует подтверждения и убирает ссылки', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Purge')
    const title = 'Стираемая заметка'
    const noteId = await createNote(request, canvasId, title)
    const relatedId = await createNote(request, canvasId, 'Связанная заметка', 400)
    const body = await request.put(`${API_BASE}/notes/${relatedId}/body`, {
      headers: authHeaders(),
      data: { bodyMd: `Ссылка [[${title}]]` },
    })
    expect(body.status()).toBe(200)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    // «Удалить» в меню карточки открывает отдельный popup-подтверждение.
    await openCardMenu(dialog, title)
    await page.getByRole('menuitem', { name: 'Удалить' }).click()
    const confirm = purgeConfirm(page)
    await expect(confirm.locator('.archive-dialog__confirm')).toContainText('нельзя отменить')

    // Cancel does nothing
    await confirm.getByRole('button', { name: 'Отмена' }).click()
    await expect(confirm).toBeHidden()
    await expect(item(dialog, title)).toBeVisible()

    // Confirm purge
    await openCardMenu(dialog, title)
    await page.getByRole('menuitem', { name: 'Удалить' }).click()
    await confirm.getByRole('button', { name: 'Стереть навсегда' }).click()
    await expect(item(dialog, title)).toHaveCount(0)

    // Note removed from archive
    const archive = await request.get(`${API_BASE}/canvases/${canvasId}/archive`, {
      headers: authHeaders(),
    })
    const ids = ((await archive.json()).items as Array<{ id: string }>).map((n) => n.id)
    expect(ids).not.toContain(noteId)

    // Links to purged note removed from graph
    const graph = await request.get(`${API_BASE}/canvases/${canvasId}/graph`, {
      headers: authHeaders(),
    })
    const edges = (await graph.json()).edges as Array<{ from: string; to: string }>
    expect(edges.some((e) => e.to === noteId)).toBe(false)
  })

  test('закрывается по Escape и возвращает фокус на кнопку Архив', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Close')

    await page.goto(`/canvas/${canvasId}`)
    const archiveButton = page.getByRole('button', { name: 'Архив' })
    await archiveButton.click()

    const dialog = page.locator('.ui-dialog__content')
    await expect(dialog).toBeVisible()

    // Press Escape
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    // Focus should return to archive button
    await expect(archiveButton).toBeFocused()
  })

  test('показывает теги в элементах архива', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Tags')

    const tagId = await request.post(`${API_BASE}/canvases/${canvasId}/tags`, {
      headers: authHeaders(),
      data: { name: 'important' },
    })
    expect(tagId.status()).toBe(201)
    const tag = await tagId.json()

    const noteId = await createNote(request, canvasId, 'Tagged Note')
    // Теги заметке ставит манифест (PATCH /notes/{id} с tagIds).
    const assign = await request.patch(`${API_BASE}/notes/${noteId}`, {
      headers: authHeaders(),
      data: { tagIds: [tag.id] },
    })
    expect(assign.status(), `PATCH /notes/${noteId} → ${assign.status()}`).toBeLessThan(300)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    await expect(item(dialog, 'Tagged Note').locator('.archive-dialog__tag')).toContainText(
      'important'
    )
  })

  test('клик по карточке открывает заметку в редакторе с бейджем «В архиве»', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Open Note')
    const title = 'Архивная заметка'
    const noteId = await createNote(request, canvasId, title)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    // Whole card is clickable and opens the same editor as canvas notes.
    await item(dialog, title).locator('.archive-dialog__item-title').click()
    await expect(dialog, 'диалог архива закрывается').toBeHidden()

    const sheet = page.locator('.note-dialog')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(title)

    // Badge marks the note as archived, but the editor stays editable.
    await expect(sheet.locator('.ui-badge', { hasText: 'В архиве' })).toBeVisible()
    await expect(sheet.locator('.ui-badge', { hasText: 'Только чтение' })).toHaveCount(0)

    // Editing an archived note saves with 200 (no 409 read-only).
    const newTitle = 'Архивная заметка (изменена)'
    await sheet.getByPlaceholder('Название заметки').fill(newTitle)
    await sheet.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect
      .poll(async () => {
        const detail = await request.get(`${API_BASE}/notes/${noteId}`, {
          headers: authHeaders(),
        })
        return (await detail.json()).title as string
      })
      .toBe(newTitle)
  })

  test('карточка открывается по Enter, кнопки меню — нет', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Keyboard')
    const title = 'Клавиатурная заметка'
    const noteId = await createNote(request, canvasId, title)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    await item(dialog, title).focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    await expect(page.locator('.note-dialog')).toBeVisible()

    // «Восстановить» в меню карточки — действие, а не открытие редактора.
    await page.keyboard.press('Escape')
    const dialog2 = await openArchive(page)
    await openCardMenu(dialog2, title)
    await page.getByRole('menuitem', { name: 'Восстановить' }).click()
    await expect(item(dialog2, title)).toHaveCount(0)
    await expect(page.locator('.note-dialog'), 'редактор не открывается').toBeHidden()
    expect(noteId).toBeTruthy()
  })

  test('ввод в поиск: фокус сохраняется, список приглушается без скелетона', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Search Focus')
    await archiveNote(request, await createNote(request, canvasId, 'Alpha One'))
    await archiveNote(request, await createNote(request, canvasId, 'Alpha Two'))
    await archiveNote(request, await createNote(request, canvasId, 'Beta Three'))

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(3)

    // Подвешиваем ответ архива, чтобы поймать состояние «запрос в полёте».
    let seen!: () => void
    let release!: () => void
    const seenPromise = new Promise<void>((resolve) => (seen = resolve))
    const gate = new Promise<void>((resolve) => (release = resolve))
    const isArchiveList = (url: URL): boolean => url.pathname.endsWith('/archive')
    await page.route(isArchiveList, async (route) => {
      seen()
      await gate
      await route.continue()
    })

    const input = dialog.locator('#archive-search')
    await input.click()
    await input.type('Alpha')
    await seenPromise

    // Пока запрос висит: инпут жив и в фокусе, старые карточки на месте.
    await expect(input).toBeEnabled()
    await expect(input).toBeFocused()
    await expect(dialog.locator('.archive-dialog__skeleton')).toHaveCount(0)
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(3)
    await expect(dialog.locator('.archive-dialog__list')).toHaveClass(/--refreshing/)
    await expect(dialog.locator('.archive-dialog__list')).toHaveAttribute('aria-busy', 'true')

    release()
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(2)
    await expect(input).toBeFocused()
    await expect(dialog.locator('.archive-dialog__list')).not.toHaveClass(/--refreshing/)
    await expect(dialog.locator('.archive-dialog__list')).toHaveAttribute('aria-busy', 'false')
  })

  test('сетка карточек: колонки точно по порогам 904/767/580px', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Columns')
    for (let i = 0; i < 6; i += 1) {
      await archiveNote(request, await createNote(request, canvasId, `Колонка ${i}`))
    }

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(6)

    async function firstRowColumns(): Promise<number> {
      return page.evaluate(() => {
        const cards = [...document.querySelectorAll<HTMLElement>('.archive-dialog__item')]
        if (cards.length === 0) return 0
        const top = cards[0]!.offsetTop
        return cards.filter((card) => Math.abs(card.offsetTop - top) < 2).length
      })
    }

    // Пороги: 904px — 3 колонки влезают в грид (3×260 + 2×12 + 4px padding),
    // ниже — 2; ≤767px — фиксированные 2 (раньше auto-fill с min 150px здесь
    // давал 4 колонки); ≤580px — 1 колонка. Границы 375/376 — без скачка.
    const expectations: Array<[width: number, columns: number]> = [
      [1440, 3],
      [908, 3],
      [904, 3],
      [903, 2],
      [768, 2],
      [767, 2],
      [736, 2],
      [700, 2],
      [600, 2],
      [581, 2],
      [580, 1],
      [500, 1],
      [414, 1],
      [376, 1],
      [375, 1],
      [320, 1],
    ]
    for (const [width, expected] of expectations) {
      await page.setViewportSize({ width, height: 900 })
      const cols = await firstRowColumns()
      expect(cols, `${width}px: колонок в первой строке`).toBe(expected)
    }

    // На границе 375/376px ширина грида меняется ровно на 1px — без узкого
    // ≤375-спецкейса ширины/паддинга (раньше был скачок ~15px по ширине
    // диалога и столько же по паддингу).
    async function gridWidth(width: number): Promise<number> {
      await page.setViewportSize({ width, height: 900 })
      return page.evaluate(() => {
        const grid = document.querySelector<HTMLElement>('.archive-dialog__grid')
        return Math.round(grid!.getBoundingClientRect().width)
      })
    }
    const at376 = await gridWidth(376)
    const at375 = await gridWidth(375)
    expect(Math.abs(at376 - at375), 'скачка ширины на 375/376px').toBeLessThanOrEqual(1)
  })
})
