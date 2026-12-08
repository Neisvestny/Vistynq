import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { MarkerType } from '@vue-flow/core'
import type { Edge, Node } from '@vue-flow/core'
import type { NoteNodeData } from '@/components/canvas/NoteNode.vue'
import { useAccessGuard } from '@/composables/useAccessGuard'
import { useCanvasStore } from '@/stores/canvas'
import { clampImportance, useNotesStore } from '@/stores/notes'

export type CanvasFlowNodeData = NoteNodeData

export interface UseGraphOptions {
  editableLayout?: MaybeRefOrGetter<boolean>
  selectable?: MaybeRefOrGetter<boolean>
  selectedNodeId?: MaybeRefOrGetter<string | null>
  hoveredNodeId?: MaybeRefOrGetter<string | null>
  interactive?: boolean
}

export function useGraph(options: UseGraphOptions = {}) {
  const canvasStore = useCanvasStore()
  const notesStore = useNotesStore()
  const guard = useAccessGuard()

  const tagColors = computed<Record<string, string>>(() =>
    Object.fromEntries(canvasStore.tags.map((tag) => [tag.name, tag.color]))
  )

  const editableLayout = computed(() => {
    if (options.interactive === true) return true
    return toValue(options.editableLayout) === true
  })
  const selectable = computed(() => toValue(options.selectable) === true || editableLayout.value)
  const selectedNodeId = computed(() => toValue(options.selectedNodeId) ?? null)
  const hoveredNodeId = computed(() => toValue(options.hoveredNodeId) ?? null)

  const visibleNodes = computed(() => notesStore.visibleNodes)
  const visibleNodeIds = computed(() => notesStore.visibleNodeIds)

  const dimmedNodeIds = computed<Set<string>>(() => {
    const highlight = notesStore.highlightTagNames
    const dimmingTags = highlight.length > 0
    const importanceFilter = notesStore.importanceFilter
    const dimmingImportance = Object.values(importanceFilter).some((on) => !on)
    if (!dimmingTags && !dimmingImportance) return new Set()
    return new Set(
      visibleNodes.value
        .filter((node) => {
          const lacksTags = dimmingTags && !highlight.every((name) => node.tags.includes(name))
          const lacksImportance =
            dimmingImportance && importanceFilter[clampImportance(node.importance)] === false
          return lacksTags || lacksImportance
        })
        .map((node) => node.id)
    )
  })

  const flowNodes = computed<Node<CanvasFlowNodeData>[]>(() => {
    const dimmedIds = dimmedNodeIds.value
    return visibleNodes.value.map((node) => {
      const canMove = editableLayout.value && guard.canMoveResizeNode(node)
      const dimmed = dimmedIds.has(node.id)

      return {
        id: node.id,
        type: 'note',
        position: { x: node.x, y: node.y },
        width: node.width || 220,
        height: node.height ?? undefined,
        draggable: canMove,
        selectable: selectable.value,
        class: dimmed ? 'note-flow-node--dimmed' : '',
        data: {
          title: node.title,
          importance: node.importance,
          tags: node.tags,
          tagColors: tagColors.value,
          visibility: node.visibility,
          authorId: node.authorId,
          isRelevant: node.isRelevant,
          canMove,
          fixedHeight: node.height != null,
        },
      }
    })
  })

  const flowEdges = computed<Edge[]>(() => {
    const selectedNode = selectedNodeId.value
    const hoveredNode = hoveredNodeId.value

    return canvasStore.edges.flatMap((edge) => {
      if (!visibleNodeIds.value.has(edge.from) || !visibleNodeIds.value.has(edge.to)) return []

      const classes = [
        'canvas-edge',
        'canvas-edge--indirect',
        dimmedNodeIds.value.has(edge.from) ? 'canvas-edge--dimmed' : '',
        selectedNode && (edge.from === selectedNode || edge.to === selectedNode)
          ? 'canvas-edge--highlighted'
          : '',
        hoveredNode && (edge.from === hoveredNode || edge.to === hoveredNode)
          ? 'canvas-edge--hovered'
          : '',
      ]
        .filter(Boolean)
        .join(' ')

      const edgeNode = {
        id: edge.id,
        source: edge.from,
        target: edge.to,
        type: 'linkEdge',
        selectable: false,
        focusable: false,
        deletable: false,
        markerEnd: MarkerType.ArrowClosed,
        class: classes,
      } as Edge
      return [edgeNode]
    })
  })

  return {
    canvasStore,
    notesStore,
    guard,
    tagColors,
    visibleNodes,
    visibleNodeIds,
    flowNodes,
    flowEdges,
  }
}
