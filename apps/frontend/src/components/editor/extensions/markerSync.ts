import { attrsEqual, Extension, type Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode, NodeType } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { isMdMarker } from './mdMarker'

const INLINE_MARK_CHARS: Record<string, string> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  code: '`',
}

interface MarkerSpec {
  char: string
  kind: 'heading' | 'inline'
  mark: string
  side: '' | 'open' | 'close'
}

interface GapEdit {
  from: number
  to: number
  specs: MarkerSpec[]
}

function headingMarkerSpecs(level: number): MarkerSpec[] {
  const count = Math.max(1, Math.min(6, level))
  const specs: MarkerSpec[] = []
  for (let index = 0; index < count; index += 1) {
    specs.push({ char: index === count - 1 ? '# ' : '#', kind: 'heading', mark: '', side: '' })
  }
  return specs
}

function specOfMarker(node: ProseMirrorNode): MarkerSpec {
  const kind = node.attrs.kind === 'inline' ? 'inline' : 'heading'
  const side = node.attrs.side === 'open' || node.attrs.side === 'close' ? node.attrs.side : ''
  return {
    char: String(node.attrs.char ?? ''),
    kind,
    mark: String(node.attrs.mark ?? ''),
    side,
  }
}

function sameSpec(a: MarkerSpec, b: MarkerSpec): boolean {
  return a.char === b.char && a.kind === b.kind && a.mark === b.mark && a.side === b.side
}

function sameSpecs(a: MarkerSpec[], b: MarkerSpec[]): boolean {
  return a.length === b.length && a.every((spec, index) => sameSpec(spec, b[index] as MarkerSpec))
}

function carriesMark(node: ProseMirrorNode, markName: string): boolean {
  return node.isText && node.marks.some((mark) => mark.type.name === markName)
}

// A marker atom closes every active mark and reopens none, so it may only sit at
// a gap where no mark continues across it — otherwise the run would split.
function gapIsSafe(left: ProseMirrorNode, right: ProseMirrorNode): boolean {
  return !left.marks.some((mark) =>
    right.marks.some((other) => other.type === mark.type && attrsEqual(mark.attrs, other.attrs))
  )
}

function planParentEdits(node: ProseMirrorNode, pos: number): GapEdit[] {
  const children: ProseMirrorNode[] = []
  const childOffsets: number[] = []
  const currentSpecs: MarkerSpec[][] = [[]]
  const markerRuns: Array<{ from: number; to: number } | null> = [null]
  let pendingStart = -1

  node.forEach((child, offset) => {
    if (isMdMarker(child)) {
      if (pendingStart < 0) pendingStart = offset
      currentSpecs[children.length]!.push(specOfMarker(child))
      return
    }
    if (pendingStart >= 0) {
      markerRuns[children.length] = { from: pendingStart, to: offset }
      pendingStart = -1
    }
    children.push(child)
    childOffsets.push(offset)
    currentSpecs.push([])
    markerRuns.push(null)
  })
  if (pendingStart >= 0) {
    markerRuns[children.length] = { from: pendingStart, to: node.content.size }
  }

  const count = children.length
  const desired: MarkerSpec[][] = Array.from({ length: count + 1 }, () => [])
  if (node.type.name === 'heading') {
    desired[0] = headingMarkerSpecs(Number(node.attrs.level ?? 1))
  }

  const events: Array<Array<{ mark: string; side: 'open' | 'close' }>> = Array.from(
    { length: count + 1 },
    () => []
  )
  for (const markName of Object.keys(INLINE_MARK_CHARS)) {
    const carries = children.map((child) => carriesMark(child, markName))
    for (let gap = 0; gap <= count; gap += 1) {
      if (gap < count && carries[gap] && (gap === 0 || !carries[gap - 1])) {
        events[gap]!.push({ mark: markName, side: 'open' })
      }
      if (gap > 0 && carries[gap - 1] && (gap === count || !carries[gap])) {
        events[gap]!.push({ mark: markName, side: 'close' })
      }
    }
  }

  for (let gap = 0; gap <= count; gap += 1) {
    const list = events[gap]!
    if (list.length !== 1) continue
    const safe = gap === 0 || gap === count || gapIsSafe(children[gap - 1]!, children[gap]!)
    if (!safe) continue
    const event = list[0]!
    desired[gap]!.push({
      char: INLINE_MARK_CHARS[event.mark] as string,
      kind: 'inline',
      mark: event.mark,
      side: event.side,
    })
  }

  const edits: GapEdit[] = []
  const base = pos + 1
  for (let gap = 0; gap <= count; gap += 1) {
    const current = currentSpecs[gap]!
    const want = desired[gap]!
    if (sameSpecs(current, want)) continue
    const run = markerRuns[gap]
    const gapOffset = gap < count ? (childOffsets[gap] as number) : node.content.size
    const from = base + (run ? run.from : gapOffset)
    const to = base + (run ? run.to : gapOffset)
    edits.push({ from, to, specs: want })
  }
  return edits
}

export function buildMarkerSyncTransaction(state: EditorState): Transaction | null {
  const markerType: NodeType | undefined = state.schema.nodes.mdMarker
  if (!markerType) return null
  const edits: GapEdit[] = []
  state.doc.descendants((node, pos) => {
    if (!node.isTextblock || node.type.spec.code) return true
    edits.push(...planParentEdits(node, pos))
    return true
  })
  if (edits.length === 0) return null
  edits.sort((a, b) => b.from - a.from)
  const tr = state.tr
  for (const edit of edits) {
    const nodes = edit.specs.map((spec) =>
      markerType.create({
        char: spec.char,
        kind: spec.kind,
        mark: spec.mark,
        side: spec.side,
      })
    )
    tr.replaceWith(edit.from, edit.to, nodes)
  }
  tr.setMeta('addToHistory', false)
  return tr
}

export function syncMarkerNodes(editor: Editor | null | undefined): void {
  if (!editor || editor.isDestroyed) return
  if (editor.view.composing) return
  const tr = buildMarkerSyncTransaction(editor.state)
  if (!tr) return
  editor.view.dispatch(tr)
}

export const MarkerSync = Extension.create({
  name: 'markerSync',

  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        appendTransaction: (transactions, _oldState, newState) => {
          if (editor.view.composing) return null
          if (!transactions.some((transaction) => transaction.docChanged)) return null
          return buildMarkerSyncTransaction(newState)
        },
      }),
    ]
  },
})
