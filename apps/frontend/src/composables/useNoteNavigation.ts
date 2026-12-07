/**
 * История переходов по ссылкам внутри попапа редактора заметки.
 *
 * Стек заполняется при переходе вперёд (по [[wikilink]]), «назад» снимает
 * верхний элемент. Сбрасывается при закрытии попапа — при следующем
 * открытии последовательность переходов начинается заново.
 */
import { computed, ref, type Ref } from 'vue'

export interface NoteNavigation {
  history: Ref<string[]>
  canGoBack: Ref<boolean>
  push: (noteId: string) => void
  /** Снимает и возвращает предыдущую заметку; null — истории нет. */
  back: () => string | null
  reset: () => void
}

export function useNoteNavigation(): NoteNavigation {
  const history = ref<string[]>([])
  const canGoBack = computed(() => history.value.length > 0)

  function push(noteId: string): void {
    if (noteId.trim().length === 0) return
    history.value = [...history.value, noteId]
  }

  function back(): string | null {
    if (history.value.length === 0) return null
    const next = history.value.slice(0, -1)
    const target = history.value[history.value.length - 1] ?? null
    history.value = next
    return target
  }

  function reset(): void {
    history.value = []
  }

  return { history, canGoBack, push, back, reset }
}
