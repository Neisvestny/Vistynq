<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Models\Note;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Support\Pagination;

/**
 * Архив канваса (docs/api.md §Канвасы, ROADMAP R13): один список
 * архивированных заметок (is_relevant = false, deleted_at IS NULL), ответ
 * {items:[Note], page, perPage, total} (R19).
 *
 * Перманентно удалённые заметки в архив не попадают: purge стирает строку и
 * все ссылки на неё.
 */
final class ArchiveService
{
    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly AccessService $access,
    ) {
    }

    /**
     * @param string|null $search Optional title search query
     * @return array{items: list<array<string, mixed>>, page: int, perPage: int, total: int}
     */
    public function get(string $canvasId, string $userId, Pagination $pagination, ?string $search = null): array
    {
        // Сначала права (404/403 не подтверждают существование канваса).
        // ≥editor (docs/api.md): viewer видит канвас, но не архив → 403, не 404.
        $this->access->requireCanvasEdit($canvasId, $userId);

        $result = $this->notes->findNotRelevant(
            $canvasId,
            $userId,
            $pagination->limit(),
            $pagination->offset(),
            $search,
        );

        $items = array_map(
            static fn (array $row): array => Note::fromRow($row)->toArray(),
            $result['items'],
        );

        return $pagination->envelope($items, $result['total']);
    }
}
