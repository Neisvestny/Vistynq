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
    const dialog = page.locator('.ui-dialog__content')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Архив заметок' })).toBeVisible()
    return dialog
  }

  function item(dialog: Locator, title: string): Locator {
    return dialog.locator('.archive-dialog__item').filter({ hasText: title })
  }

  async function waitForSearch(dialog: Locator, query: string): Promise<void> {
    const input = dialog.locator('#archive-search')
    await input.fill(query)
    // Wait for debounce (300ms) + network
    await page.waitForTimeout(500)
    await expect(dialog.locator('.archive-dialog__list')).not.toHaveClass(/aria-busy/)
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
    await waitForSearch(dialog, 'Task')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(2)
    await expect(item(dialog, 'Alpha Task')).toBeVisible()
    await expect(item(dialog, 'Beta Task')).toBeVisible()
    await expect(item(dialog, 'Gamma Report')).toHaveCount(0)

    // Search case-insensitive
    await waitForSearch(dialog, 'TASK')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(2)

    // Search with no matches
    await waitForSearch(dialog, 'xyzzy')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(0)
    await expect(dialog.locator('.archive-dialog__empty')).toContainText('Архив пуст')

    // Clear search - all notes back
    await waitForSearch(dialog, '')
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
    await waitForSearch(dialog, '100%')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(1)
    await expect(item(dialog, '100% done')).toBeVisible()

    // _ should be literal
    await waitForSearch(dialog, 'A_B')
    await expect(dialog.locator('.archive-dialog__item')).toHaveCount(1)
    await expect(item(dialog, 'A_B test')).toBeVisible()
  })

  test('«Вернуть» поднимает заметку обратно на канвас', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Restore')
    const title = 'Возвращаемая заметка'
    const noteId = await createNote(request, canvasId, title)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    // No notes on canvas before restore
    await expect(page.locator('.note-node')).toHaveCount(0)

    const dialog = await openArchive(page)
    await item(dialog, title).getByRole('button', { name: 'Вернуть' }).click()
    await expect(item(dialog, title)).toHaveCount(0)

    // Note restored on canvas
    const detail = await request.get(`${API_BASE}/notes/${noteId}`, { headers: authHeaders() })
    expect((await detail.json()).isRelevant as boolean).toBe(true)
    await expect(page.locator('.note-node').filter({ hasText: title })).toBeVisible()
  })

  test('«Вернуть» сохраняет прежнюю позицию заметки', async ({ page, context, request }) => {
    await loginViaApi(context)
    const canvasId = await createCanvas(request, 'E2E Archive Restore Position')
    const title = 'Восстанавливаемая заметка'
    const noteId = await createNote(request, canvasId, title, 260)
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    const row = item(dialog, title)
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: 'Вернуть' }).click()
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

    const row = item(dialog, title)
    await row.getByRole('button', { name: 'Стереть навсегда' }).click()
    const warning = row.locator('.archive-dialog__confirm')
    await expect(warning).toContainText('нельзя отменить')

    // Cancel does nothing
    await row.getByRole('button', { name: 'Отмена' }).click()
    await expect(row).toBeVisible()

    // Confirm purge
    await row.getByRole('button', { name: 'Стереть навсегда' }).click()
    await row.getByRole('button', { name: 'Стереть навсегда' }).click()
    await expect(row).toHaveCount(0)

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
    await request.post(`${API_BASE}/notes/${noteId}/tags`, {
      headers: authHeaders(),
      data: { tagIds: [tag.id] },
    })
    await archiveNote(request, noteId)

    await page.goto(`/canvas/${canvasId}`)
    const dialog = await openArchive(page)

    await expect(item(dialog, 'Tagged Note').locator('.archive-dialog__tag')).toContainText(
      'important'
    )
  })
})
