<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Palette, Pencil, Pipette, Plus, Tags, Trash2 } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { tagsApi } from '@/api/tags'
import { notify } from '@/api/notify'
import type { Tag } from '@/api/types'
import UiButton from '@/components/ui/UiButton.vue'
import UiDropdownMenu, { type MenuItem } from '@/components/ui/UiDropdownMenu.vue'
import UiTooltip from '@/components/ui/UiTooltip.vue'
import { useAccessGuard } from '@/composables/useAccessGuard'
import { usePopoverPosition } from '@/composables/usePopoverPosition'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'

const props = withDefaults(
  defineProps<{
    open?: boolean
  }>(),
  { open: false }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  close: []
  changed: []
}>()

const { t } = useI18n()
const canvasStore = useCanvasStore()
const notesStore = useNotesStore()
const { canEditCanvas } = useAccessGuard()

const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)
const busyTagId = ref<string | null>(null)
const creating = ref(false)

/** Пресеты палитры: mid-тона, читаются и на светлом, и на тёмном фоне. */
const PALETTE_COLORS = [
  '#64748b',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#22c55e',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#ec4899',
] as const

const isOpen = computed(() => props.open)
const tags = computed(() => canvasStore.tags)

// Панель не вылезает за экран: зажимается к краям вьюпорта и переворачивается
// над триггером, если снизу не хватает места (на мобильном — CSS из screens.css).
const { panelStyle } = usePopoverPosition({
  open: isOpen,
  root: rootEl,
  trigger: triggerEl,
  panel: panelEl,
  align: 'end',
})

/** Открытый инпут имени и открытая палитра — по одному на панель. */
const editingNameId = ref<string | null>(null)
const editName = ref('')
const paletteId = ref<string | null>(null)

function setOpen(value: boolean) {
  // Закрытие при открытом инпуте: blur не успевает (панель размонтируется по
  // pointerdown) — коммитим правку вручную.
  if (!value) commitPendingRename()
  emit('update:open', value)
  if (!value) emit('close')
}

function toggleOpen() {
  setOpen(!isOpen.value)
}

function countNotesWithTag(name: string): number {
  return notesStore.nodes.reduce((acc, node) => acc + (node.tags.includes(name) ? 1 : 0), 0)
}

/** Let the page flush pending geometry and refresh the graph as one operation. */
function refreshGraph(): void {
  emit('changed')
}

// --- Создание ---

/** «тег1», «tag2»… — первый свободный номер с учётом существующих имён. */
function nextAutoName(): string {
  const prefix = t('tags.autoNamePrefix')
  const existing = new Set(canvasStore.tags.map((tag) => tag.name.trim().toLowerCase()))
  let index = 1
  while (existing.has(`${prefix}${index}`.toLowerCase())) index += 1
  return `${prefix}${index}`
}

async function createTag() {
  const canvasId = canvasStore.canvas?.id
  if (!canvasId || !canEditCanvas.value) return
  const name = nextAutoName()
  creating.value = true
  try {
    const tag = await tagsApi.create(canvasId, { name })
    canvasStore.tags = [...canvasStore.tags, tag].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    notify({ title: t('tags.created'), status: 'success' })
  } catch (error) {
    notify({
      title: t('tags.createFailed'),
      description: error instanceof Error ? error.message : undefined,
      status: 'error',
    })
  } finally {
    creating.value = false
  }
}

// --- Переименование ---

/** Вернуть фокус на кнопку строки тега после закрытия инпута/палитры. */
function focusRowButton(action: 'rename' | 'palette' | 'delete', tagId: string): void {
  void nextTick(() => {
    panelEl.value
      ?.querySelector<HTMLElement>(`[data-action="${action}"][data-tag-id="${tagId}"]`)
      ?.focus()
  })
}

function startRename(tag: Tag): void {
  if (!canEditCanvas.value) return
  paletteId.value = null
  editName.value = tag.name
  editingNameId.value = tag.id
  void nextTick(() => {
    const input = panelEl.value?.querySelector<HTMLInputElement>('.tag-menu__name-input')
    input?.focus()
    input?.select()
  })
}

