<script setup lang="ts">
/**
 * Centered note editor dialog shell.
 *
 * Reka UI supplies the modal semantics: focus trap, body scroll lock,
 * background pointer blocking and aria-modal. This wrapper adds the note
 * editor's size/animations and routes every dismissal through
 * `close-request` when the draft must not be lost.
 */
import { ref, watch } from 'vue'
import {
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  type PointerDownOutsideEvent,
} from 'reka-ui'
import { ArrowLeft, X } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import UiTooltip from '@/components/ui/UiTooltip.vue'
import { isEventOnToast } from '@/lib/toastLayer'

const props = withDefaults(
  defineProps<{
    open?: boolean
    /** Route Esc/backdrop/✕ through `close-request` instead of closing directly. */
    preventClose?: boolean
    /** Показать кнопку «назад» (есть история переходов по ссылкам). */
    canGoBack?: boolean
    /**
     * Справа висит «стикер» properties (только режим правки): диалог смещается
     * влево, чтобы остаться по центру оставшейся области. В read-only
     * стикера нет — сдвиг отключается, диалог ровно по центру.
     */
    stickyProperties?: boolean
    /**
     * Нижний футер (кнопки действий). В read-only сохранение бессмысленно —
     * модалка его не показывает вообще, а не пустой полоской.
     */
    showFooter?: boolean
    /**
     * Режим просмотра: диалог растёт по контенту заметки до потолка
     * max-height, а не занимает фиксированные 85dvh — маленькая заметка
     * не оставляет пустоты. В режиме правки не передаётся.
     */
    autoHeight?: boolean
  }>(),
  {
    open: false,
    preventClose: false,
    canGoBack: false,
    stickyProperties: true,
    showFooter: true,
    autoHeight: false,
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  'close-request': []
  /** Вернуться на предыдущую заметку в истории переходов. */
  back: []
}>()

const { t } = useI18n()
const returnFocusTo = ref<HTMLElement | null>(null)

watch(
  () => props.open,
  (open, wasOpen) => {
    if (open && !wasOpen) returnFocusTo.value = document.activeElement as HTMLElement | null
  }
)

function requestClose(): void {
  if (props.preventClose) {
    emit('close-request')
    return
  }
  emit('update:open', false)
}

function onOpenChange(value: boolean): void {
  if (!value) {
    requestClose()
    return
  }
  emit('update:open', true)
}

function onDismiss(event: { preventDefault: () => void }): void {
  if (!props.preventClose) return
  event.preventDefault()
  emit('close-request')
}

/**
 * Тосты лежат вне слоя диалога: reka-ui трактует pointerdown по ним как
 * клик снаружи и закрыл бы редактор вместе с уведомлением.
 */
function onPointerDownOutside(event: PointerDownOutsideEvent): void {
  if (isEventOnToast(event)) {
    event.preventDefault()
    return
  }
  onDismiss(event)
}

function onCloseAutoFocus(event: Event): void {
  const target = returnFocusTo.value
  if (target?.isConnected) {
    event.preventDefault()
    target.focus()
  }
  returnFocusTo.value = null
}
</script>

<template>
  <DialogRoot :open="open" @update:open="onOpenChange">
    <DialogPortal>
      <Transition name="note-dialog-overlay">
        <DialogOverlay class="note-dialog__overlay" />
      </Transition>

      <Transition name="note-dialog-panel">
        <DialogContent
          class="note-dialog"
          :class="{
            'note-dialog--no-sticker': !stickyProperties,
            'note-dialog--auto-height': autoHeight,
          }"
          :aria-describedby="undefined"
          @escape-key-down="onDismiss"
          @pointer-down-outside="onPointerDownOutside"
          @close-auto-focus="onCloseAutoFocus"
        >
          <header class="note-dialog__header">
            <div class="note-dialog__heading">
              <DialogTitle class="note-dialog__title">
                <slot name="title" />
              </DialogTitle>
              <slot name="status" />
            </div>
            <div class="note-dialog__actions">
              <!-- Кнопка «назад»: только когда есть история переходов по ссылкам. -->
              <UiTooltip v-if="canGoBack" :label="t('note.backTooltip')">
                <button
                  type="button"
                  class="note-dialog__icon-btn"
                  :aria-label="t('note.backTooltip')"
                  @click="emit('back')"
                >
                  <ArrowLeft :size="18" aria-hidden="true" />
                </button>
              </UiTooltip>
              <button
                type="button"
                class="note-dialog__icon-btn"
                :aria-label="t('common.close')"
                @click="requestClose"
              >
                <X :size="18" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div class="note-dialog__body">
            <slot />
          </div>

          <footer v-if="showFooter && $slots.footer" class="note-dialog__footer">
            <slot name="footer" />
          </footer>
        </DialogContent>
      </Transition>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.note-dialog__overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  background: rgb(15 18 26 / 0.38);
  backdrop-filter: blur(4px);
}

