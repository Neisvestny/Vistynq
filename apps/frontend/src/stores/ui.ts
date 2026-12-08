import { ref } from 'vue'
import { defineStore } from 'pinia'
import { detectLocale, isAppLocale, setI18nLocale, type AppLocale } from '@/i18n'

export type NoteEditorSide = 'left' | 'right'

export const NOTE_EDITOR_SIDE_KEY = 'vistynq:note-editor-side'

function readNoteEditorSide(): NoteEditorSide {
  try {
    const value = globalThis.localStorage?.getItem(NOTE_EDITOR_SIDE_KEY)
    return value === 'left' || value === 'right' ? value : 'right'
  } catch {
    return 'right'
  }
}

function writeNoteEditorSide(side: NoteEditorSide): void {
  try {
    globalThis.localStorage?.setItem(NOTE_EDITOR_SIDE_KEY, side)
  } catch {}
}

export const useUiStore = defineStore('ui', () => {
  const noteEditorSide = ref<NoteEditorSide>(readNoteEditorSide())
  const locale = ref<AppLocale>(detectLocale())

  function setNoteEditorSide(side: NoteEditorSide): void {
    if (noteEditorSide.value === side) return
    noteEditorSide.value = side
    writeNoteEditorSide(side)
  }

  function toggleNoteEditorSide(): void {
    setNoteEditorSide(noteEditorSide.value === 'right' ? 'left' : 'right')
  }

  function setLocale(next: AppLocale): void {
    if (!isAppLocale(next) || locale.value === next) return
    locale.value = next
    setI18nLocale(next)
  }

  setI18nLocale(locale.value)

  return {
    noteEditorSide,
    locale,
    setNoteEditorSide,
    toggleNoteEditorSide,
    setLocale,
  }
})
