import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { MenuItem } from '@/components/ui/UiDropdownMenu.vue'
import { useAuthStore } from '@/stores/auth'

/**
 * Пункты меню пользователя для кнопки-аватара в шапках
 * (лендинг, дашборд, профиль): канвасы, профиль, выход.
 */
export function useUserMenuItems() {
  const { t } = useI18n()
  const router = useRouter()
  const auth = useAuthStore()

  return computed<MenuItem[]>(() => [
    {
      label: t('nav.canvases'),
      onSelect: () => {
        void router.push({ name: 'dashboard' })
      },
    },
    {
      label: t('nav.profile'),
      onSelect: () => {
        void router.push({ name: 'profile' })
      },
    },
    {
      label: t('nav.logout'),
      onSelect: () => {
        void auth.logout().then(() => router.push({ name: 'home' }))
      },
    },
  ])
}
