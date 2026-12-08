// @vitest-environment jsdom
/**
 * Прямой ввод маркдауна — вместо удалённой панели тулбара: то, что раньше
 * давала кнопка, теперь набирается текстом (#, **, [текст](url)).
 *
 * Input rule срабатывает на «ввод» (handleTextInput), а не на insertContent,
 * поэтому тест имитирует ввод через someProp — так же, как это делает
 * ProseMirror при наборе с клавиатуры.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'

let wrapper: VueWrapper | null = null

type TextInputHandler = (view: unknown, from: number, to: number, text: string) => boolean

type EditorInstance = {
  commands: { insertContent: (content: string) => boolean }
  view: {
    dom: HTMLElement
    state: { selection: { from: number; to: number } }
    someProp: (
      name: string,
      f: (handler: TextInputHandler) => boolean | undefined
    ) => boolean | undefined
  }
}

async function mountEditor(): Promise<VueWrapper> {
  const w = mount(MarkdownEditor, {
    props: { modelValue: '', editable: true },
    global: { plugins: [createTestI18n()] },
    attachTo: document.body,
  })
  await flushPromises()
  wrapper = w
  return w
}

function editorOf(w: VueWrapper): EditorInstance {
  return w.vm.editor as unknown as EditorInstance
}

/** Имитация одного ввода: input rule видит текст до каретки + введённый текст. */
function typeText(ed: EditorInstance, text: string): boolean {
  const { from, to } = ed.view.state.selection
  return ed.view.someProp('handleTextInput', (handler) => handler(ed.view, from, to, text)) ?? false
}

beforeEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('input rules: разметка вводится напрямую', () => {
  it('набор "# " создаёт заголовок первого уровня', async () => {
    const w = await mountEditor()
    const ed = editorOf(w)

    expect(typeText(ed, '# '), 'input rule заголовка должен сработать').toBe(true)
    await flushPromises()

    expect(ed.view.dom.querySelector('h1')).not.toBeNull()
  })

  it('набор "[текст](url)" по закрывающей скобке становится ссылкой', async () => {
    const w = await mountEditor()
    const ed = editorOf(w)

    ed.commands.insertContent('[Текст](https://example.com')
    await flushPromises()

    expect(typeText(ed, ')'), 'input rule ссылки должен сработать').toBe(true)
    await flushPromises()

    const link = ed.view.dom.querySelector('a')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('href')).toBe('https://example.com')
    expect(link?.textContent).toBe('Текст')

    // В v-model уходит markdown — ссылка переживает цикл Tiptap → markdown.
    const emitted = w.emitted('update:modelValue')
    const last = emitted?.[emitted.length - 1]?.[0] as string | undefined
    expect(last).toContain('[Текст](https://example.com)')
  })

  it('набор "**текст**" даёт жирное начертание', async () => {
    const w = await mountEditor()
    const ed = editorOf(w)

    // Вставляем открывающие "**" и текст, вводом закрываем пару.
    ed.commands.insertContent('**жирный')
    await flushPromises()

    expect(typeText(ed, '**'), 'input rule жирного должен сработать').toBe(true)
    await flushPromises()

    expect(ed.view.dom.querySelector('strong')).not.toBeNull()
  })
})
