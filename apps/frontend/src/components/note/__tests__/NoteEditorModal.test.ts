// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import type { Attachment, Canvas, GraphNode, NoteDetail } from '@/api/types'
import { attachmentsApi } from '@/api/attachments'
import { notesApi } from '@/api/notes'
import { notify } from '@/api/notify'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import NoteFilesSection from '../NoteFilesSection.vue'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'
import { createTestI18n } from '@/test/i18n'
import NoteEditorModal from '../NoteEditorModal.vue'

const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const getNote = vi.fn()
const resolveLinkTargets = vi.fn()

vi.mock('@/api/notes', () => ({
  notesApi: {
    get: (id: string) => getNote(id),
    updateManifest: vi.fn(),
    updateBody: vi.fn(),
    resolveLinkTargets: (canvasId: string, targets: string[]) =>
      resolveLinkTargets(canvasId, targets),
  },
}))
vi.mock('@/api/notify', () => ({ notify: vi.fn() }))
vi.mock('@/api/access', () => ({ accessApi: { setNoteVisibility: vi.fn() } }))
vi.mock('@/api/attachments', () => ({
  attachmentsApi: {
    upload: vi.fn(),
    remove: vi.fn(() => Promise.resolve()),
    getUrl: vi.fn(),
  },
}))
vi.mock('@/api/tags', () => ({ tagsApi: { create: vi.fn() } }))

function makeDetail(id: string, title: string, bodyMd: string): NoteDetail {
  return {
    id,
    canvasId: 'c-1',
    authorId: 'u-1',
    title,
    importance: 3,
    isRelevant: true,
    visibility: 'public',
    tagIds: [],
    x: 0,
    y: 0,
    width: 200,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    bodyMd,
    myRole: 'owner',
    attachments: [],
  }
}

const NOTES: Record<string, NoteDetail> = {
  [ID_A]: makeDetail(ID_A, 'Заметка A', `См. [[${ID_B}|Заметка B]]`),
  [ID_B]: makeDetail(ID_B, 'Заметка B', `Обратно: [[${ID_A}|Заметка A]]`),
}

function makeNode(id: string, title: string): GraphNode {
  return {
    id,
    title,
    importance: 3,
    isRelevant: true,
    x: 0,
    y: 0,
    width: 200,
    deletedAt: null,
    tags: [],
    authorId: 'u-1',
  }
}

let wrapper: VueWrapper | null = null
let pinia: Pinia

