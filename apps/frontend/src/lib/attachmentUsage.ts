/**
 * Связь импортированных вложений с телом заметки (markdown).
 *
 * Вложение попадает в тело как `![alt](src)` (узел image) или `[text](src)`
 * (ссылка). `src` — presigned URL, который переподписывается при каждом
 * запросе (`X-Amz-Signature` меняется), поэтому сравниваем только pathname
 * без query: стабильная часть — ключ `canvases/{cid}/notes/{nid}/{uuid}.{ext}`.
 */

/** pathname URL без query/hash; для относительных путей — сам путь. */
export function attachmentUrlPath(url: string): string {
  const raw = (url ?? '').trim()
  if (raw.length === 0) return ''
  try {
    return new URL(raw, 'http://local.test').pathname
  } catch {
    return raw.split(/[?#]/)[0] ?? ''
  }
}

/** Два URL указывают на один и тот же файл (сравнение без query)? */
export function sameAttachmentUrl(a: string, b: string): boolean {
  const path = attachmentUrlPath(a)
  return path.length > 0 && path === attachmentUrlPath(b)
}

const LINK_DEST_RE = /\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g

/** Дестинации всех markdown-ссылок и картинок `](dest)` в тексте. */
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

/** Вложение используется в теле заметки (вставлено картинкой или ссылкой)? */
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

/**
 * Удаляет из markdown все ссылки и картинки, ведущие на файл `url`.
 * Если совпадений нет — возвращает исходный текст без изменений
 * (чтобы не «замыливать» черновик лишними правками).
 */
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
