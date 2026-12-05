/**
 * Zametki (nody grafa) aktivnogo kanvasa (docs/architecture.md §stores, R04).
 * Zapolnyaetsya iz store `canvas` pri zagruzke GraphResponse.
 * Filtry vidimosti (vazhnost/aktualnost) — lokalnye (R27).
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { GraphNode, NoteVisibility } from '@/api/types'

export interface NodeGeometryPatch {
  x?: number
  y?: number
  width?: number
  /** Explicit height, or null to return to auto height by content. */
  height?: number | null
}

export interface NodePatch {
  title?: string
  importance?: number
  isRelevant?: boolean
  visibility?: NoteVisibility
  tags?: string[]
}

export function clampImportance(value: number): number {
  if (!Number.isFinite(value)) return 3
  return Math.min(5, Math.max(1, Math.round(value)))
}

function allImportanceLevels(): Record<number, boolean> {
  return { 1: true, 2: true, 3: true, 4: true, 5: true }
}

export const useNotesStore = defineStore('notes', () => {
  const nodes = ref<GraphNode[]>([])
  const selectedId = ref<string | null>(null)

  // R27: lokalnye filtry (ne vliyayut na BD)
  const importanceFilter = ref<Record<number, boolean>>(allImportanceLevels())
  const showIrrelevant = ref(false)

  /** Имена тегов, отмеченных галочками в меню тегов: заметки без ВСХ
   *  отмеченных тегов показываются полупрозрачными (локальный фильтр, R27). */
  const highlightTagNames = ref<string[]>([])

  /** Видимые заметки: неактуальные скрываются полностью, важность не
   *  прячет ноды — невыбранные уровни приглушаются (см. useGraph). */
  const visibleNodes = computed(() =>
    nodes.value.filter((node) => showIrrelevant.value || node.isRelevant)
  )
  /** id vidimykh nod — dlya filtratsii ryober v view. */
  const visibleNodeIds = computed(() => new Set(visibleNodes.value.map((node) => node.id)))
  const count = computed(() => nodes.value.length)

  function getNodeById(id: string): GraphNode | undefined {
    return nodes.value.find((node) => node.id === id)
  }

  function setNodes(next: GraphNode[]): void {
    nodes.value = next
    selectedId.value = null
  }

  function upsertNode(next: GraphNode): void {
    const index = nodes.value.findIndex((node) => node.id === next.id)
    if (index === -1) {
      nodes.value = [...nodes.value, next]
      return
    }
    const copy = nodes.value.slice()
    copy[index] = next
    nodes.value = copy
  }

  function removeNode(id: string): void {
    nodes.value = nodes.value.filter((node) => node.id !== id)
    if (selectedId.value === id) selectedId.value = null
  }

  function patchNode(id: string, patch: NodePatch): void {
    const index = nodes.value.findIndex((node) => node.id === id)
    if (index === -1) return
    const current = nodes.value[index]
    if (!current) return
    const next: GraphNode = {
      ...current,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.importance !== undefined ? { importance: clampImportance(patch.importance) } : {}),
      ...(patch.isRelevant !== undefined ? { isRelevant: patch.isRelevant } : {}),
      ...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
    }
    const copy = nodes.value.slice()
    copy[index] = next
    nodes.value = copy
  }

  function renameTagInNodes(fromName: string, toName: string): void {
    if (fromName === toName) return
    // Галочка-подсветка следует за переименованием тега.
    if (highlightTagNames.value.includes(fromName)) {
      highlightTagNames.value = Array.from(
        new Set(highlightTagNames.value.map((name) => (name === fromName ? toName : name)))
      )
    }
    let changed = false
    const copy = nodes.value.map((node) => {
      if (!node.tags.includes(fromName)) return node
      changed = true
      const tags = node.tags.map((t) => (t === fromName ? toName : t))
      return { ...node, tags: Array.from(new Set(tags)) }
    })
    if (changed) nodes.value = copy
  }

  function removeTagFromNodes(tagName: string): void {
    // Удалённый тег больше не может быть отмечен галочкой.
    if (highlightTagNames.value.includes(tagName)) {
      highlightTagNames.value = highlightTagNames.value.filter((name) => name !== tagName)
    }
    let changed = false
    const copy = nodes.value.map((node) => {
      if (!node.tags.includes(tagName)) return node
      changed = true
      return { ...node, tags: node.tags.filter((t) => t !== tagName) }
    })
    if (changed) nodes.value = copy
  }

  /** Lokalnoe (optimistichnoe) obnovlenie pozitsii/shiriny/vysoty nody (R26). */
  function updateNodeGeometry(id: string, patch: NodeGeometryPatch): void {
    const index = nodes.value.findIndex((node) => node.id === id)
    if (index === -1) return

    const current = nodes.value[index]
    if (!current) return

    const next: GraphNode = {
      ...current,
      ...(patch.x !== undefined ? { x: patch.x } : {}),
      ...(patch.y !== undefined ? { y: patch.y } : {}),
      ...(patch.width !== undefined ? { width: patch.width } : {}),
      ...(patch.height !== undefined ? { height: patch.height } : {}),
    }

    // Izbegaem lishney reaktivnoy zapisi, esli znacheniya ne izmenilis.
    if (
      next.x === current.x &&
      next.y === current.y &&
      next.width === current.width &&
      next.height === current.height
    ) {
      return
    }

    const copy = nodes.value.slice()
    copy[index] = next
    nodes.value = copy
  }

  function setImportanceEnabled(level: number, enabled: boolean): void {
    const key = clampImportance(level)
    if (importanceFilter.value[key] === enabled) return
    importanceFilter.value = { ...importanceFilter.value, [key]: enabled }
  }

  function setAllImportances(enabled: boolean): void {
    importanceFilter.value = { 1: enabled, 2: enabled, 3: enabled, 4: enabled, 5: enabled }
  }

  function setShowIrrelevant(value: boolean): void {
    showIrrelevant.value = value
  }

  /** Отметить/снять галочку тега в меню тегов. */
  function toggleHighlightTag(name: string): void {
    highlightTagNames.value = highlightTagNames.value.includes(name)
      ? highlightTagNames.value.filter((item) => item !== name)
      : [...highlightTagNames.value, name]
  }

  /** Снять все галочки тегов (кнопка «Сбросить» в меню тегов). */
  function resetHighlightTags(): void {
    highlightTagNames.value = []
  }

  function resetFilters(): void {
    importanceFilter.value = allImportanceLevels()
    showIrrelevant.value = false
    highlightTagNames.value = []
  }

  function select(id: string | null): void {
    selectedId.value = id
  }

  function clear(): void {
    nodes.value = []
    selectedId.value = null
    resetFilters()
  }

  return {
    nodes,
    selectedId,
    importanceFilter,
    showIrrelevant,
    highlightTagNames,
    visibleNodes,
    visibleNodeIds,
    count,
    getNodeById,
    setNodes,
    upsertNode,
    removeNode,
    patchNode,
    renameTagInNodes,
    removeTagFromNodes,
    updateNodeGeometry,
    setImportanceEnabled,
    setAllImportances,
    setShowIrrelevant,
    toggleHighlightTag,
    resetHighlightTags,
    resetFilters,
    select,
    clear,
  }
})
