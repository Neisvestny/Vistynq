<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3'
import type { NodeViewProps } from '@tiptap/vue-3'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LinkTargetStatus } from '@/api/notes'
import type { WikiLinkOptions } from './WikiLink'

const props = defineProps<NodeViewProps>()
const { t } = useI18n()

const label = computed(() => {
  const raw = props.node.attrs.label
  if (typeof raw === 'string' && raw.trim().length > 0) return raw
  const id = props.node.attrs.noteId
  return typeof id === 'string' && id.trim().length > 0 ? id : t('links.linkFallback')
})

const status = computed<LinkTargetStatus>(() => {
  const raw = props.node.attrs.noteId
  const target = typeof raw === 'string' ? raw.trim() : ''
  if (target === '') return 'active'

  const extension = props.extension as { options?: Partial<WikiLinkOptions> } | null | undefined
  const holder = extension?.options?.linkStatus
  const map = holder instanceof Map ? holder : holder?.value

  return map?.get(target) ?? 'active'
})

const statusClass = computed(() => ({
  'wiki-link-chip--archived': status.value === 'archived',
  'wiki-link-chip--unavailable': status.value === 'unavailable',
}))

const hint = computed(() => {
  const base = props.editor.isEditable ? t('note.openLinkHintEdit') : t('note.openLinkHint')
  switch (status.value) {
    case 'archived':
      return `${base}\n${t('note.linkArchivedHint')}`
    case 'unavailable':
      return `${base}\n${t('note.linkUnavailableHint')}`
    default:
      return base
  }
})
</script>

<template>
  <NodeViewWrapper
    as="span"
    class="wiki-link-chip"
    :class="statusClass"
    contenteditable="false"
    :title="hint"
  >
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

.wiki-link-chip--archived {
  background: rgba(161, 92, 0, 0.1);
  border-color: rgba(161, 92, 0, 0.45);
  color: var(--color-warning);
}

.wiki-link-chip--unavailable {
  background: rgba(180, 35, 24, 0.1);
  border-color: rgba(180, 35, 24, 0.45);
  color: var(--color-danger);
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
