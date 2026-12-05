<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

/**
 * Contract of IndirectLinkRepository (roadmap R17): outgoing wikilinks
 * ([[Заголовок]]-цели) of source notes.
 */
interface IndirectLinkRepositoryInterface
{
    public function deleteForSource(string $fromNoteId): void;

    public function insert(string $fromNoteId, ?string $toNoteId, string $rawTarget, bool $resolved): void;

    /**
     * Permanent delete of a target: remove every wikilink pointing at it
     * (including legacy rows detached via deleted_target_id). Called in the
     * same transaction as the note hard delete.
     */
    public function deleteReferencesTo(string $toNoteId): void;

    /**
     * Outgoing wikilinks of the given source notes. Only resolved links whose
     * target row still exists are meaningful; GraphService drops the rest.
     *
     * @param list<string> $fromNoteIds
     *
     * @return list<array<string,mixed>>
     */
    public function findEdgesBySource(array $fromNoteIds): array;
}
