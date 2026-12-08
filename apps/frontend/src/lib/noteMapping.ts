import type { GraphNode, Note, NoteDetail, Tag } from '@/api/types'
import { tGlobal } from '@/i18n'

export function clampImportance(value: number | undefined): number {
  if (!Number.isFinite(value) || value === undefined) return 3
  return Math.min(5, Math.max(1, Math.round(value)))
}

export function tagIdsToNames(tagIds: string[] | undefined, tags: Tag[]): string[] {
  if (!tagIds?.length) return []
  const byId = new Map(tags.map((tag) => [tag.id, tag.name]))

  return Array.from(
    new Set(tagIds.map((id) => byId.get(id)).filter((name): name is string => Boolean(name)))
  )
}

export function noteToGraphNode(
  note: Pick<
    Note,
    | 'id'
    | 'title'
    | 'importance'
    | 'isRelevant'
    | 'visibility'
    | 'x'
    | 'y'
    | 'width'
    | 'height'
    | 'deletedAt'
    | 'authorId'
    | 'tagIds'
  >,
  tags: Tag[] = [],
  fallbackAuthorId = ''
): GraphNode {
  return {
    id: note.id,
    title: note.title || tGlobal('note.untitled'),
    importance: clampImportance(note.importance),
    isRelevant: note.isRelevant,
    visibility: note.visibility ?? 'public',
    x: note.x,
    y: note.y,
    width: note.width || 220,
    height: note.height ?? null,
    deletedAt: note.deletedAt ?? null,
    tags: tagIdsToNames(note.tagIds, tags),
    authorId: note.authorId || fallbackAuthorId,
  }
}

export function noteDetailToGraphNode(
  detail: NoteDetail,
  existing: GraphNode | undefined,
  tags: Tag[]
): GraphNode {
  const base = noteToGraphNode(detail, tags, existing?.authorId)

  return {
    ...base,
    x: Number.isFinite(detail.x) ? detail.x : (existing?.x ?? 0),
    y: Number.isFinite(detail.y) ? detail.y : (existing?.y ?? 0),
    width: detail.width > 0 ? detail.width : (existing?.width ?? 220),
    height: detail.height != null && detail.height > 0 ? detail.height : (existing?.height ?? null),
    authorId: detail.authorId || existing?.authorId || '',
    tags: detail.tagIds ? base.tags : (existing?.tags ?? []),
  }
}
