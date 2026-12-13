import type { Ref } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { attachmentsApi } from '@/api/attachments'
import type { Attachment } from '@/api/types'
import { attachmentUrlPath } from '@/lib/attachmentUsage'

export interface AttachmentImageRecoveryOptions {
  /** Список вложений заметки — по нему находится id для переподписи. */
  attachments: Ref<Attachment[]>
  /** Редактор, чьи image-узлы нужно переписать на свежий src. */
  editor: Ref<Editor | null>
  /**
   * Вызывается после успешной переподписи: `staleUrl` — то, что было в src,
   * `freshUrl` — свежий presigned URL. Здесь синхронизируется baseline, чтобы
   * заметка не пометилась изменённой.
   */
  onRefreshed?: (staleUrl: string, freshUrl: string) => void
}

/**
 * Восстановление картинок с истёкшим presigned-URL (403 → браузер показывает
 * alt-текст вместо изображения). Один путь переподписывается максимум один раз
 * за жизнь компонента, поэтому повторные ошибки не уходят в цикл запросов.
 */
export function useAttachmentImageRecovery(options: AttachmentImageRecoveryOptions) {
  const refreshedPaths = new Set<string>()

  async function recover(src: string): Promise<void> {
    const target = attachmentUrlPath(src)
    if (target.length === 0 || refreshedPaths.has(target)) return

    const attachment = options.attachments.value.find(
      (candidate) => attachmentUrlPath(candidate.url) === target
    )
    if (!attachment) return

    refreshedPaths.add(target)
    try {
      const refreshed = await attachmentsApi.getUrl(attachment.id)
      patchImageSrc(options.editor.value, target, refreshed.url)
      options.onRefreshed?.(src, refreshed.url)
    } catch {
      // свежую ссылку получить не удалось — путь уже помечен, повтора не будет
    }
  }

  function reset(): void {
    refreshedPaths.clear()
  }

  return { recover, reset }
}

/** Переписывает src у всех image-узлов редактора, чей path совпал с `target`. */
function patchImageSrc(editor: Editor | null, target: string, freshUrl: string): void {
  if (!editor || editor.isDestroyed) return

  const { state, view } = editor
  const tr = state.tr
  let changed = false

  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'image') return
    if (attachmentUrlPath(String(node.attrs.src ?? '')) !== target) return
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: freshUrl })
    changed = true
  })

  if (changed) view.dispatch(tr)
}
