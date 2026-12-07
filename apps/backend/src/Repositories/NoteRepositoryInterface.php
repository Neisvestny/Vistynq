<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

/**
 * Contract of NoteRepository (roadmap R17): services/controllers depend on
 * this instead of the concrete class, unit tests substitute in-memory fakes
 * (roadmap R15).
 */
interface NoteRepositoryInterface
{
    /**
     * @return array<string,mixed>|null
     */
    public function findById(string $id): ?array;

    /** $height = null — авто-высота по контенту (0007_note_height.sql). */
    public function create(string $canvasId, string $authorId, string $title, float $x, float $y, ?int $height = null): string;

    /**
     * @param array<string,mixed> $fields
     */
    public function update(string $id, array $fields): void;

    public function updateBody(string $id, string $bodyMd): void;

    /**
     * Archive (is_relevant=false) or unarchive (is_relevant=true) a live
     * note without touching deleted_at, body, tags or links.
     */
    public function setArchiveState(string $id, bool $archived): void;

    /**
     * Hard delete: строка уходит из notes. Вложения и входящие ссылки
     * удаляет вызывающий код в той же транзакции; tombstone не создаётся.
     */
    public function hardDelete(string $id): void;

    /**
     * Nodes of GET /canvases/{id}/graph (visibility predicate inside).
     *
     * @return list<array<string,mixed>>
     */
    public function findGraphNotes(string $canvasId, ?string $userId): array;

    /**
     * Archived notes of a canvas (is_relevant = false, live rows).
     * Visibility predicate inside: private-заметки видны только автору
     * и владельцу канваса.
     *
     * @param string|null $search Optional title search query (case-insensitive, literal LIKE)
     * @return array{items: list<array<string,mixed>>, total: int}
     */
    public function findNotRelevant(string $canvasId, string $userId, int $limit, int $offset, ?string $search = null): array;

    /**
     * Legacy soft-deleted notes. No longer exposed by the archive API; kept
     * only so old data / fakes keep working until the column is removed.
     *
     * @return array{items: list<array<string,mixed>>, total: int}
     */
    public function findDeleted(string $canvasId, string $userId, int $limit, int $offset): array;

    /**
     * Поиск по заголовкам и тегам в рамках канваса (docs/api.md).
     * Visibility predicate inside; $userId = null (аноним) — только public.
     *
     * @return array{items: list<array<string,mixed>>, total: int}
     */
    public function search(string $canvasId, ?string $userId, string $q, int $limit, int $offset): array;

    /**
     * Резолв [[uuid]]-цели: только живые заметки этого канваса.
     *
     * @param list<string> $ids
     *
     * @return list<string> подмножество $ids
     */
    public function findVisibleIdsInCanvas(string $canvasId, array $ids): array;

    /**
     * Резолв [[Заголовок]]-цели одним запросом (регистронезависимо).
     *
     * @param list<string> $titles
     *
     * @return array<string, string>
     */
    public function findVisibleByLowerTitles(string $canvasId, array $titles): array;

    /**
     * Кандидаты целей [[wikilink]] для статуса капсул редактора
     * (POST /notes/link-status): живые заметки канваса, включая архив
     * (без фильтра is_relevant), с visibility-предикатом. Отсутствие
     * строки — цель недоступна (нет, удалена или не видна).
     *
     * @param list<string> $ids    uuid-цели (сравнение без учёта регистра)
     * @param list<string> $titles заголовки-цели (приводятся к нижнему регистру)
     *
     * @return list<array<string,mixed>> строки {id, title, is_relevant, visibility, author_id}
     */
    public function findVisibleLinkTargets(string $canvasId, ?string $userId, array $ids, array $titles): array;

    /**
     * PUT /notes/{id}/visibility (R16).
     */
    public function setVisibility(string $noteId, string $visibility): void;

    /**
     * Резолв [[uuid]]-цели для анонимного /shared: только публичные живые
     * заметки канваса (приватные не должны раскрываться даже ссылкой).
     *
     * @param list<string> $ids
     *
     * @return list<string> подмножество $ids
     */
    public function findPublicIdsInCanvas(string $canvasId, array $ids): array;

    /**
     * Резолв [[Заголовок]] для анонимного /shared: только public + живые.
     *
     * @param list<string> $titles
     *
     * @return array<string, string>
     */
    public function findPublicByLowerTitles(string $canvasId, array $titles): array;

    /**
     * @return list<array<string,mixed>>
     */
    public function findTags(string $noteId): array;

    /**
     * @param list<mixed> $tagIds
     */
    public function syncTags(string $noteId, array $tagIds): void;
}
