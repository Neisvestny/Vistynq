// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createTestI18n } from '@/test/i18n'
import ContextMenu, { type ContextMenuItem } from '../ContextMenu.vue'

let wrapper: VueWrapper | null = null

function buildItems(onSubmit: (value: string) => void): ContextMenuItem[] {
  return [
    {
      id: 'tags',
      label: 'Теги',
      children: [
        { id: 'tag-1', label: 'alpha', checked: true, onSelect: vi.fn() },
        { id: 'tag-sep', label: '', separator: true },
        {
          id: 'tag-new',
          label: 'Новый тег…',
          input: { placeholder: 'Название нового тега', onSubmit },
        },
      ],
    },
  ]
}

function mountMenu(items: ContextMenuItem[]): VueWrapper {
  wrapper = mount(ContextMenu, {
    props: { open: true, x: 40, y: 40, items },
    global: { plugins: [createTestI18n()] },
  })
  return wrapper
}

/** ContextMenu рендерится через Teleport — ищем узлы в document.body. */
function rootMenu(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>('.canvas-context-menu')
  if (!el) throw new Error('context menu is not mounted')
  return el
}

function buttonByText(scope: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find((el) =>
    el.textContent?.includes(text)
  )
  if (!button) throw new Error(`button "${text}" not found`)
  return button
}

async function openSubmenu(scope: HTMLElement): Promise<HTMLElement> {
  buttonByText(scope, 'Теги').click()
  // flushPromises: позиционирование подменю ждёт nextTick внутри watcher'а.
  await flushPromises()
  const submenu = scope.querySelector<HTMLElement>('.canvas-context-menu__submenu')
  if (!submenu) throw new Error('submenu is not open')
  return submenu
}

async function startInlineInput(scope: HTMLElement): Promise<HTMLInputElement> {
  buttonByText(scope, 'Новый тег…').click()
  await nextTick()
  const input = scope.querySelector<HTMLInputElement>('.canvas-context-menu__input')
  if (!input) throw new Error('inline input is not rendered')
  return input
}

function typeInto(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  // jsdom-дефолт: тесты с изменённым вьюпортом возвращают его в исходное.
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true })
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true, writable: true })
})

describe('ContextMenu inline input', () => {
  it('replaces the item button with a focused input', async () => {
    const menu = mountMenu(buildItems(vi.fn()))
    const submenu = await openSubmenu(rootMenu())
    const input = await startInlineInput(submenu)

    expect(input.placeholder).toBe('Название нового тега')
    expect(submenu.querySelector('button')?.textContent).toContain('alpha')
    expect(document.activeElement).toBe(input)
    expect(menu.emitted('close')).toBeUndefined()
  })

  it('submits the value on Enter and closes the menu', async () => {
    const onSubmit = vi.fn()
    const menu = mountMenu(buildItems(onSubmit))
    const submenu = await openSubmenu(rootMenu())
    const input = await startInlineInput(submenu)

    typeInto(input, '  beta  ')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()

    expect(onSubmit).toHaveBeenCalledWith('beta')
    expect(menu.emitted('close')).toHaveLength(1)
  })

  it('cancels editing on Escape without closing the menu', async () => {
    const onSubmit = vi.fn()
    const menu = mountMenu(buildItems(onSubmit))
    const submenu = await openSubmenu(rootMenu())
    const input = await startInlineInput(submenu)

    typeInto(input, 'beta')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()

    expect(onSubmit).not.toHaveBeenCalled()
    expect(submenu.querySelector('.canvas-context-menu__input')).toBeNull()
    expect(menu.emitted('close')).toBeUndefined()
    expect(rootMenu()).toBeTruthy()
  })

  it('submits a non-empty value on blur and cancels an empty one', async () => {
    const onSubmit = vi.fn()
    mountMenu(buildItems(onSubmit))

    const submenu = await openSubmenu(rootMenu())
    const filled = await startInlineInput(submenu)
    typeInto(filled, 'gamma')
    filled.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(onSubmit).toHaveBeenCalledWith('gamma')

    // Пустой ввод при blur — отмена: инпут исчезает, повторно не отправляем.
    const empty = await startInlineInput(submenu)
    empty.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(submenu.querySelector('.canvas-context-menu__input')).toBeNull()
  })

  it('keeps arrow keys working in the input (no menu navigation)', async () => {
    mountMenu(buildItems(vi.fn()))
    const submenu = await openSubmenu(rootMenu())
    const input = await startInlineInput(submenu)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    // Фокус остаётся в инпуте: пункт «Теги» не перехватывает навигацию.
    expect(document.activeElement).toBe(input)
    expect(submenu.querySelector('.canvas-context-menu__input')).toBeTruthy()
  })
})

