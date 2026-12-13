import { mergeAttributes, Node } from '@tiptap/core'
import { tGlobal } from '@/i18n'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import type { Ref } from 'vue'
import type { LinkTargetStatus } from '@/api/notes'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import {
  Plugin,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import WikiLinkChip from './WikiLinkChip.vue'

export interface WikiLinkAttrs {
  noteId: string
  label: string
}

export interface WikiLinkOptions {
  linkStatus: Ref<Map<string, LinkTargetStatus>> | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wikiLink: {
      setWikiLink: (attrs: WikiLinkAttrs) => ReturnType
    }
  }
}

const WIKI_LINK_INPUT_RE = /^\[\[([^[\]|]+)(?:\|([^\]]+))?\]\]$/

/**
 * Клик по капсуле-ссылке: вместо выделения капсулы целиком (NodeSelection,
 * из-за которого набор текста уничтожает ссылку) ставит курсор сразу ПОСЛЕ
 * неё — так клик в конец строки с капсулой всегда попадает в конец строки.
 *
 * Модификаторные клики (Ctrl — переход по ссылке, Shift — расширение выделения)
 * и read-only режим пропускаются: работает поведение по умолчанию.
 *
 * @returns true, если клик обработан и курсор установлен
 */
export function handleWikiLinkChipClick(
  view: EditorView,
  node: ProseMirrorNode | null | undefined,
  nodePos: number,
  event: MouseEvent
): boolean {
  if (!node || node.type.name !== 'wikiLink') return false
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false
  if (!view.editable) return false
  const target = nodePos + node.nodeSize
  const selection = Selection.near(view.state.doc.resolve(target))
  view.dispatch(view.state.tr.setSelection(selection).setMeta('pointer', true))
  view.focus()
  return true
}

interface WikiLinkMatch {
  from: number
  to: number
  attrs: WikiLinkAttrs
}

function collectWikiLinkMatches(
  doc: ProseMirrorNode,
  selection: { from: number; to: number }
): WikiLinkMatch[] {
  const pattern = /\[\[([^[\]|]+)(?:\|([^\]]+))?\]\]/g
  const matches: WikiLinkMatch[] = []
  doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (node.type.spec.code) return false
    if (!node.isText || !node.text) return true
    if (node.marks.some((mark) => mark.type.name === 'code')) return true
    let match: RegExpExecArray | null
    while ((match = pattern.exec(node.text)) !== null) {
      const target = match[1]?.trim() ?? ''
      if (!target) continue
      const from = pos + match.index
      const to = from + match[0].length
      if (selection.from < to && selection.to > from) continue
      matches.push({ from, to, attrs: { noteId: target, label: match[2]?.trim() || target } })
    }
    return true
  })
  return matches
}

