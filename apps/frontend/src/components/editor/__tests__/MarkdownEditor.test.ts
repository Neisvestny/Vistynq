// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '../MarkdownEditor.vue'

let wrapper: VueWrapper | null = null

async function mountEditor(modelValue: string, editable: boolean): Promise<VueWrapper> {
  const w = mount(MarkdownEditor, {
    props: { modelValue, editable },
    global: {
      plugins: [createTestI18n()],
      stubs: { EditorToolbar: true },
    },
    attachTo: document.body,
  })
  await flushPromises()
  wrapper = w
  return w
}

/**
 * Смена выделения — та же транзакция, что и клик/драг по тексту:
 * именно она триггерит appendTransaction у TrailingNode.
 */
function changeSelection(w: VueWrapper): void {
  const editor = w.vm.editor as unknown as {
    state: {
      doc: { resolve: (pos: number) => unknown }
      selection: { constructor: { near: (pos: unknown) => unknown } }
      tr: { setSelection: (sel: unknown) => unknown }
    }
    view: { dispatch: (tr: unknown) => void }
  }
  const tr = editor.state.tr.setSelection(
    editor.state.selection.constructor.near(editor.state.doc.resolve(2))
  )
  editor.view.dispatch(tr)
}

beforeEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('MarkdownEditor: фантомные изменения при выделении текста', () => {
  // Тело, оканчивающееся списком: без отключённого trailingNode смена
  // выделения вставляла пустой абзац в конец doc -> update -> «Не сохранено».
  const BODY = '- odin\n- dva\n'

  it('read-only: смена выделения не эмитит update:modelValue', async () => {
    const w = await mountEditor(BODY, false)

    changeSelection(w)
    await flushPromises()

    expect(
      w.emitted('update:modelValue'),
      'read-only не источник истины — изменений нет'
    ).toBeUndefined()
  })

  it('read-only: doc не мутирует — хвостовой абзац не добавляется', async () => {
    const w = await mountEditor(BODY, false)
    const editor = w.vm.editor as unknown as { getMarkdown: () => string }
    const before = editor.getMarkdown()

    changeSelection(w)
    await flushPromises()

    expect(editor.getMarkdown()).toBe(before)
  })

  it('правка: поведение не изменилось — trailingNode работает', async () => {
    const w = await mountEditor(BODY, true)
    const editor = w.vm.editor as unknown as { getMarkdown: () => string }
    const before = editor.getMarkdown()

    changeSelection(w)
    await flushPromises()

    // TrailingNode добавляет пустой абзац — doc меняется, v-model обновляется.
    expect(editor.getMarkdown()).not.toBe(before)
  })
})
