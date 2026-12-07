<script setup lang="ts">
/**
 * CanvasView (docs/ui-ux.md §2) - canvas page: loading/errors/header,
 * interactive graph render (R25), drag/resize + persist (R26),
 * menus/filters/search/tags (R27).
 */
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Archive, Shield } from '@lucide/vue'
import type { NodeChange, XYPosition } from '@vue-flow/core'
import { accessApi } from '@/api/access'
import { canvasApi } from '@/api/canvas'
import { ApiError } from '@/api/http'
import { notesApi } from '@/api/notes'
import { tagsApi } from '@/api/tags'
import { notify } from '@/api/notify'
import type { GraphNode, Note, NoteDetail, Tag } from '@/api/types'
import ArchiveDialog from '@/components/canvas/ArchiveDialog.vue'
import AppBrand from '@/components/AppBrand.vue'
import CanvasAccessDialog from '@/components/access/CanvasAccessDialog.vue'
import CanvasBoard from '@/components/canvas/CanvasBoard.vue'
import CanvasSearch from '@/components/canvas/CanvasSearch.vue'
import ContextMenu, { type ContextMenuItem } from '@/components/canvas/ContextMenu.vue'
import ImportanceFilter from '@/components/canvas/ImportanceFilter.vue'
import TagMenu from '@/components/canvas/TagMenu.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiTooltip from '@/components/ui/UiTooltip.vue'
import UserAvatarMenu from '@/components/UserAvatarMenu.vue'
import { useAccessGuard } from '@/composables/useAccessGuard'
import {
  buildCanvasNodeMenu,
  buildCanvasPaneMenu,
  useCanvasHotkeys,
} from '@/composables/useCanvasCommands'
import { useContextMenu } from '@/composables/useContextMenu'
import { useGraph } from '@/composables/useGraph'
import { useNodePositionSync } from '@/composables/useNodePositionSync'
import { useUserMenuItems } from '@/composables/useUserMenuItems'
import { useUnsupportedResolution } from '@/composables/useUnsupportedResolution'
import type { SavePlan } from '@/composables/useNoteDraft'
import type { ArchiveChange } from '@/lib/archive'
import { nextAutoTitle } from '@/lib/autoTitle'
import { noteDetailToGraphNode, noteToGraphNode } from '@/lib/noteMapping'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'
import { useI18n } from 'vue-i18n'

/** Tiptap is heavy - load editor panel only on first open (R28). */
const NoteEditorModal = defineAsyncComponent(() => import('@/components/note/NoteEditorModal.vue'))

type PaneMenuContext = { kind: 'pane'; flowPosition: XYPosition }
type NodeMenuContext = { kind: 'node'; nodeId: string }
type MenuContext = PaneMenuContext | NodeMenuContext

/**
 * Высота новой заметки на канвасе, px: фиксированная (а не авто по контенту),
 * нижняя граница диапазона ресайза 40..400 (0012_note_min_size_40).
 */
const NEW_NOTE_HEIGHT_PX = 60

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const store = useCanvasStore()
const notesStore = useNotesStore()
const { canEditCanvas, canManageCanvasAccess, canReadOnly, isOwner, isEditor, userId } =
  useAccessGuard()

/** Флаг доступа ко второму хэдеру: роль владельца/редактора или «Только чтение». */
const accessBadge = computed<{ tone: 'owner' | 'editor' | 'viewer'; label: string } | null>(() => {
  if (isOwner.value) return { tone: 'owner', label: t('canvas.roleOwner') }
  if (isEditor.value) return { tone: 'editor', label: t('canvas.roleEditor') }
  if (canReadOnly.value) return { tone: 'viewer', label: t('canvas.readOnly') }
  return null
})
const userMenuItems = useUserMenuItems()

/** Экран «неподдерживаемое разрешение»: окно уже 236px или ниже 420px. */
const unsupportedResolution = useUnsupportedResolution()

const tagMenuOpen = ref(false)
const importanceMenuOpen = ref(false)