function isDuplicateName(name: string, excludeId: string): boolean {
  const lower = name.toLowerCase()
  return canvasStore.tags.some(
    (tag) => tag.id !== excludeId && tag.name.trim().toLowerCase() === lower
  )
}

/** Enter/blur: применяем; пусто или дубликат — предупреждение и откат. */
async function saveRename(tag: Tag): Promise<void> {
  if (editingNameId.value !== tag.id) return
  editingNameId.value = null
  const name = editName.value.trim()

  if (name === tag.name) {
    focusRowButton('rename', tag.id)
    return
  }
  if (!name) {
    notify({ title: t('tags.renameEmpty'), status: 'warning' })
    focusRowButton('rename', tag.id)
    return
  }
  if (isDuplicateName(name, tag.id)) {
    notify({ title: t('tags.renameDuplicate'), description: name, status: 'warning' })
    focusRowButton('rename', tag.id)
    return
  }

  busyTagId.value = tag.id
  try {
    const updated = await tagsApi.update(tag.id, { name })
    canvasStore.tags = canvasStore.tags.map((item) => (item.id === tag.id ? updated : item))
    notesStore.renameTagInNodes(tag.name, updated.name)
    notify({ title: t('tags.renamed'), status: 'success' })
  } catch (error) {
    notify({
      title: t('tags.renameFailed'),
      description: error instanceof Error ? error.message : undefined,
      status: 'error',
    })
  } finally {
    busyTagId.value = null
    focusRowButton('rename', tag.id)
  }
}

function cancelRename(tag: Tag): void {
  if (editingNameId.value !== tag.id) return
  editingNameId.value = null
  focusRowButton('rename', tag.id)
}

/** Коммит отложенной правки, если меню закрыли до blur. */
function commitPendingRename(): void {
  const id = editingNameId.value
  if (!id) return
  const tag = tags.value.find((item) => item.id === id)
  if (tag) void saveRename(tag)
}

// --- Палитра ---

function togglePalette(tag: Tag): void {
  if (!canEditCanvas.value) return
  editingNameId.value = null
  const willOpen = paletteId.value !== tag.id
  paletteId.value = willOpen ? tag.id : null
  if (willOpen) {
    // Список фиксированной высоты: палитра может быть ниже видимой области.
    void nextTick(() => {
      panelEl.value?.querySelector('.tag-menu__palette')?.scrollIntoView({ block: 'nearest' })
    })
  }
}

function closePalette(): void {
  const id = paletteId.value
  paletteId.value = null
  if (id) focusRowButton('palette', id)
}

async function applyColor(tag: Tag, color: string): Promise<void> {
  paletteId.value = null
  const next = color.trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(next) || next.toLowerCase() === (tag.color || '').toLowerCase()) {
    focusRowButton('palette', tag.id)
    return
  }
  busyTagId.value = tag.id
  try {
    const updated = await tagsApi.update(tag.id, { color: next })
    canvasStore.tags = canvasStore.tags.map((item) => (item.id === tag.id ? updated : item))
    notify({ title: t('tags.colorUpdated'), status: 'success' })
  } catch (error) {
    notify({
      title: t('tags.colorFailed'),
      description: error instanceof Error ? error.message : undefined,
      status: 'error',
    })
  } finally {
    busyTagId.value = null
    focusRowButton('palette', tag.id)
  }
}

function onCustomColor(tag: Tag, event: Event): void {
  void applyColor(tag, (event.target as HTMLInputElement).value)
}

// --- Удаление (своё меню подтверждения вместо window.confirm) ---

/** Вопрос подтверждения — заголовок (label) меню на кнопке корзины. */
function deleteMenuLabel(tag: Tag): string {
  return t('tags.deleteConfirm', { count: countNotesWithTag(tag.name) })
}

function deleteMenuItems(tag: Tag): MenuItem[] {
  return [
    { label: t('tags.delete'), danger: true, onSelect: () => void performDelete(tag) },
    { label: t('common.cancel') },
  ]
}

