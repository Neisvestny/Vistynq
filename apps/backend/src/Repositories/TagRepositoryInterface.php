<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface TagRepositoryInterface
{
    /** @return array<string,mixed>|null */
    public function findById(string $id): ?array;

    /**
     * @param list<string> $ids
     * @return list<array<string,mixed>>
     */
    public function findManyByIds(array $ids): array;

    /** @return list<array<string,mixed>> */
    public function findCanvasTags(string $canvasId): array;

    /** @return array<string, mixed> */
    public function create(string $canvasId, string $name, string $color): array;

    /**
     * @param array<string, string> $fields
     * @return array<string, mixed>|null
     */
    public function update(string $id, array $fields): ?array;


    public function delete(string $id): void;

    /** @return array<string, list<string>> */
    public function findNoteTagNames(string $canvasId): array;
}
