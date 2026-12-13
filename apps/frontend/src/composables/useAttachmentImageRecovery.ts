import type { Ref } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { attachmentsApi } from '@/api/attachments'
import type { Attachment } from '@/api/types'
import { attachmentUrlPath } from '@/lib/attachmentUsage'

export interface AttachmentImageRecoveryOptions {
  attachments: Ref<Attachment[]>
  editor: Ref<Editor | null>
  onRefreshed?: (staleUrl: string, freshUrl: string) => void
}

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
    } catch {}
  }

  function reset(): void {
    refreshedPaths.clear()
  }

  return { recover, reset }
}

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
