// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TextSelection } from '@tiptap/pm/state'
import { undoDepth } from '@tiptap/pm/history'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import { WikiLink } from '../WikiLink'
import { handleSmartBackspace } from '../smartBackspace'

const editors: Editor[] = []
let wrapper: VueWrapper | null = null

function createEditor(content: string): Editor {
  const editor = new Editor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), Markdown, WikiLink],
    content,
    contentType: 'markdown',
    editorProps: {
      handleKeyDown: (view, event) => handleSmartBackspace(view, event, true),
    },
  })
  editors.push(editor)
  return editor
}

function backspace(editor: Editor): boolean {
  const event = new KeyboardEvent('keydown', { key: 'Backspace' })
  return handleSmartBackspace(editor.view, event, true)
}

function firstNode(editor: Editor) {
  return editor.state.doc.firstChild
}

interface WikiNode {
  pos: number
  size: number
  attrs: Record<string, string>
}

function wikiNodes(editor: Editor): WikiNode[] {
  const found: WikiNode[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'wikiLink') {
      found.push({ pos, size: node.nodeSize, attrs: node.attrs as Record<string, string> })
    }
  })
  return found
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  while (editors.length > 0) editors.pop()?.destroy()
})

describe('smartBackspace: решётки заголовка', () => {
  it('h3 → h2', () => {
    const editor = createEditor('### Привет')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(true)
    expect(firstNode(editor)?.type.name).toBe('heading')
    expect(firstNode(editor)?.attrs.level).toBe(2)
    expect(firstNode(editor)?.textContent).toBe('Привет')
  })

  it('h2 → h1', () => {
    const editor = createEditor('## Привет')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(true)
    expect(firstNode(editor)?.type.name).toBe('heading')
    expect(firstNode(editor)?.attrs.level).toBe(1)
  })

  it('h1 → абзац', () => {
    const editor = createEditor('# Привет')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(true)
    expect(firstNode(editor)?.type.name).toBe('paragraph')
    expect(firstNode(editor)?.textContent).toBe('Привет')
  })

  it('пустой заголовок любого уровня → абзац', () => {
    const editor = createEditor('')
    editor.commands.setContent('<h3></h3>', { contentType: 'html' })
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(true)
    expect(firstNode(editor)?.type.name).toBe('paragraph')
  })

  it('курсор не в начале заголовка — дефолтное поведение', () => {
    const editor = createEditor('### Привет')
    editor.commands.setTextSelection(4)

    expect(backspace(editor)).toBe(false)
    expect(firstNode(editor)?.type.name).toBe('heading')
    expect(firstNode(editor)?.attrs.level).toBe(3)
  })

  it('обычный абзац в начале doc — дефолтное поведение', () => {
    const editor = createEditor('текст')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(false)
  })

  it('read-only — бэкспейс не перехватывается', () => {
    const editor = createEditor('### Привет')
    editor.commands.setTextSelection(1)
    const event = new KeyboardEvent('keydown', { key: 'Backspace' })

    expect(handleSmartBackspace(editor.view, event, false)).toBe(false)
    expect(firstNode(editor)?.attrs.level).toBe(3)
  })

  it('Ctrl+Backspace не перехватывается', () => {
    const editor = createEditor('### Привет')
    editor.commands.setTextSelection(1)
    const event = new KeyboardEvent('keydown', { key: 'Backspace', ctrlKey: true })

    expect(handleSmartBackspace(editor.view, event, true)).toBe(false)
    expect(firstNode(editor)?.attrs.level).toBe(3)
  })
})

describe('smartBackspace: границы инлайн-маркеров', () => {
  it('курсор в начале жирного — снимает strong, текст остаётся', () => {
    const editor = createEditor('**жирный**')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(true)
    expect(editor.state.doc.textContent).toBe('жирный')
    expect(editor.view.dom.querySelector('strong')).toBeNull()
  })

  it('курсор в конце жирного — снимает strong', () => {
    const editor = createEditor('**жирный**')
    editor.commands.setTextSelection(7)

    expect(backspace(editor)).toBe(true)
    expect(editor.state.doc.textContent).toBe('жирный')
    expect(editor.view.dom.querySelector('strong')).toBeNull()
  })

  it('курсор внутри жирного — дефолтное поведение', () => {
    const editor = createEditor('**жирный**')
    editor.commands.setTextSelection(4)

    expect(backspace(editor)).toBe(false)
    expect(editor.view.dom.querySelector('strong')).not.toBeNull()
  })

  it.each([
    ['*курсив*', 'em'],
    ['~~зачёркнутый~~', 's'],
    ['`код`', 'code'],
  ])('%s: бэкспейс в начале снимает форматирование', (source, selector) => {
    const editor = createEditor(source)
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(true)
    expect(editor.view.dom.querySelector(selector)).toBeNull()
    expect(editor.state.doc.textContent.length).toBeGreaterThan(0)
  })

  it('на границе курсива внутри жирного — снимается только курсив', () => {
    const editor = createEditor('**жирный _курсив_**')
    editor.commands.setTextSelection(8)

    expect(backspace(editor)).toBe(true)
    expect(editor.view.dom.querySelector('strong')).not.toBeNull()
    expect(editor.view.dom.querySelector('em')).toBeNull()
  })

  it('обычный текст без маркеров — дефолтное поведение', () => {
    const editor = createEditor('обычный текст')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(false)
  })

  it('ссылки не трогаются', () => {
    const editor = createEditor('[текст](https://example.com)')
    editor.commands.setTextSelection(1)

    expect(backspace(editor)).toBe(false)
    expect(editor.view.dom.querySelector('a')).not.toBeNull()
  })

  it('граница жирного после обычного текста — бэкспейс удаляет символ, а не снимает форматирование', () => {
    const editor = createEditor('текст **жирный**')
    editor.commands.setTextSelection(7)

    expect(backspace(editor)).toBe(false)
    expect(editor.view.dom.querySelector('strong')).not.toBeNull()
    expect(editor.state.doc.textContent).toBe('текст жирный')
  })

  it('граница жирного после обычного текста («до **после**») — дефолтное поведение', () => {
    const editor = createEditor('до **после**')
    editor.commands.setTextSelection(4)

    expect(backspace(editor)).toBe(false)
    expect(editor.view.dom.querySelector('strong')).not.toBeNull()
  })

  it('конец жирного с текстом после — бэкспейс удаляет символ внутри ранга, форматирование остаётся', () => {
    const editor = createEditor('**жирный** хвост')
    editor.commands.setTextSelection(7)

    expect(backspace(editor)).toBe(false)
    expect(editor.view.dom.querySelector('strong')).not.toBeNull()
  })

  it('литеральные ** без пары — дефолтное поведение, символы удаляем', () => {
    const editor = createEditor('а ** б')
    editor.commands.setTextSelection(6)

    expect(backspace(editor)).toBe(false)
    expect(editor.state.doc.textContent).toBe('а ** б')
  })
})

