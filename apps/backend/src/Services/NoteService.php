<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Models\Attachment;
use Vistynq\Models\Note;
use Vistynq\Repositories\AttachmentRepositoryInterface;
use Vistynq\Repositories\IndirectLinkRepositoryInterface;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Repositories\TagRepositoryInterface;
use Vistynq\Services\Storage\StorageService;
use Vistynq\Support\ApiException;
use Vistynq\Support\Database;
use Vistynq\Support\Validator;

/**
 * Жизненный цикл заметки (docs/api.md §Заметки, docs/ROADMAP.md R12).
 *
 * Права: манифест/тело/архивация/удаление — редактор* (requireNoteEdit),
 * позиции — ≥editor канваса (requireCanvasEdit), восстановление/стирание из
 * архива — ≥editor канваса либо автор (requireNoteManage). Все мутации требуют
 * верифицированного email. Архивная заметка остаётся редактируемой: она
 * открывается из диалога архива и сохраняется до восстановления.
 */
final class NoteService
{
    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly TagRepositoryInterface $tags,
        private readonly IndirectLinkRepositoryInterface $indirectLinks,
        private readonly AccessService $access,
        private readonly LinkParserService $parser,
        private readonly Database $db,
        private readonly AttachmentRepositoryInterface $attachments,
        private readonly StorageService $storage,
    ) {
    }

    /**
     * @param array<string, mixed> $data {title?, x?, y?, height?}
     *
     * @return array<string, mixed> Note (docs/openapi.yaml)
     */
    public function create(string $canvasId, string $userId, array $data): array
    {
        $this->access->assertVerified($userId);
        $this->access->requireCanvasEdit($canvasId, $userId);

        Validator::assert($data, [
            'title' => 'string|maxLength:200',
            'x' => 'numeric',
            'y' => 'numeric',
            'height' => 'int|min:40|max:400',
        ]);

        $title = isset($data['title']) && is_string($data['title']) ? trim($data['title']) : '';
        if ($title === '') {
            $title = 'Без названия';
        }

        $id = $this->notes->create(
            $canvasId,
            $userId,
            $title,
            self::numericField($data, 'x') ?? 0.0,
            self::numericField($data, 'y') ?? 0.0,
            self::intField($data, 'height'),
        );

        $row = $this->notes->findById($id);
        if ($row === null) {
            throw ApiException::notFound();
        }

        return Note::fromRow($row, [])->toArray();
    }

    /**
     * POST /canvases/{id}/notes/from-text: импорт .md/.txt (docs/api.md).
     * Порядок: права (403/404/403), затем файл (422/415/413); тело файла
     * становится bodyMd и парсится на wikilinks той же транзакцией, что и
     * запись тела, чтобы не остались ни заметка без линков, ни линки без
     * тела.
     *
     * @param array<string, mixed> $fields поля title?, x?, y?, height? из multipart
     * @param array<string, mixed>|null $file $_FILES['file']
     *
     * @return array<string, mixed> Note (docs/openapi.yaml)
     */
    public function createFromText(string $canvasId, string $userId, array $fields, ?array $file): array
    {
        $this->access->assertVerified($userId);
        $this->access->requireCanvasEdit($canvasId, $userId);

        // 422 нет файла → 415 не .md/.txt → 413 больше 1 МБ
        $extension = self::importExtension($file);
        if (!in_array($extension, ['md', 'txt'], true)) {
            throw ApiException::make(
                415,
                'UNSUPPORTED_MEDIA_TYPE',
                'Поддерживаются только файлы .md и .txt',
            );
        }
        $bodyMd = self::importBody($file);

        Validator::assert($fields, [
            'title' => 'string|maxLength:200',
            'x' => 'numeric',
            'y' => 'numeric',
            'height' => 'int|min:40|max:400',
        ]);

        $title = self::importTitle($fields, (string) ($file['name'] ?? ''));
        $id = $this->notes->create(
            $canvasId,
            $userId,
            $title,
            self::numericField($fields, 'x') ?? 0.0,
            self::numericField($fields, 'y') ?? 0.0,
            self::intField($fields, 'height'),
        );

        $this->db->transaction(function () use ($id, $canvasId, $bodyMd): void {
            $this->notes->updateBody($id, $bodyMd);
            $this->parser->parseAndStore($canvasId, $id, $bodyMd);
        });

        $row = $this->notes->findById($id);
        if ($row === null) {
            throw ApiException::notFound();
        }

        return Note::fromRow($row, [])->toArray();
    }

    /**
     * @return array<string, mixed> NoteDetail (docs/openapi.yaml)
     */
    public function get(string $noteId, ?string $userId): array
    {
        $ctx = $this->access->getNoteContext($noteId, $userId);

        return Note::fromRow($ctx['note'], $this->tagIds($noteId))->toDetailArray(
            (string) $ctx['note']['body_md'],
            $this->access->describeNoteRole($ctx),
            $this->attachmentPayloads($noteId),
            self::authorDisplayName($ctx['note']),
            $this->authorAvatarUrl($ctx['note']),
        );
    }

    /**
     * Манифест: {title?, importance?, tagIds?}.
     * Обновление строки и синхронизация тегов — одной транзакцией
     * (docs/architecture.md: «пересоздание … в транзакции»).
     *
     * @param array<string, mixed> $data
     *
     * @return array<string, mixed> NoteDetail
     */
    public function updateManifest(string $noteId, string $userId, array $data): array
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteEdit($noteId, $userId);
        $this->assertNotDeleted($ctx['note']);
        $canvasId = (string) $ctx['note']['canvas_id'];

        $update = [];
        if (array_key_exists('title', $data)) {
            Validator::assert($data, ['title' => 'required|string|maxLength:200']);
            $title = trim((string) $data['title']);
            if ($title === '') {
                throw ApiException::validation(['title' => ['обязательное поле']]);
            }
            $update['title'] = $title;
        }
        if (array_key_exists('importance', $data)) {
            Validator::assert($data, ['importance' => 'required|int|min:1|max:5']);
            $update['importance'] = (int) $data['importance'];
        }
        $tagIds = null;
        if (array_key_exists('tagIds', $data)) {
            Validator::assert($data, ['tagIds' => 'required|array']);
            $tagIds = $this->assertCanvasTags($data['tagIds'], $canvasId);
        }

        $this->db->transaction(function () use ($noteId, $update, $tagIds): void {
            if ($update !== []) {
                $this->notes->update($noteId, $update);
            }
            if ($tagIds !== null) {
                $this->notes->syncTags($noteId, $tagIds);
            }
        });

        return $this->detail($noteId, $userId);
    }

    /**
     * PUT /notes/{id}/body: тело + перепарсинг [[wikilinks]] одной транзакцией,
     * чтобы при сбое парсера не остались ни новое тело без линков, ни линки
     * от старого тела.
     *
     * @param array<string, mixed> $data {bodyMd}
     *
     * @return array<string, mixed> NoteDetail
     */
    public function updateBody(string $noteId, string $userId, array $data): array
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteEdit($noteId, $userId);
        $this->assertNotDeleted($ctx['note']);
        $canvasId = (string) $ctx['note']['canvas_id'];

        Validator::assert($data, ['bodyMd' => 'present|string']);
        $bodyMd = (string) $data['bodyMd'];

        $this->db->transaction(function () use ($noteId, $canvasId, $bodyMd): void {
            $this->notes->updateBody($noteId, $bodyMd);
            $this->parser->parseAndStore($canvasId, $noteId, $bodyMd);
        });

        return $this->detail($noteId, $userId);
    }

    /**
     * PATCH /canvases/{id}/nodes/{noteId}: {x?, y?, width?, height?} (≥editor канваса).
     * width: целое 40..400; height: целое 40..400, отсутствует/null — высота
     * остаётся прежней (сброс в "авто" через API не предусмотрен, docs/api.md).
     *
     * @param array<string, mixed> $data
     */
    public function updatePosition(string $canvasId, string $noteId, string $userId, array $data): void
    {
        $this->access->assertVerified($userId);
        $this->access->requireCanvasEdit($canvasId, $userId);

        Validator::assert($data, [
            'x' => 'numeric',
            'y' => 'numeric',
            'width' => 'int|min:40|max:400',
            'height' => 'int|min:40|max:400',
        ]);

        $note = $this->notes->findById($noteId);
        if ($note === null || $note['canvas_id'] !== $canvasId) {
            throw ApiException::notFound();
        }
        $this->assertNotDeleted($note);

        $update = [];
        $x = self::numericField($data, 'x');
        if ($x !== null) {
            $update['x'] = $x;
        }
        $y = self::numericField($data, 'y');
        if ($y !== null) {
            $update['y'] = $y;
        }
        $width = self::intField($data, 'width');
        if ($width !== null) {
            $update['width'] = $width;
        }
        $height = self::intField($data, 'height');
        if ($height !== null) {
            $update['height'] = $height;
        }

        if ($update !== []) {
            $this->notes->update($noteId, $update);
        }
    }

    /**
     * POST /notes/{id}/archive: move a live note to the archive. Body, tags,
     * manifest, position, attachments and wikilinks are preserved; the note
     * disappears from the working canvas but stays editable. Idempotent.
     *
     * @return array<string, mixed> Note
     */
    public function archive(string $noteId, string $userId): array
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteEdit($noteId, $userId);
        $note = $ctx['note'];
        if (($note['deleted_at'] ?? null) !== null) {
            throw ApiException::notFound();
        }

        if (!self::isArchived($note)) {
            $this->notes->setArchiveState($noteId, true);
        }

        return $this->notePayload($noteId);
    }

    /**
     * POST /notes/{id}/restore: return an archived note to the canvas with
     * the preserved data and links. Existing target ids are kept as-is; the
     * body is not reparsed. Idempotent for a live note.
     *
     * @return array<string, mixed> Note
     */
    public function restoreArchived(string $noteId, string $userId): array
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteManage($noteId, $userId);
        $note = $ctx['note'];
        if (($note['deleted_at'] ?? null) !== null) {
            throw ApiException::notFound();
        }

        if (self::isArchived($note)) {
            $this->notes->setArchiveState($noteId, false);
        }

        return $this->notePayload($noteId);
    }

    /**
     * DELETE /notes/{id}: permanent delete of an active note together with
     * its attachments and every wikilink pointing at it.
     */
    public function deleteActive(string $noteId, string $userId): void
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteEdit($noteId, $userId);
        $note = $ctx['note'];
        if (self::isArchived($note)) {
            throw ApiException::conflict('Заметка находится в архиве');
        }

        $this->hardDelete($noteId);
    }

    /**
     * DELETE /notes/{id}/purge: permanent delete of an archived note. Data is
     * unrecoverable after this call.
     */
    public function deleteArchived(string $noteId, string $userId): void
    {
        $this->access->assertVerified($userId);
        $ctx = $this->access->requireNoteManage($noteId, $userId);
        $note = $ctx['note'];
        if (!self::isArchived($note)) {
            throw ApiException::conflict('Заметка не находится в архиве');
        }

        $this->hardDelete($noteId);
    }

    private function hardDelete(string $noteId): void
    {
        // S3 keys before the rows disappear: attachment metadata and objects
        // are removed explicitly; objects only after the DB commit (R17).
        $keys = $this->attachments->s3KeysByNoteId($noteId);

        $this->db->transaction(function () use ($noteId): void {
            $this->indirectLinks->deleteReferencesTo($noteId);
            $this->attachments->deleteByNoteId($noteId);
            $this->notes->hardDelete($noteId);
        });

        $this->storage->deleteQuietly($keys);
    }

    /**
     * Мутации доступны для живых и архивных заметок: архивная заметка
     * редактируется из диалога архива до восстановления (docs/api.md).
     * Окончательно удалённая заметка недоступна.
     *
     * @param array<string, mixed> $note
     */
    private function assertNotDeleted(array $note): void
    {
        if (($note['deleted_at'] ?? null) !== null) {
            throw ApiException::notFound();
        }
    }

    /**
     * Postgres booleans can arrive as bool or as 't'/'f' strings depending on
     * the driver/build, so accept both.
     *
     * @param array<string, mixed> $note
     */
    private static function isArchived(array $note): bool
    {
        $value = $note['is_relevant'] ?? true;
        if (is_bool($value)) {
            return !$value;
        }
        if (is_int($value)) {
            return $value === 0;
        }

        return is_string($value) && in_array(strtolower($value), ['0', 'f', 'false'], true);
    }

    /**
     * @return array<string, mixed> Note
     */
    private function notePayload(string $noteId): array
    {
        $row = $this->notes->findById($noteId);
        if ($row === null) {
            throw ApiException::notFound();
        }

        return Note::fromRow($row, $this->tagIds($noteId))->toArray();
    }

    /**
     * @return array<string, mixed> NoteDetail
     */
    private function detail(string $noteId, ?string $userId): array
    {
        $ctx = $this->access->getNoteContext($noteId, $userId);

        return Note::fromRow($ctx['note'], $this->tagIds($noteId))->toDetailArray(
            (string) $ctx['note']['body_md'],
            $this->access->describeNoteRole($ctx),
            $this->attachmentPayloads($noteId),
            self::authorDisplayName($ctx['note']),
            $this->authorAvatarUrl($ctx['note']),
        );
    }

    /**
     * Display name of the note author, read from the users join in
     * NoteRepository::findById. Null when the account no longer exists.
     *
     * @param array<string, mixed> $note
     */
    private static function authorDisplayName(array $note): ?string
    {
        $name = $note['author_display_name'] ?? null;

        return is_string($name) && $name !== '' ? $name : null;
    }

    /**
     * Presigned/static URL of the author's avatar (users.avatar_attachment_id
     * via the users join in NoteRepository::findById). Null without avatar or
     * when the account no longer exists; the key is omitted from NoteDetail.
     *
     * @param array<string, mixed> $note
     */
    private function authorAvatarUrl(array $note): ?string
    {
        $attachmentId = $note['author_avatar_attachment_id'] ?? null;
        if (!is_string($attachmentId) || $attachmentId === '') {
            return null;
        }

        $row = $this->attachments->findById($attachmentId);
        if ($row === null) {
            return null;
        }

        return $this->storage->url((string) $row['s3_key'])['url'];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function attachmentPayloads(string $noteId): array
    {
        $rows = $this->attachments->findByNoteId($noteId);
        $payloads = [];
        foreach ($rows as $row) {
            $url = $this->storage->url((string) $row['s3_key'])['url'];
            $payloads[] = Attachment::fromRow($row)->toArray($url);
        }

        return $payloads;
    }

    /**
     * @return list<string>
     */
    private function tagIds(string $noteId): array
    {
        return array_values(array_map(
            static fn (array $row): string => (string) $row['id'],
            $this->notes->findTags($noteId),
        ));
    }

    /**
     * tagIds должны быть массивом UUID, принадлежащих канвасу заметки —
     * иначе кросс-канвасная подвязка тегов и утечка их имён.
     *
     * @return list<string>
     */
    private function assertCanvasTags(mixed $tagIds, string $canvasId): array
    {
        if (!is_array($tagIds)) {
            throw ApiException::validation(['tagIds' => ['должно быть массивом']]);
        }

        $unique = [];
        foreach ($tagIds as $tagId) {
            if (!is_string($tagId) || preg_match(Validator::UUID_PATTERN, $tagId) !== 1) {
                throw ApiException::validation(['tagIds' => ['некорректный UUID']]);
            }
            $unique[$tagId] = true;
        }

        $ids = array_keys($unique);
        if ($ids === []) {
            return [];
        }

        $rows = $this->tags->findManyByIds($ids);
        if (count($rows) !== count($ids)) {
            throw ApiException::validation(['tagIds' => ['тег не существует']]);
        }
        foreach ($rows as $row) {
            if ($row['canvas_id'] !== $canvasId) {
                throw ApiException::validation(['tagIds' => ['тег принадлежит другому канвасу']]);
            }
        }

        return $ids;
    }

    private static function numericField(array $data, string $key): ?float
    {
        $value = $data[$key] ?? null;

        return is_numeric($value) && is_finite((float) $value) ? (float) $value : null;
    }

    private static function intField(array $data, string $key): ?int
    {
        $value = $data[$key] ?? null;
        if (is_int($value)) {
            return $value;
        }

        return is_string($value) && preg_match('/^-?\d+$/', $value) === 1 ? (int) $value : null;
    }

    /** Лимит импорта из файла: 1 МБ (docs/api.md §from-text). */
    private const MAX_IMPORT_BYTES = 1_048_576;

    /**
     * Расширение импортируемого файла в нижнем регистре.
     * 422 — файла нет; 413 — PHP отверг по size-лимиту.
     *
     * @param array<string, mixed>|null $file
     */
    private static function importExtension(?array $file): string
    {
        if ($file === null) {
            throw ApiException::validation(['file' => ['обязателен файл .md или .txt']], 'Не передан файл');
        }

        $error = is_int($file['error'] ?? null) ? $file['error'] : UPLOAD_ERR_OK;
        if (in_array($error, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) {
            throw ApiException::make(413, 'PAYLOAD_TOO_LARGE', 'Файл больше 1 МБ');
        }

        $name = is_string($file['name'] ?? null) ? $file['name'] : '';
        $tmpName = is_string($file['tmp_name'] ?? null) ? $file['tmp_name'] : '';
        if ($error !== UPLOAD_ERR_OK || $tmpName === '' || $name === '') {
            throw ApiException::validation(['file' => ['обязателен файл .md или .txt']], 'Не передан файл');
        }

        return strtolower(pathinfo($name, PATHINFO_EXTENSION));
    }

    /**
     * Содержимое файла — будущее bodyMd. 413 — больше 1 МБ; 422 — прочитать
     * не удалось (файл исчез/битый tmp_name).
     *
     * @param array<string, mixed> $file
     */
    private static function importBody(array $file): string
    {
        $size = is_numeric($file['size'] ?? null) ? (int) $file['size'] : 0;
        if ($size > self::MAX_IMPORT_BYTES) {
            throw ApiException::make(413, 'PAYLOAD_TOO_LARGE', 'Файл больше 1 МБ');
        }

        $contents = @file_get_contents((string) $file['tmp_name']);
        if ($contents === false) {
            throw ApiException::validation(['file' => ['не удалось прочитать файл']], 'Не удалось прочитать файл');
        }
        if (strlen($contents) > self::MAX_IMPORT_BYTES) {
            throw ApiException::make(413, 'PAYLOAD_TOO_LARGE', 'Файл больше 1 МБ');
        }

        return $contents;
    }

    /**
     * Заголовок: поле title, иначе имя файла без расширения
     * (docs/api.md §from-text).
     *
     * @param array<string, mixed> $fields
     */
    private static function importTitle(array $fields, string $fileName): string
    {
        $title = is_string($fields['title'] ?? null) ? trim($fields['title']) : '';
        if ($title !== '') {
            return $title;
        }

        $fromName = trim(pathinfo($fileName, PATHINFO_FILENAME));
        if ($fromName !== '') {
            return mb_substr($fromName, 0, 200);
        }

        return 'Без названия';
    }
}
