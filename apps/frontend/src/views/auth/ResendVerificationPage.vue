<script setup lang="ts">
/**
 * Otdel'naya stranitsa otpravki pis'ma dlya podtverzhdeniya akkaunta
 * (knopka «Ne prishlo pis'mo?» na ekrane registratsii).
 */
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import UiButton from '@/components/ui/UiButton.vue'
import UiInput from '@/components/ui/UiInput.vue'
import { authApi } from '@/api/auth'
import { applyApiError, isValidEmail } from '@/api/errors'
import { focusFirstInvalidField } from '@/lib/formFeedback'

const { t } = useI18n()
const route = useRoute()

const email = ref(typeof route.query.email === 'string' ? route.query.email : '')
const loading = ref(false)
const error = ref('')
const formError = ref('')
const sent = ref(false)

async function onSubmit() {
  if (loading.value) return

  error.value = ''
  formError.value = ''
  if (!isValidEmail(email.value)) {
    error.value = t('auth.emailInvalid')
    void focusFirstInvalidField()
    return
  }

  loading.value = true
  try {
    // Server vsegda otvechaet bez utechki sushchestvovaniya email.
    await authApi.resendVerification(email.value.trim())
    sent.value = true
  } catch (apiError) {
    formError.value = applyApiError(apiError, {})
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <form class="auth-form" novalidate @submit.prevent="onSubmit">
    <h1 class="auth-form__title">{{ t('auth.resendTitle') }}</h1>
    <p class="auth-form__subtitle">{{ t('auth.resendSubtitle') }}</p>

    <div v-if="formError" class="auth-form__error-banner" role="alert">
      <span>{{ formError }}</span>
      <button type="button" class="auth-form__link-button" @click="onSubmit">
        {{ t('common.retry') }}
      </button>
    </div>

    <template v-if="sent">
      <p class="auth-form__success" role="status">{{ t('auth.resendSuccess') }}</p>
      <UiButton type="button" variant="ghost" :disabled="loading" @click="onSubmit">
        {{ loading ? t('auth.resendSending') : t('auth.resendAction') }}
      </UiButton>
    </template>

    <template v-else>
      <UiInput
        id="resend-email"
        v-model="email"
        type="email"
        :placeholder="t('auth.emailPlaceholder')"
        autocomplete="email"
        :disabled="loading"
        :error="error"
      >
        {{ t('auth.resendEmailLabel') }}
      </UiInput>

      <UiButton type="submit" :disabled="loading">
        {{ loading ? t('auth.resendSending') : t('auth.resendAction') }}
      </UiButton>
    </template>

    <div class="auth-form__footer">
      <RouterLink to="/login">{{ t('auth.goToLogin') }}</RouterLink>
    </div>
  </form>
</template>
