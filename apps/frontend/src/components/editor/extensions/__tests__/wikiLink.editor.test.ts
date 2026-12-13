// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- TODO(R33): Tiptap node view/editor internals are untyped in tests */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { mount } from '@vue/test-utils'
import type { LinkTargetStatus } from '@/api/notes'
import { createTestI18n } from '@/test/i18n'
import { handleWikiLinkChipClick, WikiLink } from '../WikiLink'
import WikiLinkChip from '../WikiLinkChip.vue'

const editors: Editor[] = []

function createEditor(content?: string): Editor {
  const editor = new Editor({
    extensions: [StarterKit, Markdown, WikiLink],
    content: content ?? '',
    contentType: content ? 'markdown' : undefined,
  })
  editors.push(editor)
  return editor
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy()
  }
})

describe('WikiLink editor integration', () => {
  it('parses wikilink markdown into wikiLink node', () => {
    const editor = createEditor('See [[note-1|Zametka 1]]')
    const json = editor.getJSON()
    const paragraph = json.content?.[0]
    const wikiNode = paragraph?.content?.find((n: any) => n.type === 'wikiLink')
    expect(wikiNode).toBeTruthy()
    expect(wikiNode?.attrs).toMatchObject({ noteId: 'note-1', label: 'Zametka 1' })
  })

  it('parses wikilink without label', () => {
    const editor = createEditor('[[note-1]]')
    const wikiNode = editor.getJSON().content?.[0]?.content?.find((n: any) => n.type === 'wikiLink')
    expect(wikiNode?.attrs).toMatchObject({ noteId: 'note-1', label: 'note-1' })
  })

  it('round-trips markdown with multiple wikilinks', () => {
    const md = 'Tekst [[id-1|Pervaya]] i [[id-2|Vtoraya]]\n'
    const editor = createEditor(md)
    expect(editor.getMarkdown()).toContain('[[id-1|Pervaya]]')
    expect(editor.getMarkdown()).toContain('[[id-2|Vtoraya]]')
  })

  it('setWikiLink command inserts node and serializes to markdown', () => {
    const editor = createEditor('')
    editor.commands.setWikiLink({ noteId: 'note-1', label: 'Zametka 1' })
    expect(editor.getMarkdown()).toContain('[[note-1|Zametka 1]]')
  })

  it('setWikiLink falls back label to noteId', () => {
    const editor = createEditor('')
    editor.commands.setWikiLink({ noteId: 'note-1', label: '' })
    expect(editor.getMarkdown()).toContain('[[note-1]]')
  })

  it('renders HTML with data attributes', () => {
    const editor = createEditor('[[note-1|Label]]')
    const html = editor.getHTML()
    expect(html).toContain('data-wikilink')
    expect(html).toContain('data-note-id="note-1"')
    expect(html).toContain('data-label="Label"')
  })

  it('parses HTML span[data-wikilink] back to wikiLink node', () => {
    const editor = createEditor('')
    editor.commands.setContent(
      '<p><span data-wikilink data-note-id="n1" data-label="L">[[L]]</span></p>',
      { contentType: 'html' }
    )
    const wikiNode = editor.getJSON().content?.[0]?.content?.find((n: any) => n.type === 'wikiLink')
    expect(wikiNode?.attrs).toMatchObject({ noteId: 'n1', label: 'L' })
  })
})

