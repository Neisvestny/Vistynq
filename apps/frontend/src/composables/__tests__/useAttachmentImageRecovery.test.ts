// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef, type Ref } from 'vue'
import { Editor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { Markdown } from '@tiptap/markdown'

import { attachmentsApi } from '@/api/attachments'
import type { Attachment } from '@/api/types'
import { useAttachmentImageRecovery } from '../useAttachmentImageRecovery'

vi.mock('@/api/attachments', () => ({
  attachmentsApi: { getUrl: vi.fn(), upload: vi.fn(), remove: vi.fn() },
}))

const STALE_URL = 'https://cdn.example/canvases/c1/notes/n1/pic.png?X-Amz-Signature=stale'
const FRESH_URL = 'https://cdn.example/canvases/c1/notes/n1/pic.png?X-Amz-Signature=fresh'
const OTHER_URL = 'https://cdn.example/canvases/c1/notes/n1/other.png?sig=1'

function makeAttachment(id: string, url: string): Attachment {
  return {
    id,
    noteId: 'n1',
    kind: 'image',
    filename: `${id}.png`,
    mime: 'image/png',
    sizeBytes: 1024,
    width: 10,
    height: 10,
    url,
  }
}

function imageSrcs(editor: Editor): string[] {
  const srcs: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image') srcs.push(String(node.attrs.src ?? ''))
  })
  return srcs
}

describe('useAttachmentImageRecovery', () => {
  let editor: Editor
  let attachments: Ref<Attachment[]>

  beforeEach(() => {
    attachments = ref([makeAttachment('att-1', STALE_URL)])
    editor = new Editor({
      extensions: [StarterKit, Image, Markdown],
      content: `До\n\n![pic.png](${STALE_URL})\n\nПосле`,
      contentType: 'markdown',
    })
    vi.mocked(attachmentsApi.getUrl).mockResolvedValue({ url: FRESH_URL, expiresIn: 3600 })
  })

  afterEach(() => {
    editor.destroy()
    vi.clearAllMocks()
  })

  it('переподписывает src картинки в документе и отдаёт свежий URL наружу', async () => {
    const onRefreshed = vi.fn()
    const recovery = useAttachmentImageRecovery({
      attachments,
      editor: shallowRef(editor),
      onRefreshed,
    })

    await recovery.recover(STALE_URL)

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(1)
    expect(attachmentsApi.getUrl).toHaveBeenCalledWith('att-1')
    expect(imageSrcs(editor)).toEqual([FRESH_URL])
    expect(onRefreshed).toHaveBeenCalledWith(STALE_URL, FRESH_URL)
  })

  it('повторная ошибка того же файла не уходит в цикл запросов', async () => {
    const recovery = useAttachmentImageRecovery({ attachments, editor: shallowRef(editor) })

    await recovery.recover(STALE_URL)
    await recovery.recover(STALE_URL)
    await recovery.recover(FRESH_URL)

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(1)
    expect(imageSrcs(editor)).toEqual([FRESH_URL])
  })

  it('после reset() путь можно переподписать заново', async () => {
    const recovery = useAttachmentImageRecovery({ attachments, editor: shallowRef(editor) })

    await recovery.recover(STALE_URL)
    recovery.reset()
    await recovery.recover(STALE_URL)

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(2)
  })

  it('неизвестный src игнорируется — запрос не уходит', async () => {
    const recovery = useAttachmentImageRecovery({ attachments, editor: shallowRef(editor) })

    await recovery.recover('https://cdn.example/somewhere/else.png?sig=1')
    await recovery.recover('')

    expect(attachmentsApi.getUrl).not.toHaveBeenCalled()
    expect(imageSrcs(editor)).toEqual([STALE_URL])
  })

  it('падение getUrl не роняет восстановление и не повторяется', async () => {
    vi.mocked(attachmentsApi.getUrl).mockRejectedValue(new Error('network'))
    const recovery = useAttachmentImageRecovery({ attachments, editor: shallowRef(editor) })

    await expect(recovery.recover(STALE_URL)).resolves.toBeUndefined()
    await recovery.recover(STALE_URL)

    expect(attachmentsApi.getUrl).toHaveBeenCalledTimes(1)
    expect(imageSrcs(editor)).toEqual([STALE_URL])
  })

  it('переписывает только совпавший путь, соседние картинки не трогает', async () => {
    editor.commands.setContent(`![a](${STALE_URL})\n\n![b](${OTHER_URL})`, {
      contentType: 'markdown',
      emitUpdate: false,
    })
    attachments.value = [makeAttachment('att-1', STALE_URL), makeAttachment('att-2', OTHER_URL)]
    const recovery = useAttachmentImageRecovery({ attachments, editor: shallowRef(editor) })

    await recovery.recover(STALE_URL)

    expect(imageSrcs(editor)).toEqual([FRESH_URL, OTHER_URL])
  })
})
