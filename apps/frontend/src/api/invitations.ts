import { request } from './http'
import type { AcceptInvitationResult, Invitation } from './types'

export const invitationsApi = {
  list(): Promise<Invitation[]> {
    return request<Invitation[]>('/invitations')
  },

  accept(id: string): Promise<AcceptInvitationResult> {
    return request<AcceptInvitationResult>(`/invitations/${id}/accept`, { method: 'POST' })
  },

  decline(id: string): Promise<void> {
    return request<void>(`/invitations/${id}/decline`, { method: 'POST' })
  },
}
