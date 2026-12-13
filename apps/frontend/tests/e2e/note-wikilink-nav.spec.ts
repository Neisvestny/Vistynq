import { test, expect } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test'

test.describe('note editor: переходы по [[wikilink]]', () => {
  const API_BASE = 'http://localhost:8000/api/v1'
  const MAILPIT_API = 'http://127.0.0.1:8025'

  const uniqueEmail = `e2e-wikilink-${Date.now()}-${Math.floor(Math.random() * 100000)}@vistynq.test`
  const password = 'e2e-password-12345'
  const TITLE_A = 'Заметка A'
  const TITLE_B = 'Заметка B'
  const CHIP_HINT_EDIT = 'Ctrl+клик — открыть заметку'

  let accessToken: string | null = null
  let canvasId: string | null = null
  let noteA: string | null = null
  let noteB: string | null = null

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
      data: { email: uniqueEmail, password, displayName: 'E2E Wikilink' },
    })
    expect([201, 409], `POST /auth/register → ${reg.status()}`).toContain(reg.status())

    const login = await request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    if (login.status() === 403) {
      expect((await login.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
      const verified = await request.post(`${API_BASE}/auth/verify-email`, {
        data: { token: await fetchVerifyToken(request) },
      })
      expect(verified.status()).toBe(200)
      return
    }
    expect(login.status(), `POST /auth/login → ${login.status()}`).toBe(200)
  }

  async function loginViaApi(context: BrowserContext): Promise<void> {
    await ensureVerified(context.request)
    const res = await context.request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    expect(res.status()).toBe(200)
    accessToken = ((await res.json()).accessToken as string) ?? null
    expect(
      (await context.cookies()).some((c) => c.name === 'vistynq_refresh'),
      'логин должен выдать refresh-куку для restoreSession'
    ).toBe(true)
  }

  async function ensureNotes(
    request: APIRequestContext
  ): Promise<{ canvasId: string; noteA: string; noteB: string }> {
    if (canvasId !== null && noteA !== null && noteB !== null) {
      return { canvasId, noteA, noteB }
    }

    const headers = authHeaders()
    const canvas = await request.post(`${API_BASE}/canvases`, {
      headers,
      data: { title: 'E2E Wikilink Canvas' },
    })
    expect(canvas.status(), `POST /canvases → ${canvas.status()}`).toBe(201)
    canvasId = ((await canvas.json()).id as string) ?? null
    expect(canvasId).toBeTruthy()

    const a = await request.post(`${API_BASE}/canvases/${canvasId as string}/notes`, {
      headers,
      data: { title: TITLE_A, x: 100, y: 120 },
    })
    expect(a.status(), `POST /notes → ${a.status()}`).toBe(201)
    noteA = ((await a.json()).id as string) ?? null

    const b = await request.post(`${API_BASE}/canvases/${canvasId as string}/notes`, {
      headers,
      data: { title: TITLE_B, x: 460, y: 120 },
    })
    expect(b.status(), `POST /notes → ${b.status()}`).toBe(201)
    noteB = ((await b.json()).id as string) ?? null
    expect(noteA && noteB).toBeTruthy()

    const body = await request.put(`${API_BASE}/notes/${noteA as string}/body`, {
      headers,
      data: { bodyMd: `См. [[${noteB as string}|${TITLE_B}]]` },
    })
    expect(body.status(), `PUT /notes/{id}/body → ${body.status()}`).toBe(200)

    return { canvasId: canvasId as string, noteA: noteA as string, noteB: noteB as string }
  }

  async function openEditor(page: Page, title: string): Promise<Locator> {
    await expect(page.locator('.note-node').first()).toBeVisible()
    await page.locator('.note-node', { hasText: title }).dblclick()
    const sheet = page.locator('.note-dialog')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(title)
    return sheet
  }

  const backButton = (page: Page): Locator =>
    page.locator('button[aria-label="К предыдущей заметке"]')

  const chip = (sheet: Locator): Locator => sheet.locator('.wiki-link-chip')

  const navConfirm = (page: Page): Locator =>
    page.locator('.ui-dialog__content').filter({ hasText: 'Перейти без сохранения' })

  async function clickLink(sheet: Locator): Promise<void> {
    await chip(sheet).click({ modifiers: ['Control'] })
  }

  test('Ctrl+клик по чипу открывает цель, «назад» возвращает, закрытие сбрасывает историю', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const ids = await ensureNotes(request)

    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet = await openEditor(page, TITLE_A)

    await expect(chip(sheet)).toHaveAttribute('title', CHIP_HINT_EDIT)
    expect(await backButton(page).count(), 'история пуста — кнопки «назад» нет').toBe(0)

    await clickLink(sheet)
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(TITLE_B)
    await expect(backButton(page)).toBeVisible()

    await backButton(page).click()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(TITLE_A)
    await expect(backButton(page), 'вернулись к исходной — истории нет').toBeHidden()

    await clickLink(sheet)
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(TITLE_B)
    await expect(backButton(page)).toBeVisible()

    await sheet.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await expect(page.locator('.note-dialog')).toBeHidden()

    await openEditor(page, TITLE_A)
    expect(await backButton(page).count(), 'после закрытия истории нет').toBe(0)
  })

  test('обычный клик по капсуле ставит курсор рядом, набор текста не уничтожает ссылку', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const ids = await ensureNotes(request)

    const proseText = (): Promise<string> =>
      page.evaluate(() => document.querySelector('.note-editor__prose')?.textContent ?? '')

    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet = await openEditor(page, TITLE_A)
    const box = await chip(sheet).boundingBox()
    expect(box, 'у капсулы должен быть бокс').toBeTruthy()

    // клик по правой половине капсулы → курсор после неё, капсула не выделяется целиком
    await page.mouse.click(box!.x + box!.width * 0.75, box!.y + box!.height / 2)
    await expect(sheet.locator('.note-editor__prose .ProseMirror-selectednode')).toHaveCount(0)
    // курсор после капсулы: нативная каретка не рисуется — видна своя (виджет)
    await expect(sheet.locator('.note-editor__prose .wiki-link-caret')).toHaveCount(1)
    await page.keyboard.type(' продолжено')

    await expect(chip(sheet)).toHaveCount(1)
    await expect(sheet.locator('.note-editor__prose .wiki-link-caret')).toHaveCount(0)
    await expect.poll(proseText).toContain(`${TITLE_B} продолжено`)

    // чистое состояние: клик по левой половине — курсор всё равно после капсулы
    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet2 = await openEditor(page, TITLE_A)
    const box2 = await chip(sheet2).boundingBox()
    expect(box2, 'у капсулы должен быть бокс').toBeTruthy()

    await page.mouse.click(box2!.x + box2!.width * 0.25, box2!.y + box2!.height / 2)
    await expect(sheet2.locator('.note-editor__prose .ProseMirror-selectednode')).toHaveCount(0)
    await expect(sheet2.locator('.note-editor__prose .wiki-link-caret')).toHaveCount(1)
    await page.keyboard.type('Начало ')

    await expect(chip(sheet2)).toHaveCount(1)
    await expect(sheet2.locator('.note-editor__prose .wiki-link-caret')).toHaveCount(0)
    await expect.poll(proseText).toContain(`${TITLE_B}Начало`)
    await expect.poll(proseText).toContain('См.')

    // чистое состояние: клик по капсуле, затем Backspace удаляет её целиком
    // одним нажатием (без распаковки в сырой текст [[...]])
    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet3 = await openEditor(page, TITLE_A)
    const box3 = await chip(sheet3).boundingBox()
    expect(box3, 'у капсулы должен быть бокс').toBeTruthy()

    await page.mouse.click(box3!.x + box3!.width * 0.75, box3!.y + box3!.height / 2)
    await expect(sheet3.locator('.note-editor__prose .ProseMirror-selectednode')).toHaveCount(0)
    await expect(sheet3.locator('.note-editor__prose .wiki-link-caret')).toHaveCount(1)
    await page.keyboard.press('Backspace')

    await expect(chip(sheet3)).toHaveCount(0)
    await expect(sheet3.locator('.note-editor__prose .wiki-link-caret')).toHaveCount(0)
    await expect.poll(proseText).not.toContain('[[')
    await expect.poll(proseText).toContain('См.')

    // заметка общая для всего файла: перезагрузка сбрасывает несохранённый
    // черновик, затем возвращаем исходное тело через API
    await page.goto(`/canvas/${ids.canvasId}`)
    await request.put(`${API_BASE}/notes/${ids.noteA}/body`, {
      headers: authHeaders(),
      data: { bodyMd: `См. [[${ids.noteB}|${TITLE_B}]]` },
    })
  })

  test('несохранённый черновик: «Отмена» остаётся, «Перейти без сохранения» отбрасывает правки', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const ids = await ensureNotes(request)

    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet = await openEditor(page, TITLE_A)
    await sheet.getByPlaceholder('Название заметки').fill('Черновик без сохранения')
    await expect(sheet.getByText('Есть несохранённые изменения')).toBeVisible()

    await clickLink(sheet)
    const confirm = navConfirm(page)
    await expect(confirm).toBeVisible()
    await expect(
      confirm.getByText('Несохранённые изменения', { exact: true }),
      'заголовок диалога перехода'
    ).toBeVisible()
    await expect(page.locator('.note-dialog').getByPlaceholder('Название заметки')).toHaveValue(
      'Черновик без сохранения'
    )

    await confirm.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(confirm).toBeHidden()
    expect(await backButton(page).count(), 'переход отменён — истории нет').toBe(0)

    await clickLink(sheet)
    await expect(navConfirm(page)).toBeVisible()
    await navConfirm(page)
      .getByRole('button', { name: 'Перейти без сохранения', exact: true })
      .click()
    await expect(navConfirm(page)).toBeHidden()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(TITLE_B)
    await expect(backButton(page)).toBeVisible()

    const detail = await request.get(`${API_BASE}/notes/${ids.noteA}`, { headers: authHeaders() })
    expect(detail.status()).toBe(200)
    expect(((await detail.json()).title as string) ?? '', 'черновик отброшен — не сохранён').toBe(
      TITLE_A
    )
  })

  test('«Сохранить и перейти» сохраняет черновик и открывает цель', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const ids = await ensureNotes(request)

    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet = await openEditor(page, TITLE_A)
    await sheet.getByPlaceholder('Название заметки').fill('Новый заголовок A')
    await expect(sheet.getByText('Есть несохранённые изменения')).toBeVisible()

    await clickLink(sheet)
    const confirm = navConfirm(page)
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Сохранить и перейти', exact: true }).click()
    await expect(confirm).toBeHidden()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(TITLE_B)
    await expect(backButton(page)).toBeVisible()

    const detail = await request.get(`${API_BASE}/notes/${ids.noteA}`, { headers: authHeaders() })
    expect(detail.status()).toBe(200)
    expect(((await detail.json()).title as string) ?? '', 'черновик сохранён перед переходом').toBe(
      'Новый заголовок A'
    )

    await backButton(page).click()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue('Новый заголовок A')
  })

  test('капсула цели в архиве — жёлтая с расшифровкой, несуществующей — красная', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const ids = await ensureNotes(request)
    const headers = authHeaders()

    const target = await request.post(`${API_BASE}/canvases/${ids.canvasId}/notes`, {
      headers,
      data: { title: 'Архивная цель', x: 100, y: 400 },
    })
    expect(target.status()).toBe(201)
    const targetId = (await target.json()).id as string

    const host = await request.post(`${API_BASE}/canvases/${ids.canvasId}/notes`, {
      headers,
      data: { title: 'Заметка со статусами', x: 460, y: 400 },
    })
    expect(host.status()).toBe(201)
    const hostId = (await host.json()).id as string

    const body = await request.put(`${API_BASE}/notes/${hostId}/body`, {
      headers,
      data: { bodyMd: 'Цель [[Архивная цель]] и пропавшая [[Нет такой заметки]]' },
    })
    expect(body.status()).toBe(200)

    const archived = await request.post(`${API_BASE}/notes/${targetId}/archive`, { headers })
    expect(archived.status()).toBe(200)

    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet = await openEditor(page, 'Заметка со статусами')

    const archivedChip = chip(sheet).nth(0)
    await expect(archivedChip).toHaveClass(/wiki-link-chip--archived/)
    await expect(archivedChip).not.toHaveClass(/wiki-link-chip--unavailable/)
    await expect(archivedChip).toHaveAttribute(
      'title',
      'Ctrl+клик — открыть заметку\nЗаметка в архиве'
    )

    const missingChip = chip(sheet).nth(1)
    await expect(missingChip).toHaveClass(/wiki-link-chip--unavailable/)
    await expect(missingChip).not.toHaveClass(/wiki-link-chip--archived/)
    await expect(missingChip).toHaveAttribute(
      'title',
      'Ctrl+клик — открыть заметку\nЗаметка недоступна'
    )
  })

  test('Ctrl+клик по цели в архиве открывает её с бейджем «В архиве», «назад» возвращает', async ({
    page,
    context,
    request,
  }) => {
    await loginViaApi(context)
    const ids = await ensureNotes(request)
    const headers = authHeaders()

    const target = await request.post(`${API_BASE}/canvases/${ids.canvasId}/notes`, {
      headers,
      data: { title: 'Архивная цель для перехода', x: 100, y: 700 },
    })
    expect(target.status()).toBe(201)
    const targetId = (await target.json()).id as string

    const host = await request.post(`${API_BASE}/canvases/${ids.canvasId}/notes`, {
      headers,
      data: { title: 'Заметка со ссылкой в архив', x: 460, y: 700 },
    })
    expect(host.status()).toBe(201)
    const hostId = (await host.json()).id as string

    const body = await request.put(`${API_BASE}/notes/${hostId}/body`, {
      headers,
      data: { bodyMd: `Перейти: [[${targetId}|Архивная цель для перехода]]` },
    })
    expect(body.status()).toBe(200)

    const archived = await request.post(`${API_BASE}/notes/${targetId}/archive`, { headers })
    expect(archived.status()).toBe(200)

    await page.goto(`/canvas/${ids.canvasId}`)
    const sheet = await openEditor(page, 'Заметка со ссылкой в архив')

    await clickLink(sheet)
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(
      'Архивная цель для перехода'
    )
    const badges = await sheet.locator('.ui-badge').allInnerTexts()
    expect(badges, 'бейдж «В архиве» у открытой цели').toContain('В архиве')
    await expect(backButton(page)).toBeVisible()

    await backButton(page).click()
    await expect(sheet.getByPlaceholder('Название заметки')).toHaveValue(
      'Заметка со ссылкой в архив'
    )
  })
})
