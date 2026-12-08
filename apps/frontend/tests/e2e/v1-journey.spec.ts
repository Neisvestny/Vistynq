import { test, expect } from '@playwright/test'
import type { APIRequestContext, BrowserContext } from '@playwright/test'

/**
 * E2E-сценарий v1 (docs/ROADMAP.md → R16, CI-2): register → verify → canvas →
 * note → link → public-link.
 *
 * Включён в R16: работающие шаги идут подряд (workers=1, fullyParallel=false —
 * делят module-state accessToken/canvasId/noteIds). Связи создаются только
 * через [[wikilink]] в теле заметки (прямые связи note→note удалены), а
 * публичный доступ включается через PUT /canvases/{id}/access-level.
 *
 * Verify: без подтверждённого email login отвечает 403 EMAIL_NOT_VERIFIED
 * (R21/R35) — токен берётся из письма в Mailpit API (:8025).
 *
 * Сессия для UI-шагов: API-логин через `context.request` — он шарит cookie-jar
 * с браузерным контекстом, поэтому refresh-кука с /auth/login подхватывается
 * restoreSession при первом переходе на /dashboard.
 *
 * Рестарт воркера (важно для диагностики CI): Playwright останавливает процесс
 * воркера после первого упавшего теста и перезапускает остаток файла + все
 * ретраи в НОВОМ процессе. Модуль spec'а загружается заново → uniqueEmail
 * новый (ещё не зарегистрирован), accessToken/canvasId снова null. Раньше это
 * давало каскад: одно реальное падение превращалось в 4+ лишних с 401/NULL.
 * Теперь module-state — только кэш: каждый шаг проходит bootstrap-хелперы
 * (ensureRegistered / ensureVerified / loginViaApi / ensureCanvas / ensureNotes),
 * которые досоздают недостающее для текущего воркера.
 */
