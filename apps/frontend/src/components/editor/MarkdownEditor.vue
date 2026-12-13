<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { EditorContent, useEditor, type Editor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model'

import { WikiLink } from '@/components/editor/extensions/WikiLink'
import { WikiLinkSuggestion } from '@/components/editor/extensions/wikiLinkSuggestion'
import { SourceMarkers } from '@/components/editor/extensions/sourceMarkers'
import { MdMarker, isMdMarker } from '@/components/editor/extensions/mdMarker'
import { MarkerSync, syncMarkerNodes } from '@/components/editor/extensions/markerSync'
import { handleSmartMarkerKeys } from '@/components/editor/extensions/smartMarkerKeys'
import { handleSmartBackspace } from '@/components/editor/extensions/smartBackspace'
import { handleSmartEnter } from '@/components/editor/extensions/smartEnter'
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
  'open-link': [payload: { noteId: string }]
  'image-error': [src: string]
}>()

const { t } = useI18n()
const prepared = prepareMarkdownForEditor(props.modelValue)
const wikiLinks = ref<WikiLinkToken[]>(prepared.wikiLinks)
let lastValue = props.modelValue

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

function stripMarkerNodes(fragment: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = []
  fragment.forEach((child) => {
    if (isMdMarker(child)) return
    if (child.isText || child.isLeaf) {
      nodes.push(child)
      return
    }
    nodes.push(child.copy(stripMarkerNodes(child.content)))
  })
  return Fragment.fromArray(nodes)
}

const editor = useEditor({
  extensions: [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      trailingNode: props.editable ? undefined : false,
      link: {
        openOnClick: false,
        autolink: true,
        markdownLinks: true,
        protocols: ['http', 'https', 'mailto'],
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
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
    MdMarker,
    MarkerSync,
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
    handleKeyDown: (view, event) =>
      handleSmartMarkerKeys(view, event, props.editable) ||
      handleSmartEnter(editor.value, view, event, props.editable) ||
      handleSmartBackspace(view, event, props.editable),
    transformCopied: (slice) =>
      new Slice(stripMarkerNodes(slice.content), slice.openStart, slice.openEnd),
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
    handleClickOn: (view, _pos, node, _nodePos, event) => {
      const target = wikiLinkOpenTarget(node, event, props.editable)
      if (target === null) return false
      event.preventDefault()
      emit('open-link', { noteId: target })
      return true
    },
    handleClick: (view, _pos, event) => {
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
    syncMarkerNodes(instance)
    syncLinkStatuses(instance)
    // error не всплывает — ловим в capture-фазе на контенте редактора
    instance.view.dom.addEventListener('error', onImageError, true)
    emit('ready', instance)
  },
  { immediate: true, flush: 'post' }
)

function onImageError(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLImageElement)) return
  const src = target.getAttribute('src')
  if (src !== null && src !== '') emit('image-error', src)
}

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

.markdown-editor :deep(.note-editor__prose h4) {
  font-size: 1rem;
}

.markdown-editor :deep(.note-editor__prose h5) {
  font-size: 0.9375rem;
}

.markdown-editor :deep(.note-editor__prose h6) {
  font-size: 0.875rem;
  color: var(--color-text-faint, inherit);
}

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

.markdown-editor :deep(.note-editor__prose .tableWrapper) {
  overflow-x: auto;
}

.markdown-editor :deep(.note-editor__prose table) {
  width: 100%;
  margin: 0.75rem 0;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 0.9375rem;
}

.markdown-editor :deep(.note-editor__prose table p) {
  margin: 0;
}

.markdown-editor :deep(.note-editor__prose th),
.markdown-editor :deep(.note-editor__prose td) {
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--color-border);
  vertical-align: top;
  text-align: left;
  overflow-wrap: anywhere;
}

.markdown-editor :deep(.note-editor__prose th) {
  background: var(--color-surface-alt, rgba(0, 0, 0, 0.05));
  font-weight: 600;
}

.markdown-editor :deep(.note-editor__prose ul[data-type='taskList']) {
  padding-left: 0;
}

.markdown-editor :deep(.note-editor__prose ul[data-type='taskList'] > li) {
  display: flex;
  align-items: flex-start;
  gap: 0.45rem;
}

.markdown-editor :deep(.note-editor__prose ul[data-type='taskList'] > li > div) {
  flex: 1 1 auto;
  min-width: 0;
}

.markdown-editor :deep(.note-editor__prose ul[data-type='taskList'] label) {
  display: inline-flex;
  align-items: flex-start;
  padding-top: 0.2em;
}

.markdown-editor :deep(.note-editor__prose ul[data-type='taskList'] input[type='checkbox']) {
  margin: 0;
  accent-color: var(--color-accent);
  cursor: pointer;
}
</style>

<style>
/* Собственная каретка у капсулы-ссылки: Chrome не рисует нативную каретку
   на границе элементов рядом с contenteditable=false капсулой (конец строки
   после капсулы, начало строки перед ней). Виджет-декорация .wiki-link-caret
   рисует полоску курсора, а нативная каретка в этот момент скрывается. */
