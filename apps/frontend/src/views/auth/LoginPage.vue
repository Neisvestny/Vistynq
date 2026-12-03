<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import UiButton from '@/components/ui/UiButton.vue'
import UiInput from '@/components/ui/UiInput.vue'
import { useAuthStore } from '@/stores/auth'
import { ApiError } from '@/api/http'
import { applyApiError, isValidEmail } from '@/api/errors'
import { safeRedirectPath } from '@/lib/redirect'
import { focusFirstInvalidField } from '@/lib/formFeedback'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const email = ref('')
const password = ref('')
const loading = ref(false)
const errors = ref<Record<string, string>>({})
/** Krasnyy label pod knopkoy «Voyti» vmesto error-banner i tostov. */
const formError = ref('')
/** Pokazyvat' ssylku na stranitsu otpravki pis'ma (email ne podtverzhden). */
const needsResend = ref(false)

async function onSubmit() {
  if (loading.value) return

  errors.value = {}
  formError.value = ''
  needsResend.value = false
  if (!isValidEmail(email.value)) {
    errors.value.email = t('auth.emailInvalid')
  }
  if (!password.value) {
    errors.value.password = t('auth.passwordRequired')
  }
  if (Object.keys(errors.value).length > 0) {
    void focusFirstInvalidField()
    return
  }

  loading.value = true
  try {
    await auth.login(email.value.trim(), password.value)
    const redirect = safeRedirectPath(route.query.redirect) ?? '/dashboard'
    await router.replace(redirect)
  } catch (error) {
    if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
      // Bez tosta i bez paneli resenda — tol'ko label so ssylkoy na stranitsu otpravki.
      formError.value = t('auth.loginEmailNotVerified')
      needsResend.value = true
    } else if (error instanceof ApiError && error.status === 401) {
      formError.value = t('auth.invalidCredentials')
    } else {
      formError.value = applyApiError(error, errors.value, { notify: false })
      void focusFirstInvalidField()
    }
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <form class="auth-form" novalidate @submit.prevent="onSubmit">
    <h1 class="auth-form__title">{{ t('auth.loginTitle') }}</h1>
    <p class="auth-form__subtitle">{{ t('auth.loginSubtitle') }}</p>

    <div>
      <UiInput
        id="login-email"
        v-model="email"
        type="email"
        :placeholder="t('auth.emailPlaceholder')"
        autocomplete="email"
        :disabled="loading"
        :error="errors.email"
      >
        {{ t('auth.email') }}
      </UiInput>
    </div>

    <div>
      <UiInput
        id="login-password"
        v-model="password"
        type="password"
        :placeholder="t('auth.passwordPlaceholder')"
        autocomplete="current-password"
        :disabled="loading"
        :error="errors.password"
      >
        {{ t('auth.password') }}
      </UiInput>
    </div>

    <UiButton type="submit" :disabled="loading">
      {{ loading ? t('auth.signingIn') : t('auth.signIn') }}
    </UiButton>

    <p v-if="formError" class="auth-form__error-label" role="alert">
      {{ formError }}
      <RouterLink v-if="needsResend" to="/resend-verification">
        {{ t('auth.resendAction') }}
      </RouterLink>
    </p>

    <div class="auth-form__footer">
      <RouterLink to="/forgot-password">{{ t('auth.forgotPassword') }}</RouterLink>
      <span>
        {{ t('auth.noAccountPrompt') }}
        <RouterLink to="/register">{{ t('auth.signUp') }}</RouterLink>
      </span>
    </div>
  </form>
</template>
