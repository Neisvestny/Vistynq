// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { TooltipProvider } from 'reka-ui'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createTestI18n } from '@/test/i18n'
import { useNotesStore } from '@/stores/notes'
import ImportanceFilter from '../ImportanceFilter.vue'

let pinia: Pinia

/** UiTooltip требует TooltipProvider (в приложении — App.vue). */
const Host = defineComponent({
  name: 'ImportanceFilterHost',
  inheritAttrs: false,
  setup(_, { attrs }) {
    return () =>
      h(TooltipProvider, { delayDuration: 400 }, { default: () => h(ImportanceFilter, attrs) })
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
