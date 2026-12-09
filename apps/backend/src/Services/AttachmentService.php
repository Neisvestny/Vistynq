<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Throwable;
use Vistynq\Models\Attachment;
use Vistynq\Repositories\AttachmentRepositoryInterface;
use Vistynq\Services\Storage\StorageService;
use Vistynq\Services\Storage\UploadValidator;
use Vistynq\Support\ApiException;
use Vistynq\Support\Uuid;

final class AttachmentService
{
    public function __construct(
        private readonly AttachmentRepositoryInterface $attachments,
        private readonly AccessService $access,
        private readonly StorageService $storage,
    ) {
    }

    /**
     * @param array<string, mixed>|null $file
     * @return array<string, mixed> Attachment (docs/openapi.yaml)
     */
    public function uploadToNote(string $noteId, string $userId, ?array $file): array
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteEdit($noteId, $userId);
        if (($ctx['note']['deleted_at'] ?? null) !== null) {
            throw ApiException::notFound();
        }

        $data = UploadValidator::inspect($file);
        $canvasId = (string) $ctx['note']['canvas_id'];
        $key = sprintf('canvases/%s/notes/%s/%s.%s', $canvasId, $noteId, Uuid::v4(), $data->extension);

        $this->storage->put($key, $data->tmpPath, $data->mime);

        try {
            $row = $this->attachments->insert(
                $userId,
                $noteId,
                $data->kind,
                $key,
                $data->originalName,
                $data->mime,
                $data->size,
                $data->width,
                $data->height,
            );
        } catch (Throwable $e) {

            $this->storage->deleteQuietly([$key]);
            throw $e;
        }

        return Attachment::fromRow($row)->toArray($this->storage->url($key)['url']);
    }

    /** @return array{url: string, expiresIn: int} */
    public function url(string $attachmentId, string $userId): array
    {
        $row = $this->attachments->findById($attachmentId);
        if ($row === null) {
            throw ApiException::notFound();
        }

        $noteId = $row['note_id'] !== null ? (string) $row['note_id'] : null;
        if ($noteId === null) {


            if ((string) $row['uploader_id'] !== $userId) {
                throw ApiException::notFound();
            }
        } else {
            $ctx = $this->access->getNoteContext($noteId, $userId);
            if (($ctx['note']['deleted_at'] ?? null) !== null) {

                throw ApiException::notFound();
            }
        }

        return $this->storage->url((string) $row['s3_key']);
    }


    public function delete(string $attachmentId, string $userId): void
    {
        $row = $this->attachments->findById($attachmentId);
        if ($row === null || $row['note_id'] === null) {

            throw ApiException::notFound();
        }

        $ctx = $this->access->requireNoteEdit((string) $row['note_id'], $userId);
        if (($ctx['note']['deleted_at'] ?? null) !== null) {
            throw ApiException::notFound();
        }

        $this->attachments->delete($attachmentId);


        $this->storage->deleteQuietly([(string) $row['s3_key']]);
    }
}