.note-dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: var(--z-dialog);
  display: flex;
  flex-direction: column;
  width: min(1080px, calc(100vw - 3rem));
  height: 85vh;
  height: min(85dvh, 900px);
  max-height: calc(100dvh - 3rem);
  /* visible: aside properties на широких экранах выходит за правую границу
     диалога как стикер (см. NoteEditorModal, @media min-width 1280px;
     только режим правки — в read-only стикера нет, см. stickyProperties).
     Постоянный transform делает диалог содержащим блоком для absolutely-
     позиционированных потомков, поэтому overflow:hidden обрезал бы стикер;
     скругления углов держат header/footer (overflow:hidden + radius inherit). */
  overflow: visible;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-lg);
  transform: translate(-50%, -50%);
}

/* Режим просмотра (autoHeight): попап подстраивается под высоту заметки —
   растёт по контенту до потолка, тот же, что у режима правки
   (min(85dvh, 900px)). Header/footer остаются закреплёнными
   (flex: 0 0 auto), body сжимается и скроллится при упирании в потолок
   (flex: 1 1 auto + min-height: 0 + overflow-y: auto). */
.note-dialog--auto-height {
  height: auto;
  max-height: min(85dvh, 900px, calc(100dvh - 3rem));
}

.note-dialog__header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-3);
  min-height: 4rem;
  padding: var(--space-3) var(--space-5);
  /* Наследует верхние скругления диалога: общий overflow:hidden у него убран
     (см. .note-dialog) — без этого углы header были бы «квадратными».
     Нижние углы остаются прямыми — divider не должно «выкатываться». */
  overflow: hidden;
  border-bottom: 1px solid var(--color-border);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  background: var(--color-surface);
}

.note-dialog__heading {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.note-dialog__title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--color-text);
  font-size: var(--font-size-lg);
  font-weight: 700;
  line-height: var(--line-height-tight);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-dialog__actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-2);
}

.note-dialog__icon-btn {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-muted);
  cursor: pointer;
  transition:
    color var(--transition-fast),
    border-color var(--transition-fast),
    background var(--transition-fast);
}

.note-dialog__icon-btn:hover {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  color: var(--color-accent-strong);
}

.note-dialog__icon-btn:active {
  transform: translateY(1px);
}

.note-dialog__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: var(--space-5);
  overscroll-behavior: contain;
}

.note-dialog__footer {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-5);
  /* Как у header: держит нижние скругления диалога, верхние — прямые. */
  overflow: hidden;
  border-top: 1px solid var(--color-border);
  border-radius: 0 0 var(--radius-lg) var(--radius-lg);
  background: var(--color-surface);
}

/* Animations ------------------------------------------------------------- */

.note-dialog-overlay-enter-active,
.note-dialog-overlay-leave-active {
  transition: opacity var(--transition-base);
}

.note-dialog-overlay-enter-from,
.note-dialog-overlay-leave-to {
  opacity: 0;
}

.note-dialog-panel-enter-active {
  transition:
    opacity var(--transition-base),
    transform var(--transition-base) var(--ease-out);
}

.note-dialog-panel-leave-active {
  transition:
    opacity var(--transition-fast),
    transform var(--transition-fast) ease;
}

.note-dialog-panel-enter-from,
.note-dialog-panel-leave-to {
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.96);
}

/* Responsive ------------------------------------------------------------- */

@media (max-width: 820px) {
  .note-dialog {
    width: calc(100vw - 1.5rem);
    height: calc(100dvh - 1.5rem);
    max-height: none;
  }

  /* Как и на десктопе: авто-высота в режиме просмотра перекрывает
     базовые height/max-height этого же блока (правило идёт после). */
  .note-dialog--auto-height {
    height: auto;
    max-height: calc(100dvh - 1.5rem);
  }

  .note-dialog__body {
    padding: var(--space-4);
  }

  .note-dialog__header,
  .note-dialog__footer {
    padding-right: var(--space-4);
    padding-left: var(--space-4);
  }
}

@media (max-width: 600px) {
  .note-dialog {
    width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    border: 0;
    border-radius: 0;
  }

  /* Режим просмотра: не во весь экран, а по контенту до 100dvh —
     с рамкой и скруглениями, раз диалог больше не «на весь экран». */
  .note-dialog--auto-height {
    height: auto;
    max-height: 100dvh;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
  }

  .note-dialog__header {
    min-height: 3.5rem;
    padding: var(--space-3) var(--space-4);
  }

  .note-dialog__title {
    font-size: var(--font-size-base);
  }

  .note-dialog__footer {
    padding: var(--space-3) var(--space-4);
  }
}

@media (max-width: 375px) {
  .note-dialog__header,
  .note-dialog__footer {
    gap: var(--space-2);
    padding-right: var(--space-3);
    padding-left: var(--space-3);
  }

  .note-dialog__body {
    padding: var(--space-3);
  }
}

/* Стикер properties: освобождаем справа ~330px (300px блок + зазоры) и
   сдвигаем диалог влево, чтобы он оставался по центру оставшейся области.
   В read-only (note-dialog--no-sticker) стикера нет — сдвиг отключён,
   диалог остаётся по центру экрана.
   Брейкпоинт обязан совпадать с @media (min-width: 1280px)
   в NoteEditorModal.vue. */
@media (min-width: 1280px) {
  .note-dialog:not(.note-dialog--no-sticker) {
    left: calc(50% - 165px);
    width: min(1080px, calc(100vw - 3rem - 330px));
  }
}
</style>
