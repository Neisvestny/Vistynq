<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiDropdownMenu, { type MenuItem } from './ui/UiDropdownMenu.vue'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  /** Пункты выпадающего меню пользователя. */
  items: MenuItem[]
  /** Буква-заглушка, если у пользователя нет аватара (гость — «G»). */
  fallbackInitial?: string
}>()

const { t } = useI18n()
const auth = useAuthStore()

/** Иконка пользователя: аватар из профиля или первая буква имени. */
const initial = computed(() => {
  const name = auth.user?.displayName?.trim()
  return (name ? name.charAt(0) : (props.fallbackInitial ?? 'U')).toUpperCase()
})
</script>

<template>
  <UiDropdownMenu :items="items">
    <template #trigger>
      <button
        type="button"
        class="user-avatar-btn"
        :aria-label="
          auth.user ? `${auth.user.displayName} — ${t('nav.userMenu')}` : t('nav.userMenu')
        "
      >
        <img v-if="auth.user?.avatarUrl" :src="auth.user.avatarUrl" alt="" />
        <span v-else aria-hidden="true">{{ initial }}</span>
      </button>
    </template>
  </UiDropdownMenu>
</template>
