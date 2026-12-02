import { test, expect } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

/**
 * Dashboard UI (docs/ui-ux.md §1):
 *  - клик по карточке канваса открывает его, клик по кнопке меню — нет;
 *  - меню «⋯» у приглашённого: «Отказаться от прав доступа» + «Отмена»;
 *  - блок приглашений внизу списка, заголовок виден и без приглашений;
 *  - строка меты приглашения: «от {имя} · дата · {роль-бейдж}».
 *
 * Пользователи уникальны на прогон (stamp), поэтому файл не зависит от
 * порядка с другими spec'ами; тесты внутри файла идут по порядку.
 */
test.describe('dashboard UI', () => {
  const API_BASE = 'http://localhost:8000/api/v1'
  const MAILPIT_API = 'http://127.0.0.1:8025'
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 100000)}`

  const owner = {
    email: `ui-owner-${stamp}@vistynq.test`,
    password: 'e2e-password-12345',
    displayName: 'UI Owner',
  }
  const guest = {
    email: `ui-guest-${stamp}@vistynq.test`,
    password: 'e2e-password-12345',
    displayName: 'UI Guest',
  }

  /** Токен подтверждения — из письма в Mailpit (SMTP-приёмник dev/CI, :8025). */
  async function fetchVerifyToken(request: APIRequestContext, email: string): Promise<string> {
    const search = await request.get(
      `${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=10`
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

  async function registerVerified(request: APIRequestContext, user: typeof owner): Promise<void> {
    const reg = await request.post(`${API_BASE}/auth/register`, { data: user })
    expect([201, 409], `POST /auth/register → ${reg.status()}`).toContain(reg.status())

    const login = await request.post(`${API_BASE}/auth/login`, {
      data: { email: user.email, password: user.password },
    })
    if (login.status() === 403) {
      const verified = await request.post(`${API_BASE}/auth/verify-email`, {
        data: { token: await fetchVerifyToken(request, user.email) },
      })
      expect(verified.status(), 'POST /auth/verify-email').toBe(200)

      return
    }

    expect(login.status(), `POST /auth/login ${user.email} → ${login.status()}`).toBe(200)
  }

  /** API-логин: cookie попадает в jar контекста → в UI сессия восстановится. */
  async function login(request: APIRequestContext, user: typeof owner): Promise<string> {
    const res = await request.post(`${API_BASE}/auth/login`, {
      data: { email: user.email, password: user.password },
    })
    expect(res.status(), `POST /auth/login ${user.email} → ${res.status()}`).toBe(200)

    return (await res.json()).accessToken as string
  }

  async function createCanvas(request: APIRequestContext, title: string): Promise<string> {
    const token = await login(request, owner)
    const res = await request.post(`${API_BASE}/canvases`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title },
    })
    expect(res.status(), `POST /canvases → ${res.status()}`).toBe(201)

    return (await res.json()).id as string
  }

  async function inviteGuest(
    request: APIRequestContext,
    canvasId: string,
    role: 'viewer' | 'editor'
  ): Promise<void> {
    const token = await login(request, owner)
    const res = await request.post(`${API_BASE}/canvases/${canvasId}/access/invite`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { email: guest.email, role },
    })
    expect(res.status(), `POST /access/invite → ${res.status()}`).toBe(201)
  }

  async function acceptInvitation(request: APIRequestContext): Promise<void> {
    const token = await login(request, guest)
    const list = await request.get(`${API_BASE}/invitations`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(list.status()).toBe(200)
    const items = (await list.json()) as Array<{ id: string; title: string }>
    expect(items.length, 'у guest должно быть приглашение').toBeGreaterThan(0)

    const accept = await request.post(`${API_BASE}/invitations/${items[0].id}/accept`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(accept.status(), 'POST /invitations/…/accept').toBe(200)
  }

  test('клик по карточке открывает канвас, кнопка меню — нет', async ({ page, context }) => {
    await registerVerified(context.request, owner)
    const canvasId = await createCanvas(context.request, 'UI Card Click')

    await page.goto('/dashboard')
    const card = page.locator('.dashboard__card').filter({ hasText: 'UI Card Click' })
    await expect(card).toHaveCount(1)

    // Клик по мета-строке (не ссылка заголовка, не кнопка меню) открывает канвас.
    await card.locator('.dashboard__card-meta').click()
    await expect(page).toHaveURL(new RegExp(`/canvas/${canvasId}$`))

    // Кнопка меню открывает меню и НЕ ведёт на канвас.
    await page.goto('/dashboard')
    await card.getByRole('button').click()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect(page).toHaveURL(/\/dashboard$/)

    // У владельца прежнее меню.
    await expect(page.getByRole('menuitem', { name: 'Изменить название' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Удалить' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Отказаться от прав доступа' })).toHaveCount(0)
  })

  test('блок приглашений внизу списка и виден без приглашений', async ({ page, context }) => {
    await registerVerified(context.request, owner)
    await createCanvas(context.request, 'UI Invites Block')

    await page.goto('/dashboard')

    const grid = page.locator('.dashboard__grid').first()
    await expect(grid, 'сетка канвасов должна отрисоваться').toBeVisible()

    const section = page.locator('.dashboard__invites')
    await expect(section).toBeVisible()
    await expect(section.getByRole('heading', { name: 'Приглашения' })).toBeVisible()
    await expect(section).toContainText(
      'Здесь находятся приглашения в другие канвасы. Пока что их нет.'
    )

    // Блок лежит ниже сетки канвасов.
    const gridBox = await grid.boundingBox()
    const sectionBox = await section.boundingBox()
    expect(gridBox, 'у сетки нет бокса').not.toBeNull()
    expect(sectionBox, 'у блока приглашений нет бокса').not.toBeNull()
    expect(sectionBox!.y).toBeGreaterThan(gridBox!.y)
  })

  test('строка меты приглашения: без «Канвас», роль — бейдж в конце', async ({ page, context }) => {
    await registerVerified(context.request, owner)
    await registerVerified(context.request, guest)
    const canvasId = await createCanvas(context.request, 'UI Invite Style')
    await inviteGuest(context.request, canvasId, 'viewer')

    // Сессия guest в браузере: логин через context.request (cookie-jar общий).
    await login(context.request, guest)
    await page.goto('/dashboard')

    const invite = page.locator('.dashboard__invite').filter({ hasText: 'UI Invite Style' })
    await expect(invite).toHaveCount(1)

    const meta = invite.locator('.dashboard__invite-meta')
    await expect(meta).toContainText('от UI Owner')
    await expect(meta, 'первое слово «Канвас» убрано').not.toContainText('Канвас')

    // Роль — тот же бейдж, что на карточках канвасов, и он в конце строки.
    const badge = meta.locator('.ui-badge')
    await expect(badge).toHaveText('Зритель')
    await expect(badge, 'бейдж роли в строке меты один').toHaveCount(1)
    expect(
      await meta.evaluate((el) => el.lastElementChild?.classList.contains('ui-badge') ?? false),
      'бейдж роли должен быть последним элементом строки меты'
    ).toBe(true)

    await expect(invite.getByRole('button', { name: 'Принять' })).toBeVisible()
    await expect(invite.getByRole('button', { name: 'Отклонить' })).toBeVisible()
  })

  test('приглашённый отказывается от доступа через меню карточки', async ({ page, context }) => {
    await registerVerified(context.request, owner)
    await registerVerified(context.request, guest)
    const canvasId = await createCanvas(context.request, 'UI Leave Access')
    await inviteGuest(context.request, canvasId, 'editor')
    await acceptInvitation(context.request)

    await login(context.request, guest)
    await page.goto('/dashboard')

    const card = page.locator('.dashboard__card').filter({ hasText: 'UI Leave Access' })
    await expect(card).toHaveCount(1)
    await expect(card).toContainText('Редактор')

    await card.getByRole('button').click()
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: 'Отказаться от прав доступа' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Отмена' })).toBeVisible()
    // В меню приглашённого нет действий владельца.
    await expect(menu.getByRole('menuitem', { name: 'Удалить' })).toHaveCount(0)

    await menu.getByRole('menuitem', { name: 'Отказаться от прав доступа' }).click()

    // Модалка подтверждения: отмена ничего не меняет.
    const dialog = page.locator('.ui-dialog__content')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('UI Leave Access')
    await dialog.getByRole('button', { name: 'Отмена' }).click()
    await expect(dialog).toBeHidden()
    await expect(card).toHaveCount(1)

    // Подтверждение отзывает доступ — карточка уходит из списка.
    await card.getByRole('button').click()
    await page
      .getByRole('menu')
      .getByRole('menuitem', { name: 'Отказаться от прав доступа' })
      .click()
    await page
      .locator('.ui-dialog__content')
      .getByRole('button', { name: 'Отказаться от прав доступа' })
      .click()
    await expect(card, 'карточка должна исчезнуть после отказа от доступа').toHaveCount(0)

    // Повторная проверка через API: доступа больше нет.
    const token = await login(context.request, guest)
    const list = await context.request.get(`${API_BASE}/canvases`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(list.status()).toBe(200)
    const items = (await list.json()) as { items: Array<{ id: string }> }
    expect(items.items.some((c) => c.id === canvasId)).toBe(false)
  })
})