test.describe('v1 journey: register → verify → canvas → note → link → public link', () => {
  const API_BASE = 'http://localhost:8000/api/v1'
  const MAILPIT_API = 'http://127.0.0.1:8025'

  // + random: два воркера могут загрузить модуль почти одновременно — email
  // обязан различаться, иначе register во втором воркере упадёт с 409.
  const uniqueEmail = `e2e-journey-${Date.now()}-${Math.floor(Math.random() * 100000)}@vistynq.test`
  const password = 'e2e-password-12345'
  const displayName = 'E2E Journey'

  const CANVAS_TITLE = 'E2E Journey Canvas'
  /** 1x1 PNG — загрузка аватара, чтобы публичная заметка отдавала authorAvatarUrl. */
  const AVATAR_PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const NOTES = [
    { title: 'Заметка A', x: 40, y: 40 },
    { title: 'Заметка B', x: 360, y: 40 },
  ] as const

  let accessToken: string | null = null
  let canvasId: string | null = null
  let notesCreated = false
  /** title → id, заполняется ensureNotes; нужен для wikilink/public шагов. */
  const noteIds: Record<string, string> = {}

  function credentials(): { email: string; password: string } {
    return { email: uniqueEmail, password }
  }

  /* ------------------------------------------------------------------ */
  /* Bootstrap-хелперы: недостающее состояние текущего воркера          */
  /* ------------------------------------------------------------------ */

  /** Регистрирует пользователя воркера, НЕ подтверждая email (нужно тесту verify). */
  async function ensureRegistered(request: APIRequestContext): Promise<void> {
    const status = (await request.post(`${API_BASE}/auth/login`, { data: credentials() })).status()

    if (status === 401) {
      // Рестарт воркера → новый uniqueEmail: пользователя ещё нет.
      const reg = await request.post(`${API_BASE}/auth/register`, {
        data: { ...credentials(), displayName },
      })
      expect([201, 409], `POST /auth/register → ${reg.status()}`).toContain(reg.status())

      return
    }

    expect([200, 403], `POST /auth/login ${uniqueEmail} → ${status}`).toContain(status)
  }

  /** Регистрация (если нужно) + подтверждение email из Mailpit (если нужно). */
  async function ensureVerified(request: APIRequestContext): Promise<void> {
    await ensureRegistered(request)

    const res = await request.post(`${API_BASE}/auth/login`, { data: credentials() })
    if (res.status() === 403) {
      expect((await res.json()).error.code).toBe('EMAIL_NOT_VERIFIED')

      const token = await fetchVerifyToken(request)
      const verified = await request.post(`${API_BASE}/auth/verify-email`, { data: { token } })
      expect(verified.status(), 'POST /auth/verify-email').toBe(200)

      return
    }

    expect(res.status(), `POST /auth/login ${uniqueEmail} → ${res.status()}`).toBe(200)
  }

  /** Access-token для API-шагов; bootstrap при отсутствии (новый воркер). */
  async function ensureToken(request: APIRequestContext): Promise<string> {
    if (accessToken !== null) {
      return accessToken
    }

    await ensureVerified(request)
    const res = await request.post(`${API_BASE}/auth/login`, { data: credentials() })
    expect(res.status(), `POST /auth/login ${uniqueEmail} → ${res.status()}`).toBe(200)

    accessToken = (await res.json()).accessToken as string

    return accessToken
  }

  /** API-логин в контексте браузера: cookie попадает в jar → UI-сессия есть. */
  async function loginViaApi(context: BrowserContext): Promise<string> {
    await ensureVerified(context.request)

    const res = await context.request.post(`${API_BASE}/auth/login`, { data: credentials() })
    expect(res.status(), `POST /auth/login ${uniqueEmail} → ${res.status()}`).toBe(200)
    // Path=/api/v1/auth/refresh → фильтровать cookies по URL нельзя (путь не совпадёт),
    // берём все куки контекста и проверяем по имени.
    expect(
      (await context.cookies()).some((c) => c.name === 'vistynq_refresh'),
      'login должен выдать refresh-куку — без неё restoreSession в UI не восстановит сессию'
    ).toBe(true)

    accessToken = (await res.json()).accessToken as string

    return accessToken
  }

  /** Канвас воркера: создаётся через API, если UI-шаг его не создал. */
  async function ensureCanvas(request: APIRequestContext): Promise<string> {
    if (canvasId !== null) {
      return canvasId
    }

    const token = await ensureToken(request)
    const res = await request.post(`${API_BASE}/canvases`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: CANVAS_TITLE },
    })
    expect(res.status(), `POST /canvases → ${res.status()}`).toBe(201)

    canvasId = ((await res.json()).id as string) ?? null
    expect(canvasId, 'POST /canvases вернул канвас без id').toBeTruthy()

    return canvasId as string
  }

  /** Обе заметки канваса: создание идемпотентно в рамках воркера (флаг notesCreated). */
  async function ensureNotes(request: APIRequestContext): Promise<void> {
    if (notesCreated) {
      return
    }

    const canvas = await ensureCanvas(request)
    const token = await ensureToken(request)
    const headers = { Authorization: `Bearer ${token}` }

    for (const note of NOTES) {
      const res = await request.post(`${API_BASE}/canvases/${canvas}/notes`, {
        headers,
        data: note,
      })
      expect(res.status(), `POST /canvases/…/notes (${note.title}) → ${res.status()}`).toBe(201)

      const created = (await res.json()) as { id?: string }
      expect(
        created.id,
        `POST /canvases/…/notes (${note.title}) вернул заметку без id`
      ).toBeTruthy()
      noteIds[note.title] = created.id as string
    }

    notesCreated = true
  }

  /** Токен подтверждения — из письма в Mailpit (SMTP-приёмник dev/CI, :8025). */
  async function fetchVerifyToken(request: APIRequestContext): Promise<string> {
    const search = await request.get(
      `${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(`to:${uniqueEmail}`)}&limit=10`
    )
    expect(search.ok(), 'Mailpit API должен отвечать на :8025').toBe(true)
    const messages = ((await search.json()).messages ?? []) as Array<{ ID: string }>
    expect(messages.length, 'письмо с подтверждением должно быть в Mailpit').toBeGreaterThan(0)

    const message = await request.get(`${MAILPIT_API}/api/v1/message/${messages[0].ID}`)
    expect(message.ok()).toBe(true)
    const text = (((await message.json()).Text ?? '') as string) ?? ''

    const match = text.match(/verify-email\?token=([0-9a-f]{64})/)
    expect(match, 'в тексте письма нет ссылки /verify-email?token=…').not.toBeNull()

    return match![1]
  }

  /* ------------------------------------------------------------------ */
  /* Шаги сценария                                                       */
  /* ------------------------------------------------------------------ */

  test('register new user', async ({ request }) => {
    const res = await request.post(`${API_BASE}/auth/register`, {
      data: { ...credentials(), displayName },
    })
    expect(res.status()).toBe(201)
  })

  test('verify email via Mailpit before login', async ({ request }) => {
    // Ретрай/новый воркер мог перезагрузить модуль → сначала гарантируем
    // регистрацию текущего uniqueEmail, но БЕЗ подтверждения: дальше проверяем
    // именно «login до подтверждения обязан падать с 403 EMAIL_NOT_VERIFIED» (R21).
    await ensureRegistered(request)

    const before = await request.post(`${API_BASE}/auth/login`, { data: credentials() })
    expect(before.status()).toBe(403)
    expect((await before.json()).error.code).toBe('EMAIL_NOT_VERIFIED')

    const token = await fetchVerifyToken(request)
    const res = await request.post(`${API_BASE}/auth/verify-email`, {
      data: { token },
    })
    expect(res.status()).toBe(200)
  })

  test('login through the UI', async ({ page, request }) => {
    // Bootstrap через отдельный `request`-fixture: его cookie-jar НЕ связан с
    // браузерным контекстом, поэтому UI-логин остаётся настоящим входом с формы.
    await ensureVerified(request)

    await page.goto('/login')
    await page.getByLabel('Email').fill(uniqueEmail)
    await page.getByLabel('Пароль').fill(password)
    await page.getByRole('button', { name: 'Войти' }).click()

    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.getByRole('heading', { name: /Привет/ })).toBeVisible()
  })

  test('create a canvas through the UI', async ({ page, context }) => {
    // фиксируем access-token для API-шагов ниже; cookie-jar браузера получает сессию
    await loginViaApi(context)

    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Создать канвас/ }).click()
    await page.getByLabel('Название').fill(CANVAS_TITLE)
    await page.getByRole('button', { name: 'Создать', exact: true }).click()

    await expect(page).toHaveURL(/\/canvas\/[0-9a-f-]+$/)
    canvasId = new URL(page.url()).pathname.split('/').pop() ?? null
    expect(canvasId).toBeTruthy()

    // пустой канвас — read-only empty-state (R14)
    await expect(page.getByText('Здесь пока нет заметок')).toBeVisible()
  })

  test('canvas appears in the dashboard list with note count', async ({ page, context }) => {
    await loginViaApi(context)
    // Канвас мог остаться в предыдущем (упавшем) воркере — создаём для текущего.
    await ensureCanvas(context.request)

    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { name: CANVAS_TITLE })).toBeVisible()
    // .dashboard__card, а не xpath-ancestor: внутри есть .dashboard__card-top,
    // и contains(@class, ...) матчит его как подстроку.
    const card = page.locator('.dashboard__card').filter({ hasText: CANVAS_TITLE })
    await expect(card).toHaveCount(1)
    await expect(card).toContainText('0 зам.')
  })

  test('create notes (API)', async ({ request }) => {
    // 201 на каждую заметку проверяется внутри ensureNotes.
    await ensureNotes(request)
  })

  // Связи создаются только через wikilink-разметку в теле заметки:
  // прямые связи (POST /links/direct) удалены из API и UI.
  test('create a link between notes (wikilink)', async ({ request }) => {
    await ensureNotes(request)

    const canvas = await ensureCanvas(request)
    const token = await ensureToken(request)
    const headers = { Authorization: `Bearer ${token}` }

    const sourceId = noteIds['Заметка A']
    const targetId = noteIds['Заметка B']
    expect(sourceId, 'ensureNotes должен помнить id заметки A').toBeTruthy()
    expect(targetId, 'ensureNotes должен помнить id заметки B').toBeTruthy()

    const body = await request.put(`${API_BASE}/notes/${sourceId}/body`, {
      headers,
      data: { bodyMd: 'См. [[Заметка B]]' },
    })
    expect(body.status(), 'PUT /notes/{id}/body').toBe(200)

    const graph = await request.get(`${API_BASE}/canvases/${canvas}/graph`, { headers })
    expect(graph.status(), 'GET /canvases/{id}/graph').toBe(200)

    const payload = (await graph.json()) as {
      edges: Array<{ from: string; to: string; type: string }>
    }
    expect(payload.edges).toEqual(
      expect.arrayContaining([expect.objectContaining({ from: sourceId, to: targetId })])
    )
  })

  test('graph renders nodes (R25 replaces read-only board)', async ({ page, context }) => {
    await loginViaApi(context)
    await ensureCanvas(context.request)
    await ensureNotes(context.request)

    await page.goto(`/canvas/${canvasId}`)
    await expect(page.getByText('Заметка A')).toBeVisible()
    await expect(page.getByText('Заметка B')).toBeVisible()
    // Само ребро проверяется через API в тесте wikilink выше: борд рисует
    // только то, что вернул GET /canvases/{id}/graph.
  })

  test('public link opens shared view without login', async ({ browser, request }) => {
    const canvas = await ensureCanvas(request)
    const token = await ensureToken(request)
    await ensureNotes(request) // noteIds — для попапа заметки ниже

    // Настоящая аватарка автора: без неё NoteSummary на публичной странице
    // показывал бы фолбэк-инициалы вместо фото (регрессия shared-сервиса).
    const avatarRes = await request.post(`${API_BASE}/profile/avatar`, {
      headers: { Authorization: `Bearer ${token}` },
      multipart: {
        file: {
          name: 'avatar.png',
          mimeType: 'image/png',
          buffer: Buffer.from(AVATAR_PNG, 'base64'),
        },
      },
    })
    expect(avatarRes.status(), 'POST /profile/avatar').toBe(201)

    const res = await request.put(`${API_BASE}/canvases/${canvas}/access-level`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { level: 'public' },
    })
    expect(res.status(), 'PUT /canvases/{id}/access-level').toBe(200)

    const { publicSlug } = (await res.json()) as { publicSlug?: string }
    expect(publicSlug, 'public access-level должен вернуть publicSlug').toBeTruthy()

    // чистый контекст без кук/токенов — анонимный доступ
    const anonContext = await browser.newContext()
    const anonPage = await anonContext.newPage()
    await anonPage.goto(`http://localhost:5173/shared/canvas/${publicSlug}`)
    // Субхэдер публичной страницы: бейдж «Публичный просмотр» (без логина).
    await expect(anonPage.locator('.canvas-view__subheader .ui-badge')).toHaveText(
      'Публичный просмотр'
    )
    await expect(anonPage.getByRole('heading', { name: CANVAS_TITLE })).toBeVisible()

    // Публичный канвас не должен скроллиться: марджин .canvas-view не
    // схлопывается наружу через #app (display: flow-root), а min-height
    // упирается в свободное место внутри марджинов.
    const scroll = await anonPage.evaluate(() => {
      window.scrollTo({ top: 9999, left: 9999, behavior: 'instant' })
      const result = {
        scrollY: window.scrollY,
        scrollX: window.scrollX,
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      return result
    })
    expect(
      scroll.scrollHeight,
      'страница публичного канваса не вертикально скроллится'
    ).toBeLessThanOrEqual(scroll.innerHeight)
    expect(
      scroll.scrollWidth,
      'страница публичного канваса не горизонтально скроллится'
    ).toBeLessThanOrEqual(scroll.innerWidth)
    expect(scroll.scrollY, 'скролл вниз остаётся на 0').toBe(0)
    expect(scroll.scrollX, 'скролл вправо остаётся на 0').toBe(0)

    // Гость без кук: кнопка-аватарка «G», в меню — вход/регистрация.
    await anonPage.locator('.user-avatar-btn').click()
    await expect(anonPage.getByRole('menuitem', { name: 'Войти' })).toBeVisible()
    await expect(anonPage.getByRole('menuitem', { name: 'Регистрация' })).toBeVisible()
    await expect(anonPage.getByRole('menuitem', { name: 'Канвасы' })).toHaveCount(0)
    await anonPage.keyboard.press('Escape')

    // Попап заметки — read-only ветка в точности как у «Зрителя»:
    // оболочка NoteEditorDialog, нейтральный бейдж «Только чтение»,
    // мета-строка NoteSummary, тело — MarkdownEditor (editable=false)
    // из bodyMd; без футера и без properties-стикера.
    const noteA = noteIds['Заметка A']
    const noteB = noteIds['Заметка B']
    expect(noteA, 'ensureNotes должен помнить id заметки A').toBeTruthy()

    // Задерживаем ответ заметки, чтобы поймать состояние загрузки:
    // в шапке попапа пилюля «Загрузка…» со спиннером — как у «Зрителя».
    let releaseNote: () => void = () => {}
    const noteGate = new Promise<void>((resolve) => {
      releaseNote = resolve
    })
    const noteRoute = '**/shared/canvases/*/notes/*'
    await anonPage.route(noteRoute, async (route) => {
      await noteGate
      await route.continue()
    })

    const pendingOpen = anonPage.goto(
      `http://localhost:5173/shared/canvas/${publicSlug}?note=${noteA}`
    )

    const dialog = anonPage.locator('.note-dialog')
    await expect(dialog.locator('.note-editor__status--loading')).toBeVisible()
    await expect(dialog.locator('.note-editor__spin')).toBeVisible()

    releaseNote()
    await pendingOpen
    await anonPage.unroute(noteRoute)

    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.note-dialog__title')).toHaveText('Заметка A')
    await expect(dialog.locator('.note-dialog__heading .ui-badge')).toHaveText('Только чтение')
    await expect(dialog.locator('.note-editor--readonly')).toBeVisible()
    await expect(dialog.locator('.note-editor__meta')).toBeVisible()
    await expect(dialog.locator('.markdown-editor')).toContainText('См.')
    await expect(dialog.locator('.note-editor__properties')).toHaveCount(0)
    await expect(dialog.locator('.note-editor__footer')).toHaveCount(0)

    // Автор в шапке публичной заметки: настоящее имя и настоящая аватарка
    // из authorAvatarUrl, а не фолбэк-инициалы.
    await expect(dialog.locator('.note-summary__author-name')).toHaveText('E2E Journey')
    await expect(dialog.locator('.note-summary__author-avatar--image')).toBeVisible()

    // Клик по [[wikilink]] переключает заметку прямо в попапе (?note= в URL).
    await dialog.locator('.wiki-link-chip').click()
    await expect(anonPage).toHaveURL(new RegExp(`note=${noteB}`))
    await expect(dialog.locator('.note-dialog__title')).toHaveText('Заметка B')

    await anonContext.close()

    // Залогиненный пользователь в том же браузере: публичная ссылка
    // восстанавливает сессию по refresh-куке — аватарка и своё меню
    // вместо гостевого «G» + Войти/Регистрация.
    const authContext = await browser.newContext()
    await loginViaApi(authContext)
    const authPage = await authContext.newPage()
    await authPage.goto(`http://localhost:5173/shared/canvas/${publicSlug}`)

    // Кнопка-аватарка: реальное фото из профиля, не гостевая «G».
    // До ответа /auth/refresh может кратко быть «G» — expect ретраит.
    const avatarBtn = authPage.locator('.user-avatar-btn')
    await expect(avatarBtn).toBeVisible()
    await expect(avatarBtn.locator('img')).toBeVisible()

    await avatarBtn.click()
    await expect(authPage.getByRole('menuitem', { name: 'Канвасы' })).toBeVisible()
    await expect(authPage.getByRole('menuitem', { name: 'Профиль' })).toBeVisible()
    await expect(authPage.getByRole('menuitem', { name: 'Выйти' })).toBeVisible()
    await expect(authPage.getByRole('menuitem', { name: 'Войти' })).toHaveCount(0)

    // Один клик — и пользователь в своём дашборде.
    await authPage.getByRole('menuitem', { name: 'Канвасы' }).click()
    await expect(authPage).toHaveURL(/\/dashboard$/)

    await authContext.close()
  })
})
