<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface IndirectLinkRepositoryInterface
{
    public function deleteForSource(string $fromNoteId): void;

    public function insert(string $fromNoteId, ?string $toNoteId, string $rawTarget, bool $resolved): void;


    public function deleteReferencesTo(string $toNoteId): void;

    /**
     * @param list<string> $fromNoteIds
     * @return list<array<string,mixed>>
     */
    public function findEdgesBySource(array $fromNoteIds): array;
}
