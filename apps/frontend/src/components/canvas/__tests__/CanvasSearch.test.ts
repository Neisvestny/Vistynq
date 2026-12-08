// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- TODO(R33): тестовая фикстура использует any для простоты мокирования */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import CanvasSearch from '../CanvasSearch.vue'
import type { SearchHit } from '@/api/types'
import { createTestI18n } from '@/test/i18n'

const baseHits: SearchHit[] = [
  { id: 'n1', title: 'Заметка 1', importance: 3, matchedTag: null },
  { id: 'n2', title: 'Заметка 2', importance: 1, matchedTag: 'tag' },
  { id: 'n3', title: 'Заметка 3', importance: 5, matchedTag: null },
]

function makeHit(id: string, title = `Заметка ${id}`): SearchHit {
  return { id, title, importance: 3, matchedTag: null }
}

function mountSearch(searchFn: (q: string) => Promise<SearchHit[]>) {
  const wrapper = mount(CanvasSearch, {
    props: { canvasId: 'c1', searchFn },
    global: { plugins: [createTestI18n('ru')] },
    attachTo: document.body,
  })
  return wrapper
}

async function typeQuery(wrapper: VueWrapper<any>, value: string) {
  const input = wrapper.find('input.canvas-search__input')
  await input.setValue(value)
  // Дебаунс 300мс → продвигаем таймеры и ждём промис searchFn.
  await vi.advanceTimersByTimeAsync(300)
  await nextTick()
}

function keyDown(wrapper: VueWrapper<any>, key: string) {
  return wrapper.find('input.canvas-search__input').trigger('keydown', { key })
}

function activeIndex(wrapper: VueWrapper<any>): number {
  return (wrapper.vm as any).activeIndex
}

