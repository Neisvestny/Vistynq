// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { Attachment } from '@/api/types'
import { createTestI18n } from '@/test/i18n'
import NoteFilesSection from '../NoteFilesSection.vue'

const URL = 'https://cdn.example/canvases/c1/notes/n1/aaa.png'

function attachment(id: string): Attachment {
  return {
    id,
    noteId: 'n1',
    kind: 'image',
    filename: `${id}.png`,
    mime: 'image/png',
    sizeBytes: 2048,
    width: 10,
    height: 10,
    url: `${URL}?sig=${id}`,
  }
}

function mountSection(options: { attachments: Attachment[]; bodyMd?: string }): VueWrapper {
  return mount(NoteFilesSection, {
    props: {
      attachments: options.attachments,
      canEdit: true,
      bodyMd: options.bodyMd ?? '',
    },
    global: { plugins: [createTestI18n()] },
    attachTo: document.body,
  })
}

function deleteTrigger(name: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`button[aria-label="Удалить файл ${name}"]`)
}

function menuItem(text: string): HTMLElement | undefined {
  return [...document.querySelectorAll('.ui-menu__item')].find(
    (el) => el.textContent?.trim() === text
  ) as HTMLElement | undefined
}

// Портал UiDropdownMenu переживает размонтирование и уводит focus-guard'ом
// activeElement следующего теста.
enableAutoUnmount(afterEach)

describe('NoteFilesSection: удаление файла', () => {
  it('файл не вставлен в тело: удаление сразу, без подтверждения', async () => {
    const wrapper = mountSection({ attachments: [attachment('a')], bodyMd: 'Просто текст' })

    deleteTrigger('a.png')!.click()
    await flushPromises()

    expect(wrapper.emitted('delete')?.[0]).toEqual(['a'])
    expect(document.querySelector('.ui-menu__content'), 'меню не показано').toBeNull()
  })

  it('файл вставлен в тело: клик открывает меню подтверждения, не удаляя', async () => {
    const att = attachment('a')
    const wrapper = mountSection({ attachments: [att], bodyMd: `![a.png](${att.url})` })

    deleteTrigger('a.png')!.click()
    await flushPromises()

    const menu = document.querySelector('.ui-menu__content')
    expect(menu, 'меню подтверждения в портале').not.toBeNull()
    expect(menu!.classList.contains('ui-menu__content--row'), 'кнопки в одну строку').toBe(true)
    expect(menu!.textContent).toContain('Файл «a.png» используется в заметке. Удалить?')
    expect(wrapper.emitted('delete'), 'без подтверждения файл не удаляется').toBeUndefined()
  })

  it('пункт «Удалить» подтверждает удаление', async () => {
    const att = attachment('a')
    const wrapper = mountSection({ attachments: [att], bodyMd: `![a.png](${att.url})` })

    deleteTrigger('a.png')!.click()
    await flushPromises()
    menuItem('Удалить')!.click()
    await flushPromises()

    expect(wrapper.emitted('delete')?.[0]).toEqual(['a'])
  })

  it('пункт «Отмена» ничего не удаляет', async () => {
    const att = attachment('a')
    const wrapper = mountSection({ attachments: [att], bodyMd: `![a.png](${att.url})` })

    deleteTrigger('a.png')!.click()
    await flushPromises()
    menuItem('Отмена')!.click()
    await flushPromises()

    expect(wrapper.emitted('delete')).toBeUndefined()
  })

  it('в read-only кнопки удаления не рендерятся', () => {
    mount(NoteFilesSection, {
      props: { attachments: [attachment('a')], canEdit: false, bodyMd: '' },
      global: { plugins: [createTestI18n()] },
      attachTo: document.body,
    })

    expect(deleteTrigger('a.png')).toBeNull()
  })
})
