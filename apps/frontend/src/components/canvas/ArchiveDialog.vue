<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { canvasApi } from '@/api/canvas'
import { notesApi } from '@/api/notes'
import { ApiError } from '@/api/http'
import { notify } from '@/api/notify'
import type { Note } from '@/api/types'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import { useAccessGuard } from '@/composables/useAccessGuard'
import type { ArchiveChange } from '@/lib/archive'
import { tagIdsToNames } from '@/lib/noteMapping'
import { useCanvasStore } from '@/stores/canvas'

const props = withDefaults(
  defineProps<{
    open?: boolean
    canvasId?: string | null
  }>(),
  { open: false, canvasId: null }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  changed: [change: ArchiveChange]
  'before-action': [done: () => void]
}>()

type ActionKind = ArchiveChange['kind']

const { t } = useI18n()
const store = useCanvasStore()
const { canEditCanvas } = useAccessGuard()

const items = ref<Note[]>([])
const loading = ref(false)
const error = ref<ApiError | null>(null)
const busyId = ref<string | null>(null)
const confirmingId = ref<string | null>(null)
const searchQuery = ref('')

let requestId = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null

const isBusy = computed(() => busyId.value !== null)

function noteTitle(note: Note): string {
  return note.title || t('note.untitled')
}

function tagNames(note: Note): string[] {
  return tagIdsToNames(note.tagIds, store.tags)
}

async function load(): Promise<void> {
  if (!props.canvasId) return
  const current = ++requestId
  loading.value = true
  error.value = null
  try {
    const response = await canvasApi.archive(props.canvasId, {
      q: searchQuery.value || undefined,
    })
    if (current !== requestId) return
    items.value = response.items
  } catch (e) {
    if (current !== requestId) return
    error.value = e instanceof ApiError ? e : ApiError.network()
    items.value = []
  } finally {
    if (current === requestId) loading.value = false
  }
}

function onSearchChange(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    load()
  }, 300)
}

function resetAndLoad(): void {
  if (!canEditCanvas.value) return
  searchQuery.value = ''
  items.value = []
  error.value = null
  confirmingId.value = null
  void load()
}

const ACTION_ERRORS = computed<Record<ActionKind, string>>(() => ({
  restore: t('archive.restoreError'),
  purge: t('archive.purgeError'),
}))

async function runAction(note: Note, kind: ActionKind): Promise<void> {
  if (isBusy.value || loading.value) return
  busyId.value = note.id
  await new Promise<void>((resolve) => emit('before-action', resolve))
  try {
    if (kind === 'restore') {
      const restored = await notesApi.restore(note.id)
      emit('changed', { kind: 'restore', note: restored })
    } else {
      await notesApi.purge(note.id)
      emit('changed', { kind: 'purge', noteId: note.id })
    }
    confirmingId.value = null
    await load()
  } catch (e) {
    const apiError = e instanceof ApiError ? e : ApiError.network()
    if (apiError.status === 404) {
      notify({ title: t('archive.notAvailable'), status: 'error' })
      await load()
    } else {
      notify({
        title: ACTION_ERRORS.value[kind],
        description: apiError.message,
        status: 'error',
      })
    }
  } finally {
    busyId.value = null
  }
}

function requestAction(note: Note): void {
  if (isBusy.value || loading.value) return
  confirmingId.value = note.id
}

function cancelAction(): void {
  confirmingId.value = null
}

function isConfirming(note: Note): boolean {
  return confirmingId.value === note.id
}

function confirmText(note: Note): string {
  return t('archive.purgeWarning', { title: noteTitle(note) })
}

function confirmAction(note: Note): void {
  if (isConfirming(note)) void runAction(note, 'purge')
}

watch(
  () => props.open,
  (open) => {
    if (open) resetAndLoad()
  },
  { immediate: true }
)

watch(
  () => props.canvasId,
  () => {
    if (props.open) resetAndLoad()
  }
)

watch(
  () => searchQuery.value,
  onSearchChange
)
</script>

