import type { Note } from '@/api/types'

export type ArchiveChange = { kind: 'restore'; note: Note } | { kind: 'purge'; noteId: string }
