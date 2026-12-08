import { shallowRef, type Ref } from 'vue'
import { notesApi, type LinkTargetStatus } from '@/api/notes'
import { resolveWikiLinkTarget, type WikiLinkCandidate } from '@/lib/wikiLinkTarget'

export type WikiLinkStatusMap = Ref<Map<string, LinkTargetStatus>>

const RETRY_MS = 5000

export interface WikiLinkStatusOptions {
  candidates: () => readonly WikiLinkCandidate[]
  canvasId: () => string | null
}

export function useWikiLinkStatuses(options: WikiLinkStatusOptions): {
  statusMap: WikiLinkStatusMap
  sync: (targets: string[]) => void
} {
  const statusMap = shallowRef(new Map<string, LinkTargetStatus>())
  const resolved = new Map<string, LinkTargetStatus>()
  const nextRetryAt = new Map<string, number>()
  const inFlight = new Set<string>()
  let current: string[] = []

  function recompute(): void {
    const map = new Map<string, LinkTargetStatus>()
    for (const target of current) {
      map.set(target, resolved.get(target) ?? 'active')
    }

    const previous = statusMap.value
    if (
      previous.size === map.size &&
      [...map].every(([key, value]) => previous.get(key) === value)
    ) {
      return
    }
    statusMap.value = map
  }

  function sync(targets: string[]): void {
    current = [
      ...new Set(targets.map((target) => target.trim()).filter((target) => target.length > 0)),
    ]
    recompute()

    const canvasId = options.canvasId()
    if (canvasId === null) {
      return
    }

    const now = Date.now()
    const missing = current.filter(
      (target) =>
        !resolved.has(target) &&
        !inFlight.has(target) &&
        (nextRetryAt.get(target) ?? 0) <= now &&
        resolveWikiLinkTarget(options.candidates(), target) === null
    )
    if (missing.length === 0) {
      return
    }
    for (const target of missing) {
      inFlight.add(target)
    }

    notesApi
      .linkStatuses(canvasId, missing)
      .then((statuses) => {
        for (const target of missing) {
          resolved.set(target, statuses[target] ?? 'unavailable')
        }
      })
      .catch(() => {
        const retryAt = Date.now() + RETRY_MS
        for (const target of missing) {
          nextRetryAt.set(target, retryAt)
        }
      })
      .finally(() => {
        for (const target of missing) {
          inFlight.delete(target)
        }
        recompute()
      })
  }

  return { statusMap, sync }
}
