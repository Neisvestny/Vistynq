import { mergeAttributes, Node } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

export type MdMarkerKind = 'heading' | 'inline'
export type MdMarkerSide = 'open' | 'close'

export interface MdMarkerAttrs {
  char: string
  kind: MdMarkerKind
  mark: string
  side: MdMarkerSide | ''
}

export const MD_MARKER_ATTR = 'data-md-marker'

export function isMdMarker(node: { type: { name: string } }): boolean {
  return node.type.name === 'mdMarker'
}

export function leadingHeadingMarkerCount(parent: ProseMirrorNode): number {
  let count = 0
  for (let index = 0; index < parent.childCount; index += 1) {
    const child = parent.child(index)
    if (!isMdMarker(child) || child.attrs.kind !== 'heading') break
    count += 1
  }
  return count
}

export const MdMarker = Node.create({
  name: 'mdMarker',

  inline: true,
  group: 'inline',
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      char: {
        default: '#',
        parseHTML: (element) => element.getAttribute('data-char') ?? '#',
        renderHTML: (attributes) => ({ 'data-char': String(attributes.char ?? '#') }),
      },
      kind: {
        default: 'heading',
        parseHTML: (element) => element.getAttribute('data-kind') ?? 'heading',
        renderHTML: (attributes) => ({ 'data-kind': String(attributes.kind ?? 'heading') }),
      },
      mark: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-mark') ?? '',
        renderHTML: (attributes) => ({ 'data-mark': String(attributes.mark ?? '') }),
      },
      side: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-side') ?? '',
        renderHTML: (attributes) => ({ 'data-side': String(attributes.side ?? '') }),
      },
    }
  },

  parseHTML() {
    return [{ tag: `span[${MD_MARKER_ATTR}]` }]
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = node.attrs as unknown as MdMarkerAttrs
    const kindClass = attrs.kind === 'heading' ? 'md-marker--heading' : 'md-marker--inline'
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        [MD_MARKER_ATTR]: '',
        class: `md-marker ${kindClass}`,
      }),
      String(attrs.char ?? ''),
    ]
  },

  renderMarkdown: () => '',
})
