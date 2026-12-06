// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useContextMenu } from '@/composables/useContextMenu'

function makeMenu(): { menu: HTMLElement; inner: HTMLElement } {
  const menu = document.createElement('div')
  const inner = document.createElement('div')
  menu.appendChild(inner)
  document.body.appendChild(menu)
  return { menu, inner }
}

describe('useContextMenu', () => {
  it('scroll inside the menu does not close it', async () => {
    const { menu, inner } = makeMenu()
    const contextMenu = useContextMenu()
    contextMenu.menuEl.value = menu
    contextMenu.state.open = true
    await nextTick()

    // Scroll of a nested submenu (target is inside menuEl) must be ignored.
    inner.dispatchEvent(new Event('scroll'))
    expect(contextMenu.state.open).toBe(true)

    // Scroll of the page behind the menu still closes it.
    document.body.dispatchEvent(new Event('scroll'))
    expect(contextMenu.state.open).toBe(false)

    document.body.removeChild(menu)
  })

  it('pointerdown outside the menu closes it', async () => {
    const { menu } = makeMenu()
    const contextMenu = useContextMenu()
    contextMenu.menuEl.value = menu
    contextMenu.state.open = true
    await nextTick()

    menu.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(contextMenu.state.open).toBe(true)

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(contextMenu.state.open).toBe(false)

    document.body.removeChild(menu)
  })
})