<template>
  <UiDialog
    :open="open"
    :title="t('archive.title')"
    content-class="archive-dialog__content"
    @update:open="emit('update:open', $event)"
  >
    <div class="archive-dialog">
      <div class="archive-dialog__search">
        <label for="archive-search" class="archive-dialog__search-label">{{ t('archive.searchLabel') }}</label>
        <input
          id="archive-search"
          v-model="searchQuery"
          type="search"
          class="archive-dialog__search-input"
          :placeholder="t('archive.searchPlaceholder')"
          :disabled="loading"
          aria-controls="archive-list"
        />
      </div>

      <div
        id="archive-list"
        class="archive-dialog__list"
        role="list"
        :aria-busy="loading"
      >
        <div v-if="loading" class="archive-dialog__skeleton" aria-busy="true">
          <div v-for="row in 3" :key="row" class="archive-dialog__skeleton-row" />
        </div>

        <div v-else-if="error" class="archive-dialog__error">
          <p class="archive-dialog__error-text">{{ error.message }}</p>
          <UiButton variant="ghost" size="sm" @click="load">{{ t('common.retry') }}</UiButton>
        </div>

        <p v-else-if="items.length === 0" class="archive-dialog__empty">
          {{ t('archive.empty') }}
        </p>

        <article
          v-for="note in items"
          :key="note.id"
          class="archive-dialog__item"
          role="listitem"
        >
          <div class="archive-dialog__item-main">
            <p class="archive-dialog__item-title" :title="noteTitle(note)">{{ noteTitle(note) }}</p>
            <div v-if="tagNames(note).length" class="archive-dialog__tags">
              <span v-for="name in tagNames(note)" :key="name" class="archive-dialog__tag">
                {{ name }}
              </span>
            </div>
          </div>

          <template v-if="isConfirming(note)">
            <p class="archive-dialog__confirm">{{ confirmText(note) }}</p>
            <div class="archive-dialog__actions">
              <UiButton size="sm" :disabled="loading || isBusy" @click="confirmAction(note)">
                {{ t('archive.purge') }}
              </UiButton>
              <UiButton
                variant="ghost"
                size="sm"
                :disabled="loading || isBusy"
                @click="cancelAction"
              >
                {{ t('common.cancel') }}
              </UiButton>
            </div>
          </template>

          <div v-else class="archive-dialog__actions">
            <UiButton size="sm" :disabled="loading || isBusy" @click="runAction(note, 'restore')">
              {{ t('archive.restore') }}
            </UiButton>
            <UiButton
              variant="ghost"
              size="sm"
              class="archive-dialog__danger"
              :disabled="loading || isBusy"
              @click="requestAction(note)"
            >
              {{ t('archive.purge') }}
            </UiButton>
          </div>
        </article>
      </div>
    </div>
  </UiDialog>
</template>

<style scoped>
.archive-dialog {
  display: grid;
  gap: 1rem;
  max-height: 70vh;
  overflow: hidden;
}

.archive-dialog__content {
  min-height: 50vh;
}

.archive-dialog__search {
  display: grid;
  gap: 0.5rem;
}

.archive-dialog__search-label {
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--color-text-muted);
}

.archive-dialog__search-input {
  min-height: 40px;
  padding: 0 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-size: 0.95rem;
}

.archive-dialog__search-input:focus {
  outline: none;
  border-color: var(--color-accent);
  box-shadow: 0 0 0 2px var(--color-accent-soft, rgba(0, 0, 0, 0.08));
}

.archive-dialog__search-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.archive-dialog__list {
  display: grid;
  gap: 0.5rem;
  overflow-y: auto;
  max-height: calc(70vh - 120px);
  padding-right: 0.5rem;
}

.archive-dialog__skeleton {
  display: grid;
  gap: 0.5rem;
}

.archive-dialog__skeleton-row {
  height: 56px;
  border-radius: 8px;
  background: linear-gradient(
    90deg,
    var(--color-surface-alt, var(--color-surface)) 25%,
    var(--color-border) 50%,
    var(--color-surface-alt, var(--color-surface)) 75%
  );
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.5s infinite;
}

@keyframes skeleton-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.archive-dialog__error {
  display: grid;
  gap: 0.5rem;
  align-items: center;
  padding: 1rem;
  text-align: center;
}

.archive-dialog__error-text {
  margin: 0;
  color: var(--color-text-muted);
}

.archive-dialog__empty {
  margin: 0;
  padding: 2rem;
  text-align: center;
  color: var(--color-text-muted);
}

.archive-dialog__item {
  display: grid;
  gap: 0.5rem;
  padding: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.archive-dialog__item-main {
  display: grid;
  gap: 0.35rem;
}

.archive-dialog__item-title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.archive-dialog__tags {
  display: inline-flex;
  gap: 0.35rem;
  flex-wrap: wrap;
}

.archive-dialog__tag {
  font-size: 0.7rem;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  background: var(--color-accent-soft, rgba(0, 0, 0, 0.06));
  color: var(--color-accent);
  font-weight: 500;
}

.archive-dialog__confirm {
  margin: 0;
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.archive-dialog__actions {
  display: flex;
  gap: 0.5rem;
  justify-content: flex-end;
}

.archive-dialog__danger {
  color: var(--color-danger, #e03131);
}

.archive-dialog__danger:hover:not(:disabled) {
  background: var(--color-danger-soft, rgba(224, 49, 49, 0.1));
}
</style>