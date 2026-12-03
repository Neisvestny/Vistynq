<script setup lang="ts">
import { RouterView, useRoute } from 'vue-router'
import UserAvatarMenu from '@/components/UserAvatarMenu.vue'
import AppBrand from '@/components/AppBrand.vue'
import LanguageFlagSwitcher from '@/components/LanguageFlagSwitcher.vue'
import { useUserMenuItems } from '@/composables/useUserMenuItems'

const menuItems = useUserMenuItems()
const route = useRoute()
</script>

<template>
  <div class="page app-page">
    <!-- На канвасе шапка скрыта: страница рисует собственную объединённую шапку. -->
    <header v-if="!route.meta.hideAppHeader" class="app-header">
      <div class="container app-header__inner">
        <AppBrand />

        <div class="app-header__actions">
          <LanguageFlagSwitcher />
          <UserAvatarMenu :items="menuItems" />
        </div>
      </div>
    </header>

    <main
      id="main"
      class="page__main app-page__main"
      :class="{ 'app-page__main--flush': route.meta.hideAppHeader }"
      tabindex="-1"
    >
      <RouterView />
    </main>
  </div>
</template>
