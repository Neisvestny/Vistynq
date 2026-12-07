// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { isEventOnToast } from '../toastLayer'

function eventOn(target: Element | null) {
  return { detail: { originalEvent: { target } as Event } }
}

describe('isEventOnToast', () => {
  it('true, если событие пришло из вьюпорта уведомлений', () => {
    const viewport = document.createElement('div')
    viewport.className = 'ui-toast__viewport'
    const close = document.createElement('button')
    viewport.appendChild(close)

    expect(isEventOnToast(eventOn(close))).toBe(true)
  })

  it('false для элементов вне тостов', () => {
    const dialog = document.createElement('div')
    dialog.className = 'ui-dialog__overlay'

    expect(isEventOnToast(eventOn(dialog))).toBe(false)
    expect(isEventOnToast(eventOn(null))).toBe(false)
  })

  it('false, если у события нет detail (Escape и прочие)', () => {
    expect(isEventOnToast({})).toBe(false)
  })
})
