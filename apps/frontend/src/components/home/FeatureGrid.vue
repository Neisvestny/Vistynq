<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiCard from '../ui/UiCard.vue'
import { LayoutGrid, Link2, Share2, Tags } from '@lucide/vue'

const { t } = useI18n()

const ICONS = [LayoutGrid, Link2, Tags, Share2]

const features = computed(() =>
  ICONS.map((icon, i) => ({
    icon,
    title: t(`home.features.${i}.title`),
    text: t(`home.features.${i}.text`),
  }))
)
</script>

<template>
  <section id="features" class="section">
    <div class="container">
      <header class="section__head">
        <h2>{{ t('home.featuresTitle') }}</h2>
        <p class="section__lead">{{ t('home.featuresLead') }}</p>
      </header>

      <div class="features">
        <UiCard v-for="(feature, index) in features" :key="index" class="feature">
          <h3>
            <component :is="feature.icon" :size="20" aria-hidden="true" />
            {{ feature.title }}
          </h3>
          <p>{{ feature.text }}</p>
        </UiCard>
      </div>
    </div>
  </section>
</template>
