import { request, type UploadProgress } from './http'
import type { Note, NoteDetail } from './types'

export type LinkTargetStatus = 'active' | 'archived' | 'unavailable'

export interface LinkStatusResponse {
  statuses: Record<string, LinkTargetStatus>
  ids: Record<string, string | null>
}

export interface CreateNotePayload {
  title?: string
  x?: number
  y?: number
  height?: number
}

export interface CreateNoteFromTextPayload {
  file: File
  title?: string
  x?: number
  y?: number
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
  create(canvasId: string, payload: CreateNotePayload = {}): Promise<Note> {
    return request<Note>(`/canvases/${canvasId}/notes`, { method: 'POST', body: payload })
  },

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

  get(id: string): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${id}`)
  },

  updateManifest(id: string, payload: UpdateNoteManifestPayload): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${id}`, { method: 'PATCH', body: payload })
  },

  updateBody(id: string, payload: UpdateNoteBodyPayload): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${id}/body`, { method: 'PUT', body: payload })
  },

  archive(id: string): Promise<Note> {
    return request<Note>(`/notes/${id}/archive`, { method: 'POST' })
  },

  remove(id: string): Promise<void> {
    return request<void>(`/notes/${id}`, { method: 'DELETE' })
  },

  restore(id: string): Promise<Note> {
    return request<Note>(`/notes/${id}/restore`, { method: 'POST' })
  },

  purge(id: string): Promise<void> {
    return request<void>(`/notes/${id}/purge`, { method: 'DELETE' })
  },

  linkStatuses(canvasId: string, targets: string[]): Promise<Record<string, LinkTargetStatus>> {
    return notesApi.resolveLinkTargets(canvasId, targets).then((result) => result.statuses)
  },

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
