// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- TODO(R33): Tiptap node view/editor internals are untyped in tests */
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { mount } from '@vue/test-utils'
import type { LinkTargetStatus } from '@/api/notes'
import { createTestI18n } from '@/test/i18n'
import { WikiLink } from '../WikiLink'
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
