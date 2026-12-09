// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import { isMdMarker, type MdMarkerAttrs } from '../mdMarker'
import { handleSmartMarkerKeys } from '../smartMarkerKeys'

const wrappers: VueWrapper[] = []

async function mountEditor(modelValue: string, editable = true): Promise<Editor> {
  const wrapper = mount(MarkdownEditor, {
    props: { modelValue, editable },
    global: { plugins: [createTestI18n()] },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper.vm.editor as unknown as Editor
}

function press(
  editor: Editor,
  key: string,
  pos: number,
  mods: Partial<KeyboardEventInit> = {}
): boolean {
  editor.commands.setTextSelection(pos)
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods })
  return editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, event)) ?? false
}

function intercept(
  editor: Editor,
  key: string,
  pos: number,
  editable = true,
  mods: Partial<KeyboardEventInit> = {}
): boolean {
  editor.commands.setTextSelection(pos)
  const event = new KeyboardEvent('keydown', { key, ...mods })
  return handleSmartMarkerKeys(editor.view, event, editable)
}

function allMarkers(editor: Editor): MdMarkerAttrs[] {
  const found: MdMarkerAttrs[] = []
  editor.state.doc.descendants((node: ProseMirrorNode) => {
    if (isMdMarker(node)) found.push(node.attrs as unknown as MdMarkerAttrs)
  })
  return found
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount()
})

describe('smartMarkerKeys: зона маркеров заголовка', () => {
  it('Backspace в начале текста h2 → понижение до h1, текст цел', async () => {
    const editor = await mountEditor('## Два')

    expect(press(editor, 'Backspace', 3)).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(editor.state.doc.firstChild?.attrs.level).toBe(1)
    expect(editor.state.doc.firstChild?.textContent).toBe('Два')
    expect(allMarkers(editor).map((marker) => marker.char)).toEqual(['# '])
    expect(editor.getMarkdown()).toBe('# Два\n\n')
  })

  it('Backspace в начале текста h1 → абзац, маркеры убраны', async () => {
    const editor = await mountEditor('# Привет')

    expect(press(editor, 'Backspace', 2)).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(editor.state.doc.firstChild?.textContent).toBe('Привет')
    expect(allMarkers(editor)).toHaveLength(0)
  })

  it('Delete в зоне маркеров h2 → понижение до h1', async () => {
    const editor = await mountEditor('## Два')

    expect(press(editor, 'Delete', 1)).toBe(true)
    expect(editor.state.doc.firstChild?.attrs.level).toBe(1)
    expect(editor.state.doc.firstChild?.textContent).toBe('Два')
    expect(allMarkers(editor).map((marker) => marker.char)).toEqual(['# '])
  })

  it('Delete в зоне маркеров h1 → абзац', async () => {
    const editor = await mountEditor('# Привет')

    expect(press(editor, 'Delete', 1)).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(editor.state.doc.firstChild?.textContent).toBe('Привет')
  })

  it('Delete в начале текста заголовка не перехватывается', async () => {
    const editor = await mountEditor('## Два')

    expect(intercept(editor, 'Delete', 3)).toBe(false)
    expect(editor.state.doc.firstChild?.attrs.level).toBe(2)
  })

  it('Backspace, смежный с решётками, обрабатывается smartBackspace, а не markerKeys', async () => {
    const editor = await mountEditor('## Два')

    expect(intercept(editor, 'Backspace', 3)).toBe(false)
    expect(intercept(editor, 'Backspace', 1)).toBe(false)
  })

  it('read-only — не перехватывается', async () => {
    const editor = await mountEditor('## Два', false)

    expect(intercept(editor, 'Delete', 1, false)).toBe(false)
    expect(editor.state.doc.firstChild?.attrs.level).toBe(2)
  })

  it('модификаторы — не перехватываются', async () => {
    const editor = await mountEditor('## Два')

    expect(intercept(editor, 'Delete', 1, true, { ctrlKey: true })).toBe(false)
    expect(editor.state.doc.firstChild?.attrs.level).toBe(2)
  })
})

describe('smartMarkerKeys: инлайн-маркеры', () => {
  it.each([
    ['**жирный**', 'strong', 'жирный'],
    ['*курсив*', 'em', 'курсив'],
    ['~~зачёркнутый~~', 's', 'зачёркнутый'],
    ['`код`', 'code', 'код'],
  ])(
    '%s: Backspace после открывающего маркера снимает форматирование',
    async (source, selector, text) => {
      const editor = await mountEditor(source)

      expect(press(editor, 'Backspace', 2)).toBe(true)
      expect(editor.view.dom.querySelector(selector)).toBeNull()
      expect(editor.state.doc.textContent).toBe(text)
      expect(allMarkers(editor)).toHaveLength(0)
      expect(editor.getMarkdown()).toBe(text)
    }
  )

  it('Delete перед открывающим маркером снимает форматирование', async () => {
    const editor = await mountEditor('**жирный**')

    expect(press(editor, 'Delete', 1)).toBe(true)
    expect(editor.view.dom.querySelector('strong')).toBeNull()
    expect(editor.state.doc.textContent).toBe('жирный')
    expect(allMarkers(editor)).toHaveLength(0)
  })

  it('Backspace после закрывающего маркера снимает форматирование', async () => {
    const editor = await mountEditor('**жирный** хвост')

    expect(press(editor, 'Backspace', 9)).toBe(true)
    expect(editor.view.dom.querySelector('strong')).toBeNull()
    expect(editor.state.doc.textContent).toBe('жирный хвост')
    expect(allMarkers(editor)).toHaveLength(0)
  })

  it('Backspace без смежного маркера не перехватывается', async () => {
    const editor = await mountEditor('текст')

    expect(intercept(editor, 'Backspace', 2)).toBe(false)
    expect(editor.state.doc.textContent).toBe('текст')
  })

  it('модификаторы — не перехватываются', async () => {
    const editor = await mountEditor('**жирный**')

    expect(intercept(editor, 'Backspace', 2, true, { ctrlKey: true })).toBe(false)
    expect(editor.view.dom.querySelector('strong')).not.toBeNull()
  })
})
