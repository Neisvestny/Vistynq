/**
 * Active canvas (docs/architecture.md §stores, R04): canvas/edges/tags from
 * GraphResponse. Nodes go to `notes` store - no duplication.
 */
import { ref } from 'vue'
import { defineStore } from 'pinia'
import { canvasApi } from '@/api/canvas'
import { ApiError } from '@/api/http'
import type { Canvas, GraphEdge, GraphTag } from '@/api/types'
import { tGlobal } from '@/i18n'
import { useNotesStore } from '@/stores/notes'

export const useCanvasStore = defineStore('canvas', () => {
  const canvas = ref<Canvas | null>(null)
  const edges = ref<GraphEdge[]>([])
  const tags = ref<GraphTag[]>([])
  const loading = ref(true)
  const error = ref<ApiError | null>(null)

  /** Reject commits from requests started before a later load/reset. */
  let loadSequence = 0

  /** Full load: nodes go to notes-store, rest goes here. */
  async function load(id: string): Promise<void> {
    const sequence = ++loadSequence

    if (id === '') {
      if (sequence !== loadSequence) return
      error.value = new ApiError(404, 'NOT_FOUND', tGlobal('canvas.notFoundError'))
      loading.value = false
      clear()
      return
    }

    loading.value = true
    error.value = null
    try {
      const graph = await canvasApi.graph(id)
      if (sequence !== loadSequence) return
      canvas.value = graph.canvas
      edges.value = graph.edges
      tags.value = graph.tags
      useNotesStore().setNodes(graph.nodes)
    } catch (e) {
      if (sequence !== loadSequence) return
      error.value = e instanceof ApiError ? e : ApiError.network()
      clear()
    } finally {
      if (sequence === loadSequence) loading.value = false
    }
  }

  function clear(): void {
    canvas.value = null
    edges.value = []
    tags.value = []
    useNotesStore().clear()
  }

  function reset(): void {
    loadSequence += 1
    clear()
    loading.value = true
    error.value = null
  }

  return { canvas, edges, tags, loading, error, load, reset, clear }
})
