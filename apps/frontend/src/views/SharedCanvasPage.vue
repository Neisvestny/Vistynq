<script setup lang="ts">
/**
 * Публичная (анонимная) страница канваса — read-only (R32).
 *
 * Дизайн и логика — как у CanvasViewPage в режиме «Только чтение»:
 * та же шапка/субхэдер (.canvas-view__* из screens.css), фильтры тегов
 * и важности, локальный поиск, контекстное меню и горячие клавиши.
 * Граф живёт в Pinia-сторах с синтезированным viewer-доступом (бэкенд
 * отдаёт публичный канвас без поля access), поэтому read-only ветки
 * useAccessGuard и фильтры/димминг работают как на обычном канвасе.
 * Заметки открываются попапом (SharedNoteModal), состояние синхронизируется
 * с query ?note=<id> — обновление страницы сохраняет открытую заметку.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { XYPosition } from '@vue-flow/core'
import { ApiError } from '@/api/http'
import { sharedApi } from '@/api/shared'
import type { GraphNode, SearchHit } from '@/api/types'
import AppBrand from '@/components/AppBrand.vue'
import CanvasBoard from '@/components/canvas/CanvasBoard.vue'
import CanvasSearch from '@/components/canvas/CanvasSearch.vue'
import ContextMenu, { type ContextMenuItem } from '@/components/canvas/ContextMenu.vue'
import ImportanceFilter from '@/components/canvas/ImportanceFilter.vue'
import TagMenu from '@/components/canvas/TagMenu.vue'
import SharedNoteModal from '@/components/note/SharedNoteModal.vue'
import NotFoundPage from '@/views/NotFoundPage.vue'
import UserAvatarMenu from '@/components/UserAvatarMenu.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import type { MenuItem } from '@/components/ui/UiDropdownMenu.vue'
import {
  buildCanvasNodeMenu,
  buildCanvasPaneMenu,
  useCanvasHotkeys,
} from '@/composables/useCanvasCommands'
import { useContextMenu } from '@/composables/useContextMenu'
import { useGraph } from '@/composables/useGraph'
import { useUnsupportedResolution } from '@/composables/useUnsupportedResolution'
import { useUserMenuItems } from '@/composables/useUserMenuItems'
import { useAuthStore } from '@/stores/auth'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'

type PaneMenuContext = { kind: 'pane'; flowPosition: XYPosition }
type NodeMenuContext = { kind: 'node'; nodeId: string }
type MenuContext = PaneMenuContext | NodeMenuContext

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

/** Гостевое меню: кнопка-аватарка «G» вместо кнопки «Войти». */
const guestMenuItems = computed<MenuItem[]>(() => [
  { label: t('nav.login'), onSelect: () => void router.push({ name: 'login' }) },
  { label: t('nav.register'), onSelect: () => void router.push({ name: 'register' }) },
])

/** Меню авторизованного пользователя: канвасы, профиль, выход. */
const userMenuItems = useUserMenuItems()

/**
 * Публичная ссылка открывается и залогиненным пользователем (тот же браузер):
 * пока сессия не восстановлена — гостевое меню, после refresh-cookie —
 * аватарка и пункты «Канвасы»/«Профиль»/«Выход».
 */
const avatarMenuItems = computed<MenuItem[]>(() =>
  auth.isAuthenticated ? userMenuItems.value : guestMenuItems.value
)

const canvasStore = useCanvasStore()
const notesStore = useNotesStore()

/** Экран «неподдерживаемое разрешение»: окно уже 236px или ниже 420px. */
const unsupportedResolution = useUnsupportedResolution()

const loading = ref(true)
const error = ref<ApiError | null>(null)
let loadSequence = 0

/**
 * Slug не найден / канвас не public (бэкенд отдаёт 404 и на битый slug) —
 * рендерим полноценную страницу 404 вместо канваса, URL не меняем.
 */
const isNotFound = computed(() => error.value?.status === 404)

