<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import UiButton from './ui/UiButton.vue'
import AppBrand from './AppBrand.vue'
import LanguageFlagSwitcher from './LanguageFlagSwitcher.vue'
import UserAvatarMenu from './UserAvatarMenu.vue'
import type { MenuItem } from './ui/UiDropdownMenu.vue'
import { useAuthStore } from '@/stores/auth'
import { useUserMenuItems } from '@/composables/useUserMenuItems'

const { t } = useI18n()
const auth = useAuthStore()
const router = useRouter()

const navLinks = computed(() => [
  { label: t('nav.home'), href: '#top' },
  { label: t('nav.features'), href: '#features' },
  { label: t('nav.how'), href: '#how' },
])

/** Меню пользователя в кнопке-аватаре (авторизован). */
const userMenuItems = useUserMenuItems()

/** Гостевое меню: на узких экранах заменяет кнопки «Войти»/«Регистрация». */
const guestMenuItems = computed<MenuItem[]>(() => [
  { label: t('nav.login'), onSelect: () => void router.push({ name: 'login' }) },
  { label: t('nav.register'), onSelect: () => void router.push({ name: 'register' }) },
])

onMounted(() => {
  void auth.ensureRestored()
})
</script>

<template>
  <header class="site-header">
    <div class="container site-header__inner">
      <AppBrand />

      <nav class="site-header__nav" :aria-label="t('nav.appNav')">
        <a v-for="link in navLinks" :key="link.href" :href="link.href">{{ link.label }}</a>
      </nav>

      <div class="site-header__actions">
        <LanguageFlagSwitcher />
        <template v-if="auth.isAuthenticated">
          <UserAvatarMenu :items="userMenuItems" />
        </template>
        <template v-else>
          <div class="site-header__auth">
            <UiButton to="/login" variant="ghost" size="sm">{{ t('nav.login') }}</UiButton>
            <UiButton to="/register" size="sm">{{ t('nav.register') }}</UiButton>
          </div>
          <span class="site-header__guest">
            <UserAvatarMenu :items="guestMenuItems" fallback-initial="G" />
          </span>
        </template>
      </div>
    </div>
  </header>
</template>
