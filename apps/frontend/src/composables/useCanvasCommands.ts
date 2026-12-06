/**
 * Canvas context menus and hotkeys (docs/ui-ux.md §2, §7).
 * Keeps menu construction and Esc/Ctrl+F/Del out of the page SFC.
 */
import { onBeforeUnmount, onMounted, type Ref } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import type { GraphNode, Tag } from '@/api/types'
import type { ContextMenuItem } from '@/components/canvas/ContextMenu.vue'
import { clampImportance } from '@/lib/noteMapping'

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select'
}

export type CanvasTranslate = (key: string, values?: Record<string, unknown>) => string

export interface CanvasNodeMenuActions {
  canEditCanvas: boolean
  canManageVisibility: boolean
  tags: Tag[]
  t: CanvasTranslate
  openEditor: (nodeId: string) => void
  toggleNodeTag: (node: GraphNode, tag: Tag, assigned: boolean) => void | Promise<void>
  createAndAssignTag: (node: GraphNode, name: string) => void | Promise<void>
  setImportance: (nodeId: string, importance: number) => void | Promise<void>
  toggleVisibility: (node: GraphNode) => void | Promise<void>
  archiveNode: (nodeId: string) => void | Promise<void>
  deleteNode: (nodeId: string) => void | Promise<void>
}

export function buildCanvasNodeMenu(
  node: GraphNode,
  actions: CanvasNodeMenuActions
): ContextMenuItem[] {
  if (!actions.canEditCanvas) {
    return [
      {
        id: 'open',
        label: actions.t('common.open'),
        onSelect: () => actions.openEditor(node.id),
      },
    ]
  }

  const tagNames = new Set(node.tags)
  const tagChildren: ContextMenuItem[] = [
    ...actions.tags.map((tag) => ({
      id: `tag-${tag.id}`,
      label: tag.name,
      checked: tagNames.has(tag.name),
      onSelect: () => actions.toggleNodeTag(node, tag, tagNames.has(tag.name)),
    })),
    { id: 'tag-sep', label: '', separator: true },
    {
      id: 'tag-new',
      label: actions.t('canvas.newTagMenu'),
      // Vvod v samom podmenyu vmesto window.prompt.
      input: {
        placeholder: actions.t('canvas.newTagPrompt'),
        onSubmit: (name) => actions.createAndAssignTag(node, name),
      },
    },
  ]

  const importanceChildren: ContextMenuItem[] = [1, 2, 3, 4, 5].map((level) => ({
    id: `imp-${level}`,
    label: actions.t('canvas.importanceLevel', { level }),
    checked: clampImportance(node.importance) === level,
    onSelect: () => actions.setImportance(node.id, level),
  }))

  const items: ContextMenuItem[] = [
    {
      id: 'open',
      label: actions.t('common.open'),
      onSelect: () => actions.openEditor(node.id),
    },
    { id: 'tags', label: actions.t('tags.title'), children: tagChildren },
    { id: 'importance', label: actions.t('importance.title'), children: importanceChildren },
  ]

  if (actions.canManageVisibility) {
    const visLabel =
      (node.visibility ?? 'public') === 'public'
        ? actions.t('canvas.makePrivate')
        : actions.t('canvas.makePublic')
    items.push({
      id: 'visibility',
      label: visLabel,
      onSelect: () => actions.toggleVisibility(node),
    })
  }

  items.push(
    {
      id: 'archive',
      label: actions.t('canvas.archiveNode'),
      onSelect: () => actions.archiveNode(node.id),
    },
    {
      id: 'delete',
      label: actions.t('canvas.deleteNode'),
      danger: true,
      onSelect: () => actions.deleteNode(node.id),
    }
  )

  return items
}

export interface CanvasPaneMenuActions {
  canEditCanvas: boolean
  t: CanvasTranslate
  createNoteAt: (position: XYPosition) => void | Promise<void>
  triggerImportAt: (position: XYPosition) => void
  fitAll: () => void
}

export function buildCanvasPaneMenu(
  flowPosition: XYPosition,
  actions: CanvasPaneMenuActions
): ContextMenuItem[] {
  const items: ContextMenuItem[] = []
  if (actions.canEditCanvas) {
    items.push(
      {
        id: 'create',
        label: actions.t('canvas.createNote'),
        onSelect: () => actions.createNoteAt(flowPosition),
      },
      {
        id: 'import',
        label: actions.t('canvas.importFile'),
        onSelect: () => actions.triggerImportAt(flowPosition),
      }
    )
  }
  items.push({
    id: 'zoom-center',
    label: actions.t('canvas.zoomCenter'),
    onSelect: () => actions.fitAll(),
  })
  return items
}

export interface CanvasHotkeysOptions {
  contextMenuOpen: () => boolean
  closeContextMenu: () => void
  overlayOpen: () => boolean
  canSearch: () => boolean
  focusSearch: () => void
  isInSearch: (target: EventTarget | null) => boolean
  canEditCanvas: Ref<boolean> | { value: boolean }
  selectedNodeId: Ref<string | null>
  onDeleteSelected: (nodeId: string) => void
}

/** Esc closes the context menu; Ctrl/Cmd+F focuses search; Delete removes the selected note. */
export function useCanvasHotkeys(options: CanvasHotkeysOptions): void {
  function onGlobalKeydown(event: KeyboardEvent) {
    const typing = isTypingTarget(event.target) || isTypingTarget(document.activeElement)
    const inCanvasSearch = options.isInSearch(event.target)

    if (event.key === 'Escape') {
      if (options.contextMenuOpen()) options.closeContextMenu()
      return
    }

    if (options.overlayOpen()) return

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      if (typing && !inCanvasSearch) return
      if (!options.canSearch()) return
      event.preventDefault()
      options.focusSearch()
      return
    }

    if (event.key !== 'Delete') return
    if (!options.canEditCanvas.value) return
    if (options.contextMenuOpen()) return
    if (typing) return

    const selectedId = options.selectedNodeId.value
    if (selectedId) {
      event.preventDefault()
      options.onDeleteSelected(selectedId)
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onGlobalKeydown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onGlobalKeydown)
  })
}