interface RectSpec {
  left: number
  top: number
  width: number
  height: number
}

function rectOf(spec: RectSpec): DOMRect {
  return {
    x: spec.left,
    y: spec.top,
    left: spec.left,
    top: spec.top,
    right: spec.left + spec.width,
    bottom: spec.top + spec.height,
    width: spec.width,
    height: spec.height,
    toJSON: () => ({}),
  } as DOMRect
}

/**
 * jsdom не считает раскладку: подменяем getBoundingClientRect на заготовленные
 * прямоугольники по классам измеряемых элементов. Порядок проверок важен —
 * у подменю оба класса (menu + submenu).
 */
function mockLayout(layout: { menu: RectSpec; item: RectSpec; submenu: RectSpec }): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('canvas-context-menu__submenu')) return rectOf(layout.submenu)
    if (this.classList.contains('canvas-context-menu__item')) return rectOf(layout.item)
    if (this.classList.contains('canvas-context-menu')) return rectOf(layout.menu)
    return rectOf({ left: 0, top: 0, width: 0, height: 0 })
  })
}

function mountOpenAt(x: number, y: number): VueWrapper {
  wrapper = mount(ContextMenu, {
    props: { open: true, x, y, items: buildItems(vi.fn()) },
    global: { plugins: [createTestI18n()] },
  })
  return wrapper
}

describe('ContextMenu viewport clamping', () => {
  it('clamps the root menu by its measured size, not the hardcoded estimate', async () => {
    // jsdom-вьюпорт 1024×768, меню реально 320×200: оценка 260×360 дала бы
    // left 756 / top 400, факт — 1024 − 8 − 320 = 696 и 768 − 8 − 200 = 560.
    mockLayout({
      menu: { left: 1000, top: 700, width: 320, height: 200 },
      item: { left: 1004, top: 704, width: 312, height: 33 },
      submenu: { left: 1312, top: 695, width: 220, height: 150 },
    })
    mountOpenAt(1000, 700)
    await flushPromises()

    const menu = rootMenu()
    expect(menu.style.left).toBe('696px')
    expect(menu.style.top).toBe('560px')
  })

  it('flips the submenu to the left when it would overflow the right edge', async () => {
    mockLayout({
      menu: { left: 640, top: 100, width: 260, height: 200 },
      item: { left: 644, top: 140, width: 252, height: 33 },
      submenu: { left: 892, top: 135, width: 220, height: 150 },
    })
    mountOpenAt(640, 100)
    await flushPromises()

    const submenu = await openSubmenu(rootMenu())
    // Вправо не влезает: 892 + 220 = 1112 > 1024 − 8 → флип: 644 + 4 − 220
    // = 428, относительно родителя (644) = −216px.
    expect(submenu.style.left).toBe('-216px')
  })

  it('shifts the submenu up when it would overflow the bottom edge', async () => {
    mockLayout({
      menu: { left: 400, top: 660, width: 260, height: 108 },
      item: { left: 404, top: 700, width: 252, height: 33 },
      submenu: { left: 652, top: 695, width: 220, height: 320 },
    })
    mountOpenAt(400, 660)
    await flushPromises()

    const submenu = await openSubmenu(rootMenu())
    // 695 + 320 = 1015 > 768 − 8 → поднимаем на 768 − 8 − 320 = 440,
    // относительно родителя (700) = −260px.
    expect(submenu.style.top).toBe('-260px')
  })

  it('caps the submenu height when the screen is shorter than the list', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 300, configurable: true, writable: true })
    mockLayout({
      menu: { left: 400, top: 100, width: 260, height: 100 },
      item: { left: 404, top: 100, width: 252, height: 33 },
      submenu: { left: 652, top: 95, width: 220, height: 320 },
    })
    mountOpenAt(400, 100)
    await flushPromises()

    const submenu = await openSubmenu(rootMenu())
    // Сдвигом и флипом не влезает (95 + 320 > 300 − 8): высота режется до
    // 300 − 16 = 284, верх прижимается к EDGE (8 − 100 = −92px от родителя).
    expect(submenu.style.top).toBe('-92px')
    expect(submenu.style.maxHeight).toBe('284px')
  })
})
