/**
 * Archive types (R29): note lifecycle change event type.
 */
import type { Note } from '@/api/types'

/** Successfully completed archive action - client syncs graph/store. */
export type ArchiveChange = { kind: 'restore'; note: Note } | { kind: 'purge'; noteId: string }