async function performDelete(tag: Tag) {
  if (!canEditCanvas.value) return
  const { id, name } = tag
  busyTagId.value = id
  try {
    await tagsApi.remove(id)
    canvasStore.tags = canvasStore.tags.filter((item) => item.id !== id)
    notesStore.removeTagFromNodes(name)
    if (paletteId.value === id) paletteId.value = null
    notify({ title: t('tags.deleted'), status: 'success' })
    void refreshGraph()
  } catch (error) {
    notify({
      title: t('tags.deleteFailed'),
      description: error instanceof Error ? error.message : undefined,
      status: 'error',
    })
  } finally {
    busyTagId.value = null
  }
}

// --- Закрытие/клавиатура ---

function onDocumentPointerDown(event: PointerEvent) {
  if (!isOpen.value) return
  const el = rootEl.value
  const target = event.target
  if (!(target instanceof Node)) return
  // Меню подтверждения удаления рендерится в портале вне панели: клик по
  // его пункту не должен закрыть панель тегов раньше, чем сработает onSelect.
  if (target instanceof Element && target.closest('.ui-menu__content')) return
  if (el && el.contains(target)) return
  setOpen(false)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !isOpen.value) return
  const target = event.target
  if (!(target instanceof Node) || !panelEl.value?.contains(target)) return
  // Esc сначала закрывает палитру, затем редактирование, затем всё меню.
  if (paletteId.value) {
    event.stopPropagation()
    closePalette()
    return
  }
  if (editingNameId.value) {
    event.stopPropagation()
    const tag = tags.value.find((item) => item.id === editingNameId.value)
    if (tag) cancelRename(tag)
    return
  }
  event.stopPropagation()
  setOpen(false)
  triggerEl.value?.focus()
}

