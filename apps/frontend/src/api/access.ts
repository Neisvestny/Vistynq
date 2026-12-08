import { request } from './http'
import type {
  AccessEntry,
  AccessLevel,
  CanvasAccessLevelResult,
  InviteRequest,
  InviteResult,
  NoteVisibility,
  RoleRequest,
} from './types'

export const accessApi = {
  listCanvasAccess(canvasId: string): Promise<AccessEntry[]> {
    return request<AccessEntry[]>(`/canvases/${canvasId}/access`)
  },

  setCanvasAccessLevel(canvasId: string, level: AccessLevel): Promise<CanvasAccessLevelResult> {
    return request<CanvasAccessLevelResult>(`/canvases/${canvasId}/access-level`, {
      method: 'PUT',
      body: { level },
    })
  },

  inviteToCanvas(canvasId: string, payload: InviteRequest): Promise<InviteResult> {
    return request<InviteResult>(`/canvases/${canvasId}/access/invite`, {
      method: 'POST',
      body: payload,
    })
  },

  updateCanvasRole(canvasId: string, userId: string, payload: RoleRequest): Promise<void> {
    return request<void>(`/canvases/${canvasId}/access/${userId}`, {
      method: 'PATCH',
      body: payload,
    })
  },

  revokeCanvasAccess(canvasId: string, userId: string): Promise<void> {
    return request<void>(`/canvases/${canvasId}/access/${userId}`, { method: 'DELETE' })
  },

  revokeCanvasInvitation(canvasId: string, invitationId: string): Promise<void> {
    return request<void>(`/canvases/${canvasId}/invitations/${invitationId}`, { method: 'DELETE' })
  },

  setNoteVisibility(
    noteId: string,
    visibility: NoteVisibility
  ): Promise<{ visibility: NoteVisibility }> {
    return request<{ visibility: NoteVisibility }>(`/notes/${noteId}/visibility`, {
      method: 'PUT',
      body: { visibility },
    })
  },
}
