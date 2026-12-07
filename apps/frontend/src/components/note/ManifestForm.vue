<script setup lang="ts">
/**
 * Note properties (R28): importance, tags, visibility and author.
 * No requests - only emits changes. The title lives in the editor header.
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Globe, Lock, X } from '@lucide/vue'
import UiInput from '@/components/ui/UiInput.vue'
import type { Tag } from '@/api/types'
import { validateManifest, type ManifestDraft } from '@/composables/useNoteDraft'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  modelValue: ManifestDraft
  tags: Tag[]
  canEdit: boolean
  canManageVisibility: boolean
  canCreateTags: boolean
  authorId: string
  authorName?: string | null
  /** Пресайненная ссылка на аватар автора из NoteDetail. */
  authorAvatarUrl?: string | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: ManifestDraft]
  'create-tag': [name: string]
}>()

const { t } = useI18n()
const auth = useAuthStore()
const tagQuery = ref('')
const tagMenuOpen = ref(false)
const importanceLevels = [1, 2, 3, 4, 5] as const
const importanceColors: Record<number, string> = {
  1: 'var(--importance-1)',
  2: 'var(--importance-2)',
  3: 'var(--importance-3)',
  4: 'var(--importance-4)',
  5: 'var(--importance-5)',
}

const errors = computed(() => validateManifest(props.modelValue))

const selectedTags = computed(() =>
  props.modelValue.tagIds
    .map((id) => props.tags.find((tag) => tag.id === id))
    .filter((tag): tag is Tag => Boolean(tag))
)

const availableTags = computed(() => {
  const query = tagQuery.value.trim().toLocaleLowerCase('ru')
  return props.tags.filter(
    (tag) =>
      !props.modelValue.tagIds.includes(tag.id) &&
      (query === '' || tag.name.toLocaleLowerCase('ru').includes(query))
  )
})

const newTagName = computed(() => tagQuery.value.trim())
const canCreateTag = computed(
  () =>
    props.canEdit &&
    props.canCreateTags &&
    newTagName.value.length > 0 &&
    !props.tags.some(
      (tag) => tag.name.toLocaleLowerCase('ru') === newTagName.value.toLocaleLowerCase('ru')
    )
)

const authorDisplay = computed(() => {
  if (props.authorName) return props.authorName
  if (props.authorId === auth.user?.id) return auth.user.displayName
  return ''
})

/** Настоящая аватарка из NoteDetail; без неё — фолбэк на инициалы. */
const authorAvatarUrl = computed(() => props.authorAvatarUrl ?? null)

const authorInitials = computed(() => {
  const name = authorDisplay.value.trim()
  if (!name) return ''
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase('ru'))
    .join('')
})

function patch(partial: Partial<ManifestDraft>): void {
  emit('update:modelValue', { ...props.modelValue, ...partial })
}

function toggleTag(id: string): void {
  if (!props.canEdit) return
  const ids = props.modelValue.tagIds
  patch({ tagIds: ids.includes(id) ? ids.filter((tagId) => tagId !== id) : [...ids, id] })
}

function selectTag(id: string): void {
  toggleTag(id)
  tagMenuOpen.value = false
  tagQuery.value = ''
}

function createTag(): void {
  if (!canCreateTag.value) return
  emit('create-tag', newTagName.value)
  tagQuery.value = ''
  tagMenuOpen.value = false
}

function setVisibility(visibility: ManifestDraft['visibility']): void {
  if (!props.canManageVisibility) return
  patch({ visibility })
}

function validate(): string[] {
  return errors.value
}

defineExpose({ validate })
</script>

