<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Repositories\IndirectLinkRepositoryInterface;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Repositories\TagRepositoryInterface;

/**
 * Сборка payload'а GET /canvases/{id}/graph: nodes, edges, tags
 * (docs/api.md, docs/architecture.md §4).
 *
 * Вынесена из CanvasController (roadmap R17 — тонкие контроллеры):
 * здесь только свёртка выборок репозиториев в публикуемую форму, без
 * Request/Response и без доступа к PDO.
 *
 * Прямые связи note→note удалены; все рёбра — индиректные ([[wikilink]]).
 */
final class GraphService
{
    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly TagRepositoryInterface $tags,
        private readonly IndirectLinkRepositoryInterface $indirectLinks,
    ) {
    }

    /**
     * @param string      $canvasId канвас (доступ уже проверен вызывающим кодом
     *                             через AccessService::getCanvasContext)
     * @param string|null $userId   null — анонимный вызов публичного канваса
     * @param string      $role     роль вызывающего: owner/editor/viewer/none
     *
     * @return array{nodes: list<array<string,mixed>>, edges: list<array<string,mixed>>, tags: list<array<string,mixed>>}
     */
    public function build(string $canvasId, ?string $userId, string $role): array
    {
        $noteRows = $this->notes->findGraphNotes($canvasId, $userId);

        /** @var array<string, true> $visible */
        $visible = [];
        $nodes = [];
        foreach ($noteRows as $row) {
            $id = (string) $row['id'];
            $visible[$id] = true;
            $nodes[] = [
                'id' => $id,
                'title' => (string) $row['title'],
                'importance' => (int) $row['importance'],
                'isRelevant' => (bool) $row['is_relevant'],
                'visibility' => (string) ($row['visibility'] ?? 'public'),
                'x' => (float) $row['x'],
                'y' => (float) $row['y'],
                'width' => (int) $row['width'],
                // NULL = высота по содержимому (0007_note_height.sql).
                'height' => isset($row['height']) && $row['height'] !== null ? (int) $row['height'] : null,
                'deletedAt' => null,
                'tags' => [],
                'authorId' => (string) $row['author_id'],
            ];
        }

        $noteIds = array_keys($visible);
        $tagNamesByNote = $this->tags->findNoteTagNames($canvasId);
        foreach ($nodes as $index => $node) {
            $nodes[$index]['tags'] = $tagNamesByNote[$node['id']] ?? [];
        }

        $edges = [];
        foreach ($this->indirectLinks->findEdgesBySource($noteIds) as $row) {
            $to = $row['to_note_id'] !== null ? (string) $row['to_note_id'] : null;
            // Archived / deleted / foreign / unresolved targets are simply not
            // in the active node set: no edge, no "removed" marker. The link
            // chip stays in the source body and the edge returns on restore.
            if ($to === null || !(bool) $row['resolved'] || !isset($visible[$to])) {
                continue;
            }
            $edges[] = [
                'id' => (string) $row['id'],
                'type' => 'indirect',
                'from' => (string) $row['from_note_id'],
                'to' => $to,
            ];
        }

        $tags = array_map(
            static fn (array $tag): array => [
                'id' => (string) $tag['id'],
                'name' => (string) $tag['name'],
                'color' => (string) $tag['color'],
            ],
            $this->tags->findCanvasTags($canvasId),
        );

        return ['nodes' => $nodes, 'edges' => $edges, 'tags' => $tags];
    }

}
