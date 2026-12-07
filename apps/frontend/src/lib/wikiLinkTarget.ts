/**
 * Резолв цели [[wikilink]] при клике и правила жеста открытия заметки.
 *
 * Семантика резолва повторяет бэкенд (LinkParserService::resolve): цель,
 * похожая на uuid, ищется только по id (без учёта регистра), остальные —
 * только по заголовку заметки (без учёта регистра). Кандидаты — видимые
 * заметки активного канваса (notes store).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface WikiLinkNodeLike {
  type?: { name?: string } | null
  attrs?: Record<string, unknown> | null
}

export interface WikiLinkClickLike {
  ctrlKey: boolean
  metaKey: boolean
}

/**
 * Нота узла wikiLink + жест: в редактировании — только Ctrl/Cmd+клик,
 * в read-only (editable=false) — обычный клик.
 * Возвращает noteId цели либо null, если открывать нечего.
 */
export function wikiLinkOpenTarget(
  node: WikiLinkNodeLike | null | undefined,
  event: WikiLinkClickLike,
  editable: boolean
): string | null {
  if (node?.type?.name !== 'wikiLink') return null
  if (editable && !event.ctrlKey && !event.metaKey) return null
  const raw = node.attrs?.noteId
  const noteId = typeof raw === 'string' ? raw.trim() : ''
  return noteId.length > 0 ? noteId : null
}

export interface WikiLinkCandidate {
  id: string
  title?: string | null
}

/** rawTarget (uuid или заголовок) → id заметки канваса либо null. */
export function resolveWikiLinkTarget(
  candidates: readonly WikiLinkCandidate[],
  rawTarget: string
): string | null {
  const raw = rawTarget.trim()
  if (raw.length === 0) return null

  if (UUID_RE.test(raw)) {
    const needle = raw.toLowerCase()
    return candidates.find((note) => note.id.trim().toLowerCase() === needle)?.id ?? null
  }

  const needle = raw.toLowerCase()
  return candidates.find((note) => (note.title ?? '').trim().toLowerCase() === needle)?.id ?? null
}
