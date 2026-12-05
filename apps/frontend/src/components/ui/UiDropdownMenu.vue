<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui'

export interface MenuItem {
  label: string
  onSelect?: () => void
  disabled?: boolean
  /** Опасное действие (например, удаление) — подсветка цветом danger. */
  danger?: boolean
}

const props = defineProps<{
  items: MenuItem[]
  /** Невыделенный заголовок сверху меню (вопрос подтверждения и т.п.). */
  label?: string
  /**
   * Раскладка пунктов: 'stack' — столбик (обычное меню), 'row' — в одну
   * строку (подтверждение действия: вопрос сверху, кнопки рядом).
   */
  layout?: 'stack' | 'row'
}>()
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <slot name="trigger" />
    </DropdownMenuTrigger>

    <DropdownMenuPortal>
      <DropdownMenuContent
        class="ui-menu__content"
        :class="props.layout === 'row' ? 'ui-menu__content--row' : undefined"
      >
        <DropdownMenuLabel v-if="props.label" class="ui-menu__label">
          {{ props.label }}
        </DropdownMenuLabel>
        <DropdownMenuItem
          v-for="item in items"
          :key="item.label"
          class="ui-menu__item"
          :class="item.danger ? 'ui-menu__item--danger' : undefined"
          :disabled="item.disabled"
          @select="item.onSelect?.()"
        >
          <slot name="item" :item="item">
            {{ item.label }}
          </slot>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
