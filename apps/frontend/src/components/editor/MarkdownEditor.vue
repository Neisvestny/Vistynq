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

import { WikiLink } from '@/components/editor/extensions/WikiLink'
import { WikiLinkSuggestion } from '@/components/editor/extensions/wikiLinkSuggestion'
import { SourceMarkers } from '@/components/editor/extensions/sourceMarkers'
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
    /** Канвас для запроса статусов ссылок (POST /notes/link-status). */
    canvasId?: string | null
  }>(),
  {
    editable: true,
    noteCandidates: () => [],
    currentNoteId: null,
    canvasId: null,
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  ready: [editor: Editor]
  'files-drop': [payload: { files: File[]; pos: number | null }]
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
        // Набранный [текст](url) сразу превращается в ссылку (как в Obsidian).
        markdownLinks: true,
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
    SourceMarkers,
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

/* Маркеры списков в режиме правки рисует live-preview-блок ниже
   (исходниковые `-`/`1.`), в read-only остаются маркеры браузера. */
.markdown-editor :deep(.note-editor__prose ul),
.markdown-editor :deep(.note-editor__prose ol) {
  padding-left: 1.4rem;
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

<style>
/*
  Live Preview в духе Obsidian: притушенные маркеры markdown-синтаксиса.

  Нестрахованный блок — отдельно от scoped-стилей выше: псевдоэлементы и
  :deep() дружат плохо, а конфликтующие list-style: disc/decimal оттуда
  удалены. Маркеры — только псевдоэлементы, их нет в DOM-тексте: они не
  выделяются, не копируются и не попадают в markdown на сервер.

  Инлайн-маркеры (**, *, ~~, `, [..](..)) видны только в блоке с курсором
  (класс md-block--active вешает плагин sourceMarkers), маркеры блоков
  (#, -, 1., >) — всегда, но исключительно в режиме правки: read-only-рендер
  (SharedNoteModal, viewer-канвас) остаётся чистым reading view.
*/

/* Общий вид маркеров: притушенный цвет, не участвуют в выделении и кликах. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active :is(
    strong,
    em,
    s,
    code:not(pre code),
    .md-linksrc
  )::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active :is(
    strong,
    em,
    s,
    code:not(pre code),
    .md-linksrc
  )::after,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose h1::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose h2::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose h3::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose blockquote > p::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ul > li::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol > li::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose pre.md-block--active::before {
  color: var(--color-text-faint);
  font-weight: 400;
  font-style: normal;
  opacity: 0.8;
  user-select: none;
  pointer-events: none;
}

/* Инлайн-маркеры — только пока курсор или выделение в блоке. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active strong::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active strong::after {
  content: "**";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active em::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active em::after {
  content: "*";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active s::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-block--active s::after {
  content: "~~";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose
  .md-block--active code:not(pre code)::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose
  .md-block--active code:not(pre code)::after {
  content: "`";
}

/* Маркеры ссылки рисуются на decoration-span вокруг её текста
   (.md-linksrc создаёт плагин sourceMarkers), href берётся из data-href. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose
  .md-block--active .md-linksrc::before {
  content: "[";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose
  .md-block--active .md-linksrc::after {
  content: "](" attr(data-href) ")";
}

/* Набранный URL (автолинк): исходник и есть ссылка — маркеры не нужны. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose
  .md-block--active .md-linksrc.md-autolink::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose
  .md-block--active .md-linksrc.md-autolink::after {
  content: none;
}

/* Маркеры блоков — видны всегда, но только в режиме правки. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose h1::before {
  content: "# ";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose h2::before {
  content: "## ";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose h3::before {
  content: "### ";
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose blockquote > p::before {
  content: "> ";
}

/* Списки: в правке нативные маркеры заменяются исходниковыми (-, 1.). */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ul,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol {
  list-style: none;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol {
  counter-reset: vq-md-list;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose li {
  position: relative;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol > li {
  counter-increment: vq-md-list;
}

/* Маркер лежит в выемке слева от текста и выравнивается по правому краю:
   так `10.` не наезжает на текст, а длинные номера лишь слегка выходят
   за выемку (внутри внутреннего отступа редактора). */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ul > li::before {
  content: "-";
  position: absolute;
  top: 0;
  left: -1.15rem;
  width: 0.9rem;
  text-align: right;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol > li::before {
  content: counter(vq-md-list) ".";
  position: absolute;
  top: 0;
  left: -1.5rem;
  width: 1.25rem;
  text-align: right;
}

/* Решётки кода — только пока курсор в блоке кода. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose pre.md-block--active::before {
  content: "```";
  display: block;
  margin-bottom: 0.4em;
}
</style>
