// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { canvasApi } from '@/api/canvas'
import { notesApi } from '@/api/notes'
import type { Note, Paginated } from '@/api/types'
import { createTestI18n } from '@/test/i18n'
import { useCanvasStore } from '@/stores/canvas'
import ArchiveDialog from '../ArchiveDialog.vue'

vi.mock('@/api/canvas', () => ({ canvasApi: { archive: vi.fn() } }))
vi.mock('@/api/notes', () => ({ notesApi: { restore: vi.fn(), purge: vi.fn() } }))
vi.mock('@/api/notify', () => ({ notify: vi.fn() }))

function makeNote(id: string, title: string, extra: Partial<Note> = {}): Note {
  return {
    id,
    canvasId: 'c-1',
    authorId: 'u-1',
    title,
    importance: 3,
    isRelevant: false,
    visibility: 'public',
    tagIds: ['t1'],
    x: 0,
    y: 0,
    width: 220,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...extra,
  }
}

function page(items: Note[], total = items.length, page = 1): Paginated<Note> {
  return { items, page, perPage: 24, total }
}

let wrapper: VueWrapper | null = null
let pinia: Pinia

async function mountDialog(): Promise<VueWrapper> {
  wrapper = mount(ArchiveDialog, {
    props: {
      open: true,
      canvasId: 'c-1',
      /** runAction ждёт before-action (синхронизация позиций) — отвечаем сразу. */
      onBeforeAction: (done: () => void) => done(),
    },
    global: { plugins: [createTestI18n(), pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/** Контент диалога живёт в Teleport — ищем по document, а не по wrapper. */
function cards(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.archive-dialog__item')]
}

function card(title: string): HTMLElement | undefined {
  return cards().find(
    (el) => el.querySelector('.archive-dialog__item-title')?.textContent?.trim() === title
  )
}

function menuTrigger(title: string): HTMLButtonElement {
  const el = card(title)?.querySelector<HTMLButtonElement>('.archive-dialog__menu-btn')
  expect(el, `кнопка меню карточки «${title}»`).toBeTruthy()
  return el!
}

async function openMenu(title: string): Promise<HTMLElement[]> {
  menuTrigger(title).click()
  await flushPromises()
  return [...document.querySelectorAll<HTMLElement>('.ui-menu__item')]
}

function menuItem(label: string): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>('.ui-menu__item')].find(
    (node) => node.textContent?.trim() === label
  )
  expect(el, `пункт меню «${label}»`).toBeTruthy()
  return el!
}

/** Подтверждение удаления — отдельный popup, а не строка в карточке. */
function confirmDialog(): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>('.ui-dialog__content')].find((node) =>
    node.querySelector('.archive-dialog__confirm')
  )
  expect(el, 'popup подтверждения удаления').toBeTruthy()
  return el!
}

function confirmButton(text: string): HTMLButtonElement {
  const el = [...confirmDialog().querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.textContent?.trim() === text
  )
  expect(el, `кнопка «${text}» в подтверждении`).toBeTruthy()
  return el!
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  const store = useCanvasStore()
  store.canvas = {
    id: 'c-1',
    title: 'Тест',
    ownerId: 'u-1',
    access: { level: 'private', myRole: 'owner', publicSlug: null },
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  store.tags = [{ id: 't1', name: 'vazhnoe', color: '#ff0000' }]
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('ArchiveDialog: карточки в стиле дашборда', () => {
  it('две строки: заголовок с точками тегов, затем дата и меню (⋯)', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValue(
      page([makeNote('n1', 'Первая'), makeNote('n2', 'Вторая')])
    )
    await mountDialog()

    expect(canvasApi.archive).toHaveBeenCalledWith('c-1', {
      page: 1,
      perPage: 24,
      q: undefined,
    })
    expect(document.querySelector('.archive-dialog__grid'), 'список — грид').not.toBeNull()
    expect(cards()).toHaveLength(2)

    const first = card('Первая')!
    expect(first, 'карточка по заголовку').toBeTruthy()
    expect(first.getAttribute('style'), 'важность — цвет бордера карточки').toContain(
      'var(--importance-3)'
    )

    // Строка 1: заголовок и точка тега (имя — скрытый текст для a11y).
    const top = first.querySelector('.archive-dialog__item-top')!
    expect(top.querySelector('.archive-dialog__item-title')?.textContent?.trim()).toBe('Первая')
    const dot = top.querySelector<HTMLElement>('.archive-dialog__tag')!
    expect(dot, 'точка тега').toBeTruthy()
    expect(dot.getAttribute('title')).toBe('vazhnoe')
    expect(dot.getAttribute('style')).toMatch(/#ff0000|rgb\(255,\s*0,\s*0\)/i)
    expect(dot.querySelector('.archive-dialog__tag-name')?.textContent).toBe('vazhnoe')

    // Строка 2: дата слева, кнопка меню справа.
    const metaRow = first.querySelector('.archive-dialog__item-meta-row')!
    expect(metaRow.querySelector('.archive-dialog__item-meta')?.textContent).toContain('обновлена')
    const trigger = metaRow.querySelector<HTMLButtonElement>('.archive-dialog__menu-btn')!
    expect(trigger.getAttribute('aria-label')).toBe('Действия с заметкой «Первая»')
    expect([...first.querySelectorAll('button')], 'в карточке только кнопка меню').toHaveLength(1)
  })

  it('точки не влезают после заголовка — вместо них «+N»', async () => {
    // jsdom без раскладки: подменяем ширины, чтобы строка «не вместилась».
    const clientWidth = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockImplementation(function (this: Element) {
        return this.classList.contains('archive-dialog__item-top') ? 300 : 0
      })
    const scrollWidth = vi
      .spyOn(Element.prototype, 'scrollWidth', 'get')
      .mockImplementation(function (this: Element) {
        if (this.classList.contains('archive-dialog__item-title')) return 260
        if (this.classList.contains('archive-dialog__tags')) return 100
        return 0
      })
    try {
      vi.mocked(canvasApi.archive).mockResolvedValue(page([makeNote('n1', 'Первая')]))
      await mountDialog()

      const first = card('Первая')!
      expect(first.querySelector('.archive-dialog__tag'), 'точки спрятаны').toBeNull()
      expect(first.querySelector('.archive-dialog__tag-more')?.textContent?.trim()).toBe('+1')
    } finally {
      clientWidth.mockRestore()
      scrollWidth.mockRestore()
    }
  })

  it('клик по карточке эмитит open-note, клик по кнопке меню и пункту — нет', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValue(page([makeNote('n1', 'Первая')]))
    const w = await mountDialog()

    card('Первая')!.click()
    await flushPromises()
    expect(w.emitted('open-note')?.[0]).toEqual(['n1'])

    menuTrigger('Первая').click()
    await flushPromises()
    expect(w.emitted('open-note'), 'кнопка меню не открывает карточку').toHaveLength(1)

    menuItem('Отмена').click()
    await flushPromises()
    expect(w.emitted('open-note'), 'пункт меню не открывает карточку').toHaveLength(1)
  })

  it('Enter на карточке открывает заметку', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValue(page([makeNote('n1', 'Первая')]))
    const w = await mountDialog()

    card('Первая')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    )
    await flushPromises()

    expect(w.emitted('open-note')?.[0]).toEqual(['n1'])
  })
})

