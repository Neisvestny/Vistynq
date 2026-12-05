// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { TooltipProvider } from 'reka-ui'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createTestI18n } from '@/test/i18n'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'
import type { Canvas, GraphNode, Tag } from '@/api/types'
import { tagsApi } from '@/api/tags'
import TagMenu from '../TagMenu.vue'

vi.mock('@/api/tags', () => ({
  tagsApi: {
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}))

function canvas(): Canvas {
  return {
    id: 'c-1',
    title: 'Test',
    ownerId: 'u-1',
    access: { level: 'private', myRole: 'editor', publicSlug: null },
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function graphNode(id: string, tags: string[]): GraphNode {
  return {
    id,
    title: `Note ${id}`,
    importance: 3,
    isRelevant: true,
    visibility: 'private',
    x: 0,
    y: 0,
    width: 220,
    height: null,
    deletedAt: null,
    tags,
    authorId: 'u-1',
  }
}

const TAG: Tag = { id: 't1', name: 'vazhnoe', color: '#ff0000' }

let pinia: Pinia

/** UiTooltip требует TooltipProvider (в приложении — App.vue). */
const TagMenuHost = defineComponent({
  name: 'TagMenuHost',
  inheritAttrs: false,
  setup(_, { attrs }) {
    return () =>
      h(TooltipProvider, { delayDuration: 400 }, { default: () => h(TagMenu, attrs) })
  },
})

function mountTagMenu(props: Record<string, unknown> = {}): VueWrapper {
  return mount(TagMenuHost, {
    props: { open: true, ...props },
    global: { plugins: [pinia, createTestI18n()] },
  }).findComponent(TagMenu)
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  const c = useCanvasStore()
  const n = useNotesStore()
  c.canvas = canvas()
  c.tags = [TAG]
  c.edges = []
  // Две заметки с тегом — счётчик в строке показывает 2.
  n.setNodes([graphNode('n1', [TAG.name]), graphNode('n2', [TAG.name])])
  vi.mocked(tagsApi.remove).mockReset().mockResolvedValue(undefined)
})

describe('TagMenu: строка тега', () => {
  it('счётчик заметок виден, пока имя редактируется в инпуте', async () => {
    const wrapper = mountTagMenu()

    await wrapper.find('[data-action="rename"]').trigger('click')

    expect(wrapper.find('.tag-menu__name-input').exists()).toBe(true)
    expect(wrapper.find('.tag-menu__count').exists()).toBe(true)
    expect(wrapper.find('.tag-menu__count').text()).toBe('2')
  })
})

describe('TagMenu: меню удаления вместо window.confirm', () => {
  it('корзина открывает меню подтверждения в портале, панель тегов остаётся открытой', async () => {
    const wrapper = mountTagMenu()

    await wrapper.find('[data-action="delete"]').trigger('click')
    await flushPromises()

    const menu = document.querySelector('.ui-menu__content')
    expect(menu).not.toBeNull()
    expect(menu?.textContent).toContain('Тег будет удалён из 2 заметок')
    expect(wrapper.find('.tag-menu').exists()).toBe(true)
  })

  it('pointerdown по порталу меню (вне панели) не закрывает панель тегов', async () => {
    const wrapper = mountTagMenu()

    await wrapper.find('[data-action="delete"]').trigger('click')
    await flushPromises()
    const menu = document.querySelector('.ui-menu__content')
    expect(menu).not.toBeNull()

    menu!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('.tag-menu').exists()).toBe(true)
  })

  it('пункт «Удалить» вызывает tagsApi.remove и убирает тег из стора', async () => {
    const wrapper = mountTagMenu()

    await wrapper.find('[data-action="delete"]').trigger('click')
    await flushPromises()

    const item = Array.from(document.querySelectorAll('.ui-menu__item')).find((el) =>
      el.textContent?.trim().startsWith('Удалить')
    )
    expect(item).toBeTruthy()

    ;(item as HTMLElement).click()
    await flushPromises()

    expect(tagsApi.remove).toHaveBeenCalledWith(TAG.id)
    expect(useCanvasStore().tags).toHaveLength(0)
    expect(wrapper.find('.tag-menu').exists()).toBe(true)
  })

  it('пункт «Отмена» ничего не удаляет', async () => {
    const wrapper = mountTagMenu()

    await wrapper.find('[data-action="delete"]').trigger('click')
    await flushPromises()

    const cancel = Array.from(document.querySelectorAll('.ui-menu__item')).find((el) =>
      el.textContent?.trim() === 'Отмена'
    )
    expect(cancel).toBeTruthy()

    ;(cancel as HTMLElement).click()
    await flushPromises()

    expect(tagsApi.remove).not.toHaveBeenCalled()
    expect(useCanvasStore().tags).toHaveLength(1)
  })
})
