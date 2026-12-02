/**
 * Входящие приглашения для дашборда (docs/architecture.md §stores, R16).
 * Доступ выдаётся только после явного accept.
 */
import { ref } from 'vue'
import { defineStore } from 'pinia'
import { invitationsApi } from '@/api/invitations'
import type { AcceptInvitationResult, Invitation } from '@/api/types'

export const useInvitationsStore = defineStore('invitations', () => {
  const items = ref<Invitation[]>([])
  const loading = ref(true)
  const loadFailed = ref(false)
  const busyId = ref<string | null>(null)

  let loadSequence = 0

  async function load(): Promise<void> {
    const sequence = ++loadSequence
    loading.value = true
    loadFailed.value = false
    try {
      const data = await invitationsApi.list()
      if (sequence !== loadSequence) return
      items.value = data
    } catch {
      if (sequence === loadSequence) loadFailed.value = true
    } finally {
      if (sequence === loadSequence) loading.value = false
    }
  }

  /**
   * Принимает приглашение. Ошибка НЕ глотается — DashboardPage показывает тост.
   */
  async function accept(id: string): Promise<AcceptInvitationResult> {
    if (busyId.value) throw new Error('invitation action already in progress')
    busyId.value = id
    try {
      const result = await invitationsApi.accept(id)
      items.value = items.value.filter((invitation) => invitation.id !== id)
      return result
    } finally {
      busyId.value = null
    }
  }

  /**
   * Отклоняет приглашение. Ошибка НЕ глотается — DashboardPage показывает тост.
   */
  async function decline(id: string): Promise<void> {
    if (busyId.value) return
    busyId.value = id
    try {
      await invitationsApi.decline(id)
      items.value = items.value.filter((invitation) => invitation.id !== id)
    } finally {
      busyId.value = null
    }
  }

  function reset(): void {
    items.value = []
    loading.value = true
    loadFailed.value = false
    busyId.value = null
  }

  return {
    items,
    loading,
    loadFailed,
    busyId,
    load,
    accept,
    decline,
    reset,
  }
})
