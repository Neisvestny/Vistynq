<?php

declare(strict_types=1);

use Vistynq\Repositories\NoteRepositoryInterface;

/**
 * In-memory fake for AccessService/GraphService unit tests (roadmap R15/R17):
 * no PDO, rows are plain arrays seeded by the test.
 */
final class FakeNoteRepository implements NoteRepositoryInterface
{
    /** @var array<string, array<string,mixed>> */
    private array $notes = [];

    /** @var array<string, list<string>> noteId => tagIds */
    private array $noteTags = [];

    /**
     * $canvases нужен только для правила видимости private-заметки
     * (автор либо владелец канваса); без него владелец не моделируется.
     */
    public function __construct(private readonly ?FakeCanvasRepository $canvases = null)
    {
    }

    /**
     * @param array<string,mixed> $note
     */
    public function add(array $note): void
    {
        $this->notes[(string) $note['id']] = $note;
    }

    public function findById(string $id): ?array
    {
        return $this->notes[$id] ?? null;
    }

    public function create(string $canvasId, string $authorId, string $title, float $x, float $y, ?int $height = null): string
    {
        $id = $this->uuid();
        $this->notes[$id] = [
            'id' => $id,
            'canvas_id' => $canvasId,
            'author_id' => $authorId,
            'title' => $title,
            'x' => $x,
            'y' => $y,
            'height' => $height,
            'width' => 200,
            'importance' => 3,
            'is_relevant' => true,
            'visibility' => 'public',
            'body_md' => '',
            'deleted_at' => null,
            'created_at' => gmdate('c'),
            'updated_at' => gmdate('c'),
        ];

        return $id;
    }

    public function update(string $id, array $fields): void
    {
        if (isset($this->notes[$id])) {
            $this->notes[$id] = $fields + $this->notes[$id];
        }
    }

    public function updateBody(string $id, string $bodyMd): void
    {
        if (isset($this->notes[$id])) {
            $this->notes[$id]['body_md'] = $bodyMd;
        }
    }

    public function hardDelete(string $id): void
    {
        unset($this->notes[$id], $this->noteTags[$id]);
    }

    public function setArchiveState(string $id, bool $archived): void
    {
        if (isset($this->notes[$id])) {
            $this->notes[$id]['is_relevant'] = !$archived;
            $this->notes[$id]['updated_at'] = gmdate('c');
        }
    }

    public function findGraphNotes(string $canvasId, ?string $userId): array
    {
        $rows = [];
        foreach ($this->notes as $note) {
            if ($note['canvas_id'] === $canvasId
                && ($note['deleted_at'] ?? null) === null
                && !empty($note['is_relevant'])
                && $this->canSee($note, $userId)
            ) {
                $rows[] = $note;
            }
        }

        return $rows;
    }

    public function findNotRelevant(string $canvasId, string $userId, int $limit, int $offset, ?string $search = null): array
    {
        $rows = array_values(array_filter(
            $this->notes,
            fn (array $n): bool => $n['canvas_id'] === $canvasId
                && ($n['deleted_at'] ?? null) === null
                && empty($n['is_relevant'])
                && $this->canSee($n, $userId)
                && ($search === null || $search === '' || str_contains(mb_strtolower((string) $n['title']), mb_strtolower($search))),
        ));

        return ['items' => array_slice($rows, $offset, $limit), 'total' => count($rows)];
    }

    public function findDeleted(string $canvasId, string $userId, int $limit, int $offset): array
    {
        $rows = array_values(array_filter(
            $this->notes,
            fn (array $n): bool => $n['canvas_id'] === $canvasId
                && ($n['deleted_at'] ?? null) !== null
                && $this->canSee($n, $userId),
        ));

        return ['items' => array_slice($rows, $offset, $limit), 'total' => count($rows)];
    }

    public function search(string $canvasId, ?string $userId, string $q, int $limit, int $offset): array
    {
        $q = mb_strtolower($q);
        $rows = array_values(array_filter(
            $this->notes,
            fn (array $n): bool => $n['canvas_id'] === $canvasId
                && ($n['deleted_at'] ?? null) === null
                && !empty($n['is_relevant'])
                && $this->canSee($n, $userId)
                && str_contains(mb_strtolower((string) $n['title']), $q),
        ));

        return ['items' => array_slice($rows, $offset, $limit), 'total' => count($rows)];
    }

    /**
     * docs/data-model.md §notes: private — только автор либо владелец
     * канваса (владелец моделируется, если передан $canvases); аноним —
     * только public. Строки без ключа visibility (существующие юнит-фикстуры)
     * считаются public.
     */
    private function canSee(array $note, ?string $userId): bool
    {
        if (($note['visibility'] ?? 'public') !== 'private') {
            return true;
        }
        if ($userId === null) {
            return false;
        }
        if (($note['author_id'] ?? null) === $userId) {
            return true;
        }

        $canvas = $this->canvases?->findById((string) ($note['canvas_id'] ?? ''));

        return $canvas !== null && ($canvas['owner_id'] ?? null) === $userId;
    }

