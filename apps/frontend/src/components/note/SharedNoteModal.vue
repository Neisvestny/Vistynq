<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/vue-3'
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
import { useAttachmentImageRecovery } from '@/composables/useAttachmentImageRecovery'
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
  'select-note': [noteId: string]
}>()

const { t } = useI18n()
const canvasStore = useCanvasStore()
const notesStore = useNotesStore()

const navigation = useNoteNavigation()
const canGoBack = navigation.canGoBack

const loading = ref(false)
const loadError = ref<ApiError | null>(null)
const data = ref<SharedNoteResponse | null>(null)
const editorRef = shallowRef<Editor | null>(null)
let requestSeq = 0
let internalNoteChange = false

const sharedAttachments = computed(() => data.value?.note.attachments ?? [])

const imageRecovery = useAttachmentImageRecovery({
  attachments: sharedAttachments,
  editor: editorRef,
})

function onEditorReady(editor: Editor): void {
  editorRef.value = editor
}

async function onEditorImageError(src: string): Promise<void> {
  await imageRecovery.recover(src)
}

const tags = computed(() => canvasStore.tags)

const noteCandidates = computed(() =>
  notesStore.nodes.map((node) => ({ id: node.id, title: node.title }))
)

async function load(noteId: string): Promise<void> {
  const sequence = ++requestSeq
  loading.value = true
  loadError.value = null
  data.value = null
  editorRef.value = null
  imageRecovery.reset()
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
    if (!internalNoteChange) navigation.reset()
    internalNoteChange = false
    void load(noteId)
  },
  { immediate: true }
)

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
        <section class="note-editor__meta" :aria-label="t('note.properties')">
          <NoteSummary :detail="data.note" :tags="tags" />
        </section>

        <section class="note-editor__content">
          <MarkdownEditor
            :model-value="data.note.bodyMd"
            :editable="false"
            :note-candidates="noteCandidates"
            :current-note-id="data.note.id"
            :canvas-id="null"
            @ready="onEditorReady"
            @open-link="onOpenLink"
            @image-error="onEditorImageError"
          />
        </section>
      </div>
    </div>
  </NoteEditorDialog>
</template>
