// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { NodeResizeControl } from '@vue-flow/node-resizer'
import { createTestI18n } from '@/test/i18n'
import NoteNode, { type NoteNodeData } from '../NoteNode.vue'

function makeData(partial: Partial<NoteNodeData> = {}): NoteNodeData {
  return {
    title: 'Заметка',
    importance: 3,
    tags: [],
    tagColors: {},
    ...partial,
  }
}

function mountNode(partial: Partial<NoteNodeData> = {}, props: Record<string, unknown> = {}) {
  return mount(NoteNode, {
    props: { id: 'n1', data: makeData(partial), ...props },
    global: { plugins: [createTestI18n()] },
  })
}

describe('NoteNode resize handles (как рамка выделения в Пейнте)', () => {
  it('без прав на ресайз хэндлы не показываются никогда', async () => {
    const wrapper = mountNode({ canMove: false }, { selected: true })
    await wrapper.trigger('mouseenter')

    expect(wrapper.findAll('.vue-flow__resize-control')).toHaveLength(0)
  })

  it('наведение само по себе не показывает хэндлы — только клик/ресайз', async () => {
    const wrapper = mountNode({ canMove: true })
    await wrapper.trigger('mouseenter')

    expect(wrapper.findAll('.vue-flow__resize-control')).toHaveLength(0)
    expect(wrapper.classes()).not.toContain('note-node--resize-frame')
  })

  it('по выделению кликом — 8 хэндлов (4 угла + середины сторон) и рамка', () => {
    const wrapper = mountNode({ canMove: true }, { selected: true })

    const handles = wrapper.findAll('.vue-flow__resize-control')
    expect(handles).toHaveLength(8)
    expect(handles.every((h) => h.classes().includes('handle'))).toBe(true)
    expect(wrapper.classes()).toContain('note-node--resize-frame')
  })

  it('после снятия выделения хэндлы и рамка исчезают', async () => {
    const wrapper = mountNode({ canMove: true }, { selected: true })
    expect(wrapper.findAll('.vue-flow__resize-control')).toHaveLength(8)

    await wrapper.setProps({ selected: false })
    expect(wrapper.findAll('.vue-flow__resize-control')).toHaveLength(0)
    expect(wrapper.classes()).not.toContain('note-node--resize-frame')
  })

  it('каждый хэндл получает node-id ноды: без него d3-drag не стартует', () => {
    const wrapper = mountNode({ canMove: true }, { selected: true })

    const controls = wrapper.findAllComponents(NodeResizeControl)
    expect(controls).toHaveLength(8)
    expect(controls.every((c) => c.props('nodeId') === 'n1')).toBe(true)
  })

  it('во время жеста ресайза хэндлы остаются видимыми, даже без выделения', async () => {
    const wrapper = mountNode({ canMove: true }, { resizing: true })
    await wrapper.trigger('mouseenter')
    await wrapper.trigger('mouseleave')

    expect(wrapper.findAll('.vue-flow__resize-control')).toHaveLength(8)
  })

  it('resize-end клампит ширину 60..400 и высоту 60..400', async () => {
    const wrapper = mountNode({ canMove: true }, { selected: true })
    const control = wrapper.findComponent(NodeResizeControl)
    expect(control.exists()).toBe(true)

    await control.vm.$emit('resize-end', {
      params: { width: 5000, height: 3, x: 10, y: 20 },
    })

    expect(wrapper.emitted('resize-end')?.[0]?.[0]).toEqual({
      id: 'n1',
      width: 400,
      height: 60,
      x: 10,
      y: 20,
    })
  })

  it('во время жеста ресайза бокс переходит в режим note-node--resizing', async () => {
    const wrapper = mountNode({ canMove: true }, { selected: true })
    expect(wrapper.classes()).not.toContain('note-node--resizing')

    await wrapper.setProps({ resizing: true })
    expect(wrapper.classes()).toContain('note-node--resizing')

    await wrapper.setProps({ resizing: false })
    expect(wrapper.classes()).not.toContain('note-node--resizing')
  })

  it('карточка тегов во время ресайза скрыта вместе с текстом', async () => {
    const wrapper = mountNode({ canMove: true, tags: ['alpha'] }, { selected: true })
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(true)

    await wrapper.setProps({ resizing: true })
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(false)

    await wrapper.setProps({ resizing: false })
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(true)
  })
})

