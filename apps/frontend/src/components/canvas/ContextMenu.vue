<script lang="ts">
/** Inline-vvod vnutri menyu (naprimer, sozdanie novogo tega bez prompta). */
export interface ContextMenuInput {
  placeholder?: string
  onSubmit: (value: string) => void | Promise<void>
}

export interface ContextMenuItem {
  id: string
  label: string
  disabled?: boolean
  danger?: boolean
  checked?: boolean
  hint?: string
  separator?: boolean
  children?: ContextMenuItem[]
  onSelect?: () => void | Promise<void>
  /** Polchennost' etogo punkta: vmesto knopki otrisovivaetsya polye voda. */
  input?: ContextMenuInput
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  x: number
  y: number
  items: ContextMenuItem[]
}>()

const emit = defineEmits<{
  close: []
}>()

const menuRef = ref<HTMLElement | null>(null)
const openSubmenuId = ref<string | null>(null)
/** Id punkta, v kotorom seychas otkryt inline-vvod. */
const editingItemId = ref<string | null>(null)
const editingValue = ref('')
let returnFocusTo: HTMLElement | null = null

/** Отступ от краёв вьюпорта при зажатии меню (как EDGE_PX в usePopoverPosition). */
const EDGE_PX = 8

function clamp(value: number, min: number, max: number): number {
  // Симметрично usePopoverPosition: если места впритык — держимся min.
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function menuButtons(scope: HTMLElement | null = menuRef.value): HTMLButtonElement[] {
  return Array.from(
    scope?.querySelectorAll<HTMLButtonElement>('.canvas-context-menu__button:not(:disabled)') ?? []
  )
}

function focusFirstButton(): void {
  const button = menuButtons()[0]
  button?.focus()
}

function onMenuKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement
  // Vvod teksta: strelki/Home/End dolzhny rabotat' kak v polye voda.
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
  const buttons = menuButtons(
    (target.closest('.canvas-context-menu__submenu') as HTMLElement | null) ?? menuRef.value
  )
  const inSubmenu = Boolean(target.closest('.canvas-context-menu__submenu'))
  const index = buttons.indexOf(target as HTMLButtonElement)

  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      if (!buttons.length) return
      const delta = event.key === 'ArrowDown' ? 1 : -1
      buttons[(index + delta + buttons.length) % buttons.length]?.focus()
      break
    }
    case 'Home':
      buttons[0]?.focus()
      break
    case 'End':
      buttons[buttons.length - 1]?.focus()
      break
    case 'ArrowRight': {
      const item = props.items.find((candidate) => candidate.label === target.textContent?.trim())
      if (item?.children?.length) onMouseEnter(item)
      break
    }
    case 'ArrowLeft':
      if (inSubmenu) {
        openSubmenuId.value = null
        menuButtons()[0]?.focus()
      }
      break
    case 'Escape':
      emit('close')
      break
    default:
      return
  }
  event.preventDefault()
  event.stopPropagation()
}

/**
 * Фактическая позиция корня меню после замера. null — до замера: тогда
 * ниже стоит оценка по захардкоженным 260×360 (первый кадр, jsdom в тестах).
 */
const measuredStyle = ref<{ left: string; top: string } | null>(null)

const style = computed(() => {
  if (measuredStyle.value) return measuredStyle.value
  // Оценка до замера: реальные габариты считаются в positionRootMenu.
  const padding = 8
  const width = 260
  const height = 360
  const maxX = typeof window !== 'undefined' ? window.innerWidth - width - padding : props.x
  const maxY = typeof window !== 'undefined' ? window.innerHeight - height - padding : props.y
  return {
    left: `${Math.max(padding, Math.min(props.x, maxX))}px`,
    top: `${Math.max(padding, Math.min(props.y, maxY))}px`,
  }
})

/**
 * Зажимает корень меню в экран по ФАКТИЧЕСКИМ размерам: захардкоженные 260×360
 * неточны (меню бывает до 320px в ширину), из-за чего у правого края корень
 * вылезал за экран — а подменю «Теги»/«Важность» открывается ещё правее.
 */
