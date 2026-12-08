<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Flag } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import UiButton from '@/components/ui/UiButton.vue'
import UiTooltip from '@/components/ui/UiTooltip.vue'
import { usePopoverPosition } from '@/composables/usePopoverPosition'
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
}>()

const { t } = useI18n()
const notesStore = useNotesStore()
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)

const levels = computed(
  () =>
    [
      { level: 1, label: t('importance.l1') },
      { level: 2, label: t('importance.l2') },
      { level: 3, label: t('importance.l3') },
      { level: 4, label: t('importance.l4') },
      { level: 5, label: t('importance.l5') },
    ] as const
)

const isOpen = computed(() => props.open)

// Панель не вылезает за экран: зажимается к краям вьюпорта и переворачивается
// над триггером, если снизу не хватает места (на мобильном — CSS из screens.css).
const { panelStyle } = usePopoverPosition({
  open: isOpen,
  root: rootEl,
  trigger: triggerEl,
  panel: panelEl,
  align: 'end',
})

function setOpen(value: boolean) {
  emit('update:open', value)
  if (!value) emit('close')
}

function toggleOpen() {
  setOpen(!isOpen.value)
}

function onToggleLevel(level: number) {
  notesStore.setImportanceEnabled(level, !notesStore.importanceFilter[level])
}

function onReset() {
  notesStore.resetFilters()
}

/** Кнопка «Сбросить» неактивна, пока сбрасывать нечего: фильтр важности
 *  не меняли и галочек тегов нет. */
const canReset = computed(
  () =>
    !Object.values(notesStore.importanceFilter).every(Boolean) ||
    notesStore.highlightTagNames.length > 0
)

function onDocumentPointerDown(event: PointerEvent) {
  if (!isOpen.value) return
  const el = rootEl.value
  if (el && event.target instanceof Node && el.contains(event.target)) return
  setOpen(false)
}

/** Возврат фокуса на кнопку-триггер: сам <span> обёртки не фокусируется
 *  (нет tabindex) — иначе после закрытия фокус теряется на body. */
function focusTrigger(): void {
  void nextTick(() => triggerEl.value?.querySelector<HTMLElement>('button')?.focus())
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !isOpen.value) return
  // Жёсткий Esc: закрываем, пока панель открыта, — где бы ни был фокус.
  event.stopPropagation()
  setOpen(false)
  focusTrigger()
}

watch(isOpen, (open, wasOpen) => {
  if (open) {
    // Первый АКТИВНЫЙ элемент: первый button в панели — «Сбросить», он
    // отключён по умолчанию, и .focus() на нём no-op (фокус оставался на
    // триггере — вне панели — и Esc не закрывал меню).
    void nextTick(() =>
      panelEl.value
        ?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')
        ?.focus()
    )
  } else if (wasOpen && panelEl.value?.contains(document.activeElement)) {
    focusTrigger()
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
      <UiTooltip :label="t('importance.title')">
        <UiButton
          variant="surface"
          size="sm"
          icon
          :aria-label="t('importance.title')"
          :aria-expanded="isOpen"
          aria-haspopup="dialog"
          @click="toggleOpen"
        >
          <Flag :size="16" />
        </UiButton>
      </UiTooltip>
    </span>

    <div
      v-if="isOpen"
      ref="panelEl"
      class="canvas-popover__panel importance-filter"
      :style="panelStyle"
      role="dialog"
      :aria-label="t('importance.aria')"
    >
      <div class="importance-filter__header">
        <span class="importance-filter__title">{{ t('importance.title') }}</span>
        <button
          type="button"
          class="importance-filter__reset"
          :disabled="!canReset"
          @click="onReset"
        >
          {{ t('importance.reset') }}
        </button>
      </div>

      <ul class="importance-filter__list">
        <li v-for="item in levels" :key="item.level" class="importance-filter__item">
          <label class="importance-filter__label">
            <input
              type="checkbox"
              :checked="notesStore.importanceFilter[item.level] !== false"
              @change="onToggleLevel(item.level)"
            />
            <span
              class="importance-filter__dot"
              :style="{ background: `var(--importance-${item.level})` }"
            />
            <span>{{ item.label }}</span>
          </label>
        </li>
      </ul>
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
  min-width: 240px;
  max-width: 360px;
  padding: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-raised, var(--color-surface));
  box-shadow: var(--shadow-md);
}

.importance-filter__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
}

.importance-filter__title {
  font-weight: 600;
  font-size: 0.9rem;
}

.importance-filter__reset {
  border: none;
  background: transparent;
  color: var(--color-accent);
  font-size: 0.8rem;
  cursor: pointer;
  padding: 0;
}

.importance-filter__reset:disabled {
  opacity: 0.5;
  cursor: default;
}

.importance-filter__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35rem;
}

.importance-filter__label {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  color: var(--color-text);
  cursor: pointer;
}

.importance-filter__dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  flex: 0 0 auto;
}

/* --- Мобильная раскладка (<768px): пункты под палец, чекбоксы крупнее --- */
@media (max-width: 767px) {
  .importance-filter__header {
    margin-bottom: 0.25rem;
  }

  .importance-filter__title {
    font-size: 1rem;
  }

  .importance-filter__reset {
    min-height: 44px;
    padding-inline: 0.25rem;
    font-size: 0.9rem;
  }

  .importance-filter__list {
    gap: 0.15rem;
  }

  .importance-filter__label {
    min-height: 44px;
    font-size: 1rem;
  }

  .importance-filter__label input[type='checkbox'] {
    width: 20px;
    height: 20px;
  }

  .importance-filter__dot {
    width: 12px;
    height: 12px;
  }
}
</style>
