import { shallowRef, type Ref } from 'vue'
import { notesApi, type LinkTargetStatus } from '@/api/notes'
import { resolveWikiLinkTarget, type WikiLinkCandidate } from '@/lib/wikiLinkTarget'

export type WikiLinkStatusMap = Ref<Map<string, LinkTargetStatus>>

/** Пауза перед повторной попыткой после сетевой ошибки (не спамим на каждое нажатие). */
const RETRY_MS = 5000

export interface WikiLinkStatusOptions {
  /** Кандидаты активного канваса (notes store) — для локального резолва. */
  candidates: () => readonly WikiLinkCandidate[]
  /** Идентификатор канваса; null — статусы не запрашиваем. */
  canvasId: () => string | null
}

/**
 * Статусы целей [[wikilink]] для цвета капсул (WikiLinkChip):
 * active — синяя, archived — жёлтая, unavailable — красная.
 *
 * Локально видимая в графе заметка — active без запроса; только
 * нерезолвящиеся цели уходят на POST /notes/link-status одним батчем,
 * результат кэшируется на сессию редактора. Пока статус не известен,
 * капсула остаётся синей — без мигания.
 */
export function useWikiLinkStatuses(options: WikiLinkStatusOptions): {
  statusMap: WikiLinkStatusMap
  sync: (targets: string[]) => void
} {
  const statusMap = shallowRef(new Map<string, LinkTargetStatus>())
  /** Ответы сервера; неудачная попытка откладывается на RETRY_MS. */
  const resolved = new Map<string, LinkTargetStatus>()
  const nextRetryAt = new Map<string, number>()
  const inFlight = new Set<string>()
  let current: string[] = []

  function recompute(): void {
    const map = new Map<string, LinkTargetStatus>()
    for (const target of current) {
      // Неизвестная цель — пока active (синяя), пока сервер не ответит.
      map.set(target, resolved.get(target) ?? 'active')
    }

    const previous = statusMap.value
    if (
      previous.size === map.size &&
      [...map].every(([key, value]) => previous.get(key) === value)
    ) {
      return
    }
    // Новая Map, чтобы shallowRef триггернул перерисовку чипов.
    statusMap.value = map
  }

  function sync(targets: string[]): void {
    // Ключи карты — тримнутые цели: чип читает статус по trim(node.attrs.noteId).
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
        // Локально видимая заметка и так active — сервер не спрашиваем.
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
        // Сбой сети не показываем как «недоступно» — капсулы остаются
        // синими, повтор через RETRY_MS при следующем sync.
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
