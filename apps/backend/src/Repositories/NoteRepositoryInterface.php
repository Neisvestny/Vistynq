<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface NoteRepositoryInterface
{
    /** @return array<string,mixed>|null */
    public function findById(string $id): ?array;


    public function create(string $canvasId, string $authorId, string $title, float $x, float $y, ?int $height = null): string;

    /** @param array<string,mixed> $fields */
    public function update(string $id, array $fields): void;

    public function updateBody(string $id, string $bodyMd): void;


    public function setArchiveState(string $id, bool $archived): void;


    public function hardDelete(string $id): void;

    /** @return list<array<string,mixed>> */
    public function findGraphNotes(string $canvasId, ?string $userId): array;

    /**
     * @param string|null $search
     * @return array{items: list<array<string,mixed>>, total: int}
     */
    public function findNotRelevant(string $canvasId, string $userId, int $limit, int $offset, ?string $search = null): array;

    /** @return array{items: list<array<string,mixed>>, total: int} */
    public function findDeleted(string $canvasId, string $userId, int $limit, int $offset): array;

    /** @return array{items: list<array<string,mixed>>, total: int} */
    public function search(string $canvasId, ?string $userId, string $q, int $limit, int $offset): array;

    /**
     * @param list<string> $ids
     * @return list<string>
     */
    public function findVisibleIdsInCanvas(string $canvasId, array $ids): array;

    /**
     * @param list<string> $titles
     * @return array<string, string>
     */
    public function findVisibleByLowerTitles(string $canvasId, array $titles): array;

    /**
     * @param list<string> $ids
     * @param list<string> $titles
     * @return list<array<string,mixed>>
     */
    public function findVisibleLinkTargets(string $canvasId, ?string $userId, array $ids, array $titles): array;


    public function setVisibility(string $noteId, string $visibility): void;

    /**
     * @param list<string> $ids
     * @return list<string>
     */
    public function findPublicIdsInCanvas(string $canvasId, array $ids): array;

    /**
     * @param list<string> $titles
     * @return array<string, string>
     */
    public function findPublicByLowerTitles(string $canvasId, array $titles): array;

    /** @return list<array<string,mixed>> */
    public function findTags(string $noteId): array;

    /** @param list<mixed> $tagIds */
    public function syncTags(string $noteId, array $tagIds): void;
}
