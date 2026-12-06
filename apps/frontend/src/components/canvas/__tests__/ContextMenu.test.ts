// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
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
  await nextTick()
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
