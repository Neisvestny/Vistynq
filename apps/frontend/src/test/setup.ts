import { i18n } from '@/i18n'

i18n.global.locale.value = 'ru'
if (typeof document !== 'undefined') {
  document.documentElement.lang = 'ru'
}
