import type { Editor } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'

export function handleSmartEnter(
  editor: Editor | null | undefined,
  view: EditorView,
  event: KeyboardEvent,
  editable: boolean
): boolean {
  if (!editable || event.key !== 'Enter') return false
  if (!event.shiftKey && !event.ctrlKey && !event.metaKey) return false
  if (view.state.selection.$from.parent.type.name !== 'heading') return false
  if (!editor) return false
  return editor.commands.first(({ commands }) => [
    () => commands.newlineInCode(),
    () => commands.createParagraphNear(),
    () => commands.liftEmptyBlock(),
    () => commands.splitBlock(),
  ])
}
