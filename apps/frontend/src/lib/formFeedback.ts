import { nextTick } from 'vue'

export async function focusFirstInvalidField(): Promise<void> {
  await nextTick()
  const field = document.querySelector<HTMLElement>(
    '.auth-form [aria-invalid="true"], .profile-page [aria-invalid="true"]'
  )
  field?.focus()
}