/** Note editor panel (R28). Kept mounted after the first open for close animations. */
const editorMounted = ref(false)
const editorOpen = ref(false)
const editorRef = ref<{ requestClose: (after?: () => void) => boolean } | null>(null)
const deleteTargetId = ref<string | null>(null)
const deletingNote = ref(false)
const editorNoteId = ref<string | null>(null)

/** Archive panel (R29). */
const archiveOpen = ref(false)
const canvasAccessOpen = ref(false)

/** Selected node (R34 hotkeys). */
const selectedNodeId = ref<string | null>(null)
const hoveredNodeId = ref<string | null>(null)

const { flowNodes, flowEdges, visibleNodes } = useGraph({
  editableLayout: true,
  selectable: true,
  selectedNodeId,
  hoveredNodeId,
})

const boardRef = ref<InstanceType<typeof CanvasBoard> | null>(null)
const canvasSearchRef = ref<InstanceType<typeof CanvasSearch> | null>(null)

/** Мобильный режим (≤767px): используется для видимости строки поиска. */
const isNarrow = ref(false)
const narrowMediaQuery =
  typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)') : null
const syncNarrow = () => {
  isNarrow.value = narrowMediaQuery?.matches ?? false
  updateSearchVisibility()
}

/** Строка поиска: на мобильном прячем, если ей остаётся меньше 100px. */
const headerRowRef = ref<HTMLElement | null>(null)
const searchHidden = ref(false)
let headerResizeObserver: ResizeObserver | null = null

const updateSearchVisibility = () => {
  const row = headerRowRef.value
  if (!row) return
  if (!isNarrow.value) {
    searchHidden.value = false
    return
  }
  // Левая и правая части не сжимаются — их ширина стабильна, значит
  // доступная ширину поиска считаем из ширины строки без угадывания.
  const start = row.querySelector<HTMLElement>('.canvas-view__header-start')
  const end = row.querySelector<HTMLElement>('.canvas-view__header-end')
  const gap = Number.parseFloat(getComputedStyle(row).gap) || 0
  const available = row.clientWidth - (start?.offsetWidth ?? 0) - (end?.offsetWidth ?? 0) - gap * 2
  searchHidden.value = available < 100
}
const contextMenu = useContextMenu<MenuContext>()
const contextMenuRef = ref<InstanceType<typeof ContextMenu> | null>(null)

const fileInputRef = ref<HTMLInputElement | null>(null)
const importAt = ref<XYPosition | null>(null)
const canvasFileDragDepth = ref(0)
const isCanvasFileDragging = computed(() => canvasFileDragDepth.value > 0)

const canvasId = computed(() => store.canvas?.id ?? null)
const positionSync = useNodePositionSync(canvasId)

/** Store aliases for template (v-if narrows type like local refs). */
const graph = computed(() => store.canvas)
const loading = computed(() => store.loading)
const error = computed(() => store.error)

/**
 * Read-only канвас (viewer) не даёт двигать/ресайзить вообще — включая
 * собственные заметки: бэкенд PATCH /nodes/{id} требует ≥editor.
 */
const canLayoutInteract = computed(() => canEditCanvas.value)

let graphLoadSeq = 0

/** Reject commits from requests started before a canvas switch/reload. */
function isCurrentGraph(canvasIdAtStart: string | null | undefined, seq: number): boolean {
  return seq === graphLoadSeq && Boolean(canvasIdAtStart) && canvasIdAtStart === canvasId.value
}

async function loadGraph() {
  const id = route.params.id
  const sequence = ++graphLoadSeq
  selectedNodeId.value = null
  hoveredNodeId.value = null
  await store.load(typeof id === 'string' ? id : '')
  if (sequence !== graphLoadSeq || (typeof id === 'string' && canvasId.value !== id)) return
  positionSync.syncFromNodes()
}

function applyPositionChange(id: string, position?: XYPosition) {
  if (!position) return
  positionSync.applyAndSchedule(id, { x: position.x, y: position.y })
}

