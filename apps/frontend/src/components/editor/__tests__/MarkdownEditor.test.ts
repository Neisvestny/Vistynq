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
    },
    attachTo: document.body,
  })
  await flushPromises()
  wrapper = w
  return w
}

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

    expect(editor.getMarkdown()).not.toBe(before)
  })
})

describe('MarkdownEditor: ошибка загрузки картинки', () => {
  const URL_STALE = 'https://cdn.example/canvases/c1/notes/n1/pic.png?sig=expired'

  function image(w: VueWrapper): HTMLImageElement | null {
    const found = w.find<HTMLImageElement>('.markdown-editor__content img')
    return found.exists() ? found.element : null
  }

  it('error на <img> эмитит image-error с исходным src', async () => {
    const w = await mountEditor(`![pic.png](${URL_STALE})`, true)

    const el = image(w)
    expect(el, 'картинка отрендерена в DOM').not.toBeNull()
    el!.dispatchEvent(new Event('error'))

    expect(w.emitted('image-error')).toEqual([[URL_STALE]])
  })

  it('в read-only ошибка тоже эмитится — попап только для чтения чинится так же', async () => {
    const w = await mountEditor(`![pic.png](${URL_STALE})`, false)

    image(w)!.dispatchEvent(new Event('error'))

    expect(w.emitted('image-error')).toEqual([[URL_STALE]])
  })

  it('ошибка не на картинке не эмитится', async () => {
    const w = await mountEditor('Просто текст', true)

    const prose = document.querySelector('.markdown-editor__content .ProseMirror')
    prose!.dispatchEvent(new Event('error'))

    expect(w.emitted('image-error')).toBeUndefined()
  })
})