const slug = computed(() => String(route.params.slug ?? ''))
/** Активный канвас из стора: после load() — синтезированный viewer-граф. */
const graph = computed(() => canvasStore.canvas)

async function load(): Promise<void> {
  const sequence = ++loadSequence
  if (!slug.value) {
    if (sequence !== loadSequence) return
    error.value = new ApiError(404, 'NOT_FOUND', t('shared.canvasNotFound'))
    loading.value = false
    canvasStore.clear()
    return
  }
  loading.value = true
  error.value = null
  try {
    const next = await sharedApi.canvas(slug.value)
    if (sequence !== loadSequence) return
    // SharedService::canvas убирает поле access — синтезируем viewer-доступ,
    // иначе useAccessGuard упадёт/запретит read-only ветки.
    canvasStore.canvas = {
      ...next.canvas,
      access: { level: 'public', publicSlug: slug.value, myRole: 'viewer' },
    }
    canvasStore.edges = next.edges
    canvasStore.tags = next.tags
    notesStore.setNodes(next.nodes)
  } catch (e) {
    if (sequence !== loadSequence) return
    error.value = e instanceof ApiError ? e : ApiError.network()
    canvasStore.clear()
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

/** Selected/hovered ноды — подсветка рёбер (useGraph). */
const selectedNodeId = ref<string | null>(null)
const hoveredNodeId = ref<string | null>(null)

const { flowNodes, flowEdges, visibleNodes, guard } = useGraph({
  editableLayout: false,
  selectable: true,
  selectedNodeId,
  hoveredNodeId,
})

const boardRef = ref<InstanceType<typeof CanvasBoard> | null>(null)
const canvasSearchRef = ref<InstanceType<typeof CanvasSearch> | null>(null)

const tagMenuOpen = ref(false)
const importanceMenuOpen = ref(false)

/** Мобильный режим (≤767px) — влияет на видимость строки поиска. */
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
  const start = row.querySelector<HTMLElement>('.canvas-view__header-start')
  const end = row.querySelector<HTMLElement>('.canvas-view__header-end')
  const gap = Number.parseFloat(getComputedStyle(row).gap) || 0
  const available = row.clientWidth - (start?.offsetWidth ?? 0) - (end?.offsetWidth ?? 0) - gap * 2
  searchHidden.value = available < 100
}

/**
 * Локальный поиск по заголовкам и тегам: авторизованный canvasApi.search
 * анониму недоступен, поэтому ищем по уже загруженному графу.
 */
async function localSearch(query: string): Promise<SearchHit[]> {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const hits: SearchHit[] = []
  for (const node of notesStore.nodes) {
    const matchedTag = node.tags.find((name) => name.toLowerCase().includes(needle)) ?? null
    if (node.title.toLowerCase().includes(needle) || matchedTag) {
      hits.push({ id: node.id, title: node.title, importance: node.importance, matchedTag })
    }
    if (hits.length >= 20) break
  }
  return hits
}

function onSearchSelect(nodeId: string): void {
  notesStore.select(nodeId)
  selectedNodeId.value = nodeId
  requestAnimationFrame(() => {
    boardRef.value?.focusNode(nodeId)
  })
}

/* --- Открытие заметки: попап + query ?note=<id> ------------------------- */

const openNoteId = ref<string | null>(null)
const modalOpen = computed(() => openNoteId.value !== null)
/** Попап остаётся смонтированным после первого открытия (анимация закрытия). */
const modalMounted = ref(false)

function syncOpenNoteFromQuery(): void {
  const value = route.query.note
  openNoteId.value = typeof value === 'string' && value.length > 0 ? value : null
}

function openNote(noteId: string): void {
  if (openNoteId.value === noteId) return
  openNoteId.value = noteId
  modalMounted.value = true
  void router.replace({ query: { ...route.query, note: noteId } })
}

function closeNote(): void {
  if (openNoteId.value === null) return
  openNoteId.value = null
  const query = { ...route.query }
  delete query.note
  void router.replace({ query })
}

function onModalOpenChange(value: boolean): void {
  if (!value) closeNote()
}

watch(openNoteId, (id) => {
  if (id) modalMounted.value = true
})

/* --- Выделение/ховер нод ---------------------------------------------- */

function onPaneClick(): void {
  selectedNodeId.value = null
  notesStore.select(null)
}

function onNodeClick(payload: { event: MouseEvent; nodeId: string }): void {
  selectedNodeId.value = payload.nodeId
  notesStore.select(payload.nodeId)
}

function onNodeFocus(nodeId: string): void {
  selectedNodeId.value = nodeId || null
}

function onNodeHover(nodeId: string | null): void {
  hoveredNodeId.value = nodeId
}

/* --- Контекстное меню (read-only: «Открыть» / «Зум в центр») ----------- */

const contextMenu = useContextMenu<MenuContext>()
const contextMenuRef = ref<InstanceType<typeof ContextMenu> | null>(null)

function translate(key: string, values?: Record<string, unknown>): string {
  return values ? String(t(key, values)) : String(t(key))
}

function noop(): void {}

function buildNodeMenu(node: GraphNode): ContextMenuItem[] {
  return buildCanvasNodeMenu(node, {
    canEditCanvas: false,
    canManageVisibility: false,
    tags: canvasStore.tags,
    t: translate,
    openEditor: openNote,
    toggleNodeTag: noop,
    createAndAssignTag: noop,
    setImportance: noop,
    toggleVisibility: noop,
    archiveNode: noop,
    deleteNode: noop,
  })
}

function buildPaneMenu(flowPosition: XYPosition): ContextMenuItem[] {
  return buildCanvasPaneMenu(flowPosition, {
    canEditCanvas: false,
    t: translate,
    createNoteAt: noop,
    triggerImportAt: noop,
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

function onPaneContextMenu(payload: { event: MouseEvent; flowPosition: XYPosition }): void {
  selectedNodeId.value = null
  const items = buildPaneMenu(payload.flowPosition)
  if (items.length === 0) return
  contextMenu.open(payload.event, { kind: 'pane', flowPosition: payload.flowPosition })
}

function onNodeContextMenu(payload: { event: MouseEvent; nodeId: string }): void {
  selectedNodeId.value = payload.nodeId
  contextMenu.open(payload.event, { kind: 'node', nodeId: payload.nodeId })
}

/* --- Горячие клавиши (Esc/Ctrl+F; Del выключен правами) ---------------- */

useCanvasHotkeys({
  contextMenuOpen: () => contextMenu.state.open,
  closeContextMenu: () => contextMenu.close(),
  overlayOpen: () => modalOpen.value,
  canSearch: () =>
    !unsupportedResolution.value && !error.value && !loading.value && Boolean(canvasStore.canvas),
  focusSearch: () => canvasSearchRef.value?.focus(),
  isInSearch: (target) =>
    Boolean(target && canvasSearchRef.value?.rootEl?.contains(target as Node)),
  canEditCanvas: guard.canEditCanvas,
  selectedNodeId,
  onDeleteSelected: noop,
})

/* --- Жизненный цикл ---------------------------------------------------- */

onMounted(() => {
  // Тихое восстановление сессии по refresh-cookie (паттерн TheSiteHeader):
  // гость остаётся гостем, залогиненный получает аватарку и своё меню.
  void auth.ensureRestored()
  syncOpenNoteFromQuery()
  void load()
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

// Смена slug (навигация между публичными канвасами) перезагружает граф.
watch(
  () => route.params.slug,
  () => {
    void load()
  }
)

// Клик по ссылке/браузерная «назад» меняет query — синхронизируем попап.
watch(() => route.query.note, syncOpenNoteFromQuery)

onBeforeUnmount(() => {
  narrowMediaQuery?.removeEventListener('change', syncNarrow)
  headerResizeObserver?.disconnect()
  headerResizeObserver = null
  loadSequence += 1
  // Публичный граф не должен жить дальше страницы (читаемые ветки guard).
  canvasStore.clear()
})
</script>

<template>
  <!-- Несуществующая/приватная публичная ссылка — полноценная страница 404
       на весь экран (URL /shared/canvas/<slug> сохраняется). -->
  <NotFoundPage v-if="isNotFound" />

  <div v-else class="canvas-view" :class="{ 'canvas-view--unsupported': unsupportedResolution }">
    <!-- Неподдерживаемое разрешение (окно < 236px или < 420px):
         только кнопка на главную/«Войти» и сообщение. -->
    <template v-if="unsupportedResolution">
      <div class="canvas-view__topbar">
        <header class="canvas-view__header">
          <div class="canvas-view__header-start">
            <div class="canvas-view__brand">
              <AppBrand />
            </div>
          </div>

          <div class="canvas-view__header-end">
            <UserAvatarMenu :items="avatarMenuItems" fallback-initial="G" />
          </div>
        </header>
      </div>

      <div class="canvas-view__unsupported" role="status">
        <p class="canvas-view__unsupported-title">{{ t('canvas.unsupportedResolutionTitle') }}</p>
        <p class="canvas-view__unsupported-text">{{ t('canvas.unsupportedResolutionText') }}</p>
      </div>
    </template>

    <template v-else>
      <!-- Unified canvas header: brand | search | actions (как CanvasViewPage) -->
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
              :search-fn="localSearch"
              @select="onSearchSelect"
            />
          </div>

          <div class="canvas-view__header-end">
            <div class="canvas-view__actions">
              <TagMenu v-if="graph" v-model:open="tagMenuOpen" />
              <ImportanceFilter v-if="graph" v-model:open="importanceMenuOpen" />
            </div>
            <UserAvatarMenu :items="avatarMenuItems" fallback-initial="G" />
          </div>
        </header>

        <!-- Второй хэдер: слева название канваса, справа бейдж публичного
             просмотра — паритет с флагом доступа на обычном канвасе. -->
        <div v-if="graph" class="canvas-view__subheader">
          <div class="canvas-view__canvas-name">
            <h1 class="canvas-view__title">{{ graph.title }}</h1>
          </div>
          <UiBadge tone="viewer">{{ t('shared.publicView') }}</UiBadge>
        </div>
      </div>

      <!-- Loading -->
      <div v-if="loading" class="canvas-view__board canvas-view__board--loading" aria-busy="true">
        <div class="canvas-view__skeleton" />
      </div>

      <!-- Error (не-404: сеть/сервер — с кнопкой повтора) -->
      <div v-else-if="error" class="canvas-view__error">
        <p class="canvas-view__error-title">{{ t('shared.canvasLoadError') }}</p>
        <p class="canvas-view__error-text">{{ error.message }}</p>
        <div class="canvas-view__error-actions">
          <UiButton size="sm" @click="load">
            {{ t('common.retry') }}
          </UiButton>
          <UiButton variant="ghost" size="sm" to="/">{{ t('notFound.home') }}</UiButton>
        </div>
      </div>

      <!-- Graph -->
      <div v-else class="canvas-view__board">
        <CanvasBoard
          ref="boardRef"
          :nodes="flowNodes"
          :edges="flowEdges"
          :layout-editable="false"
          @pane-click="onPaneClick"
          @pane-context-menu="onPaneContextMenu"
          @node-click="onNodeClick"
          @node-context-menu="onNodeContextMenu"
          @node-open="openNote"
          @node-focus="onNodeFocus"
          @node-hover="onNodeHover"
        >
          <!-- Пустой публичный канвас -->
          <div v-if="visibleNodes.length === 0" class="canvas-view__empty">
            <p class="canvas-view__empty-title">{{ t('shared.noPublicNotes') }}</p>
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
      </div>

      <!-- Публичная заметка — read-only попап, состояние в query ?note= -->
      <SharedNoteModal
        v-if="modalMounted"
        :open="modalOpen"
        :slug="slug"
        :note-id="openNoteId"
        @update:open="onModalOpenChange"
        @select-note="openNote"
      />
    </template>
  </div>
</template>
