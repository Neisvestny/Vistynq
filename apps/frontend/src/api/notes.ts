import { request, type UploadProgress } from './http'
import type { Note, NoteDetail } from './types'

/** Статус цели [[wikilink]] для цвета капсулы в редакторе. */
export type LinkTargetStatus = 'active' | 'archived' | 'unavailable'

export interface LinkStatusResponse {
  statuses: Record<string, LinkTargetStatus>
  /** Цель => id найденной заметки (null — не найдена/не видна). */
  ids: Record<string, string | null>
}

export interface CreateNotePayload {
  title?: string
  x?: number
  y?: number
  /** Fixed height in px (40..400); omitted = auto height by content. */
  height?: number
}

export interface CreateNoteFromTextPayload {
  file: File
  title?: string
  x?: number
  y?: number
  /** Fixed height in px (40..400); omitted = auto height by content. */
  height?: number
  onUploadProgress?: (progress: UploadProgress) => void
}

export interface UpdateNoteManifestPayload {
  title?: string
  importance?: number
  tagIds?: string[]
}

export interface UpdateNoteBodyPayload {
  bodyMd: string
}

export const notesApi = {
  /** Sozdat zametku na kanvase (≥editor kanvasa). */
  create(canvasId: string, payload: CreateNotePayload = {}): Promise<Note> {
    return request<Note>(`/canvases/${canvasId}/notes`, { method: 'POST', body: payload })
  },

  /** Import .md/.txt (≤1 MB) kak novoy zametki. */
  createFromText(canvasId: string, payload: CreateNoteFromTextPayload): Promise<Note> {
    const form = new FormData()
    form.append('file', payload.file)
    if (payload.title !== undefined) form.append('title', payload.title)
    if (payload.x !== undefined) form.append('x', String(payload.x))
    if (payload.y !== undefined) form.append('y', String(payload.y))
    if (payload.height !== undefined) form.append('height', String(payload.height))
    return request<Note>(`/canvases/${canvasId}/notes/from-text`, {
      method: 'POST',
      body: form,
      onUploadProgress: payload.onUploadProgress,
    })
  },

  /** Zametka s telom i moey rolyu. */
  get(id: string): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${id}`)
  },

  /** Obnovit manifest (zagolovok, vazhnost, tegi). */
  updateManifest(id: string, payload: UpdateNoteManifestPayload): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${id}`, { method: 'PATCH', body: payload })
  },

  /** Sokhranit markdown-telo (server pereparsit [[wikilinks]]). */
  updateBody(id: string, payload: UpdateNoteBodyPayload): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${id}/body`, { method: 'PUT', body: payload })
  },

  /** Perenesti zametku v arkhiv (dannye i svyazi sokhranyayutsya). */
  archive(id: string): Promise<Note> {
    return request<Note>(`/notes/${id}/archive`, { method: 'POST' })
  },

  /** Udalit aktivnuyu zametku navsegda (bez arkhiva). */
  remove(id: string): Promise<void> {
    return request<void>(`/notes/${id}`, { method: 'DELETE' })
  },

  /** Vosstanovit iz arkhiva so vsemi dannymi i svyazyami. */
  restore(id: string): Promise<Note> {
    return request<Note>(`/notes/${id}/restore`, { method: 'POST' })
  },

  /** Steret arkhivnuyu zametku navsegda (nevozmozhno vosstanovit). */
  purge(id: string): Promise<void> {
    return request<void>(`/notes/${id}/purge`, { method: 'DELETE' })
  },

  /** Статусы целей [[wikilink]] для цвета капсул (active|archived|unavailable). */
  linkStatuses(canvasId: string, targets: string[]): Promise<Record<string, LinkTargetStatus>> {
    return notesApi.resolveLinkTargets(canvasId, targets).then((result) => result.statuses)
  },

  /**
   * Резолв сырых целей [[wikilink]] (uuid или заголовок) на сервере —
   * включая заметки в архиве, которых нет в графе канваса.
   * ids: цель => id заметки либо null (не найдена/не видна).
   */
  resolveLinkTargets(
    canvasId: string,
    targets: string[]
  ): Promise<Pick<LinkStatusResponse, 'statuses' | 'ids'>> {
    return request<LinkStatusResponse>('/notes/link-status', {
      method: 'POST',
      body: { canvasId, targets },
    }).then(({ statuses, ids }) => ({ statuses, ids: ids ?? {} }))
  },
}