describe('ArchiveDialog: меню карточки (⋯)', () => {
  it('пункты меню: Восстановить, Удалить, Отмена', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValue(page([makeNote('n1', 'Первая')]))
    await mountDialog()

    const labels = (await openMenu('Первая')).map((node) => node.textContent?.trim())
    expect(labels).toEqual(['Восстановить', 'Удалить', 'Отмена'])
  })

  it('«Восстановить» вызывает restore и эмитит changed', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValue(page([makeNote('n1', 'Первая')]))
    vi.mocked(notesApi.restore).mockResolvedValue(makeNote('n1', 'Первая'))
    const w = await mountDialog()

    await openMenu('Первая')
    menuItem('Восстановить').click()
    await flushPromises()

    expect(notesApi.restore).toHaveBeenCalledWith('n1')
    expect(w.emitted('changed')?.[0]).toEqual([{ kind: 'restore', note: makeNote('n1', 'Первая') }])
  })

  it('«Удалить» открывает popup-подтверждения, «Отмена» ничего не стирает', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValue(page([makeNote('n1', 'Первая')]))
    await mountDialog()

    await openMenu('Первая')
    menuItem('Удалить').click()
    await flushPromises()

    const dialog = confirmDialog()
    const warning = dialog.querySelector('.archive-dialog__confirm')!
    expect(warning.textContent).toContain('нельзя отменить')
    expect(warning.textContent).toContain('Первая')
    expect(
      card('Первая')!.querySelector('.archive-dialog__confirm'),
      'подтверждение не лежит в карточке'
    ).toBeNull()

    confirmButton('Отмена').click()
    await flushPromises()

    expect(document.querySelector('.archive-dialog__confirm'), 'popup закрыт').toBeNull()
    expect(notesApi.purge, 'отмена не стирает').not.toHaveBeenCalled()
    expect(card('Первая'), 'карточка на месте').toBeTruthy()
  })

  it('«Стереть навсегда» в подтверждении стирает заметку', async () => {
    vi.mocked(canvasApi.archive)
      .mockResolvedValueOnce(page([makeNote('n1', 'Первая')]))
      .mockResolvedValue(page([], 0))
    vi.mocked(notesApi.purge).mockResolvedValue(undefined)
    const w = await mountDialog()

    await openMenu('Первая')
    menuItem('Удалить').click()
    await flushPromises()
    confirmButton('Стереть навсегда').click()
    await flushPromises()

    expect(notesApi.purge).toHaveBeenCalledWith('n1')
    expect(w.emitted('changed')?.[0]).toEqual([{ kind: 'purge', noteId: 'n1' }])
    expect(cards(), 'карточка исчезла после перезагрузки списка').toHaveLength(0)
  })
})