describe('smartBackspace: удаление [[wikilink]] одним нажатием', () => {
  it('бэкспейс после капсулы удаляет её целиком, не распаковывая в текст', () => {
    const editor = createEditor('[[note]]')
    const chip = wikiNodes(editor)[0]
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip.pos + chip.size)

    expect(backspace(editor)).toBe(true)
    expect(wikiNodes(editor)).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe('')
    expect(editor.state.selection.from).toBe(chip.pos)
  })

  it('капсула с подписью удаляется целиком, сырой [[цель|имя]] не появляется', () => {
    const editor = createEditor('[[uuid-1|Имя заметки]]')
    const chip = wikiNodes(editor)[0]
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip.pos + chip.size)

    expect(backspace(editor)).toBe(true)
    expect(wikiNodes(editor)).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe('')
    expect(editor.state.selection.from).toBe(chip.pos)
  })

  it('текст перед капсулой сохраняется, курсор встаёт на место капсулы', () => {
    const editor = createEditor('См. [[note]]')
    const chip = wikiNodes(editor)[0]
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip.pos + chip.size)

    expect(backspace(editor)).toBe(true)
    expect(wikiNodes(editor)).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe('См. ')
    expect(editor.state.selection.from).toBe(chip.pos)
  })

  it('бэкспейс перед капсулой — дефолтное поведение', () => {
    const editor = createEditor('[[note]]')
    const chip = wikiNodes(editor)[0]
    expect(chip).toBeTruthy()
    editor.commands.setTextSelection(chip.pos)

    expect(backspace(editor)).toBe(false)
    expect(wikiNodes(editor)).toHaveLength(1)
  })
})

describe('WikiLink: автоконвертация [[...]] в капсулу', () => {
  it('ввод последней скобки превращает текст в капсулу', () => {
    const editor = createEditor('[[note]')
    expect(wikiNodes(editor)).toHaveLength(0)
    editor.commands.setTextSelection(editor.state.doc.content.size)

    editor.commands.insertContent(']')

    expect(wikiNodes(editor)).toHaveLength(1)
    expect(wikiNodes(editor)[0]?.attrs).toMatchObject({ noteId: 'note', label: 'note' })
  })

  it('курсор внутри незакрытого совпадения блокирует конвертацию', () => {
    const editor = createEditor('')
    const tr = editor.state.tr.insertText('[[note]]')
    tr.setSelection(TextSelection.create(tr.doc, 4))
    editor.view.dispatch(tr)

    expect(wikiNodes(editor)).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe('[[note]]')
  })

  it('undo ввода не порождает петлю конвертации', () => {
    const editor = createEditor('[[note]')
    editor.commands.setTextSelection(editor.state.doc.content.size)
    editor.commands.insertContent(']')
    expect(wikiNodes(editor)).toHaveLength(1)
    const undone = editor.commands.undo()

    expect(undone).toBe(true)
    expect(undoDepth(editor.state)).toBe(0)
    expect(wikiNodes(editor)).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe('[[note]')
  })
})

describe('smartBackspace: подключение в MarkdownEditor', () => {
  it('бэкспейс в редакторе понижает уровень заголовка', async () => {
    wrapper = mount(MarkdownEditor, {
      props: { modelValue: '### Привет', editable: true },
      global: { plugins: [createTestI18n()] },
      attachTo: document.body,
    })
    await flushPromises()
    const editor = wrapper.vm.editor as unknown as Editor
    editor.commands.setTextSelection(1)

    const event = new KeyboardEvent('keydown', { key: 'Backspace' })
    const handled =
      editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, event)) ?? false

    expect(handled).toBe(true)
    expect(editor.state.doc.firstChild?.attrs.level).toBe(2)
  })
})