function positionRootMenu(): void {
  const menu = menuRef.value
  if (!menu || !props.open) return
  const rect = menu.getBoundingClientRect()
  // jsdom и кадр без раскладки: замерить нечего, остаёмся на оценке.
  if (!rect.width || !rect.height) return
  measuredStyle.value = {
    left: `${Math.round(clamp(props.x, EDGE_PX, window.innerWidth - EDGE_PX - rect.width))}px`,
    top: `${Math.round(clamp(props.y, EDGE_PX, window.innerHeight - EDGE_PX - rect.height))}px`,
  }
}

/**
 * Позиция открытого подменю. CSS открывает его всегда вправо
 * (left: calc(100% − 4px)) и с фиксированным top — без проверки вьюпорта,
 * поэтому у правого/нижнего края экрана оно вылезало за него. Считаем по
 * фактическим размерам: вправо → флип влево → зажим в экран; сверху сдвигаем
 * вверх, а если места нет вообще — режем высоту (внутри и так overflow: auto).
 */
function positionSubmenu(): void {
  // Ровно одно подменю открыто (v-if по openSubmenuId) — ищем по классу, как
  // startEditing ищет инпут: строковый ref внутри v-for не отдаёт элемент.
  const submenu = menuRef.value?.querySelector<HTMLElement>('.canvas-context-menu__submenu')
  const parent = submenu?.parentElement
  if (!submenu || !parent) return
  const subRect = submenu.getBoundingClientRect()
  const parentRect = parent.getBoundingClientRect()
  if (!subRect.width || !parentRect.width) return

  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight

  // Горизонталь: зеркало CSS — с нахлёстом 4px на родителя, но с флипом влево.
  let left = parentRect.right - 4
  if (left + subRect.width > viewportWidth - EDGE_PX) {
    left = parentRect.left + 4 - subRect.width
  }
  left = clamp(left, EDGE_PX, viewportWidth - EDGE_PX - subRect.width)

  // Вертикаль: стартуем с позиции, которую уже применил CSS (top: -0.3rem).
  let top = subRect.top
  const height = subRect.height
  if (top + height > viewportHeight - EDGE_PX) {
    top = Math.max(EDGE_PX, viewportHeight - EDGE_PX - height)
  }
  if (top + height > viewportHeight - EDGE_PX) {
    // Экран ниже списка: режем высоту под доступное место, внутри — скролл.
    top = EDGE_PX
    submenu.style.maxHeight = `${Math.round(viewportHeight - 2 * EDGE_PX)}px`
  }

  submenu.style.left = `${Math.round(left - parentRect.left)}px`
  submenu.style.top = `${Math.round(top - parentRect.top)}px`
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      returnFocusTo = document.activeElement as HTMLElement | null
      await nextTick()
      focusFirstButton()
      return
    }
    openSubmenuId.value = null
    resetEditing()
    if (returnFocusTo?.isConnected) returnFocusTo.focus()
    returnFocusTo = null
  }
)

// Замер корня меню после рендера: позиция по фактическим размерам вместо
// оценки 260×360. x/y участвуют — переключение точки вызова при открытом
// меню должно перезамерить позицию.
watch(
  [() => props.open, () => props.x, () => props.y],
  async ([open]) => {
    if (!open) {
      measuredStyle.value = null
      return
    }
    await nextTick()
    positionRootMenu()
  },
  { immediate: true }
)

function findItemById(id: string | null): ContextMenuItem | null {
  if (!id) return null
  const stack = [...props.items]
  while (stack.length) {
    const item = stack.pop()
    if (!item) break
    if (item.id === id) return item
    if (item.children?.length) stack.push(...item.children)
  }
  return null
}

function resetEditing(): void {
  editingItemId.value = null
  editingValue.value = ''
}

