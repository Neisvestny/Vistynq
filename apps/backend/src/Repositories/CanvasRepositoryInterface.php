<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface CanvasRepositoryInterface
{
    /** @return array<string,mixed>|null */
    public function findById(string $id): ?array;

    /** @return array{items: list<array<string,mixed>>, total: int} */
    public function findForUser(string $userId, int $limit, int $offset): array;

    /** @return array<string,mixed> */
    public function create(string $ownerId, string $title): array;

    /** @param array<string,mixed> $fields */
    public function update(string $id, array $fields): void;


    public function delete(string $id): void;


    public function findCanvasAccess(string $canvasId, string $userId): ?string;

    /** @return array<string,mixed>|null */
    public function findByPublicSlug(string $slug): ?array;


    public function setAccessLevel(string $canvasId, string $level, ?string $publicSlug): void;
}