<template>
  <form class="manifest-form" @submit.prevent>
    <fieldset class="manifest-form__field" :disabled="!canEdit">
      <legend class="manifest-form__label">{{ t('note.importanceLabel') }}</legend>
      <div class="manifest-form__importance" role="group" :aria-label="t('note.importanceLabel')">
        <button
          v-for="level in importanceLevels"
          :key="level"
          type="button"
          class="manifest-form__level"
          :class="{ 'manifest-form__level--active': modelValue.importance === level }"
          :style="{ '--importance-color': importanceColors[level] }"
          :aria-pressed="modelValue.importance === level"
          :aria-label="t('note.importanceLevel', { level })"
          :title="t('note.importanceLevel', { level })"
          @click="patch({ importance: level })"
        >
          <span class="manifest-form__level-dot" aria-hidden="true" />
          {{ level }}
        </button>
      </div>
    </fieldset>

    <div class="manifest-form__field">
      <span class="manifest-form__label">{{ t('note.tagsLabel') }}</span>
      <div class="manifest-form__tags">
        <span v-for="tag in selectedTags" :key="tag.id" class="manifest-form__chip">
          <span class="manifest-form__chip-dot" :style="{ background: tag.color }" />
          <span class="manifest-form__chip-name">{{ tag.name }}</span>
          <button
            v-if="canEdit"
            type="button"
            class="manifest-form__chip-remove"
            :aria-label="t('note.removeTag', { name: tag.name })"
            @click="toggleTag(tag.id)"
          >
            <X :size="12" aria-hidden="true" />
          </button>
        </span>
        <span v-if="selectedTags.length === 0" class="manifest-form__hint">{{
          t('note.noTags')
        }}</span>
      </div>

      <div v-if="canEdit" class="manifest-form__tag-add">
        <UiInput
          v-model="tagQuery"
          :placeholder="t('note.findOrAddTag')"
          :aria-expanded="tagMenuOpen && Boolean(tagQuery.trim())"
          aria-haspopup="listbox"
          @focus="tagMenuOpen = true"
        />
        <div
          v-if="tagMenuOpen && tagQuery.trim()"
          class="manifest-form__tag-menu"
          role="listbox"
          :aria-label="t('note.tagsLabel')"
        >
          <button
            v-for="tag in availableTags"
            :key="tag.id"
            type="button"
            class="manifest-form__tag-option"
            role="option"
            :aria-selected="false"
            @click="selectTag(tag.id)"
          >
            <span class="manifest-form__chip-dot" :style="{ background: tag.color }" />
            {{ tag.name }}
          </button>
          <button
            v-if="canCreateTag"
            type="button"
            class="manifest-form__tag-option manifest-form__tag-option--new"
            @click="createTag"
          >
            + {{ t('note.createTagNamed', { name: newTagName }) }}
          </button>
          <p v-if="availableTags.length === 0 && !canCreateTag" class="manifest-form__tag-empty">
            {{ t('note.noTagsFound') }}
          </p>
        </div>
      </div>
    </div>

    <div class="manifest-form__field">
      <span class="manifest-form__label">{{ t('note.visibilityLabel') }}</span>
      <div
        v-if="canManageVisibility"
        class="manifest-form__visibility"
        role="group"
        :aria-label="t('note.visibilityLabel')"
      >
        <button
          type="button"
          class="manifest-form__visibility-button"
          :class="{
            'manifest-form__visibility-button--active': modelValue.visibility === 'public',
          }"
          :aria-pressed="modelValue.visibility === 'public'"
          @click="setVisibility('public')"
        >
          <Globe :size="15" aria-hidden="true" />
          {{ t('note.public') }}
        </button>
        <button
          type="button"
          class="manifest-form__visibility-button"
          :class="{
            'manifest-form__visibility-button--active': modelValue.visibility === 'private',
          }"
          :aria-pressed="modelValue.visibility === 'private'"
          @click="setVisibility('private')"
        >
          <Lock :size="15" aria-hidden="true" />
          {{ t('note.private') }}
        </button>
      </div>
      <p v-else class="manifest-form__visibility-static">
        <Globe v-if="modelValue.visibility === 'public'" :size="15" aria-hidden="true" />
        <Lock v-else :size="15" aria-hidden="true" />
        {{ modelValue.visibility === 'public' ? t('note.public') : t('note.private') }}
      </p>
    </div>

    <div v-if="authorDisplay" class="manifest-form__author">
      <img
        v-if="authorAvatarUrl"
        class="manifest-form__author-avatar manifest-form__author-avatar--image"
        :src="authorAvatarUrl"
        alt=""
        aria-hidden="true"
      />
      <span v-else class="manifest-form__author-avatar" aria-hidden="true">{{
        authorInitials
      }}</span>
      <span class="manifest-form__author-text">
        <span class="manifest-form__author-label">{{ t('note.authorLabel') }}</span>
        <span class="manifest-form__author-name">{{ authorDisplay }}</span>
      </span>
    </div>
  </form>