function startEditing(item: ContextMenuItem): void {
  editingItemId.value = item.id
  editingValue.value = ''
  void nextTick(() => {
    menuRef.value?.querySelector<HTMLInputElement>('.canvas-context-menu__input')?.focus()
  })
}

function submitEditing(): void {
  const item = findItemById(editingItemId.value)
  const value = editingValue.value.trim()
  resetEditing()
  if (!item?.input || !value) return
  emit('close')
  void item.input.onSubmit(value)
}

function cancelEditing(): void {
  resetEditing()
}

function onInputKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    submitEditing()
    return
  }
  if (event.key === 'Escape') {
    // Otmenyaem tol'ko vvod: propagaciya ostanovlena, chtoby global'nyy
    // Esc ne zakryl vse menyu.
    event.preventDefault()
    event.stopPropagation()
    cancelEditing()
  }
}

function onInputBlur(): void {
  // Pri zakrytii menyu editingItemId sbrositsya ran'she (pre-watcher),
  // poetomu zdes' net riska sozdat' tag posle zakrytiya.
  if (!editingItemId.value) return
  if (editingValue.value.trim()) submitEditing()
  else cancelEditing()
}

function onItemClick(item: ContextMenuItem) {
  if (item.disabled || item.separator) return
  if (item.children && item.children.length) {
    openSubmenuId.value = openSubmenuId.value === item.id ? null : item.id
    return
  }
  if (item.input) {
    startEditing(item)
    return
  }
  void item.onSelect?.()
  emit('close')
}

function onSubItemClick(item: ContextMenuItem) {
  if (item.disabled || item.separator) return
  if (item.input) {
    startEditing(item)
    return
  }
  void item.onSelect?.()
  emit('close')
}

function onMouseEnter(item: ContextMenuItem) {
  if (item.children && item.children.length) {
    openSubmenuId.value = item.id
  } else {
    openSubmenuId.value = null
  }
}

// Skrytie podmenyu unichtazhaet otkrytyy v nem vvod; otkrytie — moment
// zazhat' ego v ekran po fakticheskim razmeram (positionSubmenu).
watch(openSubmenuId, async (id) => {
  if (editingItemId.value) resetEditing()
  if (!id) return
  await nextTick()
  positionSubmenu()
})

