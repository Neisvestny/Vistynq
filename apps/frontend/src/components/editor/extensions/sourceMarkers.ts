import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const ACTIVE_BLOCK_CLASS = 'md-block--active'
export const LINK_CLASS = 'md-linksrc'
export const AUTOLINK_CLASS = 'md-autolink'

type Range = readonly [number, number]

interface LinkRange {
  from: number
  to: number
  href: string
  autolink: boolean
}

interface SourceMarkersState {
  blocks: Range[]
  links: LinkRange[]
}

const sourceMarkersPluginKey = new PluginKey<SourceMarkersState>('sourceMarkers')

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

function allTextblockRanges(state: EditorState): Range[] {
  const ranges: Range[] = []
  state.doc.descendants((node: ProseMirrorNode, pos) => {
    if (!node.isTextblock) return true
    ranges.push([pos, pos + node.nodeSize])
    return true
  })
  return ranges
}

function computeState(state: EditorState): SourceMarkersState {
  const blocks = activeBlockRanges(state)
  return { blocks, links: linkRanges(state, allTextblockRanges(state)) }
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