</template>

<style scoped>
.manifest-form {
  display: grid;
  gap: var(--space-4);
}

.manifest-form__field {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.manifest-form__label {
  display: block;
  margin-bottom: 0.4rem;
  padding: 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.manifest-form__importance {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.3rem;
}

.manifest-form__level {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-width: 0;
  height: 2.25rem;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
  transition:
    border-color var(--transition-fast),
    background var(--transition-fast),
    box-shadow var(--transition-fast);
}

.manifest-form__level:hover:not(:disabled) {
  border-color: var(--color-border-strong);
  background: var(--color-surface-raised);
}

.manifest-form__level--active {
  border-color: var(--importance-color, var(--color-accent));
  box-shadow: inset 0 -3px 0 var(--importance-color, var(--color-accent));
}

.manifest-form__level-dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  background: var(--importance-color, var(--color-accent));
  opacity: 0.55;
}

.manifest-form__level--active .manifest-form__level-dot {
  opacity: 1;
}

.manifest-form__level:disabled {
  opacity: 0.55;
  cursor: default;
}

.manifest-form__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin-bottom: 0.45rem;
}

.manifest-form__chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  max-width: 100%;
  padding: 0.2rem 0.3rem 0.2rem 0.45rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  font-size: var(--font-size-xs);
}

.manifest-form__chip-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manifest-form__chip-dot {
  flex: 0 0 auto;
  width: 0.55rem;
  height: 0.55rem;
  border-radius: 50%;
}

.manifest-form__chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.15rem;
  height: 1.15rem;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.manifest-form__chip-remove:hover {
  background: var(--color-surface-alt);
  color: var(--color-text);
}

.manifest-form__tag-add {
  position: relative;
  max-width: 100%;
}

.manifest-form__tag-menu {
  display: grid;
  gap: 0.15rem;
  max-height: 12rem;
  margin-top: 0.35rem;
  overflow: auto;
  padding: 0.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-raised);
  box-shadow: var(--shadow-sm);
}

.manifest-form__tag-option {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
  padding: 0.4rem 0.45rem;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.manifest-form__tag-option:hover {
  background: var(--color-surface-alt);
}

.manifest-form__tag-option--new {
  color: var(--color-accent);
}

.manifest-form__tag-empty {
  margin: 0;
  padding: 0.35rem 0.45rem;
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
}

.manifest-form__visibility {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.3rem;
}

.manifest-form__visibility-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  height: 2.25rem;
  padding: 0 0.4rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    border-color var(--transition-fast),
    background var(--transition-fast),
    color var(--transition-fast);
}

.manifest-form__visibility-button:hover {
  border-color: var(--color-border-strong);
}

.manifest-form__visibility-button--active {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  color: var(--color-accent-strong);
}

.manifest-form__visibility-static {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.manifest-form__author {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}

.manifest-form__author-avatar {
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

/* Настоящая аватарка вместо инициалов. */
.manifest-form__author-avatar--image {
  background: var(--color-surface);
  object-fit: cover;
}

.manifest-form__author-text {
  display: grid;
  gap: 0.1rem;
  min-width: 0;
}

.manifest-form__author-label {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
}

.manifest-form__author-name {
  overflow: hidden;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manifest-form__hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

@media (max-width: 375px) {
  .manifest-form__visibility-button {
    font-size: var(--font-size-xs);
  }
}
</style>
