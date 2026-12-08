<script setup lang="ts">
/**
 * Tiptap editor over note markdown body (R28, R30).
 * Emits markdown (not HTML): server stores it and parses
 * [[wikilinks]] itself. WikiLink is an inline atom (R30), [[ autocomplete.
 */
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { EditorContent, useEditor, type Editor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { Markdown } from '@tiptap/markdown'

import EditorToolbar from '@/components/editor/EditorToolbar.vue'
import { WikiLink } from '@/components/editor/extensions/WikiLink'
import { WikiLinkSuggestion } from '@/components/editor/extensions/wikiLinkSuggestion'
import { useWikiLinkStatuses } from '@/components/editor/useWikiLinkStatuses'
import type { WikiLinkItem } from '@/components/editor/WikiLinkList.vue'
import {
  collectWikiLinkTargets,
  wikiLinkOpenTarget,
  type WikiLinkDocLike,
} from '@/lib/wikiLinkTarget'
import {
  prepareMarkdownForEditor,
  toStoredMarkdown,
  type WikiLinkToken,
} from '@/lib/editorMarkdown'

export interface NoteCandidate {
  id: string
  title: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    editable?: boolean
    noteCandidates?: NoteCandidate[]
    currentNoteId?: string | null
    canUploadFiles?: boolean
    /** Канвас для запроса статусов ссылок (POST /notes/link-status). */
    canvasId?: string | null
  }>(),
  {
    editable: true,
    noteCandidates: () => [],
    currentNoteId: null,
    canUploadFiles: false,
    canvasId: null,
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  ready: [editor: Editor]
  'files-drop': [payload: { files: File[]; pos: number | null }]
  'pick-image': []
  /** Ctrl/Cmd+клик по [[wikilink]] (или обычный клик в read-only). */
  'open-link': [payload: { noteId: string }]
}>()

const { t } = useI18n()
const prepared = prepareMarkdownForEditor(props.modelValue)
const wikiLinks = ref<WikiLinkToken[]>(prepared.wikiLinks)
let lastValue = props.modelValue

// Статусы целей [[wikilink]] → цвет капсул (WikiLinkChip): синяя/жёлтая/красная.
const { statusMap: wikiLinkStatuses, sync: syncWikiLinkStatuses } = useWikiLinkStatuses({
  candidates: () => props.noteCandidates,
  canvasId: () => props.canvasId ?? null,
})

function syncLinkStatuses(instance: { state: { doc: WikiLinkDocLike } } | null | undefined): void {
  if (!instance) return
  syncWikiLinkStatuses(collectWikiLinkTargets(instance.state.doc))
}

function getWikiLinkItems(query: string): WikiLinkItem[] {
  if (!props.editable) return []
  const currentId = props.currentNoteId
  const q = query.trim().toLowerCase()
  return props.noteCandidates
    .filter((note) => note.id !== currentId)
    .filter((note) => {
      if (!q) return true
      return note.title.toLowerCase().includes(q) || note.id.toLowerCase().includes(q)
    })
    .slice(0, 20)
    .map((note) => ({ id: note.id, title: note.title || t('note.untitled') }))
}

function filesFromDataTransfer(data: DataTransfer | null): File[] {
  if (!data?.files?.length) return []
  return Array.from(data.files)
}

function dropPos(
  view: { posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null },
  event: DragEvent
): number | null {
  const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
  return coords?.pos ?? null
}

const editor = useEditor({
  extensions: [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      // TrailingNode вставляет пустой абзац в конец doc на КАЖДОЙ транзакции,
      // пока doc не заканчивается абзацем (список/код/цитата/заголовок) —
      // включая смену выделения. В read-only это мутирует «нельзя трогать»
      // тело и делает черновик грязным (фантомный «Не сохранено»). Плагин
      // нужен только для правки (клик под хвостовым код-блоком).
      trailingNode: props.editable ? undefined : false,
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ['http', 'https', 'mailto'],
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    Image.configure({
      inline: false,
      allowBase64: false,
      HTMLAttributes: { loading: 'lazy' },
    }),
    WikiLink.configure({
      linkStatus: wikiLinkStatuses,
    }),
    WikiLinkSuggestion.configure({
      getItems: getWikiLinkItems,
    }),
    Markdown,
  ],
  content: prepared.markdown,
  contentType: 'markdown',
  editable: props.editable,
  editorProps: {
    attributes: {
      class: 'note-editor__prose',
      'aria-label': t('editor.noteTextAria'),
    },
    handleDrop: (view, event, _slice, moved) => {
      if (moved || !props.editable) return false
      const files = filesFromDataTransfer(event.dataTransfer)
      if (files.length === 0) return false
      event.preventDefault()
      emit('files-drop', { files, pos: dropPos(view, event) })
      return true
    },
    handlePaste: (_view, event) => {
      if (!props.editable) return false
      const files = filesFromDataTransfer(event.clipboardData)
      if (files.length === 0) return false
      event.preventDefault()
      emit('files-drop', { files, pos: null })
      return true
    },
    // Открытие заметки по ссылке: в редактировании — Ctrl/Cmd+клик,
    // в read-only — обычный клик (редактировать там нечего).
    handleClickOn: (view, _pos, node, _nodePos, event) => {
      const target = wikiLinkOpenTarget(node, event, props.editable)
      if (target === null) return false
      event.preventDefault()
      emit('open-link', { noteId: target })
      return true
    },
    handleClick: (view, _pos, event) => {
      // Fallback: клик по дочернему элементу node view чипа не всегда
      // резолвится в сам узел — берём узел по координатам.
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
      if (!coords) return false
      const target = wikiLinkOpenTarget(view.state.doc.nodeAt(coords.pos), event, props.editable)
      if (target === null) return false
      event.preventDefault()
      emit('open-link', { noteId: target })
      return true
    },
  },
  onUpdate: ({ editor: instance }) => {
    // Read-only: единственный источник истины — сервер. Даже если doc
    // каким-то транзакциями изменился (см. trailingNode выше), изменения
    // не уходят в v-model — черновик не может стать грязным без правок.
    if (!props.editable) return
    syncLinkStatuses(instance)
    const markdown = toStoredMarkdown(instance.getMarkdown(), wikiLinks.value)
    if (markdown === lastValue) return
    lastValue = markdown
    emit('update:modelValue', markdown)
  },
})

watch(
  editor,
  (instance) => {
    if (!instance) return
    syncLinkStatuses(instance)
    emit('ready', instance)
  },
  { immediate: true, flush: 'post' }
)

watch(
  () => props.editable,
  (value) => {
    editor.value?.setEditable(value, false)
  }
)

watch(
  () => props.modelValue,
  (value) => {
    const instance = editor.value
    if (!instance || value === lastValue) return
    const next = prepareMarkdownForEditor(value)
    wikiLinks.value = next.wikiLinks
    lastValue = value
    instance.commands.setContent(next.markdown, {
      contentType: 'markdown',
      emitUpdate: false,
    })
    syncLinkStatuses(instance)
  }
)

// Граф мог измениться (архивация/восстановление в другой вкладке) —
// локальный резолв пересчитывается вместе с кандидатами и канвасом.
watch([() => props.noteCandidates, () => props.canvasId], () => syncLinkStatuses(editor.value))
</script>

<template>
  <div class="markdown-editor" :class="{ 'markdown-editor--readonly': !editable }">
    <EditorToolbar
      v-if="editable"
      :editor="editor"
      :can-upload-image="canUploadFiles"
      @pick-image="emit('pick-image')"
    />
    <EditorContent class="markdown-editor__content" :editor="editor" />
  </div>
</template>

<style scoped>
.markdown-editor {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 10px);
  background: var(--color-surface);
}

