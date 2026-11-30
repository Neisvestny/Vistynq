<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>

<template>
  <footer class="site-footer">
    <div class="container site-footer__inner">
      <span class="site-footer__meta">{{ t('landing.footerRights') }}</span>

      <span class="site-footer__meta">{{ t('landing.footerTagline') }}</span>
    </div>
  </footer>
</template>
