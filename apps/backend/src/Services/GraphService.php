<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Repositories\IndirectLinkRepositoryInterface;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Repositories\TagRepositoryInterface;

final class GraphService
{
    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly TagRepositoryInterface $tags,
        private readonly IndirectLinkRepositoryInterface $indirectLinks,
    ) {
    }

    /**
     * @param string $canvasId
     * @param string|null $userId
     * @param string $role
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
