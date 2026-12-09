<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Models\Note;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Support\Pagination;

final class ArchiveService
{
    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly AccessService $access,
    ) {
    }

    /**
     * @param string|null $search
     * @return array{items: list<array<string, mixed>>, page: int, perPage: int, total: int}
     */
    public function get(string $canvasId, string $userId, Pagination $pagination, ?string $search = null): array
    {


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