export const WikiLink = Node.create<WikiLinkOptions>({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return {
      linkStatus: null,
    }
  },

  addAttributes() {
    return {
      noteId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-note-id') ?? '',
        renderHTML: (attributes) => ({ 'data-note-id': attributes.noteId }),
      },
      label: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-label') ?? element.textContent ?? '',
        renderHTML: (attributes) => ({ 'data-label': attributes.label }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-wikilink]' }]
  },

  renderHTML({ HTMLAttributes, node }) {
    const label = String(node.attrs.label || node.attrs.noteId || tGlobal('links.linkFallback'))
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-wikilink': '',
        class: 'wiki-link-chip',
      }),
      `[[${label}]]`,
    ]
  },

  addNodeView() {
    return VueNodeViewRenderer(WikiLinkChip)
  },

  addCommands() {
    return {
      setWikiLink:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              noteId: attrs.noteId,
              label: attrs.label || attrs.noteId,
            },
          }),
    }
  },

  addProseMirrorPlugins() {
    const toTransaction = (
      transactions: readonly Transaction[],
      newState: EditorState
    ): Transaction | null => {
      if (!this.editor.isEditable) return null
      if (this.editor.view.composing) return null
      if (!transactions.some((tr) => tr.docChanged || tr.selectionSet)) return null
      if (transactions.some(isHistoryTransaction)) return null
      const wikiLinkType = newState.schema.nodes.wikiLink
      if (!wikiLinkType) return null
      const matches = collectWikiLinkMatches(newState.doc, newState.selection)
      if (matches.length === 0) return null
      const tr = newState.tr
      for (let index = matches.length - 1; index >= 0; index -= 1) {
        const match = matches[index]
        if (!match) continue
        const { from, to, attrs } = match
        tr.replaceWith(from, to, wikiLinkType.create(attrs))
      }
      return tr
    }

    /**
     * Собственная каретка у капсулы: Chrome не рисует нативную каретку на
     * границе элементов там, где рядом нет текстового узла (за капсулой
     * `contenteditable=false` в конце строки, перед ней в начале строки).
     * Виджет-декорация рисует мигающую полоску на позиции курсора, а CSS
     * скрывает нативную каретку через `caret-color: transparent`, пока
     * виджет на экране.
     */
    const caretDecoration = (state: EditorState): DecorationSet | null => {
      if (!this.editor.isEditable) return null
      const { selection } = state
      if (!(selection instanceof TextSelection) || !selection.empty) return null
      const $pos = state.doc.resolve(selection.from)
      const before = $pos.nodeBefore
      const after = $pos.nodeAfter
      const chipBefore = before?.type.name === 'wikiLink'
      const chipAfter = after?.type.name === 'wikiLink'
      // Позиция на границе элементов (рядом нет текста) — нативная каретка
      // там не отрисовывается. Граница с текстом хотя бы с одной стороны
      // рисуется браузером сама — виджет не нужен.
      if (!chipBefore && !chipAfter) return null
      if (before?.isText || after?.isText) return null
      const dom = document.createElement('span')
      dom.className = 'wiki-link-caret'
      dom.setAttribute('aria-hidden', 'true')
      // Не-редактируемый: иначе Chrome вставляет набираемый текст внутрь
      // пустого виджета на позиции каретки, а PM откатывает такую мутацию —
      // символы «съедаются».
      dom.setAttribute('contenteditable', 'false')
      return DecorationSet.create(state.doc, [
        Decoration.widget(selection.from, dom, {
          side: chipAfter && !chipBefore ? -1 : 1,
          raw: true,
        }),
      ])
    }

    return [
      new Plugin({
        props: {
          handleClickOn: (view, _pos, node, nodePos, event) =>
            handleWikiLinkChipClick(view, node, nodePos, event),
          decorations: (state) => caretDecoration(state),
        },
        appendTransaction: (transactions, _oldState, newState) =>
          toTransaction(transactions, newState),
      }),
    ]
  },

  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start: (src: string) => src.indexOf('[['),
    tokenize: (src: string) => {
      const match = /^\[\[([^[\]|]+)(?:\|([^\]]+))?\]\]/.exec(src)
      if (!match) return undefined
      const rawTarget = match[1]?.trim() ?? ''
      if (!rawTarget) return undefined
      const rawLabel = match[2]?.trim() || rawTarget
      return {
        type: 'wikiLink',
        raw: match[0],
        noteId: rawTarget,
        label: rawLabel,
      }
    },
  },

  parseMarkdown: (token: Record<string, unknown>) => {
    const noteId = String(token.noteId ?? token.rawTarget ?? '').trim()
    const label = String(token.label ?? noteId).trim()
    if (!noteId) return []
    return {
      type: 'wikiLink',
      attrs: {
        noteId,
        label: label || noteId,
      },
    }
  },

  renderMarkdown: (node: Record<string, unknown>) => {
    const attrs = (node.attrs ?? {}) as Record<string, unknown>
    const noteId = String(attrs.noteId ?? '').trim()
    const label = String(attrs.label ?? noteId).trim()
    if (!noteId) return ''
    if (!label || label === noteId) return `[[${noteId}]]`
    return `[[${noteId}|${label}]]`
  },
})

export function parseWikiLinkText(text: string): WikiLinkAttrs | null {
  const match = WIKI_LINK_INPUT_RE.exec(text.trim())
  if (!match) return null
  const noteId = match[1]?.trim() ?? ''
  if (!noteId) return null
  const label = match[2]?.trim() || noteId
  return { noteId, label }
}
