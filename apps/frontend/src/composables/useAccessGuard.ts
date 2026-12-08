import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import type { AccessRole } from '@/api/types'
import { useAuthStore } from '@/stores/auth'
import { useCanvasStore } from '@/stores/canvas'

export type NoteRole = 'owner' | 'editor' | 'viewer' | 'author'

export interface NoteAccessLike {
  authorId?: string
  myRole?: NoteRole
}

export function useAccessGuard(note?: MaybeRefOrGetter<NoteAccessLike | null | undefined>) {
  const auth = useAuthStore()
  const canvasStore = useCanvasStore()

  const userId = computed(() => auth.user?.id ?? null)
  const canvasRole = computed<AccessRole | null>(() => canvasStore.canvas?.access.myRole ?? null)
  const canvasOwnerId = computed(() => canvasStore.canvas?.ownerId ?? null)

  const isOwner = computed(() => canvasRole.value === 'owner')
  const isEditor = computed(() => canvasRole.value === 'editor')
  const isViewer = computed(() => canvasRole.value === 'viewer')
  const hasCanvasAccess = computed(() => canvasRole.value !== null)
  const isCanvasOwnerById = computed(
    () =>
      userId.value !== null && canvasOwnerId.value !== null && userId.value === canvasOwnerId.value
  )

  const canReadCanvas = computed(() => hasCanvasAccess.value)
  const canEditCanvas = computed(() => isOwner.value || isEditor.value)
  const canManageCanvasAccess = computed(() => isOwner.value || isCanvasOwnerById.value)
  const canReadOnly = computed(() => isViewer.value)

  function canEditNote(target?: NoteAccessLike | null): boolean {
    const n = target ?? toValue(note) ?? null
    if (!n) return false
    if (isViewer.value) return false
    if (n.myRole === 'owner' || n.myRole === 'editor' || n.myRole === 'author') return true
    if (n.myRole === 'viewer') return false

    const uid = userId.value
    if (uid && n.authorId && uid === n.authorId) return true
    if (isOwner.value) return true
    if (isEditor.value) return true
    return false
  }

  function canManageNoteVisibility(target?: NoteAccessLike | null): boolean {
    const n = target ?? toValue(note) ?? null
    if (!n) return false
    if (n.myRole === 'owner') return true
    const uid = userId.value
    if (uid && n.authorId && uid === n.authorId) return true
    return isOwner.value || isCanvasOwnerById.value
  }

  function canMoveResizeNode(target?: NoteAccessLike | null): boolean {
    if (isViewer.value) return false
    if (canEditCanvas.value) return true
    const n = target ?? toValue(note) ?? null
    if (!n) return false
    const uid = userId.value
    if (uid && n.authorId && uid === n.authorId) return true
    return false
  }

  const canEditCurrentNote = computed(() => canEditNote())

  return {
    userId,
    canvasRole,
    isOwner,
    isEditor,
    isViewer,
    hasCanvasAccess,
    canReadCanvas,
    canEditCanvas,
    canManageCanvasAccess,
    canReadOnly,
    canEditNote,
    canManageNoteVisibility,
    canMoveResizeNode,
    canEditCurrentNote,
  }
}
