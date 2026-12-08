<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Search } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { canvasApi } from '@/api/canvas'
import type { SearchHit } from '@/api/types'
import { useDebounceFn } from '@/composables/useDebounce'

const props = defineProps<{
  canvasId: string
  /**
   * Свой поиск вместо canvasApi.search: на публичной странице авторизованный
   * эндпоинт анониму недоступен — туда передаётся локальный поиск по графу.
   */
  searchFn?: (query: string) => Promise<SearchHit[]>
}>()

const emit = defineEmits<{
  select: [nodeId: string]
}>()

const { t } = useI18n()
const rootEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const open = ref(false)
const loading = ref(false)
const error = ref<string | null>(null)
const results = ref<SearchHit[]>([])
const activeIndex = ref(-1)
let requestSeq = 0

const hasQuery = computed(() => query.value.trim().length > 0)
const hasResults = computed(
  () => open.value && hasQuery.value && !loading.value && !error.value && results.value.length > 0
)
const activeId = computed(() =>
  activeIndex.value >= 0 && activeIndex.value < results.value.length
    ? `canvas-search-option-${results.value[activeIndex.value]?.id}`
    : undefined
)

async function runSearch(q: string) {
  const trimmed = q.trim()
  if (!trimmed) {
    results.value = []
    activeIndex.value = -1
    error.value = null
    loading.value = false
    return
  }

  const seq = ++requestSeq
  loading.value = true
  error.value = null
  try {
    const items = props.searchFn
      ? await props.searchFn(trimmed)
      : (await canvasApi.search(props.canvasId, { q: trimmed, page: 1, perPage: 20 })).items
    if (seq !== requestSeq) return
    results.value = items
    // Предвыбор первого пункта, как в WikiLinkList: Enter/Tab выбирают
    // сразу, без обязательного нажатия стрелок.
    activeIndex.value = items.length > 0 ? 0 : -1
    open.value = true
  } catch (e) {
    if (seq !== requestSeq) return
    results.value = []
    activeIndex.value = -1
    error.value = e instanceof Error ? e.message : t('search.error')
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

const { run: debouncedSearch, cancel } = useDebounceFn((q: string) => {
  void runSearch(q)
}, 300)

/**
 * Название, подставленное выбранным пунктом: watch(query) не должен открывать
 * выпадашку и перезапускать поиск по уже выбранному названию.
 */
let filledBySelect = false

watch(query, (q) => {
  if (filledBySelect) {
    // Название подставлено выбором пункта: список уже закрыт, поиск не гоняем.
    filledBySelect = false
    open.value = false
    return
  }
  if (!q.trim()) {
    cancel()
    results.value = []
    activeIndex.value = -1
    error.value = null
    open.value = false
    return
  }
  open.value = true
  debouncedSearch(q)
})

watch(
  () => props.canvasId,
  () => {
    cancel()
    requestSeq += 1
    query.value = ''
    results.value = []
    error.value = null
    loading.value = false
    open.value = false
    activeIndex.value = -1
  }
)

function onFocus() {
  if (!hasQuery.value) return
  open.value = true
  // При повторном открытии (после выбора) выделение сброшено — возвращаем
  // предвыбор первого пункта, чтобы Enter/Tab снова работали сразу.
  if (activeIndex.value < 0 && results.value.length > 0) activeIndex.value = 0
}

function onSelect(hit: SearchHit) {
  const title = hit.title || hit.id
  // Подставляем в строку поиска название выбранной заметки (клик/Tab/Enter).
  if (query.value !== title) {
    filledBySelect = true
    query.value = title
  }
  open.value = false
  activeIndex.value = -1
  emit('select', hit.id)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    open.value = false
    activeIndex.value = -1
    ;(event.target as HTMLElement | null)?.blur?.()
    return
  }
  if (!hasResults.value) return

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    activeIndex.value =
      activeIndex.value < 0
        ? step > 0
          ? 0
          : results.value.length - 1
        : (activeIndex.value + step + results.value.length) % results.value.length
    document.getElementById(activeId.value ?? '')?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (event.key === 'Enter' && activeIndex.value >= 0) {
    event.preventDefault()
    const hit = results.value[activeIndex.value]
    if (hit) onSelect(hit)
    return
  }
  if (event.key === 'Tab') {
    // Паритет с WikiLinkList: Tab выбирает подсвеченный пункт, но только
    // когда есть что выбирать — иначе остаётся стандартным переходом фокуса.
    const hit = activeIndex.value >= 0 ? results.value[activeIndex.value] : undefined
    if (!hit) return
    event.preventDefault()
    onSelect(hit)
  }
}

function focus() {
  inputEl.value?.focus()
  inputEl.value?.select()
}

defineExpose({ focus, rootEl })

function onDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return
  const el = rootEl.value
  if (el && event.target instanceof Node && el.contains(event.target)) return
  open.value = false
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', onDocumentPointerDown)
}

onBeforeUnmount(() => {
  cancel()
  if (typeof document !== 'undefined') {
    document.removeEventListener('pointerdown', onDocumentPointerDown)
  }
})
</script>

<template>
  <div ref="rootEl" class="canvas-search">
    <div class="canvas-search__field">
      <span class="canvas-search__icon" aria-hidden="true"><Search :size="16" /></span>
      <input
        ref="inputEl"
        v-model="query"
        class="canvas-search__input"
        type="search"
        role="combobox"
        :placeholder="t('search.placeholder')"
        :aria-label="t('search.aria')"
        aria-autocomplete="list"
        aria-controls="canvas-search-results"
        :aria-expanded="hasResults"
        :aria-activedescendant="activeId"
        @focus="onFocus"
        @keydown="onKeydown"
      />
    </div>

    <div v-if="open && hasQuery" class="canvas-search__dropdown" role="listbox">
      <div v-if="loading" class="canvas-search__state">{{ t('search.loading') }}</div>
      <div v-else-if="error" class="canvas-search__state canvas-search__state--error">
        {{ error }}
      </div>
      <div v-else-if="results.length === 0" class="canvas-search__state">
        {{ t('search.noResults') }}
      </div>
      <ul v-else id="canvas-search-results" class="canvas-search__list" role="listbox">
        <li
          v-for="(hit, index) in results"
          :id="`canvas-search-option-${hit.id}`"
          :key="hit.id"
          class="canvas-search__item"
          role="option"
          :aria-selected="index === activeIndex"
          @mouseenter="activeIndex = index"
        >
          <button type="button" class="canvas-search__result" tabindex="-1" @click="onSelect(hit)">
            <span class="canvas-search__title">{{ hit.title || t('note.untitled') }}</span>
            <span class="canvas-search__meta">
              <span
                class="canvas-search__importance"
                :style="{
                  background: `var(--importance-${Math.min(5, Math.max(1, hit.importance || 3))})`,
                }"
                :title="t('search.importance', { value: hit.importance })"
              />
              <span v-if="hit.matchedTag" class="canvas-search__tag">#{{ hit.matchedTag }}</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