describe('WikiLink: клик по капсуле ставит курсор рядом', () => {
  interface ChipInfo {
    pos: number
    size: number
  }

  function chipAt(editor: Editor): ChipInfo | null {
    let found: ChipInfo | null = null
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'wikiLink') found = { pos, size: node.nodeSize }
    })
    return found
  }

  function wikiLinkCount(editor: Editor): number {
    let count = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'wikiLink') count += 1
    })
    return count
  }

  // jsdom без layout: подменяем rect капсулы (левая граница 100, ширина 60)
  function stubChipRect(editor: Editor): void {
    const el = document.createElement('span')
    el.getBoundingClientRect = () =>
      ({
        left: 100,
        width: 60,
        right: 160,
        top: 0,
        bottom: 20,
        x: 100,
        y: 0,
        height: 20,
        toJSON: () => ({}),
      }) as DOMRect
    vi.spyOn(editor.view, 'nodeDOM').mockReturnValue(el)
  }

  function clickAt(editor: Editor, clientX: number, init: MouseEventInit = {}): MouseEvent {
    return new MouseEvent('click', { clientX, bubbles: true, ...init })
  }

  it('клик по правой половине — курсор после капсулы, набор текста её не уничтожает', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    stubChipRect(editor)

    const handled = handleWikiLinkChipClick(
      editor.view,
      editor.state.doc.nodeAt(chip!.pos),
      chip!.pos,
      clickAt(editor, 140)
    )

    expect(handled).toBe(true)
    expect(editor.state.selection.empty).toBe(true)
    expect(editor.state.selection.from).toBe(chip!.pos + chip!.size)

    editor.commands.insertContent('XYZ')

    expect(wikiLinkCount(editor)).toBe(1)
    expect(editor.state.doc.textContent).toBe('См. XYZ')
  })

  it('клик по левой половине — курсор всё равно после капсулы, текст вставляется после неё', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    stubChipRect(editor)

    const handled = handleWikiLinkChipClick(
      editor.view,
      editor.state.doc.nodeAt(chip!.pos),
      chip!.pos,
      clickAt(editor, 110)
    )

    expect(handled).toBe(true)
    expect(editor.state.selection.empty).toBe(true)
    expect(editor.state.selection.from).toBe(chip!.pos + chip!.size)

    editor.commands.insertContent('ABC')

    expect(wikiLinkCount(editor)).toBe(1)
    expect(editor.state.doc.textContent).toBe('См. ABC')
  })

  it('Ctrl+клик не перехватывается — переход по ссылке остаётся за обработчиком редактора', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    stubChipRect(editor)
    editor.commands.setTextSelection(1)

    const handled = handleWikiLinkChipClick(
      editor.view,
      editor.state.doc.nodeAt(chip!.pos),
      chip!.pos,
      clickAt(editor, 140, { ctrlKey: true })
    )

    expect(handled).toBe(false)
    expect(editor.state.selection.from).toBe(1)
  })

  it('Shift+клик не перехватывается — расширение выделения остаётся за ProseMirror', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    stubChipRect(editor)
    editor.commands.setTextSelection(1)

    const handled = handleWikiLinkChipClick(
      editor.view,
      editor.state.doc.nodeAt(chip!.pos),
      chip!.pos,
      clickAt(editor, 140, { shiftKey: true })
    )

    expect(handled).toBe(false)
    expect(editor.state.selection.from).toBe(1)
  })

  it('read-only — клик не перехватывается', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    stubChipRect(editor)
    editor.setEditable(false)
    editor.commands.setTextSelection(1)

    const handled = handleWikiLinkChipClick(
      editor.view,
      editor.state.doc.nodeAt(chip!.pos),
      chip!.pos,
      clickAt(editor, 140)
    )

    expect(handled).toBe(false)
    expect(editor.state.selection.from).toBe(1)
  })

  it('клик не по капсуле не перехватывается', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(1)

    const textNode = editor.state.doc.firstChild?.firstChild
    const handled = handleWikiLinkChipClick(editor.view, textNode ?? null, 1, clickAt(editor, 140))

    expect(handled).toBe(false)
    expect(editor.state.selection.from).toBe(1)
  })

  it('обработчик подключён в цепочку handleClickOn редактора', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    stubChipRect(editor)

    const node = editor.state.doc.nodeAt(chip!.pos)
    const handled = editor.view.someProp('handleClickOn', (handler) =>
      handler(editor.view, chip!.pos + 1, node!, chip!.pos, clickAt(editor, 140), true)
    )

    expect(handled).toBe(true)
    expect(editor.state.selection.from).toBe(chip!.pos + chip!.size)
  })
})

describe('WikiLink: каретка у капсулы (виджет-декорация)', () => {
  interface ChipInfo {
    pos: number
    size: number
  }

  function chipAt(editor: Editor): ChipInfo | null {
    let found: ChipInfo | null = null
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'wikiLink') found = { pos, size: node.nodeSize }
    })
    return found
  }

  function caretCount(editor: Editor): number {
    return editor.view.dom.querySelectorAll('.wiki-link-caret').length
  }

  function caretEl(editor: Editor): Element | null {
    return editor.view.dom.querySelector('.wiki-link-caret')
  }

  /** Рядом с contenteditable=false капсулой PM вставляет нулевой хак
   *  `<img class="ProseMirror-separator">` (Chrome) — пропускаем его. */
  function nextSignificant(el: Element | null): Element | null {
    let node = el?.nextElementSibling ?? null
    while (node && node.classList.contains('ProseMirror-separator')) {
      node = node.nextElementSibling
    }
    return node
  }

  function prevSignificant(el: Element | null): Element | null {
    let node = el?.previousElementSibling ?? null
    while (node && node.classList.contains('ProseMirror-separator')) {
      node = node.previousElementSibling
    }
    return node
  }

  it('курсор после капсулы в конце абзаца — каретка сразу после неё', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip!.pos + chip!.size)

    expect(caretCount(editor)).toBe(1)
    expect(prevSignificant(caretEl(editor))?.classList.contains('wiki-link-chip')).toBe(true)
  })

  it('курсор в конце обычного текста — каретки нет, доверяем браузеру', () => {
    const editor = createEditor('обычный текст')
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)

    expect(caretCount(editor)).toBe(0)
  })

  it('курсор между текстом и капсулой — каретки нет (граница текстовая)', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip!.pos)

    expect(caretCount(editor)).toBe(0)
  })

  it('капсула в начале абзаца, курсор перед ней — каретка перед капсулой', () => {
    const editor = createEditor('[[note|Имя]] хвост')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip!.pos)

    expect(caretCount(editor)).toBe(1)
    expect(nextSignificant(caretEl(editor))?.classList.contains('wiki-link-chip')).toBe(true)
  })

  it('капсула в конце абзаца, курсор после неё — каретка на месте, набор текста её снимает', () => {
    const editor = createEditor('[[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip!.pos + chip!.size)
    expect(caretCount(editor)).toBe(1)

    editor.commands.insertContent('X')

    expect(caretCount(editor)).toBe(0)
    expect(editor.state.doc.textContent).toBe('X')
  })

  it('read-only — каретка не рисуется', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.setEditable(false)
    editor.commands.setTextSelection(chip!.pos + chip!.size)

    expect(caretCount(editor)).toBe(0)
  })

  it('выделение (не схлопнутое) — каретка не рисуется', () => {
    const editor = createEditor('См. [[note|Имя]]')
    const chip = chipAt(editor)
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip!.pos, chip!.pos + chip!.size)

    expect(caretCount(editor)).toBe(0)
  })
})

