import { createI18n } from 'vue-i18n'
import ru from '@/locales/ru.json'
import en from '@/locales/en.json'

export const SUPPORTED_LOCALES = ['ru', 'en'] as const
export type AppLocale = (typeof SUPPORTED_LOCALES)[number]

export const LOCALE_STORAGE_KEY = 'vistynq:locale'

export function isAppLocale(value: unknown): value is AppLocale {
  return value === 'ru' || value === 'en'
}

export function detectLocale(): AppLocale {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY)
    if (isAppLocale(stored)) return stored
  } catch {
    // ignore storage errors
  }

  const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : ''
  if (nav.startsWith('ru')) return 'ru'
  if (nav.startsWith('en')) return 'en'
  return 'ru'
}

export function applyDocumentLocale(locale: AppLocale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale
  }
}

export function persistLocale(locale: AppLocale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // ignore storage errors
  }
}

const initialLocale = detectLocale()
applyDocumentLocale(initialLocale)

/**
 * Правила множественного числа (ключи с «A | B | C» в локалях).
 * Дефолт vue-i18n не знает ru-форм и выбирал бы «1 заметок»;
 * правила используются и в тестовом i18n (src/test/i18n.ts).
 */
export function ruPluralRule(choice: number, choicesLength: number): number {
  if (choice === 0) return Math.min(2, choicesLength - 1)
  const mod10 = choice % 10
  const mod100 = choice % 100
  if (mod10 === 1 && mod100 !== 11) return 0
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 1
  return Math.min(2, choicesLength - 1)
}

export function enPluralRule(choice: number): number {
  return choice === 1 ? 0 : 1
}

export const PLURALIZATION_RULES = {
  ru: ruPluralRule,
  en: enPluralRule,
} as const

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: initialLocale,
  fallbackLocale: 'ru',
  messages: { ru, en },
  pluralRules: PLURALIZATION_RULES,
  missingWarn: import.meta.env.DEV,
  fallbackWarn: import.meta.env.DEV,
})

export function applyDocumentTitle(): void {
  if (typeof document !== 'undefined') {
    document.title = i18n.global.t('app.title') as string
  }
}

applyDocumentTitle()

export function setI18nLocale(locale: AppLocale): void {
  i18n.global.locale.value = locale
  persistLocale(locale)
  applyDocumentLocale(locale)
  applyDocumentTitle()
}

export function tGlobal(key: string, params?: Record<string, unknown>): string {
  return i18n.global.t(key, params ?? {}) as string
}