function onNodesChange(changes: NodeChange[]) {
  for (const change of changes) {
    if (change.type === 'position' && change.position) {
      // During drag, update locally and debounce persistence.
      if (change.dragging) {
        positionSync.beginGesture(change.id)
        notesStore.updateNodeGeometry(change.id, { x: change.position.x, y: change.position.y })
        positionSync.scheduleSave(change.id)
      } else {
        applyPositionChange(change.id, change.position)
      }
    }
    if (change.type === 'dimensions' && change.dimensions && change.resizing) {
      // Intermediate resize: update width/height locally, persist on resize-end.
      notesStore.updateNodeGeometry(change.id, {
        width: change.dimensions.width,
        height: change.dimensions.height,
      })
    }
  }
}

function onNodeDragStart(payload: { id: string; position: XYPosition }) {
  positionSync.beginGesture(payload.id)
}

function onNodeDrag(payload: { id: string; position: XYPosition }) {
  positionSync.beginGesture(payload.id)
  notesStore.updateNodeGeometry(payload.id, { x: payload.position.x, y: payload.position.y })
  positionSync.scheduleSave(payload.id)
}

function onNodeDragStop(payload: { id: string; position: XYPosition }) {
  positionSync.applyAndFlush(payload.id, { x: payload.position.x, y: payload.position.y })
}

function onNodeResizeEnd(payload: {
  id: string
  width: number
  height?: number
  x?: number
  y?: number
}) {
  const patch: { x?: number; y?: number; width: number; height?: number } = { width: payload.width }
  if (typeof payload.x === 'number') patch.x = payload.x
  if (typeof payload.y === 'number') patch.y = payload.y
  if (typeof payload.height === 'number') patch.height = payload.height
  positionSync.applyAndFlush(payload.id, patch)
}

function onSearchSelect(nodeId: string) {
  notesStore.select(nodeId)
  requestAnimationFrame(() => {
    boardRef.value?.focusNode(nodeId)
  })
}

function openEditor(nodeId: string) {
  const proceed = () => {
    archiveOpen.value = false
    notesStore.select(nodeId)
    editorNoteId.value = nodeId
    editorMounted.value = true
    editorOpen.value = true
  }
  if (editorOpen.value && !editorRef.value) return
  if (editorOpen.value && editorRef.value) {
    editorRef.value.requestClose(proceed)
    return
  }
  proceed()
}

/** Переход по ссылке внутри редактора: подсвечиваем целевую заметку на канвасе. */
watch(editorNoteId, (id) => {
  if (editorOpen.value && id) notesStore.select(id)
})

function openArchive() {
  const proceed = () => {
    editorOpen.value = false
    archiveOpen.value = true
  }
  if (editorOpen.value && !editorRef.value) return
  if (editorOpen.value && editorRef.value) {
    editorRef.value.requestClose(proceed)
    return
  }
  proceed()
}

function onCanvasAccessLevelChanged(payload: {
  level: 'private' | 'public'
  publicSlug: string | null
}): void {
  if (store.canvas) {
    store.canvas = {
      ...store.canvas,
      access: { ...store.canvas.access, level: payload.level, publicSlug: payload.publicSlug },
    }
  }
}

/**
 * Silent graph refresh after changes affecting edges/visibility (R28/R29).
 * Flush pending geometry first, otherwise a debounced position PATCH
 * may overwrite fresh data.
 */
async function refreshGraphSilently(notifyOnError = true): Promise<boolean> {
  const cid = canvasId.value
  if (!cid) return false
  await positionSync.flushAll()
  try {
    const graph = await canvasApi.graph(cid)
    if (canvasId.value !== cid) return false
    store.edges = graph.edges
    store.tags = graph.tags
    notesStore.setNodes(graph.nodes)
    positionSync.syncFromNodes()
    return true
  } catch {
    if (notifyOnError) {
      notify({
        title: t('canvas.refreshError'),
        description: t('canvas.refreshErrorDescription'),
        status: 'error',
      })
    }
    return false
  }
}

/**
 * After editor save (R28): body/tags affect edges, so refresh graph for them;
 * other fields use a local node upsert.
 */
async function onNoteSaved(detail: NoteDetail, plan: SavePlan): Promise<void> {
  const needsGraphRefresh = plan.bodyMd !== undefined || plan.manifestPatch?.tagIds !== undefined

  if (needsGraphRefresh) {
    // Silent refresh must not break an already saved note - fall back
    // to local node update.
    if (await refreshGraphSilently(false)) return
  } else {
    await positionSync.flushAll()
  }

  notesStore.upsertNode(
    noteDetailToGraphNode(detail, notesStore.getNodeById(detail.id), store.tags)
  )
}

