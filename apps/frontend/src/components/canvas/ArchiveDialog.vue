<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { EllipsisVertical } from '@lucide/vue'
import { canvasApi } from '@/api/canvas'
import { notesApi } from '@/api/notes'
import { ApiError } from '@/api/http'
import { notify } from '@/api/notify'
import type { Note } from '@/api/types'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiDropdownMenu, { type MenuItem } from '@/components/ui/UiDropdownMenu.vue'
import { useAccessGuard } from '@/composables/useAccessGuard'
import type { ArchiveChange } from '@/lib/archive'
import { tagIdsToNames } from '@/lib/noteMapping'
import { useCanvasStore } from '@/stores/canvas'

/**
 * Диалог архива (docs/ui-ux.md §2): широкая модалка с гридом карточек в стиле
 * карточек дашборда, клик по карточке открывает заметку в редакторе, догрузка
 * страниц по мере прокрутки списка. Карточка — две строки: заголовок с
 * точками тегов (если не влезают — «+N»), затем дата и меню (⋯) с действиями.
 * Важность заметки — цвет бордера карточки (как рамка ноды на канвасе).
 */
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
  /** Клик по карточке: родитель открывает заметку в редакторе. */
  'open-note': [noteId: string]
}>()

type ActionKind = ArchiveChange['kind']

const { t, locale } = useI18n()
const store = useCanvasStore()
const { canEditCanvas } = useAccessGuard()

const items = ref<Note[]>([])
const loading = ref(false)
const error = ref<ApiError | null>(null)
const busyId = ref<string | null>(null)
const searchQuery = ref('')
/** Безвозвратное удаление подтверждается отдельным popup, не в карточке. */
const purgeTarget = ref<Note | null>(null)
const purgeOpen = ref(false)

/** Пагинация (R19): текущая страница и всего записей в архиве. */
const page = ref(1)
const total = ref(0)
const loadingMore = ref(false)

/** Карточек на страницу: сетка из ~6 рядов на широком диалоге. */
const PER_PAGE = 24

let requestId = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null

const isBusy = computed(() => busyId.value !== null)
const hasMore = computed(() => items.value.length < total.value)
/** Без IntersectionObserver (jsdom, старые браузеры) — кнопка «Показать ещё». */
const supportsInfiniteScroll = typeof window !== 'undefined' && 'IntersectionObserver' in window

function noteTitle(note: Note): string {
  return note.title || t('note.untitled')
}

function tagNames(note: Note): string[] {
  return tagIdsToNames(note.tagIds, store.tags)
}

function importanceOf(note: Note): number {
  return Math.min(5, Math.max(1, Math.round(note.importance || 3)))
}

/** Цвет бордера карточки — важность заметки (как рамка ноды на канвасе). */
function cardStyle(note: Note): Record<string, string> {
  return { '--card-border': `var(--importance-${importanceOf(note)})` }
}

