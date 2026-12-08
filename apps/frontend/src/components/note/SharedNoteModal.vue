<script setup lang="ts">
/**
 * Публичная (анонимная) заметка — read-only попап (R32).
 *
 * Верстка один-в-один повторяет read-only режим NoteEditorModal (роль
 * «Зритель»): тело рендерит тот же MarkdownEditor в editable=false из
 * bodyMd, а не санитайзенный bodyHtml. Клик по [[wikilink]] резолвится
 * локально по графу публичного канваса и переключает заметку в попапе
 * (emit 'select-note' → query ?note=); цель вне графа — тост, серверный
 * fallback (POST /notes/link-status) анониму недоступен.
 */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, Loader2 } from '@lucide/vue'
import { ApiError } from '@/api/http'
import { notify } from '@/api/notify'
import { sharedApi } from '@/api/shared'
import type { SharedNoteResponse } from '@/api/types'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import NoteEditorDialog from '@/components/note/NoteEditorDialog.vue'
import NoteSummary from '@/components/note/NoteSummary.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { useNoteNavigation } from '@/composables/useNoteNavigation'
import { resolveWikiLinkTarget } from '@/lib/wikiLinkTarget'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'

const props = defineProps<{
  open: boolean
  slug: string
  noteId: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  /** Переход по [[wikilink]] внутри тела: родитель подменяет заметку в query ?note=. */
  'select-note': [noteId: string]
}>()

const { t } = useI18n()
const canvasStore = useCanvasStore()
const notesStore = useNotesStore()

/** История переходов по ссылкам; сбрасывается при закрытии попапа. */
const navigation = useNoteNavigation()
const canGoBack = navigation.canGoBack

const loading = ref(false)
const loadError = ref<ApiError | null>(null)
const data = ref<SharedNoteResponse | null>(null)
let requestSeq = 0
/** Переход по ссылке/«назад» сохраняет историю; внешняя подмена сбрасывает её. */
let internalNoteChange = false

/** Теги канваса для мета-строки (важность/теги/автор) — из графа в сторе. */
const tags = computed(() => canvasStore.tags)

/** Кандидаты для статусов [[wikilink]] — публичный граф заметок. */
const noteCandidates = computed(() =>
  notesStore.nodes.map((node) => ({ id: node.id, title: node.title }))
)

async function load(noteId: string): Promise<void> {
  const sequence = ++requestSeq
  loading.value = true
  loadError.value = null
  data.value = null
  try {
    const next = await sharedApi.note(props.slug, noteId)
    if (sequence !== requestSeq) return
    data.value = next
  } catch (e) {
    if (sequence !== requestSeq) return
    loadError.value = e instanceof ApiError ? e : ApiError.network()
  } finally {
    if (sequence === requestSeq) loading.value = false
  }
}

watch(
  () => [props.open, props.noteId] as const,
  ([open, noteId]) => {
    if (!open || !noteId) {
      requestSeq += 1
      loading.value = false
      navigation.reset()
      internalNoteChange = false
      return
    }
    // Внешняя подмена заметки (не по ссылке) начинает историю заново.
    if (!internalNoteChange) navigation.reset()
    internalNoteChange = false
    void load(noteId)
  },
  { immediate: true }
)

/** Переход к целевой заметке: история — вперёд, родитель подменяет ?note=. */
function selectNote(noteId: string): void {
  if (!props.noteId || noteId === props.noteId) return
  navigation.push(props.noteId)
  internalNoteChange = true
  emit('select-note', noteId)
}

function goBack(): void {
  const target = navigation.history.value[navigation.history.value.length - 1]
  if (!target) return
  navigation.back()
  internalNoteChange = true
  emit('select-note', target)
}

/**
 * Клик по [[wikilink]] в read-only: цель (uuid или заголовок) резолвится
 * локально по видимым заметкам публичного графа. Серверный fallback
 * анониму недоступен — цель вне графа показываем тостом.
 */
function onOpenLink(payload: { noteId: string }): void {
  const rawTarget = payload.noteId
  const target = resolveWikiLinkTarget(notesStore.nodes, rawTarget)
  if (target === null) {
    notify({
      title: t('note.linkTargetNotFound'),
      description: rawTarget,
      status: 'error',
    })
    return
  }
  selectNote(target)
}
</script>

<template>
  <NoteEditorDialog
    :open="open && noteId !== null"
    :sticky-properties="false"
    :show-footer="false"
    auto-height
    :can-go-back="canGoBack"
    @update:open="emit('update:open', $event)"
    @back="goBack"
  >
    <template #title>{{ data?.note.title || t('note.untitled') }}</template>

    <template #status>
      <!-- Как у «Зрителя» (NoteEditorModal): пока заметка не загружена —
           пилюля со спиннером, на ошибке — AlertCircle; после загрузки —
           бейдж «Только чтение». -->
      <span
        v-if="loading || loadError"
        class="note-editor__status"
        :class="loadError ? 'note-editor__status--load-error' : 'note-editor__status--loading'"
        role="status"
        aria-live="polite"
      >
        <Loader2 v-if="!loadError" :size="14" class="note-editor__spin" aria-hidden="true" />
        <AlertCircle v-else :size="14" aria-hidden="true" />
        {{ loadError ? t('note.statusLoadError') : t('note.statusLoading') }}
      </span>
      <UiBadge v-if="data">{{ t('note.readOnly') }}</UiBadge>
    </template>

    <div v-if="loading" class="note-editor__state" aria-busy="true">
      {{ t('note.loading') }}
    </div>

    <div v-else-if="loadError" class="note-editor__state">
      <p>{{ loadError.status === 404 ? t('note.unavailable') : t('note.loadFailed') }}</p>
      <p class="note-editor__state-detail">{{ loadError.message }}</p>
      <UiButton
        v-if="loadError.status !== 404"
        variant="ghost"
        size="sm"
        type="button"
        @click="noteId && load(noteId)"
      >
        {{ t('common.retry') }}
      </UiButton>
    </div>

    <div v-else-if="data" class="note-editor note-editor--readonly">
      <div class="note-editor__main">
        <!-- Мета-строка как в read-only редакторе: важность, теги, автор. -->
        <section class="note-editor__meta" :aria-label="t('note.properties')">
          <NoteSummary :detail="data.note" :tags="tags" />
        </section>

        <section class="note-editor__content">
          <MarkdownEditor
            :model-value="data.note.bodyMd"
            :editable="false"
            :note-candidates="noteCandidates"
            :current-note-id="data.note.id"
            :can-upload-files="false"
            :canvas-id="null"
            @open-link="onOpenLink"
          />
        </section>
      </div>
    </div>
  </NoteEditorDialog>
</template>