async function mountModal(noteId = ID_A): Promise<VueWrapper> {
  useNotesStore(pinia).setNodes([makeNode(ID_A, 'Заметка A'), makeNode(ID_B, 'Заметка B')])
  wrapper = mount(NoteEditorModal, {
    props: { open: true, noteId },
    global: {
      plugins: [createTestI18n(), pinia],
      stubs: {
        MarkdownEditor: true,
        UiTooltip: { template: '<span class="ui-tooltip-stub"><slot /></span>' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

function openLink(noteId: string): void {
  wrapper?.findComponent(MarkdownEditor).vm.$emit('open-link', { noteId })
}

function backButton(): HTMLElement | null {
  return document.querySelector('button[aria-label="К предыдущей заметке"]')
}

function titleInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('#note-editor-title')
}

function dialogButton(text: string): HTMLButtonElement | null {
  const found = [...document.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === text
  )
  return (found as HTMLButtonElement | undefined) ?? null
}

function visibleText(): string {
  return document.body.textContent ?? ''
}

function lastNoteId(): string | undefined {
  const emitted = wrapper?.emitted('update:noteId')
  return emitted?.[emitted.length - 1]?.[0] as string | undefined
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  getNote.mockImplementation((id: string) => Promise.resolve(NOTES[id]))
  useCanvasStore(pinia).canvas = {
    id: 'c-1',
    title: 'Тестовый канвас',
    ownerId: 'u-1',
    access: { level: 'private', publicSlug: null, myRole: 'owner' },
    createdAt: '2026-01-01T00:00:00.000Z',
  } as Canvas
  resolveLinkTargets.mockResolvedValue({ statuses: {}, ids: {} })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.clearAllMocks()
})

describe('NoteEditorModal: переходы по [[wikilink]]', () => {
  it('клик по ссылке подменяет заметку, «назад» возвращает к исходной', async () => {
    const w = await mountModal(ID_A)
    expect(backButton(), 'история пуста — кнопки «назад» нет').toBeNull()

    openLink(ID_B)
    await flushPromises()
    expect(lastNoteId()).toBe(ID_B)

    await w.setProps({ noteId: ID_B })
    await flushPromises()
    expect(visibleText()).toContain('Заметка B')
    expect(backButton(), 'после перехода кнопка «назад» видна').toBeTruthy()

    backButton()!.click()
    await flushPromises()
    expect(lastNoteId()).toBe(ID_A)

    await w.setProps({ noteId: ID_A })
    await flushPromises()
    expect(backButton(), 'вернулись к исходной — истории нет').toBeNull()
  })

  it('закрытие попапа сбрасывает последовательность переходов', async () => {
    const w = await mountModal(ID_A)
    openLink(ID_B)
    await flushPromises()
    await w.setProps({ noteId: ID_B })
    await flushPromises()
    expect(backButton()).toBeTruthy()

    await w.setProps({ open: false })
    await flushPromises()
    await w.setProps({ open: true, noteId: ID_B })
    await flushPromises()

    expect(backButton(), 'после закрытия истории нет').toBeNull()
  })

  it('внешняя смена заметки (клик по другой ноде) тоже сбрасывает историю', async () => {
    const w = await mountModal(ID_A)
    openLink(ID_B)
    await flushPromises()
    await w.setProps({ noteId: ID_B })
    await flushPromises()
    expect(backButton()).toBeTruthy()

    await w.setProps({ noteId: ID_A })
    await flushPromises()

    expect(backButton()).toBeNull()
  })

  it('неизвестная цель ссылки не даёт перехода и показывает уведомление', async () => {
    await mountModal(ID_A)

    openLink('нет-такой-заметки')
    await flushPromises()

    expect(wrapper!.emitted('update:noteId')).toBeUndefined()
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Заметка-цель не найдена' })
    )
  })

  it('цель вне графа канваса (в архиве) резолвится сервером и открывается', async () => {
    const ID_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    resolveLinkTargets.mockResolvedValue({
      statuses: { [ID_C]: 'archived' },
      ids: { [ID_C]: ID_C },
    })

    await mountModal(ID_A)
    openLink(ID_C)
    await flushPromises()

    expect(resolveLinkTargets).toHaveBeenCalledWith('c-1', [ID_C])
    expect(lastNoteId()).toBe(ID_C)
    expect(notify, 'уведомление об ошибке не показывается').not.toHaveBeenCalled()
  })

  it('цель в графе канваса резолвится локально, без запроса на сервер', async () => {
    await mountModal(ID_A)

    openLink(ID_B)
    await flushPromises()

    expect(resolveLinkTargets).not.toHaveBeenCalled()
    expect(lastNoteId()).toBe(ID_B)
  })

  it('ошибка сервера при резолве цели — уведомление без перехода', async () => {
    resolveLinkTargets.mockRejectedValue(new Error('network down'))

    await mountModal(ID_A)
    openLink('нет-такой-заметки')
    await flushPromises()

    expect(wrapper!.emitted('update:noteId')).toBeUndefined()
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ошибка загрузки' }))
  })

  it('при несохранённом черновике спрашивает: сохранить, перейти молча или отмена', async () => {
    await mountModal(ID_A)
    expect(titleInput(), 'заметка открыта на редактирование').toBeTruthy()
    titleInput()!.value = 'Заголовок с правками'
    titleInput()!.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    openLink(ID_B)
    await flushPromises()

    expect(wrapper!.emitted('update:noteId'), 'переход ждёт решения в диалоге').toBeUndefined()
    expect(visibleText()).toContain('Несохранённые изменения')

    const cancel = dialogButton('Отмена')
    expect(cancel, 'кнопка «Отмена» в диалоге перехода').toBeTruthy()
    cancel!.click()
    await flushPromises()

    expect(wrapper!.emitted('update:noteId')).toBeUndefined()
    expect(visibleText()).not.toContain('Несохранённые изменения')
  })

  it('«Перейти без сохранения» подменяет заметку, отброшенный черновик не сохраняется', async () => {
    await mountModal(ID_A)
    titleInput()!.value = 'Заголовок с правками'
    titleInput()!.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    openLink(ID_B)
    await flushPromises()

    const discard = dialogButton('Перейти без сохранения')
    expect(discard, 'кнопка «Перейти без сохранения»').toBeTruthy()
    discard!.click()
    await flushPromises()

    expect(lastNoteId()).toBe(ID_B)
    expect(visibleText()).not.toContain('Несохранённые изменения')
  })
})

describe('NoteEditorModal: режим «Только чтение»', () => {
  it('убирает properties и дублирующий заголовок, оставляет мета-строку', async () => {
    getNote.mockImplementation((id: string) => Promise.resolve({ ...NOTES[id], myRole: 'viewer' }))

    await mountModal(ID_A)

    expect(document.querySelector('aside.note-editor__properties'), 'свойства скрыты').toBeNull()
    expect(titleInput(), 'инпут названия не показывается').toBeNull()
    expect(
      document.querySelector('.note-editor__title-readonly'),
      'заголовок не дублируется'
    ).toBeNull()
    expect(
      document.querySelector('.note-editor__meta .note-summary'),
      'мета-строка (важность, теги, автор) на месте'
    ).toBeTruthy()
    expect(
      document.querySelector('.note-editor--readonly'),
      'одна колонка вместо сетки 1fr+300px'
    ).toBeTruthy()
    expect(document.querySelector('.note-dialog__footer'), 'футер в read-only убран').toBeNull()
    expect(document.querySelector('.note-editor__footer'), 'контента футера нет').toBeNull()
    expect(dialogButton('Сохранить'), 'в read-only нет сохранения').toBeNull()
    expect(dialogButton('Сохранить и закрыть'), 'в read-only нет сохранения').toBeNull()
    expect(dialogButton('Закрыть'), 'в read-only нет кнопки закрытия в футере').toBeNull()
    expect(visibleText()).toContain('Только чтение')
  })

  it('в мета-строке автора — настоящая аватарка из NoteDetail', async () => {
    getNote.mockImplementation((id: string) =>
      Promise.resolve({
        ...NOTES[id],
        myRole: 'viewer',
        authorDisplayName: 'Иван Петров',
        authorAvatarUrl: 'https://cdn.example/a.png',
      })
    )

    await mountModal(ID_A)

    const img = document.querySelector<HTMLImageElement>('.note-summary__author-avatar--image')
    expect(img, 'аватарка рисуется как <img>').toBeTruthy()
    expect(img!.getAttribute('src')).toBe('https://cdn.example/a.png')
    expect(
      document.querySelector(
        '.note-summary__author-avatar:not(.note-summary__author-avatar--image)'
      ),
      'инициалы не показываются, когда есть картинка'
    ).toBeNull()
  })

  it('без аватарки у автора остаются инициалы', async () => {
    getNote.mockImplementation((id: string) =>
      Promise.resolve({ ...NOTES[id], myRole: 'viewer', authorDisplayName: 'Иван Петров' })
    )

    await mountModal(ID_A)

    expect(document.querySelector('img.note-summary__author-avatar'), 'картинки нет').toBeNull()
    const fallback = document.querySelector('.note-summary__author-avatar')
    expect(fallback?.textContent?.trim(), 'фолбэк — инициалы').toBe('ИП')
  })

  it('правка тела (фантомная) не даёт промпта о несохранённых изменениях', async () => {
    getNote.mockImplementation((id: string) => Promise.resolve({ ...NOTES[id], myRole: 'viewer' }))

    const w = await mountModal(ID_A)
    const editor = w.findComponent(MarkdownEditor)
    editor.vm.$emit('update:modelValue', `${NOTES[ID_A].bodyMd}\n\nфантомный абзац`)
    await flushPromises()

    w.vm.requestClose()
    await flushPromises()

    expect(
      wrapper!.emitted('update:open'),
      'закрытие без промпта — dirty всегда false в read-only'
    ).toEqual([[false]])
    expect(visibleText(), 'диалог «несохранённые изменения» не показан').not.toContain(
      'Несохранённые изменения'
    )
  })
})

describe('NoteEditorModal: архивная заметка', () => {
  it('показывает бейдж «В архиве» и остаётся редактируемой', async () => {
    getNote.mockImplementation((id: string) => Promise.resolve({ ...NOTES[id], isRelevant: false }))

    await mountModal(ID_A)

    expect(titleInput(), 'заголовок — инпут, а не статичный текст').toBeTruthy()
    expect(dialogButton('Сохранить'), 'кнопка сохранения на месте').toBeTruthy()
    expect(
      dialogButton('Сохранить и закрыть'),
      'кнопка «сохранить и закрыть» на месте'
    ).toBeTruthy()
    expect(document.querySelector('.note-dialog__footer'), 'футер режима правки виден').toBeTruthy()
    const badges = [...document.querySelectorAll('.ui-badge')].map((el) => el.textContent?.trim())
    expect(badges).toContain('В архиве')
    expect(
      badges,
      'архивная заметка редактируется — «Только чтение» не показывается'
    ).not.toContain('Только чтение')
  })

  it('обычная заметка бейдж «В архиве» не показывает', async () => {
    await mountModal(ID_A)

    const badges = [...document.querySelectorAll('.ui-badge')].map((el) => el.textContent?.trim())
    expect(badges).not.toContain('В архиве')
  })
})

describe('NoteEditorModal: кнопки футера', () => {
  async function makeDirty(title = 'Новый заголовок'): Promise<void> {
    const input = titleInput()
    input!.value = title
    input!.dispatchEvent(new Event('input'))
    await flushPromises()
  }

  it('без правок обе кнопки сохранения заблокированы', async () => {
    await mountModal(ID_A)

    expect(dialogButton('Сохранить')!.disabled, '«Сохранить» заблокирована').toBe(true)
    expect(
      dialogButton('Сохранить и закрыть')!.disabled,
      '«Сохранить и закрыть» заблокирована'
    ).toBe(true)
  })

  it('«Сохранить» сохраняет, но попап не закрывает', async () => {
    vi.mocked(notesApi.updateManifest).mockResolvedValue({
      ...NOTES[ID_A],
      title: 'Новый заголовок',
    })
    await mountModal(ID_A)
    await makeDirty()

    dialogButton('Сохранить')!.click()
    await flushPromises()

    expect(notesApi.updateManifest).toHaveBeenCalledWith(ID_A, { title: 'Новый заголовок' })
    expect(
      wrapper!.emitted('update:open'),
      'попап остаётся открытым — без «закрыть»'
    ).toBeUndefined()
    expect(dialogButton('Сохранить'), 'кнопки на месте — футер не исчез').toBeTruthy()
  })

  it('«Сохранить и закрыть» сохраняет и закрывает попап', async () => {
    vi.mocked(notesApi.updateManifest).mockResolvedValue({
      ...NOTES[ID_A],
      title: 'Новый заголовок',
    })
    await mountModal(ID_A)
    await makeDirty()

    dialogButton('Сохранить и закрыть')!.click()
    await flushPromises()

    expect(notesApi.updateManifest).toHaveBeenCalledWith(ID_A, { title: 'Новый заголовок' })
    expect(wrapper!.emitted('update:open')).toEqual([[false]])
  })
})

describe('NoteEditorModal: импортированные файлы', () => {
  function file(id: string, name: string): Attachment {
    return {
      id,
      noteId: ID_A,
      kind: 'image',
      filename: name,
      mime: 'image/png',
      sizeBytes: 1024,
      width: 10,
      height: 10,
      url: `https://cdn.example/canvases/c1/notes/${ID_A}/${name}?sig=1`,
    }
  }

  function detailWithFiles(bodyMd: string, files: Attachment[], extra: Partial<NoteDetail> = {}) {
    return Promise.resolve({
      ...NOTES[ID_A],
      bodyMd,
      attachments: files,
      ...extra,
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

  it('файл вставлен в тело: подтверждение в меню, после — уборка из тела', async () => {
    const att = file('att-1', 'pic.png')
    getNote.mockImplementation(() =>
      detailWithFiles(`До\n\n![pic.png](${att.url})\n\nПосле`, [att])
    )
    const w = await mountModal(ID_A)

    deleteTrigger('pic.png')!.click()
    await flushPromises()

    const menu = document.querySelector('.ui-menu__content')
    expect(menu, 'вместо мгновенного удаления — меню подтверждения').not.toBeNull()
    expect(menu!.textContent).toContain('используется в заметке')
    expect(attachmentsApi.remove, 'без подтверждения файл цел').not.toHaveBeenCalled()

    menuItem('Удалить')!.click()
    await flushPromises()

    expect(attachmentsApi.remove).toHaveBeenCalledWith('att-1')
    const body = w.findComponent(MarkdownEditor).props('modelValue') as string
    expect(body, 'картинка убрана из тела заметки').not.toContain('pic.png')
    expect(body).toContain('До')
    expect(body).toContain('После')
  })

  it('файл вне тела: удаляется сразу, без подтверждения', async () => {
    const att = file('att-2', 'free.png')
    getNote.mockImplementation(() => detailWithFiles('Просто текст', [att]))

    await mountModal(ID_A)
    deleteTrigger('free.png')!.click()
    await flushPromises()

    expect(attachmentsApi.remove).toHaveBeenCalledWith('att-2')
    expect(document.querySelector('.ui-menu__content'), 'меню не показано').toBeNull()
  })

  it('при выходе из заметки неиспользуемые вложения удаляются из импорта', async () => {
    const used = file('att-used', 'used.png')
    const unused = file('att-unused', 'unused.png')
    getNote.mockImplementation(() => detailWithFiles(`![used.png](${used.url})`, [used, unused]))

    const w = await mountModal(ID_A)
    await w.setProps({ open: false })
    await flushPromises()

    expect(attachmentsApi.remove).toHaveBeenCalledTimes(1)
    expect(attachmentsApi.remove).toHaveBeenCalledWith('att-unused')
  })

  it('в read-only вложения не удаляются — прав на удаление нет', async () => {
    const unused = file('att-unused', 'unused.png')
    getNote.mockImplementation(() => detailWithFiles('', [unused], { myRole: 'viewer' }))

    const w = await mountModal(ID_A)
    await w.setProps({ open: false })
    await flushPromises()

    expect(attachmentsApi.remove).not.toHaveBeenCalled()
  })

  it('файл, догрузившийся после выхода из заметки, удаляется из импорта', async () => {
    let resolveUpload: (att: Attachment) => void = () => {}
    vi.mocked(attachmentsApi.upload).mockReturnValue(
      new Promise<Attachment>((resolve) => {
        resolveUpload = resolve
      })
    )
    const w = await mountModal(ID_A)

    w.findComponent(MarkdownEditor).vm.$emit('files-drop', {
      files: [new File(['x'], 'new.png')],
      pos: null,
    })
    await flushPromises()

    await w.setProps({ open: false })
    await flushPromises()

    resolveUpload(file('att-new', 'new.png'))
    await flushPromises()

    expect(attachmentsApi.remove).toHaveBeenCalledWith('att-new')
  })
})

describe('NoteEditorModal: переподпись истёкших ссылок на картинки', () => {
  const STALE = `https://cdn.example/canvases/c1/notes/${ID_A}/pic.png?sig=expired`
  const FRESH = `https://cdn.example/canvases/c1/notes/${ID_A}/pic.png?sig=fresh`

  function imageAttachment(): Attachment {
    return {
      id: 'att-img',
      noteId: ID_A,
      kind: 'image',
      filename: 'pic.png',
      mime: 'image/png',
      sizeBytes: 1024,
      width: 10,
      height: 10,
      url: STALE,
    }
  }

  async function mountWithStaleImage(): Promise<VueWrapper> {
    const att = imageAttachment()
    getNote.mockImplementation(() =>
      Promise.resolve({
        ...NOTES[ID_A],
        bodyMd: `До\n\n![pic.png](${STALE})\n\nПосле`,
        attachments: [att],
      })
    )
    vi.mocked(attachmentsApi.getUrl).mockResolvedValue({ url: FRESH, expiresIn: 3600 })
    return mountModal(ID_A)
  }

  function editorStub(w: VueWrapper) {
    return w.findComponent(MarkdownEditor)
  }

  it('ошибка картинки в редакторе: getUrl по вложению, список файлов обновлён', async () => {
    const w = await mountWithStaleImage()

    editorStub(w).vm.$emit('image-error', STALE)
    await flushPromises()

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(1)
    expect(attachmentsApi.getUrl).toHaveBeenCalledWith('att-img')

    const files = w.findComponent(NoteFilesSection).props('attachments') as Attachment[]
    expect(files[0]?.url, 'в списке файлов свежая подпись').toBe(FRESH)
  })

  it('повторная ошибка того же пути не уходит в цикл запросов', async () => {
    const w = await mountWithStaleImage()

    editorStub(w).vm.$emit('image-error', STALE)
    await flushPromises()
    editorStub(w).vm.$emit('image-error', STALE)
    editorStub(w).vm.$emit('image-error', FRESH)
    await flushPromises()

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(1)
  })

  it('после переподписи baseline синхронизирован — «несохранённых изменений» нет', async () => {
    const w = await mountWithStaleImage()
    const freshBody = `До\n\n![pic.png](${FRESH})\n\nПосле\n`

    // как в проде: редактор эмитит update:modelValue внутри обработки image-error
    editorStub(w).vm.$emit('image-error', STALE)
    editorStub(w).vm.$emit('update:modelValue', freshBody)
    await flushPromises()

    expect(visibleText(), 'переподпись не должна выглядеть как правка заметки').not.toContain(
      'Есть несохранённые изменения'
    )
    expect(visibleText()).not.toContain('Не сохранено')
    expect(dialogButton('Сохранить')!.disabled, 'нечего сохранять').toBe(true)
  })

  it('ошибка картинки в списке файлов проходит через тот же guard', async () => {
    const w = await mountWithStaleImage()
    const files = w.findComponent(NoteFilesSection)

    files.vm.$emit('mediaError', imageAttachment())
    await flushPromises()
    files.vm.$emit('mediaError', imageAttachment())
    await flushPromises()

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(1)
    expect((files.props('attachments') as Attachment[])[0]?.url).toBe(FRESH)
  })

  it('неизвестный src (вне вложений) игнорируется', async () => {
    const w = await mountWithStaleImage()

    editorStub(w).vm.$emit('image-error', 'https://cdn.example/elsewhere/other.png?sig=1')
    await flushPromises()

    expect(attachmentsApi.getUrl).not.toHaveBeenCalled()
  })
})
