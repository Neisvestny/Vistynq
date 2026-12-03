// @vitest-environment jsdom
import { nextTick } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createTestI18n } from '@/test/i18n'
import ResourceAccessPanel from '../ResourceAccessPanel.vue'
import type { AccessEntry } from '@/api/types'

function makeEntry(partial: Partial<AccessEntry>): AccessEntry {
  return {
    userId: 'u-1',
    email: 'user@example.com',
    role: 'viewer',
    pending: false,
    invitationId: null,
    ...partial,
  }
}

function mountPanel(entries: AccessEntry[] = []) {
  return mount(ResourceAccessPanel, {
    props: { entries },
    global: { plugins: [createTestI18n()] },
  })
}

describe('ResourceAccessPanel invite form', () => {
  it('invalid email shows inline error and does not emit invite', async () => {
    const wrapper = mountPanel()
    await wrapper.find('input[type="email"]').setValue('not-an-email')
    await wrapper.find('form').trigger('submit')

    const error = wrapper.find('.access-panel__invite-email .access-panel__error')
    expect(error.text()).toBe('Введите корректный email')
    expect(wrapper.emitted('invite')).toBeUndefined()
  })

  it('client-side email error is cleared when input changes', async () => {
    const wrapper = mountPanel()
    await wrapper.find('input[type="email"]').setValue('not-an-email')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('.access-panel__error').exists()).toBe(true)

    await wrapper.find('input[type="email"]').setValue('new@example.com')
    expect(wrapper.find('.access-panel__error').exists()).toBe(false)
  })

  it('pending invitation duplicate shows error and does not emit', async () => {
    const wrapper = mountPanel([makeEntry({ email: 'dup@example.com', pending: true })])
    await wrapper.find('input[type="email"]').setValue(' DUP@example.com ')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.find('.access-panel__invite-email .access-panel__error').text()).toBe(
      'Приглашение на этот email уже отправлено'
    )
    expect(wrapper.emitted('invite')).toBeUndefined()
  })

  it('granted access duplicate shows error and does not emit', async () => {
    const wrapper = mountPanel([makeEntry({ email: 'granted@example.com', pending: false })])
    await wrapper.find('input[type="email"]').setValue('granted@example.com')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.find('.access-panel__invite-email .access-panel__error').text()).toBe(
      'Пользователь уже имеет доступ'
    )
    expect(wrapper.emitted('invite')).toBeUndefined()
  })

  it('valid new email emits invite with trimmed value', async () => {
    const wrapper = mountPanel([makeEntry({ email: 'other@example.com' })])
    await wrapper.find('input[type="email"]').setValue(' fresh@example.com ')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.emitted('invite')).toEqual([[{ email: 'fresh@example.com', role: 'viewer' }]])
    expect(wrapper.find('.access-panel__invite-email .access-panel__error').exists()).toBe(false)
  })

  it('server invite error from prop is shown under input', () => {
    const wrapper = mount(ResourceAccessPanel, {
      props: {
        entries: [],
        inviteErrors: { email: 'Пользователь с таким email не найден' },
      },
      global: { plugins: [createTestI18n()] },
    })

    expect(wrapper.find('.access-panel__invite-email .access-panel__error').text()).toBe(
      'Пользователь с таким email не найден'
    )
  })

  it('shows green success label under submit after onInviteSuccess', async () => {
    const wrapper = mountPanel()
    expect(wrapper.find('.access-panel__success').exists()).toBe(false)

    await wrapper.find('input[type="email"]').setValue('new@example.com')
    wrapper.vm.onInviteSuccess()
    await nextTick()

    const label = wrapper.find('.access-panel__invite-submit .access-panel__success')
    expect(label.exists()).toBe(true)
    expect(label.text()).toBe('Приглашение отправлено')
  })

  it('success label disappears once user starts typing again', async () => {
    const wrapper = mountPanel()
    await wrapper.find('input[type="email"]').setValue('new@example.com')
    wrapper.vm.onInviteSuccess()
    await nextTick()
    expect(wrapper.find('.access-panel__success').exists()).toBe(true)

    await wrapper.find('input[type="email"]').setValue('another@example.com')
    expect(wrapper.find('.access-panel__success').exists()).toBe(false)
  })
})

describe('ResourceAccessPanel access list', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('granted entry shows localized role select and no raw role text', () => {
    const wrapper = mountPanel([makeEntry({ email: 'granted@example.com', role: 'editor' })])

    const options = wrapper.findAll('.access-panel__item option')
    expect(options.map((o) => o.text())).toEqual(['Просмотр', 'Редактор'])
    expect(options.map((o) => o.element.value)).toEqual(['viewer', 'editor'])
    expect(wrapper.find('.access-panel__item').text()).not.toContain('editor')
  })

  it('pending entry shows badge instead of role select', () => {
    const wrapper = mountPanel([
      makeEntry({ email: 'pending@example.com', pending: true, userId: null, invitationId: 'i-1' }),
    ])

    expect(wrapper.find('.access-panel__item .ui-badge').text()).toBe('ждёт принятия')
    expect(wrapper.find('.access-panel__item select').exists()).toBe(false)
  })

  it('trash button has aria-label and opens confirmation menu', async () => {
    const wrapper = mountPanel([makeEntry({ email: 'granted@example.com' })])

    const trash = wrapper.find('button[aria-label="Отозвать доступ granted@example.com"]')
    expect(trash.exists()).toBe(true)

    await trash.trigger('click')
    const content = document.body.querySelector('.ui-menu__content')
    expect(content).not.toBeNull()
    expect(content?.textContent).toContain('Отозвать доступ у granted@example.com?')
    expect(content?.textContent).toContain('Отозвать')
    expect(content?.textContent).toContain('Отмена')
  })

  it('confirming revoke in menu emits revoke, cancel does not', async () => {
    const wrapper = mountPanel([makeEntry({ email: 'granted@example.com' })])

    await wrapper.find('button[aria-label="Отозвать доступ granted@example.com"]').trigger('click')
    const items = document.body.querySelectorAll<HTMLElement>('.ui-menu__item')
    expect(items).toHaveLength(2)

    await items[1]!.click()
    expect(wrapper.emitted('revoke')).toBeUndefined()

    await wrapper.find('button[aria-label="Отозвать доступ granted@example.com"]').trigger('click')
    const reopened = document.body.querySelectorAll<HTMLElement>('.ui-menu__item')
    await reopened[0]!.click()
    expect(wrapper.emitted('revoke')).toHaveLength(1)
  })
})
