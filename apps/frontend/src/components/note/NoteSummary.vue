<script setup lang="ts">
/**
 * Read-only note summary (R28) for the editor dialog in «Только чтение»
 * mode: metadata only — importance, tags, visibility, author, updated date.
 * No controls and no requests; the note content itself is rendered next to it.
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Globe, Lock } from '@lucide/vue'
import type { NoteDetail, Tag } from '@/api/types'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  detail: NoteDetail
  tags: Tag[]
}>()

const { t, locale } = useI18n()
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

const authorInitials = computed(() => {
  const name = authorDisplay.value.trim()
  if (!name) return ''
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase('ru'))
    .join('')
})

const updatedDate = computed(() => {
  const intlLocale = locale.value === 'en' ? 'en-US' : 'ru-RU'
  return new Date(props.detail.updatedAt).toLocaleDateString(intlLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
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

    <div class="note-summary__field">
      <span class="note-summary__label">{{ t('note.visibilityLabel') }}</span>
      <p class="note-summary__visibility">
        <Globe v-if="detail.visibility === 'public'" :size="15" aria-hidden="true" />
        <Lock v-else :size="15" aria-hidden="true" />
        {{ detail.visibility === 'public' ? t('note.public') : t('note.private') }}
      </p>
    </div>

    <div class="note-summary__field">
      <span class="note-summary__label">{{ t('note.updatedLabel') }}</span>
      <span class="note-summary__value">{{ updatedDate }}</span>
    </div>

    <div v-if="authorDisplay" class="note-summary__author">
      <span class="note-summary__author-avatar" aria-hidden="true">{{ authorInitials }}</span>
      <span class="note-summary__author-text">
        <span class="note-summary__author-label">{{ t('note.authorLabel') }}</span>
        <span class="note-summary__author-name">{{ authorDisplay }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.note-summary {
  display: grid;
  gap: var(--space-4);
}

.note-summary__field {
  min-width: 0;
}

.note-summary__label {
  display: block;
  margin-bottom: 0.4rem;
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.note-summary__value {
  display: block;
  color: var(--color-text);
  font-size: var(--font-size-sm);
}

.note-summary__importance {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.3rem;
}

.note-summary__level {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-width: 0;
  height: 2.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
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

.note-summary__visibility {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.note-summary__author {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}

.note-summary__author-avatar {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background: var(--color-accent-soft);
  color: var(--color-accent-strong);
  font-size: var(--font-size-xs);
  font-weight: 700;
  text-transform: uppercase;
}

.note-summary__author-text {
  display: grid;
  gap: 0.1rem;
  min-width: 0;
}

.note-summary__author-label {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
}

.note-summary__author-name {
  overflow: hidden;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
