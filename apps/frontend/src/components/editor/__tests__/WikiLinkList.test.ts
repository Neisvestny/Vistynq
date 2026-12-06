// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- TODO(R33): тестовая фикстура использует any для простоты мокирования */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import WikiLinkList from '../WikiLinkList.vue'
import { createTestI18n } from '@/test/i18n'

function mountList(items: any[], command?: (item: any) => void) {
  const commandFn = command ?? vi.fn()
  const wrapper = mount(WikiLinkList, {
    props: { items, command: commandFn },
    global: {
      plugins: [createTestI18n('ru')],
    },
  })
  return { wrapper, commandFn }
}

describe('WikiLinkList', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const baseItems = [
    { id: 'n1', title: 'Заметка 1' },
    { id: 'n2', title: 'Заметка 2' },
    { id: 'n3', title: 'Заметка 3' },
  ]

  function keyDown(wrapper: any, key: string) {
    const exposed = wrapper.vm as any
    return exposed.onKeyDown({ key } as KeyboardEvent)
  }

  it('вызывает command с элементом при mousedown (клик)', () => {
    const { wrapper, commandFn } = mountList(baseItems)
    const buttons = wrapper.findAll('.wiki-link-list__item')
    buttons[1].trigger('mousedown', { button: 0 })
    expect(commandFn).toHaveBeenCalledTimes(1)
    expect(commandFn).toHaveBeenCalledWith({ id: 'n2', title: 'Заметка 2' })
  })

  it('вызывает command с элементом при click (дубль mousedown)', () => {
    const { wrapper, commandFn } = mountList(baseItems)
    const buttons = wrapper.findAll('.wiki-link-list__item')
    buttons[1].trigger('click')
    expect(commandFn).toHaveBeenCalledTimes(1)
    expect(commandFn).toHaveBeenCalledWith({ id: 'n2', title: 'Заметка 2' })
  })

  it('не выбрасывает ошибку, если command не функция', () => {
    const wrapper = mount(WikiLinkList, {
      props: { items: baseItems, command: undefined as any },
      global: {
        plugins: [createTestI18n('ru')],
      },
    })
    const buttons = wrapper.findAll('.wiki-link-list__item')
    expect(() => buttons[0].trigger('mousedown', { button: 0 })).not.toThrow()
  })

  it('клик на пустую область списка не вызывает command (останавливает распространение)', () => {
    const { wrapper, commandFn } = mountList(baseItems)
    const root = wrapper.find('.wiki-link-list')
    root.trigger('mousedown', { button: 0 })
    expect(commandFn).not.toHaveBeenCalled()
  })

  it('mouseenter на элементе перемещает выделение на него', () => {
    const { wrapper } = mountList(baseItems)
    const exposed = wrapper.vm as any
    expect(exposed.selectedIndex).toBe(0)
    const buttons = wrapper.findAll('.wiki-link-list__item')
    buttons[2].trigger('mouseenter')
    expect(exposed.selectedIndex).toBe(2)
  })

  it('mouseleave сбрасывает выделение на первый элемент', () => {
    const { wrapper } = mountList(baseItems)
    const exposed = wrapper.vm as any
    exposed.selectedIndex = 2
    wrapper.find('.wiki-link-list').trigger('mouseleave')
    expect(exposed.selectedIndex).toBe(0)
  })

  it('клавиша ArrowDown перемещает выделение на следующий элемент', () => {
    const { wrapper } = mountList(baseItems)
    const exposed = wrapper.vm as any
    expect(exposed.selectedIndex).toBe(0)
    keyDown(wrapper, 'ArrowDown')
    expect(exposed.selectedIndex).toBe(1)
  })

  it('клавиша ArrowUp перемещает выделение на предыдущий элемент (циклично)', () => {
    const { wrapper } = mountList(baseItems)
    const exposed = wrapper.vm as any
    keyDown(wrapper, 'ArrowUp')
    expect(exposed.selectedIndex).toBe(2)
  })

  it('клавиша Enter вызывает command с выделенным элементом и возвращает true', () => {
    const { wrapper, commandFn } = mountList(baseItems)
    const exposed = wrapper.vm as any
    exposed.selectedIndex = 1
    const result = keyDown(wrapper, 'Enter')
    expect(result).toBe(true)
    expect(commandFn).toHaveBeenCalledWith({ id: 'n2', title: 'Заметка 2' })
  })

  it('клавиша Tab вызывает command с выделенным элементом и возвращает true', () => {
    const { wrapper, commandFn } = mountList(baseItems)
    const exposed = wrapper.vm as any
    exposed.selectedIndex = 2
    const result = keyDown(wrapper, 'Tab')
    expect(result).toBe(true)
    expect(commandFn).toHaveBeenCalledWith({ id: 'n3', title: 'Заметка 3' })
  })

  it('Tab не вызывает command, когда элементов нет (но поглощает событие)', () => {
    const { wrapper, commandFn } = mountList([])
    const result = keyDown(wrapper, 'Tab')
    expect(result).toBe(true)
    expect(commandFn).not.toHaveBeenCalled()
  })

  it('неизвестная клавиша возвращает false и не вызывает command', () => {
    const { wrapper, commandFn } = mountList(baseItems)
    const exposed = wrapper.vm as any
    exposed.selectedIndex = 1
    const result = keyDown(wrapper, 'Escape')
    expect(result).toBe(false)
    expect(commandFn).not.toHaveBeenCalled()
  })

  it('показывает пустое состояние, когда элементов нет', () => {
    const { wrapper } = mountList([])
    expect(wrapper.find('.wiki-link-list__empty').exists()).toBe(true)
    expect(wrapper.findAll('.wiki-link-list__item').length).toBe(0)
  })
})
