// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createTestI18n } from '@/test/i18n'
import CanvasAccessDialog from '../CanvasAccessDialog.vue'

const listCanvasAccess = vi.fn().mockResolvedValue([])

vi.mock('@/api/access', () => ({
  accessApi: {
    listCanvasAccess: (canvasId: string) => listCanvasAccess(canvasId),
    setCanvasAccessLevel: vi.fn(),
    inviteToCanvas: vi.fn(),
    updateCanvasRole: vi.fn(),
    revokeCanvasAccess: vi.fn(),
    revokeCanvasInvitation: vi.fn(),
  },
}))

const SLUG = 'slug-123'
let wrapper: VueWrapper | null = null
let writeText: ReturnType<typeof vi.fn>

function mountDialog() {
  wrapper = mount(CanvasAccessDialog, {
    props: {
      open: true,
      canvasId: 'c-1',
      accessLevel: 'public' as const,
      publicSlug: SLUG,
    },
    global: { plugins: [createTestI18n()] },
    attachTo: document.body,
  })
}

function copyButton(): HTMLButtonElement {
  const button = [...document.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === 'Копировать'
  )
  expect(button, 'кнопка «Копировать» должна быть в диалоге').toBeTruthy()
  return button as HTMLButtonElement
}

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('CanvasAccessDialog public link copy', () => {
  it('copies share url and shows inline confirmation under the input', async () => {
    mountDialog()
    await vi.waitFor(() => expect(copyButton()).toBeTruthy())

    expect(document.querySelector('.access-dialog__copied')).toBeNull()

    copyButton().click()
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/shared/canvas/${SLUG}`)
    )
    await vi.waitFor(() => expect(document.querySelector('.access-dialog__copied')).not.toBeNull())

    const status = document.querySelector('.access-dialog__copied')
    expect(status?.textContent?.trim()).toBe('Ссылка скопирована')
    expect(status?.getAttribute('role')).toBe('status')
  })

  it('hides the confirmation after a few seconds', async () => {
    vi.useFakeTimers()
    mountDialog()
    await vi.waitFor(() => expect(copyButton()).toBeTruthy())

    copyButton().click()
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(document.querySelector('.access-dialog__copied')).not.toBeNull())

    await vi.advanceTimersByTimeAsync(2600)
    expect(document.querySelector('.access-dialog__copied')).toBeNull()
  })
})
