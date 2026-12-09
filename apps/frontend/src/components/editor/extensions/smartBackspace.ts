import type { Mark, MarkType, Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { leadingHeadingMarkerCount } from './mdMarker'

const SKIPPED_MARKS = new Set(['link'])

interface ChildEntry {
  offset: number
  node: ProseMirrorNode
}

function childrenOf(parent: ProseMirrorNode): ChildEntry[] {
  const entries: ChildEntry[] = []
  parent.forEach((node, offset) => {
    entries.push({ offset, node })
  })
  return entries
}

function boundaryMarks(
  entries: ChildEntry[],
  parentOffset: number
): { before: readonly Mark[]; after: readonly Mark[] } {
  let before: readonly Mark[] = []
  let after: readonly Mark[] = []
  for (const { offset, node } of entries) {
    if (offset + node.nodeSize === parentOffset) before = node.marks
    if (offset === parentOffset) after = node.marks
  }
  return { before, after }
}

function runEnd(entries: ChildEntry[], start: number, type: MarkType): number {
  let end = start
  for (const { offset, node } of entries) {
    if (offset !== end) continue
    if (!node.isText || !node.marks.some((mark) => mark.type === type)) continue
    end = offset + node.nodeSize
  }
  return end
}

function runStart(entries: ChildEntry[], end: number, type: MarkType): number {
  let start = end
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (!entry) break
    const { offset, node } = entry
    if (offset + node.nodeSize !== start) break
    if (!node.isText || !node.marks.some((mark) => mark.type === type)) break
    start = offset
  }
  return start
}

function unpackWikiLink(view: EditorView, $from: ResolvedPos): boolean {
  const node = $from.nodeBefore
  if (!node || node.type.name !== 'wikiLink') return false
  const noteId = String(node.attrs.noteId ?? '').trim()
  if (!noteId) return false
  const label = String(node.attrs.label ?? '').trim() || noteId
  const text = label === noteId ? `[[${noteId}]]` : `[[${noteId}|${label}]]`
  const from = $from.pos - node.nodeSize
  const tr = view.state.tr
  tr.replaceWith(from, $from.pos, view.state.schema.text(text, node.marks))
  tr.setSelection(TextSelection.create(tr.doc, from + Math.max(text.length - 2, 1)))
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

export function downgradeHeading(view: EditorView, $from: ResolvedPos): boolean {
  const parent = $from.parent
  if (parent.type.name !== 'heading') return false
  if ($from.parentOffset > leadingHeadingMarkerCount(parent)) return false
  const paragraph = view.state.schema.nodes.paragraph
  if (!paragraph) return false
  const level = Number(parent.attrs.level ?? 1)
  const tr = view.state.tr
  const pos = $from.before()
  if (parent.content.size > 0 && level > 1) {
    tr.setNodeMarkup(pos, parent.type, { ...parent.attrs, level: level - 1 })
  } else {
    tr.replaceWith(pos, pos + parent.nodeSize, paragraph.create(null, parent.content))
    tr.setSelection(TextSelection.create(tr.doc, Math.min(pos + 1, tr.doc.content.size)))
  }
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

function stripMarkBoundary(view: EditorView, $from: ResolvedPos): boolean {
  const parent = $from.parent
  const parentOffset = $from.parentOffset
  const entries = childrenOf(parent)
  const { before, after } = boundaryMarks(entries, parentOffset)
  const visible = (marks: readonly Mark[]) =>
    marks.filter((mark) => !SKIPPED_MARKS.has(mark.type.name))
  const beforeVisible = visible(before)
  const afterVisible = visible(after)
  const beforeNames = new Set(beforeVisible.map((mark) => mark.type.name))
  const afterNames = new Set(afterVisible.map((mark) => mark.type.name))
  const right = afterVisible.filter((mark) => !beforeNames.has(mark.type.name))
  const left = beforeVisible.filter((mark) => !afterNames.has(mark.type.name))
  if (right.length === 0 && left.length === 0) return false
  if (parentOffset > 0 && beforeVisible.length === 0 && right.length > 0) return false
  const contentStart = $from.start()
  const tr = view.state.tr
  for (const mark of right) {
    const end = runEnd(entries, parentOffset, mark.type)
    if (end > parentOffset) {
      tr.removeMark(contentStart + parentOffset, contentStart + end, mark.type)
    }
  }
  for (const mark of left) {
    const start = runStart(entries, parentOffset, mark.type)
    if (start < parentOffset) {
      tr.removeMark(contentStart + start, contentStart + parentOffset, mark.type)
    }
  }
  if (tr.steps.length === 0) return false
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

export function handleSmartBackspace(
  view: EditorView,
  event: KeyboardEvent,
  editable: boolean
): boolean {
  if (!editable || event.key !== 'Backspace') return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  const { state } = view
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  const $from = state.doc.resolve(selection.from)
  if (unpackWikiLink(view, $from)) return true
  if (downgradeHeading(view, $from)) return true
  if (stripMarkBoundary(view, $from)) return true
  return false
}