watch(isOpen, (open, wasOpen) => {
  if (open) {
    void nextTick(() => {
      panelEl.value?.querySelector<HTMLElement>('.tag-menu__icon-btn')?.focus()
    })
  } else if (wasOpen && panelEl.value?.contains(document.activeElement)) {
    triggerEl.value?.focus()
  }
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="rootEl" class="canvas-popover">
    <span ref="triggerEl" class="canvas-popover__trigger">
      <UiTooltip :label="t('tags.title')">
        <UiButton
          variant="surface"
          size="sm"
          icon
          :aria-label="t('tags.title')"
          :aria-expanded="isOpen"
          aria-haspopup="dialog"
          @click="toggleOpen"
        >
          <Tags :size="16" />
        </UiButton>
      </UiTooltip>
    </span>

    <div
      v-if="isOpen"
      ref="panelEl"
      class="canvas-popover__panel tag-menu"
      :style="panelStyle"
      role="dialog"
      :aria-label="t('tags.aria')"
    >
      <div class="tag-menu__header">
        <span class="tag-menu__title">{{ t('tags.title') }}</span>
      </div>

      <p v-if="!tags.length" class="tag-menu__empty">{{ t('tags.empty') }}</p>

      <ul v-else class="tag-menu__list">
        <li v-for="tag in tags" :key="tag.id" class="tag-menu__item">
          <div class="tag-menu__row">
            <input
              v-if="editingNameId === tag.id"
              v-model="editName"
              class="tag-menu__name-input"
              type="text"
              maxlength="40"
              :aria-label="t('tags.rename')"
              @keydown.enter.prevent="saveRename(tag)"
              @keydown.esc.stop="cancelRename(tag)"
              @blur="saveRename(tag)"
            />
            <span v-else class="tag-menu__name" :title="tag.name">{{ tag.name }}</span>
            <!-- Счётчик виден и во время редактирования имени. -->
            <span class="tag-menu__count">{{ countNotesWithTag(tag.name) }}</span>

            <span class="tag-menu__row-actions">
              <UiTooltip v-if="editingNameId !== tag.id" :label="t('tags.rename')">
                <button
                  type="button"
                  class="tag-menu__icon-btn"
                  data-action="rename"
                  :data-tag-id="tag.id"
                  :disabled="busyTagId === tag.id"
                  :aria-label="t('tags.rename')"
                  @click="startRename(tag)"
                >
                  <Pencil :size="16" aria-hidden="true" />
                </button>
              </UiTooltip>
              <UiTooltip :label="t('tags.color')">
                <button
                  type="button"
                  class="tag-menu__icon-btn"
                  :class="{ 'tag-menu__icon-btn--active': paletteId === tag.id }"
                  data-action="palette"
                  :data-tag-id="tag.id"
                  :disabled="busyTagId === tag.id"
                  :aria-label="t('tags.color')"
                  :aria-expanded="paletteId === tag.id"
                  @click="togglePalette(tag)"
                >
                  <Palette :size="16" aria-hidden="true" />
                </button>
              </UiTooltip>
              <!-- Корзина открывает меню подтверждения: триггер — span вне
                   UiTooltip, чтобы обработчики дропдауна и тултип жили на
                   одном элементе, а фокус возвращался на span (tabindex=-1). -->
              <UiDropdownMenu :items="deleteMenuItems(tag)" :label="deleteMenuLabel(tag)">
                <template #trigger>
                  <span class="tag-menu__delete-trigger" tabindex="-1">
                    <UiTooltip :label="t('tags.delete')">
                      <button
                        type="button"
                        class="tag-menu__icon-btn tag-menu__icon-btn--danger"
                        data-action="delete"
                        :data-tag-id="tag.id"
                        :disabled="busyTagId === tag.id"
                        :aria-label="t('tags.delete')"
                      >
                        <Trash2 :size="16" aria-hidden="true" />
                      </button>
                    </UiTooltip>
                  </span>
                </template>
              </UiDropdownMenu>
            </span>
          </div>

          <!-- Палитра раскрывается инлайн: внутри зажатой в экран панели
               и фиксированного списка — выйти за границы экрана не может. -->
          <div
            v-if="paletteId === tag.id"
            class="tag-menu__palette"
            role="group"
            :aria-label="t('tags.color')"
          >
            <button
              v-for="color in PALETTE_COLORS"
              :key="color"
              type="button"
              class="tag-menu__swatch"
              :class="{
                'tag-menu__swatch--current':
                  color.toLowerCase() === (tag.color || '').toLowerCase(),
              }"
              :style="{ background: color }"
              :title="color"
              :aria-label="color"
              :aria-pressed="color.toLowerCase() === (tag.color || '').toLowerCase()"
              @click="applyColor(tag, color)"
            />
            <label
              class="tag-menu__swatch tag-menu__swatch--custom"
              :title="t('tags.customColor')"
            >
              <Pipette :size="14" aria-hidden="true" />
              <input
                class="tag-menu__custom-color"
                type="color"
                :value="tag.color || '#7c3aed'"
                :aria-label="t('tags.customColor')"
                @change="onCustomColor(tag, $event)"
              />
            </label>
          </div>
        </li>
      </ul>

      <UiTooltip v-if="canEditCanvas" :label="t('tags.create')">
        <UiButton class="tag-menu__create" size="sm" :disabled="creating" @click="createTag">
          <Plus :size="16" aria-hidden="true" />
          {{ t('tags.create') }}
        </UiButton>
      </UiTooltip>
    </div>
  </div>
</template>

<style scoped>
.canvas-popover {
  position: relative;
}

.canvas-popover__trigger {
  display: inline-flex;
}

.canvas-popover__panel {
  position: absolute;
  /* Координаты считает usePopoverPosition: зажим к краям вьюпорта и
     переворот над триггером, если снизу не хватает места. */
  left: var(--panel-left, 0px);
  top: var(--panel-top, calc(100% + 6px));
  max-height: var(--panel-max-h, none);
  /* Панель сама скроллится, когда высота ограничена потолком. */
  overflow-y: auto;
  z-index: 40;
  min-width: 320px;
  max-width: 420px;
  padding: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-raised, var(--color-surface));
  box-shadow: var(--shadow-md);
}

.tag-menu__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
}

.tag-menu__title {
  font-weight: 600;
  font-size: 0.9rem;
}

