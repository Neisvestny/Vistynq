export function attachmentUrlPath(url: string): string {
  const raw = (url ?? '').trim()
  if (raw.length === 0) return ''
  try {
    return new URL(raw, 'http://local.test').pathname
  } catch {
    return raw.split(/[?#]/)[0] ?? ''
  }
}

export function sameAttachmentUrl(a: string, b: string): boolean {
  const path = attachmentUrlPath(a)
  return path.length > 0 && path === attachmentUrlPath(b)
}

const LINK_DEST_RE = /\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g

export function markdownLinkDestinations(bodyMd: string): string[] {
  const destinations: string[] = []
  const re = new RegExp(LINK_DEST_RE.source, 'g')
  let match: RegExpExecArray | null
  while ((match = re.exec(bodyMd)) !== null) {
    const destination = match[1]
    if (destination !== undefined) destinations.push(destination)
  }
  return destinations
}

export function isAttachmentUsed(
  attachment: { url: string },
  bodyMd: string | null | undefined
): boolean {
  const target = attachmentUrlPath(attachment.url)
  if (target.length === 0 || !bodyMd) return false
  return markdownLinkDestinations(bodyMd).some(
    (destination) => attachmentUrlPath(destination) === target
  )
}

const LINK_REMOVE_RE = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g

const LINK_REPLACE_RE = /(\]\(\s*<?)([^)\s>]+)(>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\))/g

/**
 * Заменяет presigned-ссылку на вложение в markdown-destinations (по path —
 * подпись в query может отличаться). Нужно, чтобы синхронизировать baseline
 * после переподписи URL и не помечать заметку изменённой.
 */
export function replaceAttachmentUrl(bodyMd: string, staleUrl: string, freshUrl: string): string {
  const target = attachmentUrlPath(staleUrl)
  if (target.length === 0 || bodyMd.length === 0) return bodyMd

  return bodyMd.replace(LINK_REPLACE_RE, (match, open, destination, close) =>
    attachmentUrlPath(destination) === target ? `${open}${freshUrl}${close}` : match
  )
}

export function removeMarkdownLinksTo(bodyMd: string, url: string): string {
  const target = attachmentUrlPath(url)
  if (target.length === 0) return bodyMd

  let removed = false
  const cleaned = bodyMd.replace(LINK_REMOVE_RE, (match, destination: string) => {
    if (attachmentUrlPath(destination) !== target) return match
    removed = true
    return ''
  })
  return removed ? cleaned.replace(/\n{3,}/g, '\n\n') : bodyMd
}
