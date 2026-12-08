// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, ref, watch } from 'vue'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { TooltipProvider } from 'reka-ui'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createTestI18n } from '@/test/i18n'
import { useNotesStore } from '@/stores/notes'
import ImportanceFilter from '../ImportanceFilter.vue'

let pinia: Pinia

// Порталы и attachTo-хосты иначе переживают тест и уводят activeElement следующего.
enableAutoUnmount(afterEach)

/** UiTooltip требует TooltipProvider (в приложении — App.vue).
 *  Хост держит локальную копию v-model: без неё emit('update:open') никуда
 *  не ведёт (props.open от test-utils не меняется) и панель не размонтируется. */
const Host = defineComponent({
  name: 'ImportanceFilterHost',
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
            h(ImportanceFilter, {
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

function mountFilter(): VueWrapper {
  return mount(Host, {
    props: { open: true },
    global: { plugins: [pinia, createTestI18n()] },
  }).findComponent(ImportanceFilter)
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useNotesStore()
})

describe('ImportanceFilter: кнопка «Сбросить»', () => {
  it('неактивна, пока все важности выбраны', async () => {
    const wrapper = mountFilter()
    await flushPromises()

    const reset = wrapper.find<HTMLButtonElement>('.importance-filter__reset')
    expect(reset.exists()).toBe(true)
    expect(reset.element.disabled).toBe(true)
  })

  it('активна после снятия уровня и снова неактивна после сброса', async () => {
    const notes = useNotesStore()
    const wrapper = mountFilter()
    await flushPromises()

    const reset = wrapper.find<HTMLButtonElement>('.importance-filter__reset')

    notes.setImportanceEnabled(3, false)
    await flushPromises()
    expect(reset.element.disabled).toBe(false)

    await reset.trigger('click')
    await flushPromises()
    expect(notes.importanceFilter[3]).toBe(true)
    expect(reset.element.disabled).toBe(true)
  })

  it('активна, пока отмечены галочки тегов (сброс их тоже снимает)', async () => {
    const notes = useNotesStore()
    const wrapper = mountFilter()
    await flushPromises()

    const reset = wrapper.find<HTMLButtonElement>('.importance-filter__reset')
    notes.toggleHighlightTag('vazhnoe')
    await flushPromises()
    expect(reset.element.disabled).toBe(false)

    await reset.trigger('click')
    await flushPromises()
    expect(notes.highlightTagNames).toEqual([])
    expect(reset.element.disabled).toBe(true)
  })
})

describe('ImportanceFilter: фокус при открытии', () => {
  /** attachTo: jsdom ставит activeElement только для элементов в document. */
  function mountAttached(): VueWrapper {
    return mount(Host, {
      props: { open: false },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
  }

  it('фокус уходит в панель на первый активный элемент, а не на неактивный «Сбросить»', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    const panel = host.find('.importance-filter')
    expect(panel.exists()).toBe(true)
    // «Сбросить» отключена по умолчанию: раньше .focus() на ней был no-op
    // и фокус оставался на триггере — вне панели.
    expect(document.activeElement).not.toBe(host.find('.importance-filter__reset').element)
    expect(panel.element.contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.tagName).toBe('INPUT')
  })

  it('после закрытия фокус возвращается на кнопку-триггер', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    host
      .find('.importance-filter')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(host.find('.importance-filter').exists()).toBe(false)
    expect(document.activeElement).toBe(host.find('.canvas-popover__trigger button').element)
  })
})

describe('ImportanceFilter: Esc закрывает панель', () => {
  function mountAttached(): VueWrapper {
    return mount(Host, {
      props: { open: false },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
  }

  it('Esc с фокусом на кнопке-триггере (вне панели) закрывает панель', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    const trigger = host.find('.canvas-popover__trigger button')
    trigger.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(host.find('.importance-filter').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('Esc с фокусом в панели закрывает панель', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()

    host.find<HTMLInputElement>('.importance-filter__list input').element.focus()
    host
      .find('.importance-filter')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(host.find('.importance-filter').exists()).toBe(false)
  })

  it('закрытое меню Esc не трогает (обработчик ранний выход)', async () => {
    const host = mountAttached()
    await host.setProps({ open: true })
    await flushPromises()
    host
      .find('.importance-filter')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(host.find('.importance-filter').exists()).toBe(false)

    // Повторный Esc — ранний выход, ничего не падает.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(host.find('.importance-filter').exists()).toBe(false)
  })
})
