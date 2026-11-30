<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useUiStore } from '@/stores/ui'
import type { AppLocale } from '@/i18n'

const { t } = useI18n()
const ui = useUiStore()
const announcement = ref('')

const options: Array<{ value: AppLocale; labelKey: string }> = [
  { value: 'ru', labelKey: 'common.langRu' },
  { value: 'en', labelKey: 'common.langEn' },
]

const current = computed(() => ui.locale)

function setLocale(locale: AppLocale) {
  if (locale === ui.locale) return
  ui.setLocale(locale)
  announcement.value = t('common.languageChanged', {
    language: t(options.find((o) => o.value === locale)!.labelKey),
  })
}
</script>

<template>
  <div
    class="language-switcher language-switcher--compact"
    role="group"
    :aria-label="t('common.language')"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="language-switcher__btn"
      :class="{ 'language-switcher__btn--active': current === option.value }"
      :aria-pressed="current === option.value"
      :aria-label="t(option.labelKey)"
      :title="t(option.labelKey)"
      @click="setLocale(option.value)"
    >
      <!-- Флаг РФ -->
      <svg
        v-if="option.value === 'ru'"
        class="language-switcher__flag"
        viewBox="0 0 60 40"
        aria-hidden="true"
        focusable="false"
      >
        <rect width="60" height="40" fill="#ffffff" />
        <rect y="13.33" width="60" height="13.34" fill="#0039a6" />
        <rect y="26.67" width="60" height="13.33" fill="#d52b1e" />
      </svg>
      <!-- Флаг Великобритании (для EN) -->
      <svg
        v-else
        class="language-switcher__flag"
        viewBox="0 0 60 40"
        aria-hidden="true"
        focusable="false"
      >
        <rect width="60" height="40" fill="#012169" />
        <path d="M0 0 L60 40 M60 0 L0 40" stroke="#ffffff" stroke-width="6" />
        <path d="M0 0 L60 40 M60 0 L0 40" stroke="#c8102e" stroke-width="4" />
        <path d="M30 0 V40 M0 20 H60" stroke="#ffffff" stroke-width="10" />
        <path d="M30 0 V40 M0 20 H60" stroke="#c8102e" stroke-width="6" />
      </svg>
    </button>
    <span class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</span>
  </div>
</template>
