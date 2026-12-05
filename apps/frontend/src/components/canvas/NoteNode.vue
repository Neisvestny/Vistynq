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
  canMove?: boolean
  /** Node keeps an explicit height (set by resize) instead of auto height. */
  fixedHeight?: boolean
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NodeResizeControl, type ControlPosition } from '@vue-flow/node-resizer'
import { Lock } from 'lucide-vue-next'
import { clampLineCount, findFitFontSize } from '@/lib/fitText'

/**
 * Canvas note node (docs/ui-ux.md §2 "Nodes"):
 * ~220px rectangle, title, importance border, tag chips.
 * Drag/resize by permissions - R26.
 *
 * Resize handles: 8 squares (corners + edge midpoints) like the selection
 * frame in a paint editor. Shown only after the note is selected by click
 * (and stay visible for the whole gesture via node.resizing).
 *
 * Tags: dots on the top edge of the note; the full list opens in a card
 * to the right of the note while it is selected. In read-only canvases
 * nodes are not selectable, so there the card opens on hover (docs/ui-ux.md §2).
 *
 * Title: centered, font size fills the box of a fixed-height note (no upper
 * cap, see fitText.ts); at MIN_FONT_PX the text stops shrinking and is
 * ellipsized on as many lines as fit. Auto-height notes keep the base font —
 * only the user changes note size (docs/ui-ux.md §2).
 *
 * Resize gesture (node.resizing → .note-node--resizing): the note content
 * disappears and the box turns slightly transparent, so the user sees the
 * frame/handles instead of reflowing text (docs/ui-ux.md §2).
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
const MIN_WIDTH = 60
const MAX_WIDTH = 400
const MIN_HEIGHT = 60
const MAX_HEIGHT = 400

/** Кегль заголовка: база из .note-node__title (0.9rem), минимум 0.75rem. */
const BASE_FONT_PX = 14.4
const MIN_FONT_PX = 12
const TITLE_LINE_HEIGHT = 1.35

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

/** Угловые бейджи (замок/архив) — в правом верхнем углу, вне потока заголовка. */
const hasBadges = computed(
  () => props.data.visibility === 'private' || props.data.archived === true
)

const contentEl = ref<HTMLElement | null>(null)
const titleEl = ref<HTMLElement | null>(null)

/** Отпустили ресайз — бокс изменился, подгоняем кегль заново. */
function refitTitle(): void {
  void nextTick(() => fitTitle())
}

/**
 * Подгонка кегля заголовка под бокс (lib/fitText.ts):
 * - фикс-высота: largest fitting кегль без потолка, текст центрируется;
 *   если и MIN_FONT_PX не влезает — обрезка line-clamp + многоточие;
 * - авто-высота: размер меняет только пользователь — базовый кегль (0.9rem).
 */
function fitTitle(): void {
  const title = titleEl.value
  const content = contentEl.value
  if (!title || !content) return

  const reset = (): void => {
    title.style.fontSize = ''
    title.style.display = ''
    title.style.webkitLineClamp = ''
  }

  if (props.data.fixedHeight !== true) {
    reset()
    return
  }

  const box = getComputedStyle(content)
  const availH =
    content.clientHeight - (parseFloat(box.paddingTop) || 0) - (parseFloat(box.paddingBottom) || 0)
  const availW =
    content.clientWidth - (parseFloat(box.paddingLeft) || 0) - (parseFloat(box.paddingRight) || 0)
  if (availH <= 0 || availW <= 0) {
    // Макет ещё не измерим — остаёмся на базовом кегле.
    reset()
    return
  }

  // Замеряем с нейтральным line-clamp: CSS-обрезка ужимает offsetHeight, и
  // поиск решил бы, что текст влезает, хотя его реально режет браузер.
  title.style.display = 'block'
  title.style.webkitLineClamp = 'unset'

  const fontSize = findFitFontSize({
    availH,
    min: MIN_FONT_PX,
    base: BASE_FONT_PX,
    measure: (size) => {
      title.style.fontSize = `${size}px`
      return title.offsetHeight
    },
  })
  title.style.fontSize = `${fontSize}px`

  if (title.offsetHeight <= availH) {
    // Влезает: обычный block — центрирование по text-align работает предсказуемо.
    // Порог строгий (без допуска): перерост даже на полпикселя в
    // overflow-контенте дал бы полосу прокрутки.
    title.style.display = 'block'
    title.style.webkitLineClamp = 'unset'
  } else {
    // Не уменьшается ниже минимума — обрезка по строкам + многоточие
    // (line-clamp требует display: -webkit-box из CSS).
    title.style.fontSize = `${MIN_FONT_PX}px`
    title.style.display = ''
    title.style.webkitLineClamp = String(clampLineCount(availH, MIN_FONT_PX, TITLE_LINE_HEIGHT))
  }
}

/** Ряд точек тегов (верхняя грань) — для замеров fitDots. */
const dotsEl = ref<HTMLElement | null>(null)
/** Сколько точек показывать в ряд; Infinity — всё (замеров ещё нет). */
const visibleDotCount = ref(Number.POSITIVE_INFINITY)

