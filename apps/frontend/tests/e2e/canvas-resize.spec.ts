import { test, expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

/**
 * E2E ресайза ноды заметки и тегового UI (docs/ui-ux.md §2, FR-09): хэндлы
 * как рамка выделения в Пейнте — 8 штук по периметру после выделения кликом,
 * resize в обе измерения и персист высоты через PATCH (0007_note_height.sql);
 * теги — точки по верхней грани + карточка со списком по выделению.
 * Второй сценарий: автоимя «Заметка N» при создании, фикс-высота новой
 * заметки 60 (NEW_NOTE_HEIGHT_PX), кегль заголовка, заполняющий бокс
 * (min 12px + line-clamp), лимиты размера 60..400 (0008, 0009) и режим
 * ресайза (текст скрыт, бокс полупрозрачен).
 * Третий сценарий: на узкой заметке невлезающие точки тегов заменяются
 * счётчиком «+N» (fitDots в NoteNode, docs/ui-ux.md §2).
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

  // Модуль шарится тестами в одном worker — email делаем свежим перед каждым bootstrap.
  let uniqueEmail = newEmail()
  const password = 'e2e-password-12345'
  const CANVAS_TITLE = 'E2E Resize Canvas'
  const NOTE_TITLE = 'Ресайз-заметка'
  const TAG_NAME = 'e2e-tag'

  function newEmail(): string {
    return `e2e-resize-${Date.now()}-${Math.floor(Math.random() * 100000)}@vistynq.test`
  }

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

  test('автоимя «Заметка N», новая заметка 60px, кегль заполняет бокс, размеры 60..400', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)

    uniqueEmail = newEmail()
    await bootstrap(context)
    const canvasId = await createCanvas(context)

    await page.goto(`${UI_BASE}/canvas/${canvasId}`)
    const pane = page.locator('.vue-flow__pane')
    await expect(pane).toBeVisible()

    /**
     * ПКМ по пустой области канваса → «Создать заметку».
     *
     * После появления первой ноды срабатывает fitViewOnInit (@vue-flow/core
     * отмеряет её размеры) и вьюпорт зумится (1 → ~5): фиксированные доли
     * экрана перестают совпадать с координатами потока и могут попасть на
     * ноду — тогда ПКМ открывает нодовое меню. Берём первую точку из
     * кандидатов, которая гарантированно пустая (elementFromPoint) и в которой
     * открылось нужное меню.
     */
    async function createNoteViaMenu(...candidates: Array<[number, number]>): Promise<void> {
      const box = (await pane.boundingBox())!
      for (const [fx, fy] of candidates) {
        const px = box.x + box.width * fx
        const py = box.y + box.height * fy
        const hitNode = await page.evaluate(
          ([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('.vue-flow__node')),
          [px, py]
        )
        if (hitNode) continue

        await page.mouse.click(px, py, { button: 'right' })
        const createItem = page.getByRole('menuitem', { name: 'Создать заметку' })
        try {
          await createItem.waitFor({ state: 'visible', timeout: 1500 })
        } catch {
          await page.keyboard.press('Escape') // открылось не то меню (нода/ребро/контролы)
          continue
        }
        await createItem.click()
        return
      }
      throw new Error('не удалось найти пустую область для «Создать заметку»')
    }

    // Автоимя: первая — «Заметка 1», вторая — максимум номеров + 1 → «Заметка 2».
    await createNoteViaMenu(
      [0.3, 0.3],
      [0.7, 0.7],
      [0.5, 0.08],
      [0.5, 0.92],
      [0.1, 0.1],
      [0.9, 0.9]
    )
    const first = page.locator('.vue-flow__node-note').filter({ hasText: 'Заметка 1' })
    await expect(first, 'новая заметка получает автоимя «Заметка 1»').toBeVisible()

    await createNoteViaMenu(
      [0.7, 0.7],
      [0.3, 0.3],
      [0.5, 0.92],
      [0.5, 0.08],
      [0.9, 0.9],
      [0.1, 0.1]
    )
    await expect(
      page.locator('.vue-flow__node-note').filter({ hasText: 'Заметка 2' }),
      'нумерация = макс. существующего номера + 1'
    ).toBeVisible()

    // Автоимя ушло на бэкенд и сохранено в /graph вместе с фикс-высотой 60.
    const token = await loginToken(context)
    const graph = (await (
      await context.request.get(`${API_BASE}/canvases/${canvasId}/graph`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { nodes: Array<{ title: string; height: number | null }> }
    expect(graph.nodes.map((n) => n.title)).toContain('Заметка 1')
    expect(
      graph.nodes.find((n) => n.title === 'Заметка 1')?.height,
      'новая заметка создаётся с высотой 60 (а не авто)'
    ).toBe(60)

    // --- Ресайз: кегль заполняет бокс, ширина упирается в максимум 400 ---
    await first.click()
    const title = first.locator('.note-node__title')
    const bottomRight = first.locator('.vue-flow__resize-control.handle.bottom.right')
    await expect(bottomRight).toBeVisible()

    // Новая заметка сразу фикс-высотная: класс на ноде, бокс = 60 flow-px,
    // кегль подогнан под бокс (fitTitle на монтировании, а не по ресайзу).
    await expect(
      first.locator('.note-node--fixed-height'),
      'новая заметка — фикс-высота'
    ).toHaveCount(1)
    const zoomAtCreate = await viewportZoom(page)
    const createdBox = (await first.boundingBox())!
    expect(
      Math.abs(createdBox.height - 60 * zoomAtCreate),
      'высота новой заметки — 60 flow-px'
    ).toBeLessThan(3)
    await expect
      .poll(
        () => title.evaluate((el) => Number.parseFloat((el as HTMLElement).style.fontSize || '0')),
        { timeout: 5000 }
      )
      .toBeGreaterThan(0)

    const growPatch = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/nodes/')
    )
    const vp = page.viewportSize() ?? { width: 1280, height: 720 }

    /**
     * Канвас зуммирован fit-view — на 4× правый хэндл упирается в край окна
     * и драг до 400 в экран не влезает. Зумимся от ноды (Ctrl+колесо), пока
     * рост до 400 flow-px не поместится в viewport.
     */
    async function zoomOutForMaxResize(): Promise<void> {
      for (let attempt = 0; attempt < 8; attempt++) {
        const zoom = await viewportZoom(page)
        const box = (await bottomRight.boundingBox())!
        const right = box.x + box.width / 2
        if (right + 190 * zoom < vp.width - 8) return

        const before = zoom
        await page.mouse.move(vp.width / 2, vp.height / 2)
        await page.keyboard.down('Control')
        await page.mouse.wheel(0, 600)
        await page.keyboard.up('Control')
        if ((await viewportZoom(page)) >= before) {
          // Направление оказалось обратным — откатываемся другим знаком колеса.
          await page.keyboard.down('Control')
          await page.mouse.wheel(0, -600)
          await page.keyboard.up('Control')
        }
      }
      throw new Error('не удалось отдалить ноду: драг до ширины 400 не влезает в экран')
    }

    await zoomOutForMaxResize()

    const handleBox = (await bottomRight.boundingBox())!
    const startX = handleBox.x + handleBox.width / 2
    const startY = handleBox.y + handleBox.height / 2
    const zoomAtDrag = await viewportZoom(page)
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    // Рост на 180+ flow-px от 220 — драг упирается в максимум 400 (0008).
    await page.mouse.move(
      Math.min(startX + 200 * zoomAtDrag, vp.width - 4),
      Math.min(startY + 90, vp.height - 4),
      { steps: 14 }
    )
    await page.mouse.up()

    const growPatchRes = await growPatch
    expect(growPatchRes.status(), 'PATCH после resize → 204').toBe(204)
    const grown = growPatchRes.request().postDataJSON() as { width: number; height: number }
    expect(grown.width, 'ширина упёрлась в максимум 400').toBeLessThanOrEqual(400)
    expect(Math.abs(grown.width - 400), 'width = ровно 400 на упоре').toBeLessThan(3)
    expect(grown.height, 'высота в пределах 60..400').toBeLessThanOrEqual(400)

    // Фикс-высота + большой бокс: кегль вырос выше базовых 0.9rem (≈14.4px) —
    // заголовок заполняет бокс. fit срабатывает на конце жеста ресайза.
    await expect
      .poll(
        () => title.evaluate((el) => Number.parseFloat((el as HTMLElement).style.fontSize || '0')),
        { timeout: 5000 }
      )
      .toBeGreaterThan(18)
    expect(
      await title.evaluate((el) => (el as HTMLElement).style.webkitLineClamp),
      'влезающий текст без обрезки'
    ).toBe('unset')

    // После подгонки текст не вылезает за бокс — прокрутка не появляется.
    expect(
      await first
        .locator('.note-node__content')
        .evaluate((el) => el.scrollHeight - el.clientHeight),
      'контент после fit не вылезает за бокс'
    ).toBeLessThanOrEqual(0)

    // --- Сжимаем до минимума 60×60: кегль упирается в минимум, лишние
    // строки обрезаются line-clamp; прокрутки внутри бокса не появляется. ---
    const shrinkPatch = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/nodes/')
    )
    const shrinkHandle = (await bottomRight.boundingBox())!
    const shrinkX = shrinkHandle.x + shrinkHandle.width / 2
    const shrinkY = shrinkHandle.y + shrinkHandle.height / 2
    const nodeBox = (await first.boundingBox())!
    await page.mouse.move(shrinkX, shrinkY)
    await page.mouse.down()
    await page.mouse.move(nodeBox.x + 4, nodeBox.y + 4, { steps: 14 })

    // Режим ресайза: текст и бейджи скрыты, бокс полупрозрачный.
    const ghost = first.locator('.note-node')
    await expect(ghost, 'во время жеста — класс note-node--resizing').toHaveClass(
      /note-node--resizing/
    )
    await expect
      .poll(
        () =>
          first
            .locator('.note-node__content')
            .evaluate((el) => window.getComputedStyle(el).opacity),
        { timeout: 5000 }
      )
      .toBe('0')

    await page.mouse.up()
    await expect(ghost, 'после жеста режим снят').not.toHaveClass(/note-node--resizing/)

    const shrinkPatchRes = await shrinkPatch
    const shrunk = shrinkPatchRes.request().postDataJSON() as { width: number; height: number }
    expect(shrunk.width, 'минимум по ширине — 60').toBe(60)
    expect(shrunk.height, 'минимум по высоте — 60').toBe(60)

    // Кегль доведён до бокса: не ниже минимума, текст либо влез целиком,
    // либо обрезан line-clamp — и в том, и в другом случае контент не вылезает
    // за край контейнера, т.е. в заметке не появляется прокрутка.
    await expect
      .poll(
        () => title.evaluate((el) => Number.parseFloat((el as HTMLElement).style.fontSize || '0')),
        { timeout: 5000 }
      )
      .toBeGreaterThanOrEqual(12)

    const fitState = await title.evaluate((el) => ({
      display: (el as HTMLElement).style.display,
      clamp: (el as HTMLElement).style.webkitLineClamp,
    }))
    if (fitState.display === 'block') {
      expect(fitState.clamp, 'влезающий текст без обрезки').toBe('unset')
    } else {
      expect(
        Number(fitState.clamp),
        'невлезающий текст обрезается line-clamp с многоточием'
      ).toBeGreaterThan(0)
    }

    const overflowPx = await first
      .locator('.note-node__content')
      .evaluate((el) => el.scrollHeight - el.clientHeight)
    expect(overflowPx, 'контент не вылезает за бокс — скролла нет').toBeLessThanOrEqual(0)
  })

  test('много тегов на узкой заметке: невлезающие точки заменяются «+N»', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)

    uniqueEmail = newEmail()
    await bootstrap(context)
    const canvasId = await createCanvas(context)
    const noteId = await createNote(context, canvasId)

    // Пять тегов, все висят на заметке.
    const token = await loginToken(context)
    const tagIds: string[] = []
    for (let i = 1; i <= 5; i++) {
      const tagRes = await context.request.post(`${API_BASE}/canvases/${canvasId}/tags`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: `e2e-tag-${i}` },
      })
      expect([201, 409], `POST /canvases/…/tags ${i} → ${tagRes.status()}`).toContain(
        tagRes.status()
      )
      tagIds.push(((await tagRes.json()).id as string) ?? '')
      expect(tagIds[i - 1]).not.toBe('')
    }
    const patchTags = await context.request.patch(`${API_BASE}/notes/${noteId}`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { tagIds },
    })
    expect(patchTags.status(), 'PATCH /notes/… (5 tagIds)').toBe(200)

    // Заметка на минимуме (60px): ряд из пять точек с счётчиком не влезает.
    const patchNode = await context.request.patch(
      `${API_BASE}/canvases/${canvasId}/nodes/${noteId}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { x: 80, y: 60, width: 60, height: 60 },
      }
    )
    expect(patchNode.status(), 'PATCH узкой ширины ноды').toBe(204)

    await page.goto(`${UI_BASE}/canvas/${canvasId}`)
    const node = page.locator('.vue-flow__node-note').filter({ hasText: NOTE_TITLE })
    await expect(node).toBeVisible()

    const dots = node.locator('.note-node__dots .note-node__dot')
    await expect(dots, 'все точки в DOM — fitDots прячет их v-show').toHaveCount(5)

    const more = node.locator('.note-node__dots-more')
    await expect(more, 'невлезающие точки заменены счётчиком').toBeVisible()

    const visibleDots = await dots.evaluateAll(
      (els) => els.filter((el) => (el as HTMLElement).style.display !== 'none').length
    )
    const hidden = Number((await more.textContent())?.replace('+', ''))
    expect(visibleDots, 'хотя бы часть точек помещается').toBeGreaterThan(0)
    expect(visibleDots + hidden, 'счётчик = число скрытых точек').toBe(5)

    // Локализованный title (plural vue-i18n) начинается с числа скрытых.
    const title = await more.getAttribute('title')
    expect(title).toMatch(new RegExp(`^${hidden}\\s`))

    // Ряд точек не вылезает за правый паддинг ноды (симметрия --note-pad-x).
    const nodeBox = (await node.boundingBox())!
    const rowBox = (await node.locator('.note-node__dots').boundingBox())!
    expect(rowBox.x + rowBox.width, 'правый край ряда внутри ноды').toBeLessThanOrEqual(
      nodeBox.x + nodeBox.width + 1
    )
    expect(rowBox.x, 'левый край ряда внутри ноды').toBeGreaterThanOrEqual(nodeBox.x - 1)
  })
})
