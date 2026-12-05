<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

/**
 * Legacy contract of DeletedNoteRepository: tombstones of purged notes.
 * Not written by the current lifecycle anymore (migration 0011); the table
 * is kept for compatibility and will be dropped separately.
 */
interface DeletedNoteRepositoryInterface
{
    /**
     * Legacy tombstone row. No longer created by NoteService.
     */
    public function create(string $noteId, ?string $canvasId, string $title, ?string $deletedBy): void;

    /**
     * @return array<string,mixed>|null
     */
    public function findByNoteId(string $noteId): ?array;

    /**
     * @return list<array<string,mixed>>
     */
    public function findByCanvas(string $canvasId): array;

    public function delete(string $noteId): void;

    /**
     * Tombstones of a canvas that is being hard-deleted.
     */
    public function deleteForCanvas(string $canvasId): void;
}
