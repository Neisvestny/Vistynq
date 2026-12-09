// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { Editor } from '@tiptap/core'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import { handleSmartEnter } from '../smartEnter'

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

function hardBreakCount(editor: Editor): number {
  let count = 0
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'hardBreak') count += 1
  })
  return count
}

async function expectSameAsPlainEnter(modelValue: string, pos: number): Promise<void> {
  const plain = await mountEditor(modelValue)
  press(plain, 'Enter', pos)
  const expected = JSON.stringify(plain.getJSON())

  const shifted = await mountEditor(modelValue)
  press(shifted, 'Enter', pos, { shiftKey: true })
  expect(JSON.stringify(shifted.getJSON())).toBe(expected)
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount()
})

describe('smartEnter: Shift/Ctrl+Enter в заголовке', () => {
  it('Shift+Enter в конце заголовка → абзац, без hardBreak в заголовке', async () => {
    const editor = await mountEditor('# Заголовок')
    const end = 1 + (editor.state.doc.firstChild?.content.size ?? 0)

    expect(press(editor, 'Enter', end, { shiftKey: true })).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(editor.state.doc.firstChild?.textContent).toBe('Заголовок')
    expect(hardBreakCount(editor)).toBe(0)
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
    expect(editor.getMarkdown()).toContain('# Заголовок')
    expect(editor.getMarkdown()).not.toContain('  \n')
  })

  it('Ctrl+Enter в конце заголовка (h4) → абзац, без hardBreak', async () => {
    const editor = await mountEditor('#### Глубокий')
    const end = 1 + (editor.state.doc.firstChild?.content.size ?? 0)

    expect(press(editor, 'Enter', end, { ctrlKey: true })).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(editor.state.doc.firstChild?.attrs.level).toBe(4)
    expect(hardBreakCount(editor)).toBe(0)
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('обычный Enter в конце заголовка — заголовок + абзац (база для эквивалентности)', async () => {
    const editor = await mountEditor('# Заголовок')
    const end = 1 + (editor.state.doc.firstChild?.content.size ?? 0)

    expect(press(editor, 'Enter', end)).toBe(true)
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('Shift+Enter в начале заголовка эквивалентен обычному Enter', async () => {
    await expectSameAsPlainEnter('# Заголовок', 1)
  })

  it('Shift+Enter в середине заголовка эквивалентен обычному Enter', async () => {
    await expectSameAsPlainEnter('# Заголовок', 1 + Math.floor('Заголовок'.length / 2))
  })

  it('Shift+Enter в обычном абзаце вставляет hardBreak (поведение не тронуто)', async () => {
    const editor = await mountEditor('обычный текст')

    expect(press(editor, 'Enter', 5, { shiftKey: true })).toBe(true)
    expect(hardBreakCount(editor)).toBe(1)
  })

  it('Ctrl+Enter в код-блоке выходит из него (exitCode не тронут)', async () => {
    const editor = await mountEditor('```\nкод\n```')

    editor.commands.setTextSelection(3)
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true })
    expect(handleSmartEnter(editor, editor.view, event, true)).toBe(false)

    expect(press(editor, 'Enter', 3, { ctrlKey: true })).toBe(true)
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('read-only — не перехватывается', async () => {
    const editor = await mountEditor('# Заголовок', false)
    editor.commands.setTextSelection(1)
    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true })

    expect(handleSmartEnter(editor, editor.view, event, false)).toBe(false)
  })
})
