/**
 * Live Preview в духе Obsidian: активный блок (курсор/выделение) помечается
 * классом `md-block--active`, а CSS рисует на нём притушенные маркеры
 * markdown-синтаксиса (`**`, `*`, `` ` ``, `[текст](url)`).
 *
 * Маркеры — псевдоэлементы: их нет в DOM-тексте, поэтому они не выделяются,
 * не копируются и не попадают в markdown, который уходит на сервер.
 *
 * Классы вешаются через ProseMirror-декорации, а не через classList: view
 * слушает мутации атрибутов (`attributes: true`) и любую чужую смену class
 * трактует как повреждение структуры — с пересозданием DOM-узла, что даёт
 * бесконечный цикл «mutate → flush → rebuild → mutate».
 */
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/** Класс блока с курсором/выделением — на нём включаются инлайн-маркеры. */
export const ACTIVE_BLOCK_CLASS = 'md-block--active'
/**
 * Обёртка вокруг текста ссылки: на ней рисуются маркеры `[`…`](…)`.
 * Отдельный класс от `md-autolink`, потому что decoration вешается на
 * создаваемый ProseMirror span, а не на сам `<a>`.
 */
export const LINK_CLASS = 'md-linksrc'
/**
 * Автолинк: текст ссылки совпадает с её href — исходник и есть сам URL,
 * поэтому маркеры `[`…`](…)` вокруг него не нужны.
 */
export const AUTOLINK_CLASS = 'md-autolink'

type Range = readonly [number, number]

interface LinkRange {
  from: number
  to: number
  href: string
  /** Текст ссылки совпадает с href (набранный вручную URL). */
  autolink: boolean
}

interface SourceMarkersState {
  blocks: Range[]
  links: LinkRange[]
}

const sourceMarkersPluginKey = new PluginKey<SourceMarkersState>('sourceMarkers')

/** Диапазоны текстовых блоков (paragraph/heading/pre), содержащих выделение. */
function activeBlockRanges(state: EditorState): Range[] {
  const { selection, doc } = state
  const ranges: Range[] = []

  if (selection.empty) {
    const $from = doc.resolve(selection.from)
    for (let depth = $from.depth; depth > 0; depth--) {
      if ($from.node(depth).isTextblock) {
        ranges.push([$from.before(depth), $from.after(depth)])
        break
      }
    }
  } else {
    doc.nodesBetween(selection.from, selection.to, (node: ProseMirrorNode, pos) => {
      if (!node.isTextblock) return true
      ranges.push([pos, pos + node.nodeSize])
      return false
    })
  }

  return ranges
}

/**
 * Ссылки внутри активных блоков. Соседние text-узлы с одинаковым href
 * склеиваются: link-mark может быть разорван (например, жирным внутри URL).
 */
function linkRanges(state: EditorState, blocks: Range[]): LinkRange[] {
  const result: LinkRange[] = []

  for (const [blockFrom, blockTo] of blocks) {
    let current: LinkRange | null = null

    const flush = (): void => {
      if (!current) return
      const text = state.doc.textBetween(current.from, current.to, '\n', '\ufffc')
      current.autolink = text === current.href
      result.push(current)
      current = null
    }

    state.doc.nodesBetween(blockFrom, blockTo, (node, pos) => {
      if (!node.isText) return true
      const link = node.marks.find((mark) => mark.type.name === 'link')
      if (!link) {
        flush()
        return true
      }
      const href = String(link.attrs.href ?? '')
      const end = pos + node.nodeSize
      if (current && current.href === href && current.to === pos) {
        current.to = end
      } else {
        flush()
        current = { from: pos, to: end, href, autolink: false }
      }
      return true
    })

    flush()
  }

  return result
}

function computeState(state: EditorState): SourceMarkersState {
  const blocks = activeBlockRanges(state)
  return { blocks, links: linkRanges(state, blocks) }
}

export const SourceMarkers = Extension.create({
  name: 'sourceMarkers',

  addProseMirrorPlugins() {
    const editor = this.editor

    return [
      new Plugin({
        key: sourceMarkersPluginKey,
        state: {
          init: (_config, state) => computeState(state),
          apply: (tr, value, _oldState, newState) =>
            tr.selectionSet || tr.docChanged ? computeState(newState) : value,
        },
        props: {
          decorations(state) {
            // Read-only (SharedNoteModal, viewer-канвас) — чистый reading view.
            if (!editor.isEditable) return null
            const markers = sourceMarkersPluginKey.getState(state)
            if (!markers) return null

            const decorations: Decoration[] = []
            for (const [from, to] of markers.blocks) {
              decorations.push(Decoration.node(from, to, { class: ACTIVE_BLOCK_CLASS }))
            }
            for (const { from, to, href, autolink } of markers.links) {
              decorations.push(
                Decoration.inline(from, to, {
                  class: autolink ? `${LINK_CLASS} ${AUTOLINK_CLASS}` : LINK_CLASS,
                  'data-href': href,
                })
              )
            }
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})
