<script setup lang="ts">
/**
 * Inline wikilink chip (R30): [[uuid|Title]].
 * Contenteditable=false: курсор в чип не ставится, но по ссылке можно
 * перейти — Ctrl/Cmd+клик в редактировании, обычный клик в read-only.
 */
import { NodeViewWrapper } from '@tiptap/vue-3'
import type { NodeViewProps } from '@tiptap/vue-3'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<NodeViewProps>()
const { t } = useI18n()

const label = computed(() => {
  const raw = props.node.attrs.label
  if (typeof raw === 'string' && raw.trim().length > 0) return raw
  const id = props.node.attrs.noteId
  return typeof id === 'string' && id.trim().length > 0 ? id : t('links.linkFallback')
})

/** Локализованная подсказка при наведении: жест зависит от режима редактора. */
const hint = computed(() =>
  props.editor.isEditable ? t('note.openLinkHintEdit') : t('note.openLinkHint')
)
</script>

<template>
  <NodeViewWrapper as="span" class="wiki-link-chip" contenteditable="false" :title="hint">
    <span class="wiki-link-chip__icon" aria-hidden="true">🔗</span>
    <span class="wiki-link-chip__label">{{ label }}</span>
  </NodeViewWrapper>
</template>

<style scoped>
.wiki-link-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  max-width: 100%;
  padding: 0.05rem 0.45rem;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-accent-soft, rgba(59, 130, 246, 0.08));
  color: var(--color-accent);
  font-size: 0.9em;
  line-height: 1.4;
  vertical-align: baseline;
  white-space: nowrap;
  user-select: none;
  cursor: pointer;
}

.wiki-link-chip__icon {
  font-size: 0.8em;
  line-height: 1;
}

.wiki-link-chip__label {
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 16rem;
}
</style>