/** Tag list changed on the server: flush pending geometry, then refresh once. */
async function onTagsChanged(): Promise<void> {
  await positionSync.flushAll()
  await refreshGraphSilently(false)
}

/** Sync archive action result with the graph (R29). */
async function onArchiveChange(change: ArchiveChange): Promise<void> {
  if (change.kind === 'restore') {
    // Node returns to its preserved position, links to it reappear.
    if (!(await refreshGraphSilently())) {
      notesStore.upsertNode(noteToGraphNode(change.note, store.tags, userId.value ?? ''))
    }
    return
  }

  // Permanent delete drops the node and every incident edge server-side.
  await refreshGraphSilently()
}

function isAuthorOrCanvasOwner(node: GraphNode): boolean {
  const uid = userId.value
  if (uid && node.authorId === uid) return true
  return store.canvas?.access.myRole === 'owner' || store.canvas?.ownerId === uid
}

function graphNodeFromNote(note: Note): GraphNode {
  return noteToGraphNode(note, store.tags, userId.value ?? '')
}

async function createNoteAt(position: XYPosition) {
  const cid = store.canvas?.id
  const seq = graphLoadSeq
  if (!cid) return
  try {
    // Авто-имя: «Заметка N» / «Note N» — макс. номер среди существующих + 1.
    const note = await notesApi.create(cid, {
      title: nextAutoTitle(
        notesStore.nodes.map((node) => node.title),
        t('note.autoTitle', { n: '{n}' })
      ),
      x: Math.round(position.x),
      y: Math.round(position.y),
      height: NEW_NOTE_HEIGHT_PX,
    })
    if (!isCurrentGraph(cid, seq)) return
    notesStore.upsertNode(graphNodeFromNote(note))
    notesStore.select(note.id)
  } catch (e) {
    notify({
      title: t('canvas.noteCreateFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

async function setImportance(nodeId: string, importance: number) {
  try {
    await notesApi.updateManifest(nodeId, { importance })
    notesStore.patchNode(nodeId, { importance })
  } catch (e) {
    notify({
      title: t('canvas.importanceFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

async function archiveNode(nodeId: string) {
  try {
    // Persist the current position before the note leaves the canvas so it
    // comes back to the same place on restore.
    await positionSync.flushAll()
    await notesApi.archive(nodeId)
    await refreshGraphSilently()
  } catch (e) {
    notify({
      title: t('canvas.noteArchiveFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

async function deleteNodePermanently(nodeId: string) {
  await positionSync.flushAll()
  deleteTargetId.value = nodeId
}

function onDeleteDialogOpen(value: boolean) {
  if (!value && !deletingNote.value) deleteTargetId.value = null
}

async function confirmDeleteNote() {
  const nodeId = deleteTargetId.value
  if (!nodeId || deletingNote.value) return
  deletingNote.value = true
  try {
    await notesApi.remove(nodeId)
    deleteTargetId.value = null
    await refreshGraphSilently()
  } catch (e) {
    notify({
      title: t('canvas.noteDeleteFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  } finally {
    deletingNote.value = false
  }
}

async function toggleVisibility(node: GraphNode) {
  const next = (node.visibility ?? 'public') === 'public' ? 'private' : 'public'
  try {
    await accessApi.setNoteVisibility(node.id, next)
    notesStore.patchNode(node.id, { visibility: next })
  } catch (e) {
    notify({
      title: t('canvas.visibilityFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

function getTagIdsForNode(node: GraphNode): string[] {
  const byName = new Map(store.tags.map((t) => [t.name, t.id]))
  return node.tags.map((name) => byName.get(name)).filter((id): id is string => Boolean(id))
}

async function toggleNodeTag(node: GraphNode, tag: Tag, assigned: boolean) {
  const current = new Set(getTagIdsForNode(node))
  if (assigned) current.delete(tag.id)
  else current.add(tag.id)
  try {
    await notesApi.updateManifest(node.id, { tagIds: Array.from(current) })
    const names = store.tags.filter((t) => current.has(t.id)).map((t) => t.name)
    notesStore.patchNode(node.id, { tags: names })
  } catch (e) {
    notify({
      title: t('canvas.tagsUpdateFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

async function createAndAssignTag(node: GraphNode, name: string) {
  const cid = store.canvas?.id
  const trimmed = name.trim()
  if (!cid || !trimmed) return
  try {
    const tag = await tagsApi.create(cid, { name: trimmed })
    store.tags = [...store.tags, tag].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    const ids = Array.from(new Set([...getTagIdsForNode(node), tag.id]))
    await notesApi.updateManifest(node.id, { tagIds: ids })
    const names = store.tags.filter((t) => ids.includes(t.id)).map((t) => t.name)
    notesStore.patchNode(node.id, { tags: names })
  } catch (e) {
    notify({
      title: t('canvas.tagCreateFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

function triggerImportAt(position: XYPosition) {
  importAt.value = position
  fileInputRef.value?.click()
}

async function importTextFileAt(file: File, pos: XYPosition | null) {
  const cid = store.canvas?.id
  if (!cid) return
  try {
    const note = await notesApi.createFromText(cid, {
      file,
      x: pos ? Math.round(pos.x) : undefined,
      y: pos ? Math.round(pos.y) : undefined,
      height: NEW_NOTE_HEIGHT_PX,
    })
    notesStore.upsertNode(graphNodeFromNote(note))
    notesStore.select(note.id)
  } catch (e) {
    notify({
      title: t('canvas.fileImportFailed'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  }
}

async function onImportFileChange(event: Event) {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  const pos = importAt.value
  if (input) input.value = ''
  importAt.value = null
  if (!file) return
  await importTextFileAt(file, pos)
}

function canvasDropPosition(event: DragEvent): XYPosition | null {
  const board = boardRef.value as unknown as {
    screenToFlowCoordinate?: (p: { x: number; y: number }) => XYPosition
  } | null
  if (board?.screenToFlowCoordinate) {
    return board.screenToFlowCoordinate({ x: event.clientX, y: event.clientY })
  }
  return null
}

function hasFileDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

function onCanvasDragEnter(event: DragEvent) {
  if (!hasFileDrag(event)) return
  event.preventDefault()
  canvasFileDragDepth.value += 1
}

function onCanvasDragOver(event: DragEvent) {
  if (!hasFileDrag(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onCanvasDragLeave(event: DragEvent) {
  if (!hasFileDrag(event)) return
  event.preventDefault()
  canvasFileDragDepth.value = Math.max(0, canvasFileDragDepth.value - 1)
}

async function onCanvasDrop(event: DragEvent) {
  if (!hasFileDrag(event)) return
  event.preventDefault()
  canvasFileDragDepth.value = 0

  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length === 0) return

  const pos = canvasDropPosition(event)

  for (const file of files) {
    const name = file.name.toLowerCase()
    const type = file.type.toLowerCase()
    const isText = name.endsWith('.md') || name.endsWith('.txt')
    const isImage = type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(name)
    const isAudio = type.startsWith('audio/') || /\.(mp3|ogg|wav)$/i.test(name)

    if (isText) {
      if (!canEditCanvas.value) {
        notify({
          title: t('canvas.insufficientRights'),
          description: t('canvas.importEditorOnly'),
          status: 'error',
        })
        continue
      }
      await importTextFileAt(file, pos)
      continue
    }

    // Изображения и аудио добавляются внутри заметки — молча пропускаем.
    if (isImage || isAudio) continue

    notify({
      title: t('canvas.unsupportedFile'),
      description: t('canvas.unsupportedFileDescription'),
      status: 'error',
    })
  }
}

function translate(key: string, values?: Record<string, unknown>): string {
  return values ? String(t(key, values)) : String(t(key))
}

function buildNodeMenu(node: GraphNode): ContextMenuItem[] {
  return buildCanvasNodeMenu(node, {
    canEditCanvas: canEditCanvas.value,
    canManageVisibility: isAuthorOrCanvasOwner(node),
    tags: store.tags,
    t: translate,
    openEditor,
    toggleNodeTag,
    createAndAssignTag,
    setImportance,
    toggleVisibility,
    archiveNode,
    deleteNode: deleteNodePermanently,
  })
}

function buildPaneMenu(flowPosition: XYPosition): ContextMenuItem[] {
  return buildCanvasPaneMenu(flowPosition, {
    canEditCanvas: canEditCanvas.value,
    t: translate,
    createNoteAt,
    triggerImportAt,
    fitAll: () => boardRef.value?.fitAll(),
  })
}

const menuItems = computed<ContextMenuItem[]>(() => {
  const ctx = contextMenu.context.value
  if (!ctx) return []
  if (ctx.kind === 'pane') return buildPaneMenu(ctx.flowPosition)
  const node = notesStore.getNodeById(ctx.nodeId)
  if (!node) return []
  return buildNodeMenu(node)
})

watch(
  () => [contextMenu.state.open, menuItems.value.length] as const,
  ([open, count]) => {
    if (open && count === 0) contextMenu.close()
  }
)

watch(
  [contextMenuRef, () => contextMenu.state.open],
  () => {
    const exposed = contextMenuRef.value?.menuRef as
      HTMLElement | { value: HTMLElement | null } | null | undefined
    contextMenu.menuEl.value =
      exposed && typeof exposed === 'object' && 'value' in exposed
        ? exposed.value
        : ((exposed as HTMLElement | null) ?? null)
  },
  { flush: 'post' }
)

function onPaneContextMenu(payload: { event: MouseEvent; flowPosition: XYPosition }) {
  selectedNodeId.value = null
  const items = buildPaneMenu(payload.flowPosition)
  if (items.length === 0) return
  contextMenu.open(payload.event, { kind: 'pane', flowPosition: payload.flowPosition })
}

function onPaneClick() {
  selectedNodeId.value = null
}

function onNodeContextMenu(payload: { event: MouseEvent; nodeId: string }) {
  selectedNodeId.value = payload.nodeId
  contextMenu.open(payload.event, { kind: 'node', nodeId: payload.nodeId })
}

function onNodeClick(payload: { event: MouseEvent; nodeId: string }) {
  selectedNodeId.value = payload.nodeId
}

function onNodeFocus(nodeId: string) {
  selectedNodeId.value = nodeId || null
}

function onNodeHover(nodeId: string | null) {
  hoveredNodeId.value = nodeId
}

function onNodeDelete(nodeId: string) {
  if (!canEditCanvas.value) return
  void deleteNodePermanently(nodeId)
}

useCanvasHotkeys({
  contextMenuOpen: () => contextMenu.state.open,
  closeContextMenu: () => contextMenu.close(),
  overlayOpen: () => editorOpen.value || archiveOpen.value || canvasAccessOpen.value,
  canSearch: () =>
    !unsupportedResolution.value && !error.value && !loading.value && Boolean(store.canvas),
  focusSearch: () => canvasSearchRef.value?.focus(),
  isInSearch: (target) =>
    Boolean(target && canvasSearchRef.value?.rootEl?.contains(target as Node)),
  canEditCanvas,
  selectedNodeId,
  onDeleteSelected: (nodeId) => {
    void deleteNodePermanently(nodeId)
  },
})

onMounted(() => {
  void loadGraph()
  syncNarrow()
  narrowMediaQuery?.addEventListener('change', syncNarrow)
  headerResizeObserver = new ResizeObserver(() => updateSearchVisibility())
  if (headerRowRef.value) headerResizeObserver.observe(headerRowRef.value)
  updateSearchVisibility()
})

/* Шапка монтируется заново после экрана неподдерживаемого разрешения —
   подключаем наблюдатель её размеров к новому элементу. */
watch(unsupportedResolution, async (unsupported) => {
  if (unsupported) return
  await nextTick()
  if (headerRowRef.value && headerResizeObserver) {
    headerResizeObserver.observe(headerRowRef.value)
  }
  updateSearchVisibility()
})

// Navigating between canvases on the same route reloads the graph
watch(
  () => route.params.id,
  async (id, prev) => {
    if (id !== prev) {
      await positionSync.flushAll()
      await loadGraph()
    }
  }
)

watch(
  () => store.canvas?.id,
  (id, prev) => {
    if (id && id !== prev) positionSync.syncFromNodes()
  }
)

onBeforeUnmount(() => {
  narrowMediaQuery?.removeEventListener('change', syncNarrow)
  headerResizeObserver?.disconnect()
  headerResizeObserver = null
  void positionSync.flushAll()
})
</script>

<template>
  <div class="canvas-view" :class="{ 'canvas-view--unsupported': unsupportedResolution }">
    <!-- Неподдерживаемое разрешение (окно < 236px или < 420px):
         только кнопка на главную, аватар и сообщение. -->
    <template v-if="unsupportedResolution">
      <div class="canvas-view__topbar">
        <header class="canvas-view__header">
          <div class="canvas-view__header-start">
            <div class="canvas-view__brand">
              <AppBrand />
            </div>
          </div>

          <div class="canvas-view__header-end">
            <UserAvatarMenu :items="userMenuItems" />
          </div>
        </header>
      </div>

      <div class="canvas-view__unsupported" role="status">
        <p class="canvas-view__unsupported-title">{{ t('canvas.unsupportedResolutionTitle') }}</p>
        <p class="canvas-view__unsupported-text">{{ t('canvas.unsupportedResolutionText') }}</p>
      </div>
    </template>

    <template v-else>
      <!-- Unified canvas header: brand | search | actions -->
      <!-- Оверлей шапки: первая строка + второй хэдер под ней -->
      <div class="canvas-view__topbar">
        <header ref="headerRowRef" class="canvas-view__header">
          <div class="canvas-view__header-start">
            <div class="canvas-view__brand">
              <AppBrand />
            </div>
          </div>

          <div v-show="!searchHidden" class="canvas-view__header-center">
            <CanvasSearch
              v-if="graph"
              ref="canvasSearchRef"
              :canvas-id="graph.id"
              @select="onSearchSelect"
            />
          </div>

          <div class="canvas-view__header-end">
            <div class="canvas-view__actions">
              <TagMenu v-if="graph" v-model:open="tagMenuOpen" @changed="onTagsChanged" />
              <ImportanceFilter v-if="graph" v-model:open="importanceMenuOpen" />
              <UiTooltip v-if="canEditCanvas" :label="t('canvas.archive')">
                <UiButton
                  variant="surface"
                  size="sm"
                  icon
                  :aria-label="t('canvas.archive')"
                  :disabled="loading"
                  @click="openArchive"
                >
                  <Archive :size="16" />
                </UiButton>
              </UiTooltip>
              <UiTooltip v-if="canManageCanvasAccess" :label="t('canvas.access')">
                <UiButton
                  variant="surface"
                  size="sm"
                  icon
                  :aria-label="t('canvas.access')"
                  :disabled="loading"
                  @click="canvasAccessOpen = true"
                >
                  <Shield :size="16" />
                </UiButton>
              </UiTooltip>
            </div>
            <UserAvatarMenu :items="userMenuItems" />
          </div>
        </header>

        <!-- Второй хэдер: слева название канваса, справа флаг доступа.
           Одинаково на десктопе и на мобильном (≤767px). -->
        <div v-if="graph || accessBadge" class="canvas-view__subheader">
          <div v-if="graph" class="canvas-view__canvas-name">
            <h1 class="canvas-view__title">{{ graph.title }}</h1>
          </div>
          <UiBadge v-if="accessBadge" :tone="accessBadge.tone">{{ accessBadge.label }}</UiBadge>
        </div>
      </div>

      <!-- Loading -->
      <div v-if="loading" class="canvas-view__board canvas-view__board--loading" aria-busy="true">
        <div class="canvas-view__skeleton" />
      </div>

      <!-- Error -->
      <div v-else-if="error" class="canvas-view__error">
        <p class="canvas-view__error-title">
          {{
            error.status === 404 || error.status === 403
              ? t('canvas.notFound')
              : t('canvas.loadError')
          }}
        </p>
        <p class="canvas-view__error-text">{{ error.message }}</p>
        <div class="canvas-view__error-actions">
          <UiButton size="sm" @click="router.push({ name: 'dashboard' })">{{
            t('canvas.toCanvasList')
          }}</UiButton>
          <UiButton
            v-if="error.status !== 404 && error.status !== 403"
            variant="ghost"
            size="sm"
            @click="loadGraph"
          >
            {{ t('common.retry') }}
          </UiButton>
        </div>
      </div>

      <!-- Graph -->
      <div
        v-else
        class="canvas-view__board"
        @dragenter="onCanvasDragEnter"
        @dragover="onCanvasDragOver"
        @dragleave="onCanvasDragLeave"
        @drop="onCanvasDrop"
      >
        <div v-if="isCanvasFileDragging" class="canvas-view__drop-overlay" aria-hidden="true">
          <div class="canvas-view__drop-overlay-card">
            {{ t('canvas.dropToCreate') }}
          </div>
        </div>
        <input
          ref="fileInputRef"
          type="file"
          accept=".md,.txt,text/markdown,text/plain"
          class="canvas-view__file-input"
          @change="onImportFileChange"
        />

        <CanvasBoard
          ref="boardRef"
          :nodes="flowNodes"
          :edges="flowEdges"
          :layout-editable="canLayoutInteract"
          @nodes-change="onNodesChange"
          @node-drag-start="onNodeDragStart"
          @node-drag="onNodeDrag"
          @node-drag-stop="onNodeDragStop"
          @node-resize-end="onNodeResizeEnd"
          @pane-click="onPaneClick"
          @pane-context-menu="onPaneContextMenu"
          @node-click="onNodeClick"
          @node-context-menu="onNodeContextMenu"
          @node-open="openEditor"
          @node-focus="onNodeFocus"
          @node-hover="onNodeHover"
          @node-delete="onNodeDelete"
        >
          <!-- Empty canvas -->
          <div v-if="visibleNodes.length === 0" class="canvas-view__empty">
            <p class="canvas-view__empty-title">{{ t('canvas.emptyTitle') }}</p>
            <p class="canvas-view__empty-text">
              {{ t('canvas.emptyText') }}
            </p>
          </div>
        </CanvasBoard>

        <ContextMenu
          ref="contextMenuRef"
          :open="contextMenu.state.open"
          :x="contextMenu.state.x"
          :y="contextMenu.state.y"
          :items="menuItems"
          @close="contextMenu.close()"
        />

        <!-- R28: note editor dialog (read-only determined inside) -->
        <NoteEditorModal
          v-if="editorMounted"
          ref="editorRef"
          v-model:open="editorOpen"
          v-model:note-id="editorNoteId"
          @saved="onNoteSaved"
        />

        <!-- R29: archive of not relevant/deleted notes (>=editor) -->
        <ArchiveDialog
          v-if="canEditCanvas && archiveOpen"
          v-model:open="archiveOpen"
          :canvas-id="canvasId"
          @before-action="(done) => void positionSync.flushAll().then(done)"
          @changed="onArchiveChange"
          @open-note="openEditor"
        />

        <CanvasAccessDialog
          v-if="store.canvas && canManageCanvasAccess"
          v-model:open="canvasAccessOpen"
          :canvas-id="store.canvas.id"
          :access-level="store.canvas.access.level"
          :public-slug="store.canvas.access.publicSlug"
          @access-level-changed="onCanvasAccessLevelChanged"
        />

        <UiDialog
          :open="deleteTargetId !== null"
          :title="t('canvas.deleteNode')"
          :description="t('canvas.noteDeleteConfirm')"
          :busy="deletingNote"
          @update:open="onDeleteDialogOpen"
        >
          <div class="canvas-view__dialog-actions">
            <UiButton variant="danger" :disabled="deletingNote" @click="confirmDeleteNote">
              {{ deletingNote ? t('common.deleting') : t('common.delete') }}
            </UiButton>
            <UiButton variant="ghost" :disabled="deletingNote" @click="deleteTargetId = null">
              {{ t('common.cancel') }}
            </UiButton>
          </div>
        </UiDialog>
      </div>
    </template>
  </div>
</template>
