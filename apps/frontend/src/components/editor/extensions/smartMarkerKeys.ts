import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isMdMarker, leadingHeadingMarkerCount } from './mdMarker'
import { downgradeHeading } from './smartBackspace'

function stripInlineMarkerMark(
  view: EditorView,
  $from: ResolvedPos,
  marker: ProseMirrorNode
): boolean {
  const markName = String(marker.attrs.mark ?? '')
  if (!markName) return false
  const markType = view.state.schema.marks[markName]
  if (!markType) return false
  const parent = $from.parent
  const children: Array<{ node: ProseMirrorNode; offset: number }> = []
  parent.forEach((node, offset) => children.push({ node, offset }))
  const index = children.findIndex((child) => child.node === marker)
  if (index < 0) return false
  const markerOffset = children[index]!.offset
  const markerEnd = markerOffset + marker.nodeSize
  let leftStart: number | null = null
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const child = children[cursor]!.node
    if (!child.marks.some((mark) => mark.type === markType)) break
    leftStart = children[cursor]!.offset
  }
  let rightEnd: number | null = null
  for (let cursor = index + 1; cursor < children.length; cursor += 1) {
    const child = children[cursor]!.node
    if (!child.marks.some((mark) => mark.type === markType)) break
    rightEnd = children[cursor]!.offset + child.nodeSize
  }
  if (leftStart === null && rightEnd === null) return false
  const contentStart = $from.start()
  const tr = view.state.tr
  tr.removeMark(
    contentStart + (leftStart ?? markerEnd),
    contentStart + (rightEnd ?? markerOffset),
    markType
  )
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

export function handleSmartMarkerKeys(
  view: EditorView,
  event: KeyboardEvent,
  editable: boolean
): boolean {
  if (!editable) return false
  if (event.key !== 'Backspace' && event.key !== 'Delete') return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  const { state } = view
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  const $from = state.doc.resolve(selection.from)
  const parent = $from.parent

  if (
    event.key === 'Delete' &&
    parent.type.name === 'heading' &&
    $from.parentOffset < leadingHeadingMarkerCount(parent)
  ) {
    return downgradeHeading(view, $from)
  }

  const adjacent = event.key === 'Backspace' ? $from.nodeBefore : $from.nodeAfter
  if (adjacent && isMdMarker(adjacent) && adjacent.attrs.kind === 'inline') {
    return stripInlineMarkerMark(view, $from, adjacent)
  }
  return false
}
