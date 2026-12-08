// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, watch } from 'vue'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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

function canvas(myRole: 'owner' | 'editor' | 'viewer' = 'editor'): Canvas {
  return {
    id: 'c-1',
    title: 'Test',
    ownerId: 'u-1',
    access: { level: 'private', myRole, publicSlug: null },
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

// Порталы UiDropdownMenu (меню удаления) иначе переживают тест и уводят
// focus-guard'ом activeElement следующего.
enableAutoUnmount(afterEach)

/** UiTooltip требует TooltipProvider (в приложении — App.vue).
 *  Хост держит локальную копию v-model: без неё emit('update:open') никуда
 *  не ведёт (props.open от test-utils не меняется) и панель не размонтируется. */
const TagMenuHost = defineComponent({
  name: 'TagMenuHost',
  inheritAttrs: false,
  props: { open: { type: Boolean, default: false } },
  setup(props, { attrs }) {
    const local = ref(props.open)
    watch(
      () => props.open,
      (value) => {
        local.value = value
      }
    )
    return () =>
      h(
        TooltipProvider,
        { delayDuration: 400 },
        {
          default: () =>
            h(TagMenu, {
              ...attrs,
              open: local.value,
              'onUpdate:open': (value: boolean) => {
                local.value = value
              },
            }),
        }
      )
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
  vi.mocked(tagsApi.update).mockReset()
})

describe('TagMenu: строка тега', () => {
  it('имя — всегда инпут, отдельной кнопки «Переименовать» нет', () => {
    const wrapper = mountTagMenu()

    expect(wrapper.find('.tag-menu__name-input').exists()).toBe(true)
    expect(wrapper.find('.tag-menu__name-input').attributes('data-tag-id')).toBe(TAG.id)
    expect(wrapper.find('.tag-menu__count').exists()).toBe(true)
    expect(wrapper.find('.tag-menu__count').text()).toBe('2')
    // Кнопка-карандаш удалена: фокус в инпуте и есть режим редактирования.
    expect(wrapper.find('button[data-action="rename"]').exists()).toBe(false)
  })

  it('Enter сохраняет переименование и выходит из фокуса инпута', async () => {
    vi.mocked(tagsApi.update).mockResolvedValue({ ...TAG, name: 'novoe' })
    const wrapper = mountTagMenu()

    const input = wrapper.find<HTMLInputElement>('.tag-menu__name-input')
    await input.trigger('focus')
    await input.setValue('novoe')
    const blurSpy = vi.spyOn(input.element, 'blur')
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()

    // Выход из фокуса — коммит идёт через onNameEnter, запрос ровно один.
    expect(blurSpy).toHaveBeenCalledTimes(1)
    expect(tagsApi.update).toHaveBeenCalledTimes(1)
    expect(tagsApi.update).toHaveBeenCalledWith(TAG.id, { name: 'novoe' })
    expect(useCanvasStore().tags[0]?.name).toBe('novoe')
    expect(wrapper.find('.tag-menu__name-input').element.value).toBe('novoe')
  })

  it('Esc откатывает изменённое имя в инпуте', async () => {
    const wrapper = mountTagMenu()

    const input = wrapper.find<HTMLInputElement>('.tag-menu__name-input')
    await input.trigger('focus')
    await input.setValue('drugoe')
    await input.trigger('keydown', { key: 'Escape' })

    expect(input.element.value).toBe(TAG.name)
    expect(wrapper.find('.tag-menu').exists()).toBe(true)
  })

  it('галочка тега отмечает его в highlightTagNames стора', async () => {
    const wrapper = mountTagMenu()
    const notes = useNotesStore()

    const check = wrapper.find<HTMLInputElement>('.tag-menu__check')
    expect(check.exists()).toBe(true)
    expect(check.element.checked).toBe(false)

    await check.setValue(true)
    expect(notes.highlightTagNames).toEqual([TAG.name])

    await check.setValue(false)
    expect(notes.highlightTagNames).toEqual([])
  })

  it('цветовая точка рендерится с цветом тега после галочки', () => {
    const wrapper = mountTagMenu()

    const dot = wrapper.find('.tag-menu__dot')
    expect(dot.exists()).toBe(true)
    // jsdom нормализует hex → rgb при сериализации style.
    expect(dot.element.style.backgroundColor).toBe('rgb(255, 0, 0)')

    // Порядок в строке: галочка → цвет → имя.
    const row = wrapper.find('.tag-menu__row')
    expect(row.find('.tag-menu__check').exists()).toBe(true)
    expect(row.find('.tag-menu__dot').exists()).toBe(true)
    expect(row.find('.tag-menu__name-input').exists()).toBe(true)
  })

  it('кнопка «Сбросить» снимает все галочки подсветки', async () => {
    const wrapper = mountTagMenu()
    const notes = useNotesStore()

    await wrapper.find('.tag-menu__check').setValue(true)
    expect(notes.highlightTagNames).toEqual([TAG.name])

    await wrapper.find('.tag-menu__reset').trigger('click')
    expect(notes.highlightTagNames).toEqual([])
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

    const cancel = Array.from(document.querySelectorAll('.ui-menu__item')).find(
      (el) => el.textContent?.trim() === 'Отмена'
    )
    expect(cancel).toBeTruthy()

    ;(cancel as HTMLElement).click()
    await flushPromises()

    expect(tagsApi.remove).not.toHaveBeenCalled()
    expect(useCanvasStore().tags).toHaveLength(1)
  })

  it('кнопки подтверждения лежат в одну строку', async () => {
    const wrapper = mountTagMenu()

    await wrapper.find('[data-action="delete"]').trigger('click')
    await flushPromises()

    const menu = document.querySelector('.ui-menu__content')
    expect(menu?.classList.contains('ui-menu__content--row')).toBe(true)
  })
})

describe('TagMenu: read-only канвас (viewer)', () => {
  beforeEach(() => {
    useCanvasStore().canvas = canvas('viewer')
  })

  it('кнопки «Цвет» и «Удалить» не рендерятся', () => {
    const wrapper = mountTagMenu()

    expect(wrapper.find('[data-action="palette"]').exists()).toBe(false)
    expect(wrapper.find('[data-action="delete"]').exists()).toBe(false)
    expect(wrapper.find('.tag-menu__row-actions').exists()).toBe(false)
  })

  it('имя — простой текстовый тег, а не инпут', () => {
    const wrapper = mountTagMenu()

    const name = wrapper.find('.tag-menu__name')
    expect(name.exists()).toBe(true)
    expect(name.element.tagName).toBe('SPAN')
    expect(name.text()).toBe(TAG.name)
    expect(name.attributes('data-tag-id')).toBe(TAG.id)
    expect(wrapper.find('.tag-menu__name-input').exists()).toBe(false)
    // Палитра и счётчик на месте.
    expect(wrapper.find('.tag-menu__dot').exists()).toBe(true)
    expect(wrapper.find('.tag-menu__count').text()).toBe('2')
  })

  it('кнопки «Создать» нет', () => {
    const wrapper = mountTagMenu()

    expect(wrapper.find('.tag-menu__create').exists()).toBe(false)
  })

  it('галочка-подсветка и «Сбросить» работают', async () => {
    const wrapper = mountTagMenu()
    const notes = useNotesStore()

    await wrapper.find<HTMLInputElement>('.tag-menu__check').setValue(true)
    expect(notes.highlightTagNames).toEqual([TAG.name])

    await wrapper.find('.tag-menu__reset').trigger('click')
    expect(notes.highlightTagNames).toEqual([])
  })

  it('при открытии фокус уходит в панель на первый активный элемент', async () => {
    // attachTo: jsdom ставит activeElement только для элементов в document.
    const host = mount(TagMenuHost, {
      props: { open: false },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
    const wrapper = host.findComponent(TagMenu)
    await host.setProps({ open: true })
    await flushPromises()

    const panel = wrapper.find('.tag-menu').element
    // «Сбросить» disabled по умолчанию, иконок-кнопок нет — раньше фокус
    // оставался на триггере (вне панели) и Esc не закрывал меню.
    expect(document.activeElement).toBe(wrapper.find('.tag-menu__check').element)
    expect(panel.contains(document.activeElement)).toBe(true)
  })
})

describe('TagMenu: Esc закрывает панель', () => {
  /** attachTo: jsdom ставит activeElement только для элементов в document. */
  function mountAttached(): VueWrapper {
    return mount(TagMenuHost, {
      props: { open: false },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
  }

  it('Esc с фокусом на кнопке-триггере (вне панели) закрывает панель и возвращает фокус', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    const trigger = host.find('.canvas-popover__trigger button')
    trigger.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(host.find('.tag-menu').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('Esc в портале меню подтверждения удаления панель тегов не закрывает', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    await host.find('[data-action="delete"]').trigger('click')
    await flushPromises()
    const menu = document.querySelector('.ui-menu__content')
    expect(menu).not.toBeNull()

    menu!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    // reka-ui закрывает свой дропдаун, панель тегов остаётся.
    expect(host.find('.tag-menu').exists()).toBe(true)
  })

  it('Esc сначала закрывает палитру, затем панель тегов', async () => {
    // jsdom не реализует scrollIntoView (вызывается при открытии палитры).
    Element.prototype.scrollIntoView = vi.fn()
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    await host.find('[data-action="palette"]').trigger('click')
    await flushPromises()
    expect(host.find('.tag-menu__palette').exists()).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(host.find('.tag-menu__palette').exists()).toBe(false)
    expect(host.find('.tag-menu').exists()).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(host.find('.tag-menu').exists()).toBe(false)
  })
})
