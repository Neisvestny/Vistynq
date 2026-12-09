// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import { buildMarkerSyncTransaction } from '../markerSync'
import { isMdMarker, type MdMarkerAttrs } from '../mdMarker'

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

function allMarkers(editor: Editor): MdMarkerAttrs[] {
  const found: MdMarkerAttrs[] = []
  editor.state.doc.descendants((node: ProseMirrorNode) => {
    if (isMdMarker(node)) found.push(node.attrs as unknown as MdMarkerAttrs)
  })
  return found
}

function markerChars(editor: Editor): string[] {
  return allMarkers(editor).map((marker) => marker.char)
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount()
})

describe('markerSync: ведущие маркеры заголовков', () => {
  it('h1 получает один маркер «# »', async () => {
    const editor = await mountEditor('# Заголовок')
    const markers = allMarkers(editor)

    expect(markers).toHaveLength(1)
    expect(markers[0]).toMatchObject({ char: '# ', kind: 'heading' })
    expect(editor.state.doc.firstChild?.textContent).toBe('Заголовок')
    expect(editor.getMarkdown()).toBe('# Заголовок\n\n')
  })

  it('h2 получает маркеры «#» и «# »', async () => {
    const editor = await mountEditor('## Два')

    expect(markerChars(editor)).toEqual(['#', '# '])
    expect(editor.state.doc.firstChild?.attrs.level).toBe(2)
    expect(editor.getMarkdown()).toBe('## Два\n\n')
  })

  it('пустой заголовок сохраняет маркеры', async () => {
    const editor = await mountEditor('')
    editor.commands.setContent('<h3></h3>', { contentType: 'html' })
    await flushPromises()

    expect(markerChars(editor)).toEqual(['#', '#', '# '])
  })

  it('смена уровня пересчитывает маркеры', async () => {
    const editor = await mountEditor('# Заголовок')
    const heading = editor.state.schema.nodes.heading
    editor.view.dispatch(editor.state.tr.setNodeMarkup(0, heading, { level: 3 }))

    expect(markerChars(editor)).toEqual(['#', '#', '# '])
    expect(editor.getMarkdown()).toBe('### Заголовок\n\n')
  })

  it('маркер, удалённый напрямую, восстанавливается синхронизацией', async () => {
    const editor = await mountEditor('# Заголовок')
    editor.view.dispatch(editor.state.tr.delete(1, 2))

    expect(markerChars(editor)).toEqual(['# '])
    expect(editor.getMarkdown()).toBe('# Заголовок\n\n')
  })
})

describe('markerSync: инлайн-маркеры', () => {
  it('прогон жирного получает открывающий и закрывающий маркер', async () => {
    const editor = await mountEditor('**жирный**')
    const markers = allMarkers(editor)

    expect(markers).toHaveLength(2)
    expect(markers[0]).toMatchObject({ char: '**', kind: 'inline', mark: 'bold', side: 'open' })
    expect(markers[1]).toMatchObject({ char: '**', kind: 'inline', mark: 'bold', side: 'close' })
    expect(editor.getMarkdown()).toBe('**жирный**')
  })

  it('отдельные прогоны получают свои маркеры', async () => {
    const editor = await mountEditor('**жирный** и *курсив*')

    expect(allMarkers(editor).map((marker) => `${marker.mark}:${marker.side}`)).toEqual([
      'bold:open',
      'bold:close',
      'italic:open',
      'italic:close',
    ])
    expect(editor.getMarkdown()).toBe('**жирный** и *курсив*')
  })

  it('вложенные разметки не получают маркеров (небезопасные зазоры)', async () => {
    const editor = await mountEditor('**жирный _курсив_** конец')
    const markers = allMarkers(editor)

    expect(markers).toHaveLength(1)
    expect(markers[0]).toMatchObject({ mark: 'bold', side: 'open' })
    expect(editor.getMarkdown()).toBe('**жирный *курсив*** конец')
  })

  it('удаление разметки убирает маркеры', async () => {
    const editor = await mountEditor('**жирный**')
    editor.view.dispatch(editor.state.tr.removeMark(1, 8, editor.state.schema.marks.bold))

    expect(allMarkers(editor)).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe('жирный')
    expect(editor.getMarkdown()).toBe('жирный')
  })
})

describe('markerSync: инварианты', () => {
  it('синхронизация идемпотентна', async () => {
    for (const source of ['# Заголовок', '**жирный** и *курсив*', 'обычный текст']) {
      const editor = await mountEditor(source)

      expect(buildMarkerSyncTransaction(editor.state)).toBeNull()
    }
  })

  it('markdown round-trip стабилен', async () => {
    for (const source of [
      '# Заголовок',
      '## Два',
      '**жирный** и *курсив*',
      '> цитата и **жирный**',
      '- пункт\n- второй',
      'обычный абзац',
    ]) {
      const editor = await mountEditor(source)
      const once = editor.getMarkdown()
      const remounted = await mountEditor(once)

      expect(remounted.getMarkdown()).toBe(once)
    }
  })

  it('undo не ломает маркеры', async () => {
    const editor = await mountEditor('## Два')
    editor.commands.setTextSelection(2)
    editor.commands.insertContent('X')

    expect(editor.commands.undo()).toBe(true)
    expect(markerChars(editor)).toEqual(['#', '# '])
    expect(editor.state.doc.textContent).toBe('Два')
    expect(editor.getMarkdown()).toBe('## Два\n\n')
  })

  it('undo после понижения h1 → абзац возвращает маркеры', async () => {
    const editor = await mountEditor('# Привет')
    editor.commands.setTextSelection(2)
    const event = new KeyboardEvent('keydown', { key: 'Backspace' })
    editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, event))

    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(markerChars(editor)).toEqual(['# '])
    expect(editor.getMarkdown()).toContain('# Привет')
  })

  it('read-only тоже получает маркеры (скрытые стилями)', async () => {
    const editor = await mountEditor('# Заголовок', false)

    expect(markerChars(editor)).toEqual(['# '])
  })
})
