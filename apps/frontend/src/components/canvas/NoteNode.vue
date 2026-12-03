<script lang="ts">
import type { NoteVisibility } from '@/api/types'

/** Node data mapped by useGraph from GraphNode (api/types.ts). */
export interface NoteNodeData {
  title: string
  importance: number
  tags: string[]
  tagColors: Record<string, string>
  visibility?: NoteVisibility
  authorId?: string
  isRelevant?: boolean
  archived?: boolean
  dimmed?: boolean
  canMove?: boolean
  /** Node keeps an explicit height (set by resize) instead of auto height. */
  fixedHeight?: boolean
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NodeResizeControl, type ControlPosition } from '@vue-flow/node-resizer'
import { Lock } from 'lucide-vue-next'

/**
 * Canvas note node (docs/ui-ux.md §2 "Nodes"):
 * ~220px rectangle, title, importance border, tag chips.
 * Drag/resize by permissions - R26; tag highlight/dim - R27.
 *
 * Resize handles: 8 squares (corners + edge midpoints) like the selection
 * frame in a paint editor. Shown only after the note is selected by click
 * (and stay visible for the whole gesture via node.resizing).
 *
 * Tags: dots on the top edge of the note; the full list opens in a card
 * to the right of the note while it is selected. In read-only canvases
 * nodes are not selectable, so there the card opens on hover (docs/ui-ux.md §2).
 */
defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    id: string
    data: NoteNodeData
    selected?: boolean
    draggable?: boolean
    /** Vue Flow node.resizing: true while a resize gesture is running. */
    resizing?: boolean
  }>(),
  {
    selected: false,
    draggable: false,
    resizing: false,
  }
)

const emit = defineEmits<{
  'resize-end': [payload: { id: string; width: number; height?: number; x?: number; y?: number }]
  open: [id: string]
  focus: [id: string]
  blur: [id: string]
  hover: [id: string | null]
  delete: [id: string]
}>()

const { t } = useI18n()
const importance = computed(() => Math.min(5, Math.max(1, props.data.importance)))
const canResize = computed(() => props.draggable || props.data.canMove === true)

/** Geometry limits: width matches notes_width_check, height - notes_height_check (R26). */
const MIN_WIDTH = 120
const MAX_WIDTH = 800
const MIN_HEIGHT = 40
const MAX_HEIGHT = 800

const RESIZE_HANDLES: ControlPosition[] = [
  'top-left',
  'top',
  'top-right',
  'right',
  'bottom-right',
  'bottom',
  'bottom-left',
  'left',
]

/** Хэндлы и пунктирная рамка — только после выделения кликом (docs/ui-ux.md §2). */
const resizeVisible = computed(() => canResize.value && (props.selected || props.resizing))

const hovered = ref(false)

/**
 * Карточка тегов: по выделению кликом; там, где нода невыбираема
 * (read-only канвас, canMove=false) — по наведению, иначе теги недоступны.
 */
const tagCardVisible = computed(
  () =>
    props.data.tags.length > 0 && (props.selected || (hovered.value && props.data.canMove !== true))
)

const rootEl = ref<HTMLElement | null>(null)
const cardEl = ref<HTMLElement | null>(null)
/** Если слева от заметки нет места (заметка у правого края) — открываем влево. */
const cardOnLeft = ref(false)

watch(tagCardVisible, async (visible) => {
  if (!visible) {
    cardOnLeft.value = false
    return
  }
  await nextTick()
  const node = rootEl.value
  const card = cardEl.value
  if (!node || !card) return
  const nodeRect = node.getBoundingClientRect()
  const cardRect = card.getBoundingClientRect()
  cardOnLeft.value = nodeRect.right + cardRect.width + 8 > window.innerWidth
})

/** Цвет точки тега на верхней грани: цвет тега, иначе акцент. */
function tagDotStyle(tag: string): { backgroundColor: string } {
  return { backgroundColor: props.data.tagColors[tag] ?? 'var(--color-accent)' }
}

function onMouseEnter(): void {
  hovered.value = true
  emit('hover', props.id)
}

function onMouseLeave(): void {
  hovered.value = false
  emit('hover', null)
}

function onResizeEnd(event: { params: { width: number; height: number; x: number; y: number } }) {
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(event.params.width)))
  const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(event.params.height)))
  emit('resize-end', {
    id: props.id,
    width,
    height,
    x: event.params.x,
    y: event.params.y,
  })
}
</script>

<template>
  <div
    ref="rootEl"
    class="note-node"
    :class="{
      'note-node--selected': selected,
      'note-node--dimmed': data.dimmed,
      'note-node--movable': canResize,
      'note-node--archived': data.archived === true,
      'note-node--resize-frame': resizeVisible,
      'note-node--fixed-height': data.fixedHeight === true,
      'note-node--tag-card-open': tagCardVisible,
    }"
    :style="{ borderColor: `var(--importance-${importance})` }"
    :title="data.title"
    role="button"
    tabindex="0"
    :aria-label="t('note.openAria', { title: data.title || t('note.untitled') })"
    @dblclick.stop="emit('open', id)"
    @keydown.enter.stop="emit('open', id)"
    @keydown.delete.stop="emit('delete', id)"
    @focus="emit('focus', id)"
    @blur="emit('blur', id)"
    @mouseenter="onMouseEnter"
    @mouseleave="onMouseLeave"
  >
    <template v-if="resizeVisible">
      <NodeResizeControl
        v-for="handle in RESIZE_HANDLES"
        :key="handle"
        :node-id="id"
        :position="handle"
        :min-width="MIN_WIDTH"
        :max-width="MAX_WIDTH"
        :min-height="MIN_HEIGHT"
        :max-height="MAX_HEIGHT"
        @resize-end="onResizeEnd"
      />
    </template>

    <div class="note-node__content">
      <p class="note-node__title">{{ data.title || t('note.untitled') }}</p>

      <span class="note-node__badges">
        <span
          v-if="data.visibility === 'private'"
          class="note-node__lock"
          :aria-label="t('note.private')"
          :title="t('note.private')"
        >
          <Lock :size="13" aria-hidden="true" />
        </span>
        <span v-if="data.archived" class="note-node__archive-badge">
          {{ t('note.archivedBadge') }}
        </span>
      </span>
    </div>

    <!-- Точки тегов по верхней грани; полные названия — в карточке при выделении. -->
    <div v-if="data.tags.length" class="note-node__dots">
      <span
        v-for="tag in data.tags"
        :key="tag"
        class="note-node__dot"
        :style="tagDotStyle(tag)"
        :title="tag"
      ></span>
    </div>

    <!-- Карточка тегов: справа от заметки, по выделению, в read-only — по hover (pointer-events выключены, чтобы не мешать кликам). -->
    <div
      v-if="tagCardVisible"
      ref="cardEl"
      class="note-node__tag-card"
      :class="{ 'note-node__tag-card--left': cardOnLeft }"
    >
      <ul class="note-node__tag-card-list" :aria-label="t('note.tagsLabel')">
        <li v-for="tag in data.tags" :key="tag" class="note-node__tag-card-item">
          <span class="note-node__dot" :style="tagDotStyle(tag)" aria-hidden="true"></span>
          <span>{{ tag }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>
