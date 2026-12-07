<script setup lang="ts">
/** Publichnyy (anonimnyy) vid kanvasa — read-only (R32). */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { MarkerType } from '@vue-flow/core'
import type { Edge, Node } from '@vue-flow/core'
import { ApiError } from '@/api/http'
import { sharedApi } from '@/api/shared'
import type { GraphResponse } from '@/api/types'
import CanvasBoard from '@/components/canvas/CanvasBoard.vue'
import AppBrand from '@/components/AppBrand.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { useUnsupportedResolution } from '@/composables/useUnsupportedResolution'
import type { NoteNodeData } from '@/components/canvas/NoteNode.vue'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

/** Экран «неподдерживаемое разрешение»: окно уже 236px или ниже 420px. */
const unsupportedResolution = useUnsupportedResolution()

const loading = ref(true)
const error = ref<ApiError | null>(null)
const graph = ref<GraphResponse | null>(null)
let loadSequence = 0

async function load(): Promise<void> {
  const sequence = ++loadSequence
  const slug = String(route.params.slug ?? '')
  if (!slug) {
    if (sequence !== loadSequence) return
    error.value = new ApiError(404, 'NOT_FOUND', t('shared.canvasNotFound'))
    loading.value = false
    graph.value = null
    return
  }
  loading.value = true
  error.value = null
  graph.value = null
  try {
    const next = await sharedApi.canvas(slug)
    if (sequence !== loadSequence) return
    graph.value = next
  } catch (e) {
    if (sequence !== loadSequence) return
    error.value = e instanceof ApiError ? e : ApiError.network()
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

const tagColors = computed<Record<string, string>>(() =>
  Object.fromEntries((graph.value?.tags ?? []).map((tag) => [tag.name, tag.color]))
)

const flowNodes = computed<Node<NoteNodeData>[]>(() =>
  (graph.value?.nodes ?? []).map((node) => ({
    id: node.id,
    type: 'note',
    position: { x: node.x, y: node.y },
    width: node.width || 220,
    height: node.height ?? undefined,
    draggable: false,
    selectable: false,
    data: {
      title: node.title,
      importance: node.importance,
      tags: node.tags,
      tagColors: tagColors.value,
      visibility: node.visibility,
      authorId: node.authorId,
      isRelevant: node.isRelevant,
      canMove: false,
      fixedHeight: node.height != null,
    },
  }))
)

const flowEdges = computed<Edge[]>(() => {
  const visibleIds = new Set((graph.value?.nodes ?? []).map((n) => n.id))
  return (graph.value?.edges ?? []).flatMap((edge) => {
    if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to)) return []
    return [
      {
        id: edge.id,
        source: edge.from,
        target: edge.to,
        type: 'linkEdge',
        selectable: false,
        focusable: false,
        deletable: false,
        markerEnd: MarkerType.ArrowClosed,
        class: 'canvas-edge',
      } as Edge,
    ]
  })
})

function openSharedNote(noteId: string): void {
  router.push({
    name: 'shared-note',
    params: { slug: route.params.slug, noteId },
  })
}

function onNodeClick(payload: { event: MouseEvent; nodeId: string }): void {
  openSharedNote(payload.nodeId)
}

function onNodeOpen(noteId: string): void {
  openSharedNote(noteId)
}

onMounted(load)
watch(() => route.params.slug, load)
</script>

<template>
  <div>
    <div v-if="!unsupportedResolution" class="shared-banner">{{ t('shared.banner') }}</div>

    <!-- Неподдерживаемое разрешение (< 236px или < 420px): только кнопка
         на главную и сообщение. -->
    <div v-if="unsupportedResolution" class="shared-canvas-page shared-canvas-page--unsupported">
      <header class="shared-canvas-page__unsupported-header">
        <AppBrand />
      </header>

      <div class="shared-canvas-page__state shared-canvas-page__state--unsupported" role="status">
        <h1 class="shared-canvas-page__title">{{ t('canvas.unsupportedResolutionTitle') }}</h1>
        <p class="shared-canvas-page__muted">{{ t('canvas.unsupportedResolutionText') }}</p>
      </div>
    </div>

    <div v-else class="shared-canvas-page">
      <div v-if="loading" class="shared-canvas-page__state" aria-busy="true">
        {{ t('common.loading') }}
      </div>

      <div v-else-if="error" class="shared-canvas-page__state">
        <UiCard class="shared-canvas-page__card">
          <h1 class="shared-canvas-page__title">
            {{ error.status === 404 ? t('shared.canvasUnavailable') : t('shared.canvasLoadError') }}
          </h1>
          <p class="shared-canvas-page__muted">{{ error.message }}</p>
          <div class="shared-canvas-page__actions">
            <UiButton v-if="error.status !== 404" size="sm" @click="load">{{
              t('common.retry')
            }}</UiButton>
          </div>
        </UiCard>
      </div>

      <div v-else-if="graph" class="shared-canvas-page__content">
        <header class="shared-canvas-page__header">
          <div>
            <h1 class="shared-canvas-page__title">{{ graph.canvas.title }}</h1>
            <p class="shared-canvas-page__muted">
              {{ t('shared.notesCount', { count: flowNodes.length }) }}
            </p>
          </div>
        </header>

        <div class="shared-canvas-page__board">
          <CanvasBoard
            :nodes="flowNodes"
            :edges="flowEdges"
            :layout-editable="false"
            @node-click="onNodeClick"
            @node-open="onNodeOpen"
          >
            <div v-if="flowNodes.length === 0" class="shared-canvas-page__empty">
              <p class="shared-canvas-page__empty-title">{{ t('shared.noPublicNotes') }}</p>
            </div>
          </CanvasBoard>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.shared-canvas-page {
  min-height: calc(100vh - 56px);
}
/* Неподдерживаемое разрешение: баннер скрыт, значит высота на весь экран. */
.shared-canvas-page--unsupported {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}
.shared-canvas-page__unsupported-header {
  padding: var(--space-3) var(--space-4);
}
.shared-canvas-page__state--unsupported {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  text-align: center;
}
.shared-canvas-page__state {
  max-width: 900px;
  margin: 0 auto;
  padding: var(--space-6) var(--space-4);
}
.shared-canvas-page__card {
  display: grid;
  gap: var(--space-3);
}
.shared-canvas-page__content {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-height: calc(100vh - 56px);
}
.shared-canvas-page__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.shared-canvas-page__title {
  margin: 0;
  font-size: clamp(1.25rem, 2vw, 1.75rem);
  line-height: 1.2;
}
.shared-canvas-page__muted {
  margin: 0.25rem 0 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}
.shared-canvas-page__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.shared-canvas-page__board {
  min-height: 560px;
  height: calc(100vh - 140px);
}
.shared-canvas-page__empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
  padding: 1rem;
}
.shared-canvas-page__empty-title {
  margin: 0;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-surface) 90%, transparent);
  color: var(--color-text-muted);
}
</style>
