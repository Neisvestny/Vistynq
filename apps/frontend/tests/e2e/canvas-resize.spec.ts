import { test, expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

/**
 * E2E ресайза ноды заметки и тегового UI (docs/ui-ux.md §2, FR-09): хэндлы
 * как рамка выделения в Пейнте — 8 штук по периметру после выделения кликом,
 * resize в обе измерения и персист высоты через PATCH (0007_note_height.sql);
 * теги — точки по верхней грани + карточка со списком по выделению.
 *
 * Раньше ресайз молча не работал: NodeResizeControl не получал node-id и
 * d3-drag не стартовал — спека ловит такой регресс напрямую в браузере.
 *
 * Как и v1-journey: register → verify через Mailpit (:8025) → login (куки
 * шарятся с браузерным контекстом) → канвас → заметка → UI-шаги.
 * API/UI-базы переопределяются env для локального прогона на test-БД:
 * E2E_API_BASE / E2E_UI_BASE (см. также vite proxy VITE_API_TARGET).
 */
test.describe('canvas: note resize handles', () => {
  const API_BASE = process.env.E2E_API_BASE ?? 'http://localhost:8000/api/v1'
  const UI_BASE = process.env.E2E_UI_BASE ?? 'http://localhost:5173'
  const MAILPIT_API = 'http://127.0.0.1:8025'

  const uniqueEmail = `e2e-resize-${Date.now()}-${Math.floor(Math.random() * 100000)}@vistynq.test`
  const password = 'e2e-password-12345'
  const CANVAS_TITLE = 'E2E Resize Canvas'
  const NOTE_TITLE = 'Ресайз-заметка'
  const TAG_NAME = 'e2e-tag'

  /** Токен подтверждения — из письма в Mailpit (SMTP-приёмник dev/CI). */
  async function fetchVerifyToken(context: BrowserContext): Promise<string> {
    // Письмо приходит не мгновенно — короткий ретрай вместо гонки.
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
          const text = (((await message.json()).Text ?? '') as string) ?? ''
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
      data: { ...{ email: uniqueEmail, password }, displayName: 'E2E Resize' },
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

  async function createCanvas(context: BrowserContext): Promise<string> {
    const token = await loginToken(context)
    const res = await context.request.post(`${API_BASE}/canvases`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: CANVAS_TITLE },
    })
    expect(res.status(), `POST /canvases → ${res.status()}`).toBe(201)

    return ((await res.json()).id as string) ?? ''
  }

  async function loginToken(context: BrowserContext): Promise<string> {
    const res = await context.request.post(`${API_BASE}/auth/login`, {
      data: { email: uniqueEmail, password },
    })
    expect(res.status()).toBe(200)

    return (await res.json()).accessToken as string
  }

  async function createNote(context: BrowserContext, canvasId: string): Promise<string> {
    const token = await loginToken(context)
    const res = await context.request.post(`${API_BASE}/canvases/${canvasId}/notes`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: NOTE_TITLE, x: 80, y: 60 },
    })
    expect(res.status(), `POST /canvases/…/notes → ${res.status()}`).toBe(201)

    return ((await res.json()).id as string) ?? ''
  }

  /** Создаёт тег канваса и вешает его на заметку — для проверки точек/карточки. */
  async function attachTag(
    context: BrowserContext,
    canvasId: string,
    noteId: string
  ): Promise<void> {
    const token = await loginToken(context)
    const tagRes = await context.request.post(`${API_BASE}/canvases/${canvasId}/tags`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { name: TAG_NAME },
    })
    expect([201, 409], `POST /canvases/…/tags → ${tagRes.status()}`).toContain(tagRes.status())
    const tagId = ((await tagRes.json()).id as string) ?? ''
    expect(tagId).not.toBe('')

    const patch = await context.request.patch(`${API_BASE}/notes/${noteId}`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { tagIds: [tagId] },
    })
    expect(patch.status(), `PATCH /notes/… (tagIds) → ${patch.status()}`).toBe(200)
  }

  /**
   * Зум канваса: fit-view-on-init (CanvasBoard) может сильно наезжать на ноду —
   * сравнения bbox делаем в flow-координатах (screen px / scale transformationpane).
   */
  async function viewportZoom(page: Page): Promise<number> {
    return page.evaluate(() => {
      const el = document.querySelector('.vue-flow__transformationpane')
      if (!el) return 1
      const t = getComputedStyle(el).transform
      return t && t !== 'none' ? new DOMMatrixReadOnly(t).a : 1
    })
  }

  test('handles+tags card after click, drag resizes width+height, height persists after reload', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)

    await bootstrap(context)
    const canvasId = await createCanvas(context)
    const noteId = await createNote(context, canvasId)
    await attachTag(context, canvasId, noteId)

    await page.goto(`${UI_BASE}/canvas/${canvasId}`)
    const node = page.locator('.vue-flow__node-note').filter({ hasText: NOTE_TITLE })
    await expect(node).toBeVisible()

    const handles = node.locator('.vue-flow__resize-control.handle')
    const bottomRight = node.locator('.vue-flow__resize-control.handle.bottom.right')
    const dots = node.locator('.note-node__dot')
    const card = node.locator('.note-node__tag-card')

    // Точки тегов видны всегда; карточка — только по выделению кликом.
    await expect(dots).toHaveCount(1)
    await expect(card).toHaveCount(0)

    // До выделения кликом хэндлов нет (наведение их не показывает).
    await expect(handles).toHaveCount(0)
    await node.hover()
    await expect(handles).toHaveCount(0)
    await expect(card, 'hover не открывает карточку у редактируемой заметки').toHaveCount(0)

    // Клик выделяет заметку — 8 хэндлов (4 угла + середины сторон) и карточка тегов.
    await node.click()
    await expect(handles).toHaveCount(8)
    await expect(bottomRight).toBeVisible()
    await expect(card).toBeVisible()
    await expect(card).toContainText(TAG_NAME)

    const zoomBefore = await viewportZoom(page)
    const before = await node.boundingBox()
    expect(before).not.toBeNull()

    // Тянем нижний правый угол: resize обязан идти в обе измерения.
    const handleBox = await bottomRight.boundingBox()
    expect(handleBox).not.toBeNull()
    const startX = handleBox!.x + handleBox!.width / 2
    const startY = handleBox!.y + handleBox!.height / 2

    // Дебаунс ~500 мс → PATCH с width/height уходит на бэкенд после жеста.
    const patchPromise = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes(`/nodes/`)
    )

    await page.mouse.move(startX, startY)
    await page.mouse.down()
    await page.mouse.move(startX + 90, startY + 70, { steps: 12 })
    // Хэндлы обязаны остаться видимыми во время жеста (node.resizing).
    await expect(handles).toHaveCount(8)
    await page.mouse.up()

    // bbox — screen px, а канвас зуммирован fit-view-on-init → считаем в flow.
    const zoomAfter = await viewportZoom(page)
    const after = await node.boundingBox()
    const flowWBefore = before!.width / zoomBefore
    const flowHBefore = before!.height / zoomBefore
    const flowWAfter = after!.width / zoomAfter
    const flowHAfter = after!.height / zoomAfter
    expect(flowWAfter - flowWBefore, 'ширина выросла после drag').toBeGreaterThanOrEqual(12)
    expect(flowHAfter - flowHBefore, 'высота выросла после drag').toBeGreaterThanOrEqual(8)

    const patch = await patchPromise
    expect(patch.status(), 'PATCH /canvases/…/nodes/… → 204').toBe(204)
    const sent = patch.request().postDataJSON() as { width: number; height: number }
    expect(Math.abs(sent.width - flowWAfter), 'PATCH width равен размеру на экране').toBeLessThan(3)
    expect(Math.abs(sent.height - flowHAfter), 'PATCH height равен размеру на экране').toBeLessThan(
      3
    )

    // Бэкенд отдал сохранённую высоту в /graph (0007_note_height.sql).
    const token = await loginToken(context)
    const graph = (await (
      await context.request.get(`${API_BASE}/canvases/${canvasId}/graph`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { nodes: Array<{ id: string; width: number; height: number | null }> }
    const gnode = graph.nodes.find((n) => n.id === noteId)
    expect(gnode, 'нода должна попасть в /graph').toBeTruthy()
    expect(gnode!.height, 'высота из бэкенда равна отправленной').toBe(sent.height)

    // Перезагрузка: фиксированная высота восстановлена (а не авто по контенту).
    await page.reload()
    await expect(node).toBeVisible()
    await expect(node.locator('.note-node--fixed-height')).toHaveCount(1)

    // fitView после reload меняет зум — сравниваем bbox с поправкой на viewport scale.
    const zoom = await viewportZoom(page)
    const restored = await node.boundingBox()
    expect(
      Math.abs(restored!.height - sent.height * zoom),
      'высота после reload = сохранённой'
    ).toBeLessThan(5)
  })
})
