<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Models\Attachment;
use Vistynq\Models\Canvas;
use Vistynq\Models\Note;
use Vistynq\Repositories\AttachmentRepositoryInterface;
use Vistynq\Repositories\CanvasRepositoryInterface;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Services\Storage\StorageService;
use Vistynq\Support\ApiException;
use Vistynq\Support\Validator;

final class SharedService
{
    private const SLUG_PATTERN = '/^[a-z0-9-]{1,64}$/';

    public function __construct(
        private readonly CanvasRepositoryInterface $canvases,
        private readonly NoteRepositoryInterface $notes,
        private readonly GraphService $graph,
        private readonly MarkdownRenderer $renderer,
        private readonly AttachmentRepositoryInterface $attachments,
        private readonly StorageService $storage,
        private readonly AttachmentUrlRewriter $urlRewriter,
    ) {
    }

    /**
     * @return array{
     *     canvas: array<string,mixed>,
     *     nodes: list<array<string,mixed>>,
     *     edges: list<array<string,mixed>>,
     *     tags: list<array<string,mixed>>
     * }
     */
    public function canvas(string $slug): array
    {
        $canvas = $this->findPublicCanvas($slug);
        $canvasId = (string) $canvas['id'];


        $graph = $this->graph->build($canvasId, null, 'viewer');

        $payload = Canvas::fromRow($canvas, 'viewer')->toArray();
        unset($payload['access']);

        /** @var array<string, true> $usedTagNames */
        $usedTagNames = [];
        foreach ($graph['nodes'] as $node) {
            foreach ($node['tags'] as $tagName) {
                $usedTagNames[(string) $tagName] = true;
            }
        }

        $tags = array_values(array_filter(
            $graph['tags'],
            static fn (array $tag): bool => isset($usedTagNames[(string) $tag['name']]),
        ));

        return [
            'canvas' => $payload,
            'nodes' => $graph['nodes'],
            'edges' => $graph['edges'],
            'tags' => $tags,
        ];
    }

    /** @return array{note: array<string,mixed>, bodyHtml: string} */
    public function note(string $slug, string $noteId): array
    {
        $canvas = $this->findPublicCanvas($slug);
        $canvasId = (string) $canvas['id'];

        $row = $this->notes->findById($noteId);
        if (
            $row === null
            || (string) $row['canvas_id'] !== $canvasId
            || $row['deleted_at'] !== null
            || self::isArchived($row)
            || (string) ($row['visibility'] ?? 'public') !== 'public'
        ) {
            throw ApiException::notFound('Заметка не найдена');
        }

        $tagIds = array_values(array_map(
            static fn (array $tag): string => (string) $tag['id'],
            $this->notes->findTags($noteId),
        ));
        $bodyMd = (string) $row['body_md'];

        $attachments = [];
        foreach ($this->attachments->findByNoteId($noteId) as $attachmentRow) {
            $url = $this->storage->url((string) $attachmentRow['s3_key'])['url'];
            $attachments[] = Attachment::fromRow($attachmentRow)->toArray($url);
        }

        $bodyMd = $this->urlRewriter->rewrite($bodyMd, $attachments);
        $resolved = $this->resolvePublicTargets($canvasId, $this->renderer->extractTargets($bodyMd));

        return [


            'note' => Note::fromRow($row, $tagIds)->toDetailArray(
                $bodyMd,
                'viewer',
                $attachments,
                self::authorDisplayName($row),
                $this->authorAvatarUrl($row),
            ),
            'bodyHtml' => $this->renderer->render($bodyMd, $resolved, $slug),
        ];
    }

    /** @param array<string, mixed> $row */
    private static function authorDisplayName(array $row): ?string
    {
        $name = $row['author_display_name'] ?? null;

        return is_string($name) && $name !== '' ? $name : null;
    }

    /** @param array<string, mixed> $row */
    private function authorAvatarUrl(array $row): ?string
    {
        $attachmentId = $row['author_avatar_attachment_id'] ?? null;
        if (!is_string($attachmentId) || $attachmentId === '') {
            return null;
        }

        $attachment = $this->attachments->findById($attachmentId);
        if ($attachment === null) {
            return null;
        }

        return $this->storage->url((string) $attachment['s3_key'])['url'];
    }

    /** @param array<string, mixed> $row */
    private static function isArchived(array $row): bool
    {
        $value = $row['is_relevant'] ?? true;
        if (is_bool($value)) {
            return !$value;
        }
        if (is_int($value)) {
            return $value === 0;
        }

        return is_string($value) && in_array(strtolower($value), ['0', 'f', 'false'], true);
    }

    /** @return array<string,mixed> */
    private function findPublicCanvas(string $slug): array
    {
        if (preg_match(self::SLUG_PATTERN, $slug) !== 1) {
            throw ApiException::notFound('Канвас не найден');
        }

        $canvas = $this->canvases->findByPublicSlug($slug);
        if ($canvas === null || (string) $canvas['access_level'] !== 'public') {
            throw ApiException::notFound('Канвас не найден');
        }

        return $canvas;
    }

    /**
     * @param list<string> $targets
     * @return array<string, string>
     */
    private function resolvePublicTargets(string $canvasId, array $targets): array
    {
        if ($targets === []) {
            return [];
        }

        $uuids = [];
        $titles = [];
        foreach ($targets as $target) {
            if (preg_match(Validator::UUID_PATTERN, $target) === 1) {
                $uuids[] = $target;
            } else {
                $titles[] = $target;
            }
        }

        $byLowerId = [];
        foreach ($this->notes->findPublicIdsInCanvas($canvasId, $uuids) as $id) {
            $byLowerId[mb_strtolower($id)] = $id;
        }
        $byLowerTitle = $this->notes->findPublicByLowerTitles($canvasId, $titles);

        $resolved = [];
        foreach ($targets as $target) {
            $key = mb_strtolower($target);
            $noteId = $byLowerId[$key] ?? $byLowerTitle[$key] ?? null;
            if ($noteId !== null) {
                $resolved[$key] = $noteId;
            }
        }

        return $resolved;
    }
}