    public function findVisibleIdsInCanvas(string $canvasId, array $ids): array
    {
        // Postgres сравнивает uuid без учёта регистра (550E… == 550e…),
        // как и реальный NoteRepository: id IN (...) приводит строку к uuid.
        $byLower = [];
        foreach ($this->notes as $note) {
            if ($note['canvas_id'] === $canvasId && ($note['deleted_at'] ?? null) === null) {
                $byLower[mb_strtolower((string) $note['id'])] = (string) $note['id'];
            }
        }

        $visible = [];
        foreach ($ids as $id) {
            $canonical = $byLower[mb_strtolower($id)] ?? null;
            if ($canonical !== null) {
                $visible[] = $canonical;
            }
        }

        return $visible;
    }

    public function findVisibleByLowerTitles(string $canvasId, array $titles): array
    {
        // Реальный репозиторий биндит lower(title) IN (...), поэтому входные
        // заголовки тоже приводятся к нижнему регистру.
        $wanted = array_flip(array_map('mb_strtolower', array_values($titles)));

        $byLower = [];
        foreach ($this->notes as $note) {
            if ($note['canvas_id'] !== $canvasId || ($note['deleted_at'] ?? null) !== null) {
                continue;
            }
            $key = mb_strtolower((string) $note['title']);
            if (isset($wanted[$key]) && !isset($byLower[$key])) {
                $byLower[$key] = (string) $note['id'];
            }
        }

        return $byLower;
    }

    public function findVisibleLinkTargets(string $canvasId, ?string $userId, array $ids, array $titles): array
    {
        // Как у реального репозитория: живые строки канваса (архив включён),
        // visibility-предикат canSee(); входные заголовки и id — к нижнему
        // регистру, дубли отдаются в порядке вставки (первая берётся выше).
        $wantedTitles = array_flip(array_map('mb_strtolower', array_values($titles)));
        $wantedIds = array_flip(array_map('mb_strtolower', array_values($ids)));
        $rows = [];

        foreach ($this->notes as $note) {
            if ($note['canvas_id'] !== $canvasId || ($note['deleted_at'] ?? null) !== null) {
                continue;
            }
            if (!$this->canSee($note, $userId)) {
                continue;
            }

            $lowerId = mb_strtolower((string) $note['id']);
            $lowerTitle = mb_strtolower((string) $note['title']);
            if (isset($wantedIds[$lowerId]) || isset($wantedTitles[$lowerTitle])) {
                $rows[] = $note;
            }
        }

        return $rows;
    }

    public function setVisibility(string $noteId, string $visibility): void
    {
        if (isset($this->notes[$noteId])) {
            $this->notes[$noteId]['visibility'] = $visibility;
        }
    }

    public function findPublicIdsInCanvas(string $canvasId, array $ids): array
    {
        $byLower = [];
        foreach ($this->notes as $note) {
            if ($note['canvas_id'] === $canvasId
                && ($note['deleted_at'] ?? null) === null
                && !empty($note['is_relevant'])
                && ($note['visibility'] ?? 'public') === 'public'
            ) {
                $byLower[mb_strtolower((string) $note['id'])] = (string) $note['id'];
            }
        }

        $visible = [];
        foreach ($ids as $id) {
            $canonical = $byLower[mb_strtolower($id)] ?? null;
            if ($canonical !== null) {
                $visible[] = $canonical;
            }
        }

        return $visible;
    }

    public function findPublicByLowerTitles(string $canvasId, array $titles): array
    {
        $wanted = array_flip(array_map('mb_strtolower', array_values($titles)));

        $byLower = [];
        foreach ($this->notes as $note) {
            if ($note['canvas_id'] !== $canvasId
                || ($note['deleted_at'] ?? null) !== null
                || empty($note['is_relevant'])
                || ($note['visibility'] ?? 'public') !== 'public'
            ) {
                continue;
            }
            $key = mb_strtolower((string) $note['title']);
            if (isset($wanted[$key]) && !isset($byLower[$key])) {
                $byLower[$key] = (string) $note['id'];
            }
        }

        return $byLower;
    }

    public function findTags(string $noteId): array
    {
        $rows = [];
        foreach ($this->noteTags[$noteId] ?? [] as $tagId) {
            $rows[] = ['id' => $tagId, 'name' => $tagId, 'color' => '#000000'];
        }

        return $rows;
    }

    public function syncTags(string $noteId, array $tagIds): void
    {
        $this->noteTags[$noteId] = array_values(array_filter($tagIds, 'is_string'));
    }

    private function uuid(): string
    {
        $data = random_bytes(16);
        $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
        $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);

        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }
}
