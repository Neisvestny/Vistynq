<script setup lang="ts">
/**
 * Inline wikilink chip (R30): [[uuid|Title]].
 * Contenteditable=false: курсор в чип не ставится, но по ссылке можно
 * перейти — Ctrl/Cmd+клик в редактировании, обычный клик в read-only.
 * Цвет капсулы отражает статус цели: active — синяя, archived — жёлтая,
 * unavailable — красная (подсказка добавляет расшифровку цвета).
 */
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

/**
 * Статус цели ссылки. Карта приходит через WikiLink.configure({ linkStatus })
 * и читается из extension.options: VueNodeViewRenderer не пробрасывает
 * собственные componentProps в node view. Неизвестная цель — active (синяя),
 * пока useWikiLinkStatuses не получит ответ сервера.
 */
const status = computed<LinkTargetStatus>(() => {
  const raw = props.node.attrs.noteId
  const target = typeof raw === 'string' ? raw.trim() : ''
  if (target === '') return 'active'

  const extension = props.extension as { options?: Partial<WikiLinkOptions> } | null | undefined
  const holder = extension?.options?.linkStatus
  // props.extension может быть обёрнут в reactive(): тогда ref по пути
  // options.linkStatus уже распакован в Map. Без обёртки это сам ref.
  const map = holder instanceof Map ? holder : holder?.value

  return map?.get(target) ?? 'active'
})

const statusClass = computed(() => ({
  'wiki-link-chip--archived': status.value === 'archived',
  'wiki-link-chip--unavailable': status.value === 'unavailable',
}))

/** Локализованная подсказка: жест открытия + смысл цвета капсулы. */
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

/* Цель в архиве: жёлтая капсула. Текст — текстовый --color-warning,
   контраст ≥4.5:1 на мягком фоне (см. комментарий в tokens.css). */
.wiki-link-chip--archived {
  background: rgba(161, 92, 0, 0.1);
  border-color: rgba(161, 92, 0, 0.45);
  color: var(--color-warning);
}

/* Цели нет либо она не читается (удалена / приватность): красная капсула. */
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
