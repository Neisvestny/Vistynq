/**
 * Mapping ApiError → oshibki formy + tost (stranitsy auth-form).
 */
import { tGlobal } from '@/i18n'
import { ApiError } from './http'
import { notify } from './notify'

/**
 * details iz 422 VALIDATION_FAILED → po polyam formy; ostalnoe — tost.
 * Returns a short, user-safe message for an inline error banner.
 * notify: false — voobshche bez tostov (auth-form login).
 * notifyValidation: false — tost «Check the form» ne pokazyvaetsya, oshibka
 * ukhodit tol'ko v polya formy (registratsiya: email zanyat).
 */
export function applyApiError(
  error: unknown,
  fieldErrors: Record<string, string>,
  options: { notify?: boolean; notifyValidation?: boolean } = {}
): string {
  const shouldNotify = options.notify ?? true
  const shouldNotifyValidation = options.notifyValidation ?? true

  if (!(error instanceof ApiError)) {
    const title = tGlobal('errors.unexpected')
    if (shouldNotify) notify({ title, status: 'error' })

    return title
  }

  if (error.details && Object.keys(error.details).length > 0) {
    for (const [field, messages] of Object.entries(error.details)) {
      fieldErrors[field] = messages[0] ?? tGlobal('validation.invalidValue')
    }
    const title = tGlobal('errors.checkForm')
    if (shouldNotify && shouldNotifyValidation) notify({ title, status: 'error' })

    return title
  }

  if (error.code === 'NETWORK') {
    const title = tGlobal('errors.network')
    if (shouldNotify) notify({ title, description: error.message, status: 'error' })

    return title
  }

  const title = tGlobal('errors.generic')
  if (shouldNotify) notify({ title, description: error.message, status: 'error' })

  return title
}

/** Prosteyshaya klientskaya proverka email — simmetrichno bekend Validator (email-pravilo). */
export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(email.trim())
}