/**
 * Подгонка ряда точек под ширину ноды (docs/ui-ux.md §2): сколько точек
 * помещается вместе со счётчиком «+N» невлезивших. Замеры: clientWidth
 * ряда, offsetWidth точки/счётчика, gap по offsetLeft. Ширина счётчика
 * зависит от числа скрытых точек (число разрядов) — итерируемся до
 * стабилизации, не больше 4 раз (монотонная сходимость: k только убывает,
 * ширина счётчика при этом не убывает). Без измеримого layout (jsdom,
 * первый кадр) показываем все точки.
 */
let fitRun = 0
async function fitDots(): Promise<void> {
  const run = ++fitRun
  const box = dotsEl.value
  const total = props.data.tags.length
  if (!box || total === 0) return

  // Честные замеры: показать все точки, затем ужать до влезающих.
  visibleDotCount.value = total
  await nextTick()
  if (run !== fitRun) return

  const avail = box.clientWidth
  if (avail <= 0) return
  const dots = box.querySelectorAll<HTMLElement>('.note-node__dot')
  const first = dots[0]
  const dotW = first?.offsetWidth ?? 0
  if (!first || dotW <= 0) return
  const second = dots[1]
  const gap = second ? second.offsetLeft - first.offsetLeft - dotW : 0
  const pitch = dotW + gap
  if (total * pitch - gap <= avail) return // всё влезает — счётчика нет

  let k = Math.floor((avail + gap) / pitch)
  for (let i = 0; i < 4; i++) {
    k = Math.max(0, Math.min(k, total - 1))
    visibleDotCount.value = k
    await nextTick()
    if (run !== fitRun) return
    const counterW = box.querySelector<HTMLElement>('.note-node__dots-more')?.offsetWidth ?? 0
    if (counterW <= 0) break // счётчик не измерим — оставляем k без него
    const next = Math.floor((avail - counterW + gap) / pitch)
    if (next >= k) break // стабилизация
    k = next
  }
  visibleDotCount.value = Math.max(0, Math.min(k, total - 1))
}

/** Изменились ширина ноды/точки (ресайз, шрифт, мобильный кегль) — пересчитать. */
let dotsObserver: ResizeObserver | null = null
let dotsMedia: MediaQueryList | null = null
const onDotsMediaChange = (): void => {
  void fitDots()
}

onMounted(() => {
  refitTitle()
  void fitDots()
  // Веб-шрифт подгрузился позже — кегль и ширина точек могли измениться (в jsdom fonts нет).
  const fonts = (document as { fonts?: FontFaceSet }).fonts
  fonts?.ready.then(() => {
    fitTitle()
    void fitDots()
  })
  if (typeof ResizeObserver !== 'undefined') {
    dotsObserver = new ResizeObserver(() => void fitDots())
    if (rootEl.value) dotsObserver.observe(rootEl.value)
  }
  // Под палец точки крупнее на мобильном — ширина ряда другая (в jsdom matchMedia нет).
  if (typeof window.matchMedia === 'function') {
    dotsMedia = window.matchMedia('(max-width: 767px)')
    dotsMedia.addEventListener('change', onDotsMediaChange)
  }
})

onBeforeUnmount(() => {
  dotsObserver?.disconnect()
  dotsMedia?.removeEventListener('change', onDotsMediaChange)
})

watch(() => props.data.title, refitTitle)
watch(() => props.data.fixedHeight, refitTitle)
watch(hasBadges, refitTitle)
watch(
  () => props.data.tags,
  () => void fitDots()
)
watch(
  () => props.resizing,
  (wasResizing) => {
    if (!wasResizing) refitTitle()
  }
)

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
      'note-node--movable': canResize,
      'note-node--archived': data.archived === true,
      'note-node--resize-frame': resizeVisible,
      'note-node--fixed-height': data.fixedHeight === true,
      'note-node--has-badges': hasBadges,
      'note-node--resizing': resizing,
      'note-node--tag-card-open': tagCardVisible,
    }"
    :style="{ '--note-border': `var(--importance-${importance})` }"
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

    <div ref="contentEl" class="note-node__content">
      <p ref="titleEl" class="note-node__title">{{ data.title || t('note.untitled') }}</p>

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

    <!-- Точки тегов по верхней грани; полные названия — в карточке при выделении.
         Невлезающие точки прячет fitDots и заменяет счётчиком «+N». -->
    <div v-if="data.tags.length" ref="dotsEl" class="note-node__dots">
      <span
        v-for="(tag, index) in data.tags"
        v-show="index < visibleDotCount"
        :key="tag"
        class="note-node__dot"
        :style="tagDotStyle(tag)"
        :title="tag"
      ></span>
      <span
        v-if="data.tags.length > visibleDotCount"
        class="note-node__dots-more"
        :title="t('note.tagsMore', { count: data.tags.length - visibleDotCount })"
        >+{{ data.tags.length - visibleDotCount }}</span
      >
    </div>

    <!-- Карточка тегов: справа от заметки, по выделению, в read-only — по hover (pointer-events выключены, чтобы не мешать кликам). Во время ресайза скрыта вместе с текстом. -->
    <div
      v-if="tagCardVisible && !resizing"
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