.tag-menu__empty {
  margin: 0.25rem 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

/* Список фиксированной высоты — листается всегда. align-content: start —
   строки не растягиваются на свободную высоту списка. */
.tag-menu__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  align-content: start;
  gap: 0.25rem;
  height: 17.5rem; /* 280px */
  overflow-y: auto;
  overscroll-behavior: contain;
}

.tag-menu__item {
  display: block;
  padding: 0.15rem 0.1rem;
}

/* Фиксированная высота строки: не меняется при рендере инпута/палитры. */
.tag-menu__row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 36px;
}

/* Название режется троеточием, если не помещается в строку. */
.tag-menu__name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 0.875rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tag-menu__count {
  flex: 0 0 auto;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.tag-menu__name-input {
  flex: 1 1 auto;
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 0.2rem 0.4rem;
  font-size: 0.875rem;
  background: var(--color-surface);
  color: var(--color-text);
}

.tag-menu__name-input:focus {
  outline: 2px solid var(--color-accent);
  outline-offset: 1px;
}

/* Иконки-кнопки строки: прижаты к правому краю. */
.tag-menu__row-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.1rem;
  margin-left: auto;
  flex: 0 0 auto;
}

.tag-menu__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  flex: 0 0 auto;
}

.tag-menu__icon-btn:hover {
  background: var(--color-surface-alt);
  color: var(--color-text);
}

.tag-menu__icon-btn--active {
  background: var(--color-surface-alt);
  border-color: var(--color-accent);
  color: var(--color-accent);
}

.tag-menu__icon-btn--danger:hover {
  color: var(--color-danger, #b42318);
}

.tag-menu__icon-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.tag-menu__icon-btn:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 1px;
}

/* Триггер меню удаления: span получает обработчики и aria-атрибуты
   дропдауна, tabindex=-1 — чтобы фокус вернулся сюда после закрытия меню. */
.tag-menu__delete-trigger {
  display: inline-flex;
  flex: 0 0 auto;
  border-radius: 8px;
}

.tag-menu__delete-trigger:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 1px;
}

/* Палитра (инлайн под строкой) */
.tag-menu__palette {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 0.45rem;
  padding: 0.45rem 0 0.15rem 0.45rem;
  border-top: 1px dashed var(--color-border-subtle, var(--color-border));
}

.tag-menu__swatch {
  position: relative;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 999px;
  cursor: pointer;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.15);
  flex: 0 0 auto;
}

.tag-menu__swatch--current {
  outline: 2px solid var(--color-text);
  outline-offset: 2px;
}

.tag-menu__swatch--custom {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--color-surface-alt);
  border: 1px dashed var(--color-border);
  color: var(--color-text-muted);
  overflow: hidden;
}

.tag-menu__custom-color {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  opacity: 0;
}

.tag-menu__create.ui-btn {
  width: 100%;
  margin-top: 0.6rem;
  justify-content: center;
  gap: 0.4rem;
}

/* --- Мобильная раскладка (<768px): кнопки под палец, iOS не зумит инпуты --- */
@media (max-width: 767px) {
  .tag-menu__list {
    height: 40dvh;
  }

  .tag-menu__row {
    min-height: 44px;
  }

  .tag-menu__title {
    font-size: 1rem;
  }

  .tag-menu__name {
    font-size: 1rem;
  }

  .tag-menu__count {
    font-size: 0.875rem;
  }

  .tag-menu__icon-btn {
    width: 44px;
    height: 44px;
    border-radius: 10px;
  }

  .tag-menu__name-input {
    min-height: 44px;
    /* 16px — иначе iOS Safari зумит страницу при фокусе в поле. */
    font-size: 16px;
  }

  .tag-menu__palette {
    gap: 8px;
  }

  .tag-menu__swatch {
    width: 40px;
    height: 40px;
  }

  /* Глобальное правило .canvas-view__actions .ui-btn сжимает кнопку внутри
     панели до квадрата 44×44 — здесь возвращаем нормальную ширину. */
  .tag-menu__create.ui-btn {
    width: 100%;
    height: auto;
    min-height: 44px;
    font-size: 1rem;
  }
}
</style>
