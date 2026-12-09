<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface AttachmentRepositoryInterface
{
    /** @return array<string, mixed> */
    public function insert(
        string $uploaderId,
        ?string $noteId,
        string $kind,
        string $s3Key,
        string $filename,
        string $mime,
        int $sizeBytes,
        ?int $width,
        ?int $height,
    ): array;

    /** @return array<string, mixed>|null */
    public function findById(string $id): ?array;

    public function delete(string $id): void;


    public function deleteByNoteId(string $noteId): void;


    public function deleteByCanvasId(string $canvasId): void;

    /** @return list<string> */
    public function s3KeysByNoteId(string $noteId): array;

    /** @return list<string> */
    public function s3KeysByCanvasId(string $canvasId): array;

    /** @return list<array<string, mixed>> */
    public function findByNoteId(string $noteId): array;
}