function formatDate(iso: string): string {
  const intlLocale = locale.value === 'en' ? 'en-US' : 'ru-RU'
  return new Date(iso).toLocaleDateString(intlLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

/** Доступная подпись карточки: важность и дата — текстом. */
function cardLabel(note: Note): string {
  return [
    noteTitle(note),
    t('archive.importance', { value: importanceOf(note) }),
    t('archive.updatedAt', { date: formatDate(note.updatedAt) }),
  ].join('. ')
}

/** Цвет точки тега в первой строке карточки (как на ноде канваса). */
function tagDotStyle(name: string): Record<string, string> {
  const color = store.tags.find((tag) => tag.name === name)?.color
  return { background: color || 'var(--color-accent)' }
}

/**
 * Точки тегов тянутся до конца первой строки; если после заголовка им не
 * хватает места — весь ряд заменяется на «+N». Ширины меряем по раскладке:
 * ResizeObserver за гридом либо nextTick после загрузки (jsdom, скрытый
 * диалог — ширины нулевые, остаются точки).
 */
const tagOverflow = ref<Record<string, boolean>>({})
/** Естественная ширина ряда точек: кэш, чтобы состояние «+N» не перетирало замер. */
const naturalTagWidths = new Map<string, number>()
let tagObserver: ResizeObserver | null = null
let tagObserverEl: Element | null = null

function syncTagOverflow(): void {
  const next: Record<string, boolean> = {}
  for (const card of document.querySelectorAll<HTMLElement>('.archive-dialog__item')) {
    const id = card.dataset.noteId
    const row = card.querySelector<HTMLElement>('.archive-dialog__item-top')
    const title = card.querySelector<HTMLElement>('.archive-dialog__item-title')
    const tags = card.querySelector<HTMLElement>('.archive-dialog__tags')
    if (!id || !row || !title || !tags) continue
    const rowWidth = row.clientWidth
    if (rowWidth <= 0) {
      next[id] = false
      continue
    }
    // Замер естественной ширины — только когда видны сами точки.
    if (!tagOverflow.value[id]) naturalTagWidths.set(id, tags.scrollWidth)
    const natural = naturalTagWidths.get(id) ?? tags.scrollWidth
    // Заголовок занимает свой текст (дальше — многоточие), точкам — остаток.
    next[id] = natural > rowWidth - title.scrollWidth + 1
  }
  const changed =
    Object.keys(tagOverflow.value).length !== Object.keys(next).length ||
    Object.keys(next).some((id) => tagOverflow.value[id] !== next[id])
  if (changed) tagOverflow.value = next

  const grid = document.querySelector('.archive-dialog__grid')
  if (grid && typeof ResizeObserver !== 'undefined' && tagObserverEl !== grid) {
    tagObserver?.disconnect()
    tagObserverEl = grid
    tagObserver = new ResizeObserver(() => syncTagOverflow())
    tagObserver.observe(grid)
  }
}

function teardownTagObserver(): void {
  tagObserver?.disconnect()
  tagObserver = null
  tagObserverEl = null
}

async function load(): Promise<void> {
  if (!props.canvasId) return
  const current = ++requestId
  loading.value = true
  loadingMore.value = false
  error.value = null
  page.value = 1
  total.value = 0
  naturalTagWidths.clear()
  try {
    const response = await canvasApi.archive(props.canvasId, {
      page: 1,
      perPage: PER_PAGE,
      q: searchQuery.value || undefined,
    })
    if (current !== requestId) return
    items.value = response.items
    total.value = response.total
  } catch (e) {
    if (current !== requestId) return
    error.value = e instanceof ApiError ? e : ApiError.network()
    items.value = []
  } finally {
    if (current === requestId) loading.value = false
  }
}

/** Следующая страница того же поискового запроса; ответ прошлого запроса отбрасываем. */
async function loadMore(): Promise<void> {
  if (!props.canvasId) return
  if (loading.value || loadingMore.value || error.value !== null) return
  if (!hasMore.value) return
  const current = ++requestId
  const nextPage = page.value + 1
  loadingMore.value = true
  try {
    const response = await canvasApi.archive(props.canvasId, {
      page: nextPage,
      perPage: PER_PAGE,
      q: searchQuery.value || undefined,
    })
    if (current !== requestId) return
    const seen = new Set(items.value.map((note) => note.id))
    items.value = [...items.value, ...response.items.filter((note) => !seen.has(note.id))]
    total.value = response.total
    page.value = nextPage
  } catch (e) {
    if (current !== requestId) return
    notify({
      title: t('archive.loadMoreError'),
      description: e instanceof ApiError ? e.message : undefined,
      status: 'error',
    })
  } finally {
    loadingMore.value = false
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
  purgeTarget.value = null
  purgeOpen.value = false
  page.value = 1
  total.value = 0
  loadingMore.value = false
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

/** «Удалить» из меню карточки: подтверждение — отдельный popup поверх списка. */
function openPurge(note: Note): void {
  if (isBusy.value || loading.value) return
  purgeTarget.value = note
  purgeOpen.value = true
}

function confirmPurge(): void {
  const note = purgeTarget.value
  if (!note || isBusy.value || loading.value) return
  purgeOpen.value = false
  void runAction(note, 'purge')
}

/** Пункты меню (⋯) карточки: восстановить, удалить, отмена. */
function menuItems(note: Note): MenuItem[] {
  return [
    { label: t('archive.restore'), onSelect: () => void runAction(note, 'restore') },
    { label: t('common.delete'), danger: true, onSelect: () => openPurge(note) },
    { label: t('common.cancel') },
  ]
}

/** Карточка открывает заметку; клики по кнопке меню её не открывают. */
function openNote(note: Note): void {
  if (isBusy.value || loading.value) return
  emit('open-note', note.id)
}

function onCardClick(event: MouseEvent, note: Note): void {
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, input, textarea, select, [contenteditable="true"]')) return
  openNote(note)
}

/** Enter/Space на самой карточке; на кнопке внутри — её собственное действие. */
function onCardKeydown(event: KeyboardEvent, note: Note): void {
  if (event.target !== event.currentTarget) return
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
  event.preventDefault()
  openNote(note)
}

/** Бесконечный скролл: наблюдаем за сентинелом в конце списка. */
const listEl = ref<HTMLElement | null>(null)
const sentinelEl = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

function teardownObserver(): void {
  observer?.disconnect()
  observer = null
}

function syncObserver(): void {
  teardownObserver()
  if (!props.open || !supportsInfiniteScroll) return
  const root = listEl.value
  const target = sentinelEl.value
  if (!root || !target) return
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore()
    },
    { root, rootMargin: '240px 0px' }
  )
  observer.observe(target)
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

watch(() => searchQuery.value, onSearchChange)

/** Сентинел появляется/исчезает вместе со списком — переподключаем наблюдателя. */
watch([() => props.open, loading, error, items], async () => {
  await nextTick()
  syncTagOverflow()
  syncObserver()
})

onBeforeUnmount(() => {
  teardownObserver()
  teardownTagObserver()
  if (debounceTimer) clearTimeout(debounceTimer)
})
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
        <label for="archive-search" class="archive-dialog__search-label">{{
          t('archive.searchLabel')
        }}</label>
        <!-- Без :disabled="loading": выключение focused-инпута снимает с него
             фокус — при каждом дебаунс-запросе поиска он бы «терялся». -->
        <input
          id="archive-search"
          v-model="searchQuery"
          type="search"
          class="archive-dialog__search-input"
          :placeholder="t('archive.searchPlaceholder')"
          aria-controls="archive-list"
        />
      </div>

      <div
        id="archive-list"
        ref="listEl"
        class="archive-dialog__list"
        :class="{ 'archive-dialog__list--refreshing': loading && items.length > 0 }"
        :aria-busy="loading || loadingMore"
      >
        <!-- Скелетон — только когда показывать нечего (открытие, сброс, поиск
             по пустому списку): при обновлении существующих результатов они
             остаются на месте и приглушаются, без мигания всего диалога. -->
        <div v-if="loading && items.length === 0" class="archive-dialog__skeleton" aria-busy="true">
          <div v-for="row in 6" :key="row" class="archive-dialog__skeleton-row" />
        </div>

        <div v-else-if="error" class="archive-dialog__error">
          <p class="archive-dialog__error-text">{{ error.message }}</p>
          <UiButton variant="ghost" size="sm" @click="load">{{ t('common.retry') }}</UiButton>
        </div>

        <p v-else-if="items.length === 0" class="archive-dialog__empty">
          {{ t('archive.empty') }}
        </p>

        <template v-else>
          <div class="archive-dialog__grid" role="list">
            <article
              v-for="note in items"
              :key="note.id"
              class="archive-dialog__item"
              role="listitem"
              tabindex="0"
              :data-note-id="note.id"
              :style="cardStyle(note)"
              :aria-label="cardLabel(note)"
              @click="onCardClick($event, note)"
              @keydown="onCardKeydown($event, note)"
            >
              <!-- Строка 1: заголовок, дальше точки тегов до конца строки. -->
              <div class="archive-dialog__item-top">
                <p class="archive-dialog__item-title" :title="noteTitle(note)">
                  {{ noteTitle(note) }}
                </p>
                <div v-if="tagNames(note).length" class="archive-dialog__tags">
                  <template v-if="!tagOverflow[note.id]">
                    <span
                      v-for="name in tagNames(note)"
                      :key="name"
                      class="archive-dialog__tag"
                      :style="tagDotStyle(name)"
                      :title="name"
                    >
                      <span class="archive-dialog__tag-name">{{ name }}</span>
                    </span>
                  </template>
                  <span v-else class="archive-dialog__tag-more">
                    +{{ tagNames(note).length }}
                  </span>
                </div>
              </div>

              <!-- Строка 2: дата слева, меню карточки (⋯) справа. -->
              <div class="archive-dialog__item-meta-row">
                <p class="archive-dialog__item-meta">
                  {{ t('archive.updatedAt', { date: formatDate(note.updatedAt) }) }}
                </p>
                <UiDropdownMenu :items="menuItems(note)">
                  <template #trigger>
                    <UiButton
                      variant="ghost"
                      size="sm"
                      class="archive-dialog__menu-btn"
                      :aria-label="t('archive.menuLabel', { title: noteTitle(note) })"
                      :disabled="loading || isBusy"
                    >
                      <EllipsisVertical :size="16" aria-hidden="true" />
                    </UiButton>
                  </template>
                </UiDropdownMenu>
              </div>
            </article>
          </div>

          <div ref="sentinelEl" class="archive-dialog__sentinel" aria-hidden="true" />
          <div v-if="loadingMore" class="archive-dialog__more" role="status">
            {{ t('archive.loadingMore') }}
          </div>
          <div v-else-if="!supportsInfiniteScroll && hasMore" class="archive-dialog__more">
            <UiButton
              size="sm"
              variant="ghost"
              :disabled="loading || loadingMore"
              @click="loadMore"
            >
              {{ t('archive.loadMore') }}
            </UiButton>
          </div>
        </template>
      </div>
    </div>
  </UiDialog>

  <!-- Удаление: подтверждение отдельным popup поверх диалога архива. -->
  <UiDialog v-model:open="purgeOpen" :title="t('archive.purgeTitle')" :busy="isBusy">
    <p class="archive-dialog__confirm">
      {{ purgeTarget ? t('archive.purgeWarning', { title: noteTitle(purgeTarget) }) : '' }}
    </p>
    <div class="archive-dialog__confirm-actions">
      <UiButton variant="danger" :disabled="isBusy || loading" @click="confirmPurge">
        {{ t('archive.purge') }}
      </UiButton>
      <UiButton variant="ghost" :disabled="isBusy || loading" @click="purgeOpen = false">
        {{ t('common.cancel') }}
      </UiButton>
    </div>
  </UiDialog>
</template>

<style scoped>
/* Рендерится внутри UiDialog (слот), поэтому классы контейнера диалога
   принадлежат этому скоупу; сам элемент контента — скоуп UiDialog, потому
   ширина задаётся через :global с повышенной специфичностью. width, padding
   и max-height держим явно «настольными»: узкий ≤375-спецкейс из
   components.css менял бы паддинг и ширину на границе 375/376px — диалог
   «прыгал» бы по ширине контента (специфичность двух классов выше, чем у
   .ui-dialog__content, поэтому эти значения его перекрывают). */
:global(.ui-dialog__content.archive-dialog__content) {
  width: min(68rem, calc(100vw - 2rem));
  min-height: min(560px, calc(100vh - 12rem));
  max-height: calc(100vh - 4rem);
  padding: var(--space-6);
}

.archive-dialog {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 1rem;
  max-height: calc(100vh - 12rem);
  overflow: hidden;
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
  min-height: 0;
  overflow-y: auto;
}

/* Поиск по уже загруженному списку: старые карточки остаются и гаснут,
   пока не придут новые — без скелетона и без мигания всего диалога. */
.archive-dialog__list--refreshing {
  opacity: 0.55;
  pointer-events: none;
  transition: opacity var(--transition-fast);
}

/* Грид карточек: скелетон и список в одних колонках. min 260px — потолок
   в 3 колонки на ширине диалога (68rem): 4×260px + 3×12px зазора + 4px
   padding шире внутренней ширины контента (3 колонки влезают с 808px
   ширины грида, т.е. с ~904px окна). */
.archive-dialog__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 0.75rem;
  align-content: start;
  padding: 2px;
}

/* Ровно 2 колонки: auto-fill с min 150px на 736–767px влезало 4 колонки
   (4×150 + 3×12 + 4 = 636px ≤ ширины грида), а на 768px десктопное правило
   давало 2 — при узком окне был скачок 2→4. */
@media (max-width: 767px) {
  .archive-dialog__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* С 580px и ниже — одна колонка на всю ширину карточки. */
@media (max-width: 580px) {
  .archive-dialog__grid {
    grid-template-columns: minmax(0, 1fr);
  }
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
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.archive-dialog__error {
  display: grid;
  gap: 0.5rem;
  justify-items: center;
  align-content: start;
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

/* Карточка в стиле карточек дашборда: две строки — заголовок с точками
   тегов, затем дата и меню (⋯); цвет бордера — важность заметки. */
.archive-dialog__item {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-5);
  border: 1px solid var(--card-border, var(--color-border));
  border-radius: var(--radius-md);
  background: var(--color-surface);
  cursor: pointer;
  transition:
    border-color var(--transition-fast),
    transform var(--transition-fast),
    box-shadow var(--transition-fast);
}

.archive-dialog__item:hover,
.archive-dialog__item:focus-within {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

.archive-dialog__item:focus-visible {
  outline: 2px solid var(--focus-color, var(--color-accent));
  outline-offset: 2px;
}

/* Строка 1: заголовок слева, точки тегов тянутся до конца строки. */
.archive-dialog__item-top {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.archive-dialog__item-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Строка 2: дата слева, кнопка меню справа. */
.archive-dialog__item-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-top: auto;
}

.archive-dialog__item-meta {
  min-width: 0;
  margin: 0;
  font-size: 0.75rem;
  color: var(--color-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.archive-dialog__tags {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  flex-shrink: 0;
}

/* Точка тега; имя тега — визуально скрытый текст для скринридеров. */
.archive-dialog__tag {
  position: relative;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-accent);
  flex-shrink: 0;
}

.archive-dialog__tag-name {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

/* Точки не влезли после заголовка — вместо них число. */
.archive-dialog__tag-more {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.archive-dialog__menu-btn {
  flex-shrink: 0;
}

/* Подтверждение удаления — отдельный popup, а не строка в карточке. */
.archive-dialog__confirm {
  margin: 0 0 var(--space-4);
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.archive-dialog__confirm-actions {
  display: flex;
  gap: var(--space-3);
  justify-content: flex-end;
}

.archive-dialog__sentinel {
  height: 1px;
}

.archive-dialog__more {
  display: flex;
  justify-content: center;
  padding: 0.5rem 0 1rem;
  color: var(--color-text-muted);
  font-size: 0.85rem;
}
</style>