function mountChip(attrs: Record<string, unknown>, selected = false, extension: unknown = {}) {
  return mount(WikiLinkChip, {
    props: {
      node: { attrs } as any,
      selected,
      editor: {} as any,
      getPos: () => 0,
      decorations: [],
      extension: extension as any,
      HTMLAttributes: {},
      innerDecorations: { find: () => [] } as any,
      updateAttributes: () => undefined,
      deleteNode: () => undefined,
    } as any,
    global: {
      plugins: [createTestI18n('en')],
      stubs: {
        NodeViewWrapper: {
          template: '<span class="node-view-wrapper"><slot /></span>',
        },
      },
    },
  })
}

describe('WikiLinkChip component', () => {
  it('renders label from attrs', () => {
    const wrapper = mountChip({ noteId: 'n1', label: 'My Note' })
    expect(wrapper.text()).toContain('My Note')
  })

  it('falls back to noteId then to default label', () => {
    expect(mountChip({ noteId: 'n1', label: '' }).text()).toContain('n1')
    expect(mountChip({ noteId: '', label: '' }).text()).toContain('link')
  })

  it('без карты статусов — обычная синяя капсула', () => {
    const wrapper = mountChip({ noteId: 'n1', label: 'My Note' })

    expect(wrapper.classes()).toContain('wiki-link-chip')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--archived')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--unavailable')
    expect(wrapper.attributes('title')).toBe('Open note')
  })
})

describe('WikiLinkChip status colors', () => {
  function mountWithStatus(status?: LinkTargetStatus) {
    const linkStatus = ref(new Map<string, LinkTargetStatus>(status ? [['n1', status]] : []))
    const wrapper = mountChip({ noteId: 'n1', label: 'My Note' }, false, {
      options: { linkStatus },
    })

    return { wrapper, linkStatus }
  }

  it('active — синяя капсула без статусной строки в подсказке', () => {
    const { wrapper } = mountWithStatus('active')

    expect(wrapper.classes()).not.toContain('wiki-link-chip--archived')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--unavailable')
    expect(wrapper.attributes('title')).toBe('Open note')
  })

  it('archived — жёлтая капсула, подсказка добавляет расшифровку цвета', () => {
    const { wrapper } = mountWithStatus('archived')

    expect(wrapper.classes()).toContain('wiki-link-chip--archived')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--unavailable')
    expect(wrapper.attributes('title')).toBe('Open note\nNote is archived')
  })

  it('unavailable — красная капсула, подсказка добавляет расшифровку цвета', () => {
    const { wrapper } = mountWithStatus('unavailable')

    expect(wrapper.classes()).toContain('wiki-link-chip--unavailable')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--archived')
    expect(wrapper.attributes('title')).toBe('Open note\nNote unavailable')
  })

  it('неизвестная цель остаётся синей, пока сервер не ответил', () => {
    const { wrapper } = mountWithStatus(undefined)

    expect(wrapper.classes()).not.toContain('wiki-link-chip--archived')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--unavailable')
    expect(wrapper.attributes('title')).toBe('Open note')
  })

  it('смена статуса в карте перерисовывает капсулу', async () => {
    const { wrapper, linkStatus } = mountWithStatus('active')
    expect(wrapper.classes()).not.toContain('wiki-link-chip--archived')

    linkStatus.value = new Map([['n1', 'archived']])
    await nextTick()

    expect(wrapper.classes()).toContain('wiki-link-chip--archived')
    expect(wrapper.attributes('title')).toBe('Open note\nNote is archived')
  })
})

describe('WikiLink.configure linkStatus', () => {
  it('по умолчанию карты статусов нет', () => {
    expect(WikiLink.options.linkStatus).toBeNull()
  })

  it('configure({ linkStatus }) пробрасывает реактивную карту в options', () => {
    const linkStatus = ref(new Map<string, LinkTargetStatus>())
    const configured = WikiLink.configure({ linkStatus })

    expect(configured.options.linkStatus).toBe(linkStatus)
  })
})
