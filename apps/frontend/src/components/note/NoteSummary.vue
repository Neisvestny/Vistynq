<script setup lang="ts">
/**
 * Read-only note metadata (R28) for the editor dialog in «Только чтение»
 * mode: horizontal bar with importance, tags and author. No controls and
 * no requests; it replaces the properties aside (which is an editing UI)
 * and the duplicated readonly title (the title lives in the dialog header).
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NoteDetail, Tag } from '@/api/types'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  detail: NoteDetail
  tags: Tag[]
}>()

const { t } = useI18n()
const auth = useAuthStore()

const importanceLevels = [1, 2, 3, 4, 5] as const
const importanceColors: Record<number, string> = {
  1: 'var(--importance-1)',
  2: 'var(--importance-2)',
  3: 'var(--importance-3)',
  4: 'var(--importance-4)',
  5: 'var(--importance-5)',
}

const selectedTags = computed(() =>
  props.detail.tagIds
    .map((id) => props.tags.find((tag) => tag.id === id))
    .filter((tag): tag is Tag => Boolean(tag))
)

const authorDisplay = computed(() => {
  if (props.detail.authorDisplayName) return props.detail.authorDisplayName
  if (props.detail.authorId === auth.user?.id) return auth.user.displayName
  return ''
})

/** Настоящая аватарка из NoteDetail; без неё — фолбэк на инициалы. */
const authorAvatarUrl = computed(() => props.detail.authorAvatarUrl ?? null)

const authorInitials = computed(() => {
  const name = authorDisplay.value.trim()
  if (!name) return ''
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase('ru'))
    .join('')
})
</script>

<template>
  <div class="note-summary">
    <div class="note-summary__field">
      <span class="note-summary__label">{{ t('note.importanceLabel') }}</span>
      <div
        class="note-summary__importance"
        role="img"
        :aria-label="t('note.importanceLevel', { level: detail.importance })"
        :title="t('note.importanceLevel', { level: detail.importance })"
      >
        <span
          v-for="level in importanceLevels"
          :key="level"
          class="note-summary__level"
          :class="{ 'note-summary__level--active': detail.importance === level }"
          :style="{ '--importance-color': importanceColors[level] }"
          aria-hidden="true"
        >
          <span class="note-summary__level-dot" />
          {{ level }}
        </span>
      </div>
    </div>

    <div class="note-summary__field">
      <span class="note-summary__label">{{ t('note.tagsLabel') }}</span>
      <div class="note-summary__tags">
        <span v-for="tag in selectedTags" :key="tag.id" class="note-summary__chip">
          <span class="note-summary__chip-dot" :style="{ background: tag.color }" />
          <span class="note-summary__chip-name">{{ tag.name }}</span>
        </span>
        <span v-if="selectedTags.length === 0" class="note-summary__hint">
          {{ t('note.noTags') }}
        </span>
      </div>
    </div>

    <div v-if="authorDisplay" class="note-summary__field note-summary__field--author">
      <span class="note-summary__label">{{ t('note.authorLabel') }}</span>
      <span class="note-summary__author">
        <img
          v-if="authorAvatarUrl"
          class="note-summary__author-avatar note-summary__author-avatar--image"
          :src="authorAvatarUrl"
          alt=""
          aria-hidden="true"
        />
        <span v-else class="note-summary__author-avatar" aria-hidden="true">
          {{ authorInitials }}
        </span>
        <span class="note-summary__author-name">{{ authorDisplay }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
/* Горизонтальная мета-строка: важность, теги и автор в одну линию. */
.note-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-4) var(--space-5);
  min-width: 0;
}

.note-summary__field {
  display: grid;
  gap: 0.35rem;
  min-width: 0;
}

.note-summary__field--author {
  margin-left: auto;
}

.note-summary__label {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.note-summary__importance {
  display: flex;
  gap: 0.3rem;
}

.note-summary__level {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-width: 1.75rem;
  height: 1.9rem;
  padding: 0 0.35rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 600;
}

.note-summary__level--active {
  border-color: var(--importance-color, var(--color-accent));
  background: var(--color-surface);
  color: var(--color-text);
  box-shadow: inset 0 -3px 0 var(--importance-color, var(--color-accent));
}

.note-summary__level-dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  background: var(--importance-color, var(--color-accent));
  opacity: 0.55;
}

.note-summary__level--active .note-summary__level-dot {
  opacity: 1;
}

.note-summary__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.note-summary__chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  max-width: 100%;
  padding: 0.2rem 0.45rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  font-size: var(--font-size-xs);
}

.note-summary__chip-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-summary__chip-dot {
  flex: 0 0 auto;
  width: 0.55rem;
  height: 0.55rem;
  border-radius: 50%;
}

.note-summary__hint {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.note-summary__author {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
}

.note-summary__author-avatar {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 1.6rem;
  height: 1.6rem;
  border-radius: 50%;
  background: var(--color-accent-soft);
  color: var(--color-accent-strong);
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
}

/* Настоящая аватарка вместо инициалов. */
.note-summary__author-avatar--image {
  background: var(--color-surface);
  object-fit: cover;
}

.note-summary__author-name {
  overflow: hidden;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 600px) {
  .note-summary__field--author {
    margin-left: 0;
  }
}
</style>
