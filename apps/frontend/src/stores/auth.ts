import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { router } from '@/router'
import { authApi } from '@/api/auth'
import { profileApi } from '@/api/profile'
import { tGlobal } from '@/i18n'
import { notify } from '@/api/notify'
import { safeRedirectPath } from '@/lib/redirect'
import { setAccessToken, setOnTokenRefreshed, setOnUnauthorized } from '@/api/http'
import type { AccessTokenResponse, User } from '@/api/types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const accessToken = ref<string | null>(null)

  const isAuthenticated = computed(() => user.value !== null)
  const isVerified = computed(() => user.value?.emailVerified === true)

  function applyToken(data: AccessTokenResponse): void {
    accessToken.value = data.accessToken
    setAccessToken(data.accessToken)
    if (data.user) {
      user.value = data.user
    }
  }

  function reset(): void {
    user.value = null
    accessToken.value = null
    setAccessToken(null)
  }

  async function login(email: string, password: string): Promise<void> {
    applyToken(await authApi.login({ email, password }))
  }

  async function register(email: string, password: string, displayName: string): Promise<void> {
    await authApi.register({ email, password, displayName })
    reset()
  }

  async function clearSession(): Promise<void> {
    try {
      await authApi.logout()
    } catch {
    } finally {
      reset()
    }
  }

  async function logout(): Promise<void> {
    try {
      await authApi.logout()
    } finally {
      reset()
    }
  }

  async function fetchMe(): Promise<void> {
    user.value = await authApi.me()
  }

  async function updateProfile(payload: { displayName?: string; email?: string }): Promise<void> {
    user.value = await profileApi.update(payload)
  }

  function setAvatarUrl(avatarUrl: string | null): void {
    if (user.value) {
      user.value = { ...user.value, avatarUrl }
    }
  }

  function handleSessionExpired(): void {
    reset()
    notify({
      title: tGlobal('auth.sessionExpired'),
      description: tGlobal('auth.sessionExpiredDescription'),
      status: 'error',
    })
    const current = router.currentRoute?.value
    const redirect = current && current.name !== 'login' ? safeRedirectPath(current.fullPath) : null
    const target: { name: 'login'; query?: { redirect: string } } = { name: 'login' }
    if (redirect) target.query = { redirect }
    void router.push(target)
  }

  setOnUnauthorized(handleSessionExpired)
  setOnTokenRefreshed((data) => {
    accessToken.value = data.accessToken
    setAccessToken(data.accessToken)
    if (data.user) {
      user.value = data.user
    }
  })

  let restored = false
  let restoreInflight: Promise<void> | null = null

  async function restoreSession(): Promise<void> {
    try {
      applyToken(await authApi.refresh())
    } catch {
      reset()
    } finally {
      restored = true
    }
  }

  function ensureRestored(): Promise<void> {
    if (restored) {
      return Promise.resolve()
    }

    restoreInflight ??= restoreSession()

    return restoreInflight
  }

  async function markEmailVerified(): Promise<void> {
    if (isAuthenticated.value) {
      await fetchMe()
    }
  }

  return {
    user,
    accessToken,
    isAuthenticated,
    isVerified,
    login,
    register,
    logout,
    clearSession,
    fetchMe,
    updateProfile,
    setAvatarUrl,
    ensureRestored,
    markEmailVerified,
    handleSessionExpired,
    reset,
  }
})
