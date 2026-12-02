/**
 * Мои приглашения (docs/openapi.yaml tag: invitations).
 */
import { request } from './http'
import type { AcceptInvitationResult, Invitation } from './types'

export const invitationsApi = {
  /** Pending-приглашения текущего пользователя. */
  list(): Promise<Invitation[]> {
    return request<Invitation[]>('/invitations')
  },

  /** Принять приглашение: доступ выдаётся сразу. */
  accept(id: string): Promise<AcceptInvitationResult> {
    return request<AcceptInvitationResult>(`/invitations/${id}/accept`, { method: 'POST' })
  },

  /** Отклонить приглашение. */
  decline(id: string): Promise<void> {
    return request<void>(`/invitations/${id}/decline`, { method: 'POST' })
  },
}