defineExpose({ menuRef })
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuRef"
      class="canvas-context-menu"
      :style="style"
      role="menu"
      :aria-label="t('common.menu')"
      tabindex="-1"
      @keydown="onMenuKeydown"
      @contextmenu.prevent
    >
      <ul class="canvas-context-menu__list">
        <template v-for="item in items" :key="item.id">
          <li v-if="item.separator" class="canvas-context-menu__separator" role="separator" />
          <li
            v-else
            class="canvas-context-menu__item"
            :class="{
              'canvas-context-menu__item--disabled': item.disabled,
              'canvas-context-menu__item--danger': item.danger,
              'canvas-context-menu__item--open': openSubmenuId === item.id,
            }"
            role="none"
            @mouseenter="onMouseEnter(item)"
          >
            <input
              v-if="item.input && editingItemId === item.id"
              v-model="editingValue"
              type="text"
              class="canvas-context-menu__input"
              :placeholder="item.input.placeholder"
              :aria-label="item.input.placeholder ?? item.label"
              autocomplete="off"
              @keydown="onInputKeydown"
              @blur="onInputBlur"
            />
            <button
              v-else
              type="button"
              class="canvas-context-menu__button"
              role="menuitem"
              :disabled="item.disabled"
              @click="onItemClick(item)"
            >
              <span class="canvas-context-menu__label">
                <span v-if="item.checked === true" class="canvas-context-menu__check">✓</span>
                <span
                  v-else-if="item.checked === false"
                  class="canvas-context-menu__check canvas-context-menu__check--empty"
                />
                {{ item.label }}
              </span>
              <span v-if="item.hint" class="canvas-context-menu__hint">{{ item.hint }}</span>
              <span v-else-if="item.children?.length" class="canvas-context-menu__arrow">›</span>
            </button>

            <div
              v-if="item.children?.length && openSubmenuId === item.id"
              class="canvas-context-menu canvas-context-menu__submenu"
              role="menu"
            >
              <ul class="canvas-context-menu__list">
                <template v-for="child in item.children" :key="child.id">
                  <li
                    v-if="child.separator"
                    class="canvas-context-menu__separator"
                    role="separator"
                  />
                  <li
                    v-else
                    class="canvas-context-menu__item"
                    :class="{
                      'canvas-context-menu__item--disabled': child.disabled,
                      'canvas-context-menu__item--danger': child.danger,
                    }"
                    role="none"
                  >
                    <input
                      v-if="child.input && editingItemId === child.id"
                      v-model="editingValue"
                      type="text"
                      class="canvas-context-menu__input"
                      :placeholder="child.input.placeholder"
                      :aria-label="child.input.placeholder ?? child.label"
                      autocomplete="off"
                      @keydown="onInputKeydown"
                      @blur="onInputBlur"
                    />
                    <button
                      v-else
                      type="button"
                      class="canvas-context-menu__button"
                      role="menuitem"
                      :disabled="child.disabled"
                      @click="onSubItemClick(child)"
                    >
                      <span class="canvas-context-menu__label">
                        <span v-if="child.checked === true" class="canvas-context-menu__check"
                          >✓</span
                        >
                        <span
                          v-else-if="child.checked === false"
                          class="canvas-context-menu__check canvas-context-menu__check--empty"
                        />
                        {{ child.label }}
                      </span>
                      <span v-if="child.hint" class="canvas-context-menu__hint">{{
                        child.hint
                      }}</span>
                    </button>
                  </li>
                </template>
              </ul>
            </div>
          </li>
        </template>
      </ul>
    </div>
  </Teleport>
</template>

<style scoped>
.canvas-context-menu {
  position: fixed;
  z-index: var(--z-overlay);
  min-width: 220px;
  max-width: 320px;
  padding: 0.3rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 10px);
  background: var(--color-surface-raised, var(--color-surface));
  box-shadow: var(--shadow-lg, var(--shadow-md));
}

.canvas-context-menu__submenu {
  position: absolute;
  top: -0.3rem;
  left: calc(100% - 4px);
  min-width: 220px;
  max-height: 320px;
  overflow: auto;
}

.canvas-context-menu__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.canvas-context-menu__item {
  position: relative;
}

.canvas-context-menu__button {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.45rem 0.55rem;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text);
  font-size: 0.875rem;
  text-align: left;
  cursor: pointer;
}

.canvas-context-menu__button:hover:not(:disabled),
.canvas-context-menu__item--open > .canvas-context-menu__button {
  background: var(--color-surface-alt, rgba(0, 0, 0, 0.04));
}

.canvas-context-menu__input {
  width: 100%;
  box-sizing: border-box;
  padding: 0.4rem 0.55rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface, transparent);
  color: var(--color-text);
  font-size: 0.875rem;
  outline: none;
}

.canvas-context-menu__input:focus {
  border-color: var(--color-accent, var(--color-border));
}

.canvas-context-menu__button:disabled {
  opacity: 0.45;
  cursor: default;
}

.canvas-context-menu__item--danger > .canvas-context-menu__button {
  color: var(--color-danger, #b42318);
}

.canvas-context-menu__label {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.canvas-context-menu__check {
  width: 0.9rem;
  display: inline-flex;
  justify-content: center;
  color: var(--color-accent);
  font-size: 0.8rem;
}

.canvas-context-menu__check--empty {
  visibility: hidden;
}

.canvas-context-menu__hint,
.canvas-context-menu__arrow {
  color: var(--color-text-muted);
  font-size: 0.8rem;
  flex: 0 0 auto;
}

.canvas-context-menu__separator {
  height: 1px;
  margin: 0.25rem 0.2rem;
  background: var(--color-border-subtle, var(--color-border));
}
</style>