.markdown-editor--readonly {
  background: transparent;
}

.markdown-editor__content {
  min-height: 340px;
  padding: 0.9rem 1rem;
}

@media (max-width: 600px) {
  .markdown-editor__content {
    min-height: 240px;
  }
}

.markdown-editor :deep(.note-editor__prose) {
  min-height: 240px;
  outline: none;
  color: var(--color-text);
  line-height: 1.55;
  font-size: 0.9375rem;
}

.markdown-editor :deep(.note-editor__prose > * + *) {
  margin-top: 0.7em;
}

.markdown-editor :deep(.note-editor__prose h1),
.markdown-editor :deep(.note-editor__prose h2),
.markdown-editor :deep(.note-editor__prose h3) {
  color: var(--color-text);
  line-height: 1.25;
}

.markdown-editor :deep(.note-editor__prose h1) {
  font-size: 1.5rem;
}

.markdown-editor :deep(.note-editor__prose h2) {
  font-size: 1.25rem;
}

.markdown-editor :deep(.note-editor__prose h3) {
  font-size: 1.1rem;
}

.markdown-editor :deep(.note-editor__prose ul),
.markdown-editor :deep(.note-editor__prose ol) {
  padding-left: 1.4rem;
}

.markdown-editor :deep(.note-editor__prose ul) {
  list-style: disc;
}

.markdown-editor :deep(.note-editor__prose ol) {
  list-style: decimal;
}

.markdown-editor :deep(.note-editor__prose code) {
  padding: 0.1em 0.35em;
  border-radius: 4px;
  background: var(--color-surface-alt, rgba(0, 0, 0, 0.05));
  font-family: var(--font-mono, monospace);
  font-size: 0.875em;
}

.markdown-editor :deep(.note-editor__prose pre) {
  padding: 0.75rem;
  overflow-x: auto;
  border-radius: 6px;
  background: var(--color-surface-alt, rgba(0, 0, 0, 0.05));
}

.markdown-editor :deep(.note-editor__prose pre code) {
  padding: 0;
  background: transparent;
}

.markdown-editor :deep(.note-editor__prose a) {
  color: var(--color-accent);
  text-decoration: underline;
}

.markdown-editor :deep(.note-editor__prose img) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0.75rem 0;
  border-radius: 8px;
  border: 1px solid var(--color-border);
}
</style>
