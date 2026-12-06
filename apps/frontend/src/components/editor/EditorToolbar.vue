<script setup lang="ts">
/**
 * Tiptap editor formatting toolbar (R28).
 * H1-H3, bold/italic, lists, code, link, image, undo/redo.
 * Image upload and [[ autocomplete arrive in R30/R31.
 */
import type { Editor } from '@tiptap/vue-3'
import { useI18n } from 'vue-i18n'
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  Redo2,
  SquareCode,
  Undo2,
} from '@lucide/vue'
import { notify } from '@/api/notify'

const props = withDefaults(
  defineProps<{
    editor?: Editor
    canUploadImage?: boolean
  }>(),
  { editor: undefined, canUploadImage: false }
)

const emit = defineEmits<{
  'pick-image': []
}>()

const { t } = useI18n()
const headingLevels = [1, 2, 3] as const
const headingIcons = { 1: Heading1, 2: Heading2, 3: Heading3 } as const

function isActive(name: string, attrs?: Record<string, unknown>): boolean {
  return props.editor?.isActive(name, attrs) ?? false
}

function setHeading(level: 1 | 2 | 3): void {
  void props.editor?.chain().focus().toggleHeading({ level }).run()
}

function setLink(): void {
  const editor = props.editor
  if (!editor) return
  const current = editor.getAttributes('link').href as string | undefined
  const answer = window.prompt(t('editor.linkPrompt'), current ?? 'https://')
  if (answer === null) return

  const href = answer.trim()
  if (href === '') {
    void editor.chain().focus().extendMarkRange('link').unsetLink().run()
    return
  }
  if (!/^(https?:\/\/|mailto:)/i.test(href)) {
    notify({
      title: t('editor.invalidLink'),
      description: t('editor.invalidLinkDescription'),
      status: 'error',
    })
    return
  }
  void editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
}
</script>

<template>
  <div class="editor-toolbar" role="toolbar" :aria-label="t('editor.toolbarAria')">
    <div class="editor-toolbar__group">
      <button
        v-for="level in headingLevels"
        :key="level"
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('heading', { level }) }"
        :title="t('editor.heading', { level })"
        :aria-label="t('editor.heading', { level })"
        :aria-pressed="isActive('heading', { level })"
        :disabled="!editor"
        @click="setHeading(level)"
      >
        <component :is="headingIcons[level]" :size="16" aria-hidden="true" />
      </button>
    </div>

    <span class="editor-toolbar__separator" aria-hidden="true" />

    <div class="editor-toolbar__group">
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('bold') }"
        :title="t('editor.bold')"
        :aria-label="t('editor.bold')"
        :aria-pressed="isActive('bold')"
        :disabled="!editor"
        @click="void editor?.chain().focus().toggleBold().run()"
      >
        <Bold :size="16" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('italic') }"
        :title="t('editor.italic')"
        :aria-label="t('editor.italic')"
        :aria-pressed="isActive('italic')"
        :disabled="!editor"
        @click="void editor?.chain().focus().toggleItalic().run()"
      >
        <Italic :size="16" aria-hidden="true" />
      </button>
    </div>

    <span class="editor-toolbar__separator" aria-hidden="true" />

    <div class="editor-toolbar__group">
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('bulletList') }"
        :title="t('editor.bulletList')"
        :aria-label="t('editor.bulletList')"
        :aria-pressed="isActive('bulletList')"
        :disabled="!editor"
        @click="void editor?.chain().focus().toggleBulletList().run()"
      >
        <List :size="16" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('orderedList') }"
        :title="t('editor.orderedList')"
        :aria-label="t('editor.orderedList')"
        :aria-pressed="isActive('orderedList')"
        :disabled="!editor"
        @click="void editor?.chain().focus().toggleOrderedList().run()"
      >
        <ListOrdered :size="16" aria-hidden="true" />
      </button>
    </div>

    <span class="editor-toolbar__separator" aria-hidden="true" />

    <div class="editor-toolbar__group">
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('code') }"
        :title="t('editor.inlineCode')"
        :aria-label="t('editor.inlineCode')"
        :aria-pressed="isActive('code')"
        :disabled="!editor"
        @click="void editor?.chain().focus().toggleCode().run()"
      >
        <Code :size="16" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('codeBlock') }"
        :title="t('editor.codeBlock')"
        :aria-label="t('editor.codeBlock')"
        :aria-pressed="isActive('codeBlock')"
        :disabled="!editor"
        @click="void editor?.chain().focus().toggleCodeBlock().run()"
      >
        <SquareCode :size="16" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="editor-toolbar__button"
        :class="{ 'editor-toolbar__button--active': isActive('link') }"
        :title="t('editor.link')"
        :aria-label="t('editor.link')"
        :aria-pressed="isActive('link')"
        :disabled="!editor"
        @click="setLink"
      >
        <Link :size="16" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="editor-toolbar__button"
        :title="canUploadImage ? t('editor.insertImage') : t('editor.imageUploadUnavailable')"
        :aria-label="canUploadImage ? t('editor.insertImage') : t('editor.imageUploadUnavailable')"
        :disabled="!editor || !canUploadImage"
        @click="emit('pick-image')"
      >
        <Image :size="16" aria-hidden="true" />
      </button>
    </div>

    <span class="editor-toolbar__separator" aria-hidden="true" />

    <div class="editor-toolbar__group">
      <button
        type="button"
        class="editor-toolbar__button"
        :title="t('editor.undo')"
        :aria-label="t('editor.undo')"
        :disabled="!editor || !editor.can().undo()"
        @click="void editor?.chain().focus().undo().run()"
      >
        <Undo2 :size="16" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="editor-toolbar__button"
        :title="t('editor.redo')"
        :aria-label="t('editor.redo')"
        :disabled="!editor || !editor.can().redo()"
        @click="void editor?.chain().focus().redo().run()"
      >
        <Redo2 :size="16" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.editor-toolbar {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  padding: 0.45rem 0.6rem;
  border-bottom: 1px solid var(--color-border);
  border-radius: calc(var(--radius-md, 10px) - 1px) calc(var(--radius-md, 10px) - 1px) 0 0;
  background: var(--color-surface-alt);
}

.editor-toolbar__group {
  display: inline-flex;
  gap: 0.15rem;
}

.editor-toolbar__separator {
  width: 1px;
  height: 1.1rem;
  margin: 0 0.1rem;
  background: var(--color-border);
}

.editor-toolbar__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--color-text-muted);
  line-height: 1;
  cursor: pointer;
  transition:
    color var(--transition-fast),
    border-color var(--transition-fast),
    background var(--transition-fast);
}

.editor-toolbar__button:hover:not(:disabled) {
  border-color: var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
}

.editor-toolbar__button--active {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  color: var(--color-accent-strong);
}

.editor-toolbar__button:disabled {
  opacity: 0.4;
  cursor: default;
}

@media (max-width: 600px) {
  .editor-toolbar {
    gap: 0.25rem;
    padding: 0.35rem 0.45rem;
  }

  .editor-toolbar__button {
    width: 1.9rem;
    height: 1.9rem;
  }
}

@media (max-width: 480px) {
  .editor-toolbar__separator {
    display: none;
  }
}
</style>