describe('NoteNode теги: точки по верхнему краю и карточка', () => {
  it('вместо чипов — точка на каждый тег, цвет берётся из tagColors', () => {
    const wrapper = mountNode({
      tags: ['alpha', 'beta'],
      tagColors: { alpha: '#ff0000' },
    })

    const dots = wrapper.findAll('.note-node__dot')
    expect(dots).toHaveLength(2)
    // jsdom нормализует hex → rgb
    expect(dots[0].attributes('style')).toContain('rgb(255, 0, 0)')
    // цвета нет — акцент по умолчанию
    expect(dots[1].attributes('style')).toContain('var(--color-accent)')
    // старые чипы не рендерятся
    expect(wrapper.find('.note-node__tags').exists()).toBe(false)
  })

  it('карточка тегов появляется при выделении', async () => {
    const wrapper = mountNode({ tags: ['alpha', 'beta'] })
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(false)

    await wrapper.setProps({ selected: true })
    const card = wrapper.find('.note-node__tag-card')
    expect(card.exists()).toBe(true)
    // Лэйбл «ТЕГИ» убран — только список (aria-label на <ul>).
    expect(card.find('.note-node__tag-card-title').exists()).toBe(false)
    expect(card.find('ul').attributes('aria-label')).toBeTruthy()
    expect(card.text()).toContain('alpha')
    expect(card.text()).toContain('beta')
    // при наличии места карточка справа (без переворота)
    expect(card.classes()).not.toContain('note-node__tag-card--left')
    expect(wrapper.classes()).toContain('note-node--tag-card-open')
  })

  it('если справа от заметки нет места — карточка открывается слева', async () => {
    const wrapper = mountNode({ tags: ['alpha'] })
    // Заметка у правого края экрана (innerWidth в jsdom = 1024).
    ;(wrapper.element as HTMLElement).getBoundingClientRect = () =>
      ({
        right: 1100,
        left: 880,
        width: 220,
        x: 880,
        top: 0,
        bottom: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect

    await wrapper.setProps({ selected: true })
    await flushPromises()

    expect(wrapper.find('.note-node__tag-card').classes()).toContain('note-node__tag-card--left')
  })

  it('в read-only (canMove=false) карточка открывается по наведению', async () => {
    const wrapper = mountNode({ tags: ['alpha'], canMove: false })
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(false)

    await wrapper.trigger('mouseenter')
    expect(wrapper.find('.note-node__tag-card').text()).toContain('alpha')

    await wrapper.trigger('mouseleave')
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(false)
  })

  it('у редактируемой заметки hover не открывает карточку — только выделение', async () => {
    const wrapper = mountNode({ tags: ['alpha'], canMove: true })

    await wrapper.trigger('mouseenter')
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(false)

    await wrapper.setProps({ selected: true })
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(true)
  })

  it('без тегов ни точек, ни карточки', () => {
    const wrapper = mountNode({ tags: [] }, { selected: true })

    expect(wrapper.find('.note-node__dots').exists()).toBe(false)
    expect(wrapper.find('.note-node__tag-card').exists()).toBe(false)
  })
})

describe('NoteNode динамический кегль заголовка', () => {
  /** Мокаем макет: jsdom не считает layout, замер высоты подменяем. */
  function stubLayout(
    wrapper: ReturnType<typeof mountNode>,
    availH: number,
    heightAt: (size: number) => number
  ) {
    const content = wrapper.find('.note-node__content').element as HTMLElement
    const title = wrapper.find('.note-node__title').element as HTMLElement
    Object.defineProperty(content, 'clientHeight', { configurable: true, get: () => availH })
    Object.defineProperty(content, 'clientWidth', { configurable: true, get: () => 380 })
    Object.defineProperty(title, 'offsetHeight', {
      configurable: true,
      get: () => heightAt(Number.parseFloat(title.style.fontSize || '14.4')),
    })
    return title
  }

  it('в фикс-высоте кегль растёт, пока текст влезает (без верхнего потолка)', async () => {
    const wrapper = mountNode()
    const title = stubLayout(wrapper, 200, (size) => Math.ceil(size * 1.35))

    await wrapper.setProps({ data: makeData({ fixedHeight: true }) })
    await flushPromises()

    const fontSize = Number.parseFloat(title.style.fontSize)
    // база 14.4 → максимум ~201/1.35 ≈ 148px: заполняет бокс
    expect(fontSize).toBeGreaterThan(100)
    expect(title.style.display).toBe('block')
    expect(title.style.webkitLineClamp).toBe('unset')
  })

  it('если текст не влезает и на минимуме (12px) — обрезка по строкам + …', async () => {
    const wrapper = mountNode()
    // Даже в 12px текст в 2 строки высотой больше бокса.
    const title = stubLayout(wrapper, 10, (size) => Math.ceil(size * 1.35 * 2))

    await wrapper.setProps({ data: makeData({ fixedHeight: true }) })
    await flushPromises()

    expect(title.style.fontSize).toBe('12px')
    // влезает 1 строка → line-clamp: 1 (плюс многоточие из CSS)
    expect(title.style.webkitLineClamp).toBe('1')
    // line-clamp требует display: -webkit-box из CSS
    expect(title.style.display).toBe('')
  })

  it('субпиксельный перерост не считается «влезающим» — иначе в боксе был бы скролл', async () => {
    const wrapper = mountNode()
    // Замер всегда на 0.5px выше бокса: раньше допуск 1px пускал его в «влезает».
    const title = stubLayout(wrapper, 100, () => 100.5)

    await wrapper.setProps({ data: makeData({ fixedHeight: true }) })
    await flushPromises()

    expect(title.style.fontSize).toBe('12px')
    expect(title.style.display).toBe('')
    expect(title.style.webkitLineClamp).toBe('6')
  })

  it('авто-высота: кегль базовый — размер заметки меняет только пользователь', async () => {
    const wrapper = mountNode()
    const title = stubLayout(wrapper, 400, () => 0)
    title.style.fontSize = '99px'

    await wrapper.setProps({ data: makeData({ title: 'Другое название' }) })
    await flushPromises()

    expect(title.style.fontSize).toBe('')
    expect(title.style.webkitLineClamp).toBe('')
  })

  it('заметка с бейджем (приват/архив) получает класс резерва угла', () => {
    expect(mountNode({ visibility: 'private' }).classes()).toContain('note-node--has-badges')
    expect(mountNode({ archived: true }).classes()).toContain('note-node--has-badges')
    expect(mountNode().classes()).not.toContain('note-node--has-badges')
  })
})

describe('NoteNode точки тегов: ряд и счётчик «+N»', () => {
  afterEach(() => vi.restoreAllMocks())

  /**
   * Мокаем замеры ряда (jsdom не считает layout): ряд шириной rowWidth,
   * точка dotWidth + gap, счётчик counterWidth (вне зависимости от числа).
   */
  function stubDotsLayout(opts: {
    rowWidth: number
    dotWidth: number
    gap: number
    counterWidth: number
  }) {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.classList.contains('note-node__dots') ? opts.rowWidth : 0
    })
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.classList.contains('note-node__dot')) return opts.dotWidth
      if (this.classList.contains('note-node__dots-more')) return opts.counterWidth
      return 0
    })
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.classList.contains('note-node__dot')) {
        const siblings = Array.from(this.parentElement?.children ?? [])
        return siblings.indexOf(this) * (opts.dotWidth + opts.gap)
      }
      return 0
    })
  }

  const SIX_TAGS = ['t1', 't2', 't3', 't4', 't5', 't6']

  /** v-show прячет через inline display: none (isVisible в jsdom ненадёжен). */
  function shown(d: { attributes: (name: string) => string | undefined }): boolean {
    return !d.attributes('style')?.includes('display: none')
  }

  it('все точки влезают — ни одного скрытия и никакого счётчика', async () => {
    stubDotsLayout({ rowWidth: 100, dotWidth: 7, gap: 3, counterWidth: 15 })
    const wrapper = mountNode({ tags: SIX_TAGS })
    await flushPromises()

    const dots = wrapper.findAll('.note-node__dots .note-node__dot')
    expect(dots).toHaveLength(6)
    expect(dots.every(shown)).toBe(true)
    expect(wrapper.find('.note-node__dots-more').exists()).toBe(false)
  })

  it('не влезает — хвост точек скрыт, вместо него «+N» (с местом под счётчик)', async () => {
    // avail=50, pitch=10: без счётчика влезло бы 5, но счётчик (15px)
    // откусывает ряд до 3 точек → скрыто 3.
    stubDotsLayout({ rowWidth: 50, dotWidth: 7, gap: 3, counterWidth: 15 })
    const wrapper = mountNode({ tags: SIX_TAGS })
    await flushPromises()

    const dots = wrapper.findAll('.note-node__dots .note-node__dot')
    expect(dots.filter(shown)).toHaveLength(3)
    const more = wrapper.find('.note-node__dots-more')
    expect(more.exists()).toBe(true)
    expect(more.text()).toBe('+3')
    // локализованный title через plural vue-i18n
    expect(more.attributes('title')).toBe('3 тега')
  })

  it('не влезает даже одна точка — только «+N»', async () => {
    stubDotsLayout({ rowWidth: 12, dotWidth: 7, gap: 3, counterWidth: 15 })
    const wrapper = mountNode({ tags: SIX_TAGS })
    await flushPromises()

    const dots = wrapper.findAll('.note-node__dots .note-node__dot')
    expect(dots.filter(shown)).toHaveLength(0)
    expect(wrapper.find('.note-node__dots-more').text()).toBe('+6')
  })

  it('счётчик пересчитывается при смене тегов заметки', async () => {
    stubDotsLayout({ rowWidth: 50, dotWidth: 7, gap: 3, counterWidth: 15 })
    const wrapper = mountNode({ tags: SIX_TAGS })
    await flushPromises()
    expect(wrapper.find('.note-node__dots-more').text()).toBe('+3')

    await wrapper.setProps({ data: makeData({ tags: [...SIX_TAGS, 't7'] }) })
    await flushPromises()
    expect(wrapper.find('.note-node__dots-more').text()).toBe('+4')
  })

  it('без измеримого layout (jsdom) — все точки видимы, счётчика нет', async () => {
    const wrapper = mountNode({ tags: SIX_TAGS })
    await flushPromises()

    const dots = wrapper.findAll('.note-node__dots .note-node__dot')
    expect(dots.every(shown)).toBe(true)
    expect(wrapper.find('.note-node__dots-more').exists()).toBe(false)
  })
})
