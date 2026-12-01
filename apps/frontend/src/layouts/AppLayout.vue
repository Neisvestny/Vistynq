<script setup lang="ts">
import { RouterView } from 'vue-router'
import UserAvatarMenu from '@/components/UserAvatarMenu.vue'
import AppBrand from '@/components/AppBrand.vue'
import LanguageFlagSwitcher from '@/components/LanguageFlagSwitcher.vue'
import { useUserMenuItems } from '@/composables/useUserMenuItems'

const menuItems = useUserMenuItems()
</script>

<template>
  <div class="page app-page">
    <header class="app-header">
      <div class="container app-header__inner">
        <AppBrand />

        <div class="app-header__actions">
          <LanguageFlagSwitcher />
          <UserAvatarMenu :items="menuItems" />
        </div>
      </div>
    </header>

    <main id="main" class="page__main app-page__main" tabindex="-1">
      <RouterView />
    </main>
  </div>
</template>
