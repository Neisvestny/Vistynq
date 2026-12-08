import type { Router } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

export function setupGuards(router: Router): void {
  router.beforeEach(async (to) => {
    const meta = to.meta
    if (meta.requiresAuth !== true && meta.requiresGuest !== true) {
      return true
    }

    const auth = useAuthStore()

    await auth.ensureRestored()

    if (meta.requiresAuth === true && !auth.isAuthenticated) {
      return { name: 'login', query: { redirect: to.fullPath } }
    }

    if (meta.requiresGuest === true && auth.isAuthenticated) {
      return { name: 'dashboard' }
    }

    return true
  })
}