describe('CanvasSearch: навигация стрелками', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // jsdom не реализует scrollIntoView — подсвечиваемый пункт скроллится в вид.
    Element.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('предвыбирает первый результат после выдачи', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    expect(wrapper.findAll('.canvas-search__item').length).toBe(3)
    expect(activeIndex(wrapper)).toBe(0)
    expect(wrapper.find('input').attributes('aria-activedescendant')).toBe(
      'canvas-search-option-n1'
    )
    expect(wrapper.find('#canvas-search-option-n1').attributes('aria-selected')).toBe('true')
    wrapper.unmount()
  })

  it('ArrowDown/ArrowUp двигают выделение циклически', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')

    await keyDown(wrapper, 'ArrowDown')
    expect(activeIndex(wrapper)).toBe(1)
    await keyDown(wrapper, 'ArrowDown')
    expect(activeIndex(wrapper)).toBe(2)
    await keyDown(wrapper, 'ArrowDown') // с конца — в начало
    expect(activeIndex(wrapper)).toBe(0)
    await keyDown(wrapper, 'ArrowUp') // с начала — в конец
    expect(activeIndex(wrapper)).toBe(2)
    expect(wrapper.find('#canvas-search-option-n3').attributes('aria-selected')).toBe('true')
    wrapper.unmount()
  })

  it('Enter выбирает предвыбранный первый результат без стрелок', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    expect(activeIndex(wrapper)).toBe(0)

    await keyDown(wrapper, 'Enter')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n1'])
    wrapper.unmount()
  })

  it('Enter выбирает пункт, подсвеченный стрелками', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    await keyDown(wrapper, 'ArrowDown')
    await keyDown(wrapper, 'ArrowDown')

    await keyDown(wrapper, 'Enter')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n3'])
    wrapper.unmount()
  })

  it('Tab выбирает подсвеченный пункт и предотвращает переход фокуса', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    await keyDown(wrapper, 'ArrowDown')

    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true })
    wrapper.find('input').element.dispatchEvent(event)
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(wrapper.emitted('select')?.[0]).toEqual(['n2'])
    wrapper.unmount()
  })

  it('Tab не выбирает ничего и не перехватывается, когда нет результатов', async () => {
    const wrapper = mountSearch(() => Promise.resolve([]))
    await typeQuery(wrapper, 'нет')
    expect(activeIndex(wrapper)).toBe(-1)

    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true })
    wrapper.find('input').element.dispatchEvent(event)
    await nextTick()

    expect(event.defaultPrevented).toBe(false)
    expect(wrapper.emitted('select')).toBeUndefined()
    wrapper.unmount()
  })

  it('сбрасывает выделение при очистке запроса', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    expect(activeIndex(wrapper)).toBe(0)

    await wrapper.find('input').setValue('')
    await nextTick()
    expect(activeIndex(wrapper)).toBe(-1)
    expect(wrapper.find('input').attributes('aria-activedescendant')).toBeUndefined()
    wrapper.unmount()
  })

  it('сбрасывает выделение на 0 при новой выдаче', async () => {
    let hits: SearchHit[] = baseHits
    const wrapper = mountSearch(() => Promise.resolve(hits))
    await typeQuery(wrapper, 'зам')
    await keyDown(wrapper, 'ArrowDown')
    expect(activeIndex(wrapper)).toBe(1)

    // Уточняем запрос: выдача короче, индекс не должен «висеть».
    hits = [makeHit('x1'), makeHit('x2')]
    await typeQuery(wrapper, 'заме')
    expect(wrapper.findAll('.canvas-search__item').length).toBe(2)
    expect(activeIndex(wrapper)).toBe(0)
    expect(wrapper.find('input').attributes('aria-activedescendant')).toBe(
      'canvas-search-option-x1'
    )
    wrapper.unmount()
  })

  it('закрывает список по Escape и снимает выделение', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(true)

    await keyDown(wrapper, 'Escape')
    expect(activeIndex(wrapper)).toBe(-1)
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(false)
    wrapper.unmount()
  })

  it('клик по пункту выбирает его и закрывает список', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')

    await wrapper.findAll('.canvas-search__result')[1].trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n2'])
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('CanvasSearch: подстановка названия выбранной заметки', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Element.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function inputValue(wrapper: VueWrapper<any>): string {
    return (wrapper.find('input').element as HTMLInputElement).value
  }

  it('Enter заполняет строку поиска названием заметки', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    await keyDown(wrapper, 'ArrowDown')
    await keyDown(wrapper, 'Enter')

    expect(inputValue(wrapper)).toBe('Заметка 2')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n2'])
    wrapper.unmount()
  })

  it('Tab заполняет строку поиска названием заметки', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')

    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true })
    wrapper.find('input').element.dispatchEvent(event)
    await nextTick()

    expect(inputValue(wrapper)).toBe('Заметка 1')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n1'])
    wrapper.unmount()
  })

  it('клик заполняет строку поиска названием заметки', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')

    await wrapper.findAll('.canvas-search__result')[2].trigger('click')
    expect(inputValue(wrapper)).toBe('Заметка 3')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n3'])
    wrapper.unmount()
  })

  it('после выбора список остаётся закрытым, а поиск не перезапускается', async () => {
    const searchFn = vi.fn((): Promise<SearchHit[]> => Promise.resolve(baseHits))
    const wrapper = mountSearch(searchFn)
    await typeQuery(wrapper, 'зам')
    expect(searchFn).toHaveBeenCalledTimes(1)

    await keyDown(wrapper, 'Enter')
    await nextTick()
    // Подстановка названия не должна открывать список и слать новый запрос.
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(false)
    expect(searchFn).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1000)
    expect(searchFn).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(false)
    wrapper.unmount()
  })

  it('после выбора фокус в поле снова открывает список с подставленным запросом', async () => {
    const wrapper = mountSearch(() => Promise.resolve(baseHits))
    await typeQuery(wrapper, 'зам')
    await keyDown(wrapper, 'Enter')
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(false)

    await wrapper.find('input').trigger('focus')
    expect(wrapper.find('.canvas-search__dropdown').exists()).toBe(true)
    wrapper.unmount()
  })

  it('заполняет id, когда у заметки нет названия', async () => {
    const hits: SearchHit[] = [{ id: 'n1', title: '', importance: 3, matchedTag: null }]
    const wrapper = mountSearch(() => Promise.resolve(hits))
    await typeQuery(wrapper, 'зам')
    await keyDown(wrapper, 'Enter')

    expect(inputValue(wrapper)).toBe('n1')
    expect(wrapper.emitted('select')?.[0]).toEqual(['n1'])
    wrapper.unmount()
  })
})