describe('ArchiveDialog: догрузка страниц', () => {
  it('без IntersectionObserver показывает «Показать ещё» и дополняет список', async () => {
    vi.mocked(canvasApi.archive)
      .mockResolvedValueOnce(page([makeNote('n1', 'Первая')], 3))
      .mockResolvedValueOnce(page([makeNote('n2', 'Вторая'), makeNote('n3', 'Третья')], 3, 2))
    await mountDialog()
    expect(cards()).toHaveLength(1)

    const more = document.querySelector<HTMLElement>('.archive-dialog__more')
    expect(more, 'в jsdom нет IntersectionObserver — кнопка догрузки').not.toBeNull()
    expect(more!.textContent).toContain('Показать ещё')

    more!.querySelector('button')!.click()
    await flushPromises()

    expect(canvasApi.archive).toHaveBeenLastCalledWith('c-1', {
      page: 2,
      perPage: 24,
      q: undefined,
    })
    expect(cards()).toHaveLength(3)
    expect(document.querySelector('.archive-dialog__more'), 'всё загружено').toBeNull()
  })

  it('поиск сбрасывает пагинацию: новый запрос начинается с первой страницы', async () => {
    vi.mocked(canvasApi.archive)
      .mockResolvedValueOnce(page([makeNote('n1', 'Alpha Task')], 3))
      .mockResolvedValueOnce(
        page([makeNote('n2', 'Beta Task'), makeNote('n3', 'Gamma Report')], 3, 2)
      )
      .mockResolvedValueOnce(page([makeNote('n1', 'Alpha Task')], 1))
    await mountDialog()

    document.querySelector<HTMLElement>('.archive-dialog__more button')!.click()
    await flushPromises()
    expect(cards()).toHaveLength(3)

    vi.useFakeTimers()
    const input = document.querySelector<HTMLInputElement>('#archive-search')!
    input.value = 'Alpha'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    vi.useRealTimers()
    await flushPromises()

    expect(canvasApi.archive).toHaveBeenLastCalledWith('c-1', {
      page: 1,
      perPage: 24,
      q: 'Alpha',
    })
    expect(cards(), 'старые страницы не остаются').toHaveLength(1)
  })
})

describe('ArchiveDialog: поиск не теряет фокус и не мигает', () => {
  /** Запрос поиска в полёте: мок отвечает промисом, резолвим его сами. */
  function pendingSearch(): { resolve: (value: Paginated<Note>) => void } {
    let resolve!: (value: Paginated<Note>) => void
    // Промис создаётся сразу: экзекьютор присваивает resolve синхронно,
    // и он гарантированно есть в объекте до первого вызова archive().
    const promise = new Promise<Paginated<Note>>((r) => {
      resolve = r
    })
    vi.mocked(canvasApi.archive).mockImplementationOnce(() => promise)
    return { resolve }
  }

  /** Ввод в поиск + дебаунс 300мс; запрос уже ушёл и висит (loading=true). */
  async function typeQuery(query: string): Promise<void> {
    vi.useFakeTimers()
    const input = document.querySelector<HTMLInputElement>('#archive-search')!
    input.value = query
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
  }

  it('инпут остаётся включённым и в фокусе, пока идёт запрос', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValueOnce(page([makeNote('n1', 'Alpha Task')]))
    await mountDialog()

    const input = document.querySelector<HTMLInputElement>('#archive-search')!
    input.focus()
    expect(document.activeElement).toBe(input)

    const search = pendingSearch()
    await typeQuery('Alpha')

    expect(input.disabled, 'инпут не выключается при загрузке').toBe(false)
    expect(document.activeElement, 'фокус остаётся в поиске').toBe(input)

    search.resolve(page([makeNote('n2', 'Alpha')]))
    vi.useRealTimers()
    await flushPromises()

    expect(document.activeElement, 'фокус и после ответа').toBe(input)
    expect(card('Alpha'), 'результат поиска').toBeTruthy()
  })

  it('при обновлении старые карточки остаются и приглушаются, скелетона нет', async () => {
    vi.mocked(canvasApi.archive).mockResolvedValueOnce(page([makeNote('n1', 'Alpha Task')]))
    await mountDialog()
    expect(cards()).toHaveLength(1)

    const search = pendingSearch()
    await typeQuery('Alpha')

    const list = document.querySelector('.archive-dialog__list')!
    expect(document.querySelector('.archive-dialog__skeleton'), 'скелетона нет').toBeNull()
    expect(card('Alpha Task'), 'старые карточки на месте').toBeTruthy()
    expect(list.classList.contains('archive-dialog__list--refreshing'), 'список приглушён').toBe(
      true
    )
    expect(list.getAttribute('aria-busy')).toBe('true')

    search.resolve(page([makeNote('n2', 'Alpha')]))
    vi.useRealTimers()
    await flushPromises()

    expect(card('Alpha'), 'пришли новые результаты').toBeTruthy()
    expect(card('Alpha Task'), 'старые убраны').toBeUndefined()
    expect(list.classList.contains('archive-dialog__list--refreshing')).toBe(false)
    expect(list.getAttribute('aria-busy')).toBe('false')
  })
})