.note-editor__prose:has(.wiki-link-caret) {
  caret-color: transparent;
}

.wiki-link-caret {
  display: inline-block;
  width: 0;
  height: 1.15em;
  position: relative;
  vertical-align: -0.25em;
  pointer-events: none;
}

.wiki-link-caret::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 1px;
  background: currentColor;
  animation: wiki-link-caret-blink 1.1s step-end infinite;
}

@keyframes wiki-link-caret-blink {
  50% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wiki-link-caret::before {
    animation: none;
  }
}

/* Common faint styling for syntax decorations — shown on every line in edit mode. */
.markdown-editor:not(.markdown-editor--readonly)
  .note-editor__prose
  :is(strong, em, s, code:not(pre code), .md-linksrc)::before,
.markdown-editor:not(.markdown-editor--readonly)
  .note-editor__prose
  :is(strong, em, s, code:not(pre code), .md-linksrc)::after,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose blockquote > p::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ul > li::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol > li::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose pre::before {
  color: var(--color-text-faint);
  font-weight: 400;
  font-style: normal;
  opacity: 0.8;
  user-select: none;
  pointer-events: none;
}

/* Real syntax marker atoms: heading hash characters and inline emphasis characters. */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-marker {
  color: var(--color-text-faint);
  font-weight: 400;
  font-style: normal;
  opacity: 0.8;
  user-select: none;
}

.markdown-editor--readonly .note-editor__prose .md-marker {
  display: none;
}

/* Fallback syntax pseudos for mark runs that have no marker atoms
   (nested or overlapping marks, links). */
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose strong::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose strong::after {
  content: '**';
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose em::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose em::after {
  content: '*';
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose s::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose s::after {
  content: '~~';
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose code:not(pre code)::before,
.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose code:not(pre code)::after {
  content: '`';
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-linksrc::before {
  content: '[';
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose .md-linksrc::after {
  content: '](' attr(data-href) ')';
}

.markdown-editor:not(.markdown-editor--readonly)
  .note-editor__prose
  .md-linksrc.md-autolink::before,
.markdown-editor:not(.markdown-editor--readonly)
  .note-editor__prose
  .md-linksrc.md-autolink::after {
  content: none;
}

/* The marker atoms replace these pseudos wherever they are present. */
.markdown-editor .note-editor__prose [data-md-marker][data-mark='bold'] + strong::before,
.markdown-editor .note-editor__prose [data-md-marker][data-mark='bold'] + a strong::before,
.markdown-editor .note-editor__prose strong:has(+ [data-md-marker][data-mark='bold'])::after,
.markdown-editor
  .note-editor__prose
  a:has(+ [data-md-marker][data-mark='bold'])
  strong:last-child::after,
.markdown-editor .note-editor__prose [data-md-marker][data-mark='italic'] + em::before,
.markdown-editor .note-editor__prose [data-md-marker][data-mark='italic'] + a em::before,
.markdown-editor .note-editor__prose em:has(+ [data-md-marker][data-mark='italic'])::after,
.markdown-editor
  .note-editor__prose
  a:has(+ [data-md-marker][data-mark='italic'])
  em:last-child::after,
.markdown-editor .note-editor__prose [data-md-marker][data-mark='strike'] + s::before,
.markdown-editor .note-editor__prose [data-md-marker][data-mark='strike'] + a s::before,
.markdown-editor .note-editor__prose s:has(+ [data-md-marker][data-mark='strike'])::after,
.markdown-editor
  .note-editor__prose
  a:has(+ [data-md-marker][data-mark='strike'])
  s:last-child::after,
.markdown-editor
  .note-editor__prose
  [data-md-marker][data-mark='code']
  + code:not(pre code)::before,
.markdown-editor
  .note-editor__prose
  [data-md-marker][data-mark='code']
  + a
  code:not(pre code)::before,
.markdown-editor
  .note-editor__prose
  code:not(pre code):has(+ [data-md-marker][data-mark='code'])::after,
.markdown-editor
  .note-editor__prose
  a:has(+ [data-md-marker][data-mark='code'])
  code:not(pre code):last-child::after {
  content: none;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose blockquote > p::before {
  content: '> ';
}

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

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ul > li::before {
  content: '-';
  position: absolute;
  top: 0;
  left: -1.15rem;
  width: 0.9rem;
  text-align: right;
}

.markdown-editor:not(.markdown-editor--readonly)
  .note-editor__prose
  ul[data-type='taskList']
  > li::before {
  content: none;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose ol > li::before {
  content: counter(vq-md-list) '.';
  position: absolute;
  top: 0;
  left: -1.5rem;
  width: 1.25rem;
  text-align: right;
}

.markdown-editor:not(.markdown-editor--readonly) .note-editor__prose pre::before {
  content: '```';
  display: block;
  margin-bottom: 0.4em;
}
</style>
