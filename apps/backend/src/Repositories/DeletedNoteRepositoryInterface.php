<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface DeletedNoteRepositoryInterface
{
    public function create(string $noteId, ?string $canvasId, string $title, ?string $deletedBy): void;

    /** @return array<string,mixed>|null */
    public function findByNoteId(string $noteId): ?array;

    /** @return list<array<string,mixed>> */
    public function findByCanvas(string $canvasId): array;

    public function delete(string $noteId): void;


    public function deleteForCanvas(string $canvasId): void;
}
