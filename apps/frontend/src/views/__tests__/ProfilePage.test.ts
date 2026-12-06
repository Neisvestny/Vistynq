// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createTestI18n } from '@/test/i18n'
import type { AccessTokenResponse, User } from '@/api/types'

vi.mock('@/api/http', () => ({
  setAccessToken: vi.fn(),
  setOnUnauthorized: vi.fn(),
  setOnTokenRefreshed: vi.fn(),
  ApiError: class ApiError extends Error {},
}))
vi.mock('@/api/auth', () => ({
  authApi: {
    refresh: vi.fn(),
  },
}))
vi.mock('@/api/profile', () => ({
  profileApi: {
    update: vi.fn(),
    uploadAvatar: vi.fn(),
    deleteAvatar: vi.fn(),
  },
}))
vi.mock('@/api/notify', () => ({ notify: vi.fn() }))
vi.mock('@/router', () => ({
  router: {
    push: vi.fn(),
    currentRoute: { value: { name: 'profile', fullPath: '/profile' } },
  },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

import { useAuthStore } from '@/stores/auth'
import { authApi } from '@/api/auth'
import { profileApi } from '@/api/profile'
import ProfilePage from '../ProfilePage.vue'

const user: User = {
  id: 'u-1',
  email: 'smoke@vistynq.test',
  displayName: 'Smoke',
  emailVerified: true,
}

const tokenResponse: AccessTokenResponse = {
  accessToken: 'access-token-abc',
  accessTokenExpiresIn: 900,
  user,
}

function mountPage() {
  return mount(ProfilePage, {
    global: { plugins: [createTestI18n()] },
  })
}

describe('ProfilePage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    vi.mocked(authApi.refresh).mockResolvedValue(tokenResponse)
  })

  it('saves a changed display name through PATCH profile', async () => {
    vi.mocked(profileApi.update).mockResolvedValue({ ...user, displayName: 'New Name' })

    const auth = useAuthStore()
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.find('input[autocomplete="name"]').setValue('New Name')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(profileApi.update).toHaveBeenCalledWith({ displayName: 'New Name' })
    expect(auth.user?.displayName).toBe('New Name')
  })

  it('shows pendingEmail after an email change', async () => {
    vi.mocked(profileApi.update).mockResolvedValue({
      ...user,
      pendingEmail: 'pending@vistynq.test',
    })

    const wrapper = mountPage()
    await flushPromises()

    await wrapper.find('input[autocomplete="email"]').setValue('pending@vistynq.test')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(profileApi.update).toHaveBeenCalledWith({ email: 'pending@vistynq.test' })
    expect(wrapper.text()).toContain('Ожидает подтверждения: pending@vistynq.test')
  })
})
