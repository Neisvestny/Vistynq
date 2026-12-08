// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createTestI18n } from '@/test/i18n'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'

let wrapper: VueWrapper | null = null

type EditorInstance = {
  state: { doc: { child: (index: number) => { nodeSize: number } } }
  commands: {
    setTextSelection: (pos: number | { from: number; to: number }) => boolean
    insertContent: (content: string) => boolean
  }
  chain: () => {
    selectAll: () => { setLink: (attrs: { href: string }) => { run: () => boolean } }
  }
  view: { dom: HTMLElement }
}

async function mountEditor(modelValue: string, editable = true): Promise<VueWrapper> {
  const w = mount(MarkdownEditor, {
    props: { modelValue, editable },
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

function activeBlocks(w: VueWrapper): HTMLElement[] {
  return Array.from(editorOf(w).view.dom.querySelectorAll('.md-block--active'))
}

beforeEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('sourceMarkers: активный блок для live-preview маркеров', () => {
  const BODY = 'Первый абзац с **жирным**.\n\nВторой абзац.\n'

  it('блок под курсором получает md-block--active, соседний — нет', async () => {
    const w = await mountEditor(BODY)
    const ed = editorOf(w)

    const initial = activeBlocks(w)
    expect(initial, 'курсор в первом абзаце').toHaveLength(1)
    expect(initial[0].tagName).toBe('P')

    const secondPos = ed.state.doc.child(0).nodeSize + 1
    ed.commands.setTextSelection(secondPos)
    await flushPromises()

    const moved = activeBlocks(w)
    expect(moved, 'класс переезжает вместе с курсором').toHaveLength(1)
    expect(moved[0].textContent).toContain('Второй')
  })

  it('выделение через два абзаца активирует оба блока', async () => {
    const w = await mountEditor(BODY)
    const ed = editorOf(w)
    const secondPos = ed.state.doc.child(0).nodeSize + 1

    ed.commands.setTextSelection({ from: 1, to: secondPos + 1 })
    await flushPromises()

    expect(activeBlocks(w)).toHaveLength(2)
  })

  it('read-only: активных блоков нет — маркеры не показываются', async () => {
    const w = await mountEditor(BODY, false)

    expect(activeBlocks(w)).toHaveLength(0)
  })

  it('код-блок: активный блок — <pre> (для фенсов ```)', async () => {
    const w = await mountEditor('```js\nconst a = 1\n```\n')
    await flushPromises()

    const active = activeBlocks(w)
    expect(active).toHaveLength(1)
    expect(active[0].tagName).toBe('PRE')
  })
})

describe('sourceMarkers: автолинк vs [текст](url)', () => {
  it('ссылка [текст](url) получает маркер span, но не помечается как автолинк', async () => {
    const w = await mountEditor('[Текст](https://example.com)\n')
    await flushPromises()

    const active = activeBlocks(w)
    expect(active, 'единственный абзац активен').toHaveLength(1)

    const link = editorOf(w).view.dom.querySelector('a')
    expect(link, 'markdown распарсен в ссылку').not.toBeNull()
    const marker = link?.querySelector('.md-linksrc')
    expect(marker, 'span с маркерами [..](..) присутствует').not.toBeNull()
    expect(marker?.classList.contains('md-autolink')).toBe(false)
  })

  it('набранный URL получает md-autolink — маркеры [..](..) вокруг него скрыты', async () => {
    const w = await mountEditor('')
    const ed = editorOf(w)

    ed.commands.insertContent('https://example.com')
    ed.chain().selectAll().setLink({ href: 'https://example.com' }).run()
    await flushPromises()

    const active = activeBlocks(w)
    expect(active).toHaveLength(1)

    const link = editorOf(w).view.dom.querySelector('a')
    expect(link).not.toBeNull()
    const marker = link?.querySelector('.md-linksrc')
    expect(marker, 'span с маркерами создан').not.toBeNull()
    expect(marker?.classList.contains('md-autolink')).toBe(true)
  })
})
