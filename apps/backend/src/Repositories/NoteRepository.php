<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

use PDO;
use Vistynq\Support\Database;

final class NoteRepository implements NoteRepositoryInterface
{
    private const TAG_IDS_AGG = "COALESCE(string_agg(nt.tag_id::text, ',' ORDER BY nt.tag_id), '') AS tag_ids";

    public function __construct(private readonly Database $db)
    {
    }

    /** @return array<string,mixed>|null */
    public function findById(string $id): ?array
    {
        $stmt = $this->db->pdo()->prepare(
            'SELECT n.*, u.display_name AS author_display_name, u.avatar_attachment_id AS author_avatar_attachment_id'
            . ' FROM notes n LEFT JOIN users u ON u.id = n.author_id'
            . ' WHERE n.id = :id'
        );
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function create(string $canvasId, string $authorId, string $title, float $x, float $y, ?int $height = null): string
    {
        $stmt = $this->db->pdo()->prepare(
            'INSERT INTO notes (canvas_id, author_id, title, x, y, height)'
            . ' VALUES (:canvas_id, :author_id, :title, :x, :y, :height) RETURNING id'
        );
        $stmt->execute([
            'canvas_id' => $canvasId,
            'author_id' => $authorId,
            'title' => $title,
            'x' => $x,
            'y' => $y,
            'height' => $height,
        ]);
        $id = $stmt->fetchColumn();

        return is_string($id) ? $id : '';
    }

    /** @param array<string,mixed> $fields */
    public function update(string $id, array $fields): void
    {
        $allowed = ['title', 'importance', 'x', 'y', 'width', 'height'];
        $sets = [];
        $params = ['id' => $id];
        foreach ($allowed as $key) {
            if (array_key_exists($key, $fields)) {
                $sets[] = $key . ' = :' . $key;
                $params[$key] = $fields[$key];
            }
        }
        if ($sets === []) {
            return;
        }
        $sets[] = 'updated_at = now()';
        $sql = 'UPDATE notes SET ' . implode(', ', $sets) . ' WHERE id = :id';
        $stmt = $this->db->pdo()->prepare($sql);
        $stmt->execute($params);
    }

    public function updateBody(string $id, string $bodyMd): void
    {
        $stmt = $this->db->pdo()->prepare('UPDATE notes SET body_md = :body_md, updated_at = now() WHERE id = :id');
        $stmt->execute(['id' => $id, 'body_md' => $bodyMd]);
    }


    public function setArchiveState(string $id, bool $archived): void
    {
        $stmt = $this->db->pdo()->prepare(
            'UPDATE notes SET is_relevant = :is_relevant, updated_at = now() WHERE id = :id'
        );
        $stmt->execute([
            'is_relevant' => $archived ? 'false' : 'true',
            'id' => $id,
        ]);
    }


    public function hardDelete(string $id): void
    {
        $stmt = $this->db->pdo()->prepare('DELETE FROM notes WHERE id = :id');
        $stmt->execute(['id' => $id]);
    }

    /** @return list<array<string,mixed>> */
    public function findGraphNotes(string $canvasId, ?string $userId): array
    {
        $select = 'SELECT n.id, n.title, n.importance, n.is_relevant, n.visibility,'
            . ' n.x, n.y, n.width, n.height, n.deleted_at, n.author_id'
            . ' FROM notes n WHERE n.canvas_id = :canvasId AND n.deleted_at IS NULL AND n.is_relevant = true';

        [$visible, $visParams] = $this->visibilityCondition($userId);

        if ($userId === null) {
            $sql = $select
                . " AND (SELECT c.access_level FROM canvases c WHERE c.id = n.canvas_id) = 'public'"
                . ' AND ' . $visible;
            $params = ['canvasId' => $canvasId];
        } else {
            $sql = $select
                . ' AND ('
                . 'n.author_id = :userId'
                . ' OR (SELECT c.owner_id FROM canvases c WHERE c.id = n.canvas_id) = :userId'
                . ' OR EXISTS (SELECT 1 FROM canvas_access ca WHERE ca.canvas_id = n.canvas_id AND ca.user_id = :userId)'
                . " OR (SELECT c.access_level FROM canvases c WHERE c.id = n.canvas_id) = 'public'"
                . ')'
                . ' AND ' . $visible;
            $params = ['canvasId' => $canvasId, 'userId' => $userId] + $visParams;
        }

        $stmt = $this->db->pdo()->prepare($sql);
        $stmt->execute($params);

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @return array{string, array<string, string>} */
    private function visibilityCondition(?string $userId): array
    {
        if ($userId === null) {
            return ["n.visibility = 'public'", []];
        }

        return [
            "(n.visibility = 'public'"
            . ' OR n.author_id = :userId'
            . ' OR (SELECT c.owner_id FROM canvases c WHERE c.id = n.canvas_id) = :userId)',
            ['userId' => $userId],
        ];
    }

    /**
     * @param array<string,mixed> $params
     * @return list<array<string,mixed>>
     */
    private function findNotesBy(string $condition, array $params, string $orderBy, int $limit, int $offset): array
    {
        $sql = 'SELECT n.*, ' . self::TAG_IDS_AGG
            . ' FROM notes n'
            . ' LEFT JOIN note_tags nt ON nt.note_id = n.id'
            . ' WHERE ' . $condition
            . ' GROUP BY n.id'
            . ' ORDER BY ' . $orderBy
            . ' LIMIT :limit OFFSET :offset';

        $stmt = $this->db->pdo()->prepare($sql);
        foreach ($params as $key => $value) {
            $stmt->bindValue($key, $value);
        }
        $stmt->bindValue('limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue('offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @param array<string,mixed> $params */
    private function countNotesBy(string $condition, array $params): int
    {
        $stmt = $this->db->pdo()->prepare('SELECT count(*) FROM notes n WHERE ' . $condition);
        foreach ($params as $key => $value) {
            $stmt->bindValue($key, $value);
        }
        $stmt->execute();

        return (int) $stmt->fetchColumn();
    }

    /**
     * @param string|null $search
     * @return array{items: list<array<string,mixed>>, total: int}
     */
    public function findNotRelevant(string $canvasId, string $userId, int $limit, int $offset, ?string $search = null): array
    {
        [$visible, $visParams] = $this->visibilityCondition($userId);
        $condition = 'n.canvas_id = :canvasId AND n.deleted_at IS NULL AND n.is_relevant = false AND ' . $visible;
        $params = array_merge(['canvasId' => $canvasId], $visParams);

        if ($search !== null && $search !== '') {
            $like = '%' . self::escapeLike($search) . '%';
            $condition .= " AND lower(n.title) LIKE lower(:search) ESCAPE '\\'";
            $params['search'] = $like;
        }

        return [
            'items' => $this->findNotesBy($condition, $params, 'n.updated_at DESC, n.id DESC', $limit, $offset),
            'total' => $this->countNotesBy($condition, $params),
        ];
    }

    /** @return array{items: list<array<string,mixed>>, total: int} */
    public function findDeleted(string $canvasId, string $userId, int $limit, int $offset): array
    {
        [$visible, $visParams] = $this->visibilityCondition($userId);
        $condition = 'n.canvas_id = :canvasId AND n.deleted_at IS NOT NULL AND ' . $visible;
        $params = array_merge(['canvasId' => $canvasId], $visParams);

        return [
            'items' => $this->findNotesBy($condition, $params, 'n.deleted_at DESC, n.id DESC', $limit, $offset),
            'total' => $this->countNotesBy($condition, $params),
        ];
    }

    /** @return array{items: list<array<string,mixed>>, total: int} */
    public function search(string $canvasId, ?string $userId, string $q, int $limit, int $offset): array
    {
        $like = '%' . self::escapeLike($q) . '%';
        [$visible, $visParams] = $this->visibilityCondition($userId);
        $params = ['canvasId' => $canvasId, 'q' => $like] + $visParams;

        $match = "lower(n.title) LIKE lower(:q) ESCAPE '\\'"
            . ' OR EXISTS (SELECT 1 FROM note_tags x JOIN tags t ON t.id = x.tag_id'
            . " WHERE x.note_id = n.id AND lower(t.name) LIKE lower(:q) ESCAPE '\\')";
        $condition = 'n.canvas_id = :canvasId AND n.deleted_at IS NULL AND n.is_relevant = true AND (' . $match . ') AND ' . $visible;

        $count = $this->db->pdo()->prepare('SELECT count(DISTINCT n.id) FROM notes n WHERE ' . $condition);
        foreach ($params as $key => $value) {
            $count->bindValue($key, $value);
        }
        $count->execute();
        $total = (int) $count->fetchColumn();

        $sql = 'SELECT n.*, ' . self::TAG_IDS_AGG
            . ', CASE WHEN lower(n.title) LIKE lower(:q) ESCAPE \'\\\' THEN NULL ELSE ('
            . 'SELECT t.name FROM note_tags x JOIN tags t ON t.id = x.tag_id'
            . " WHERE x.note_id = n.id AND lower(t.name) LIKE lower(:q) ESCAPE '\\'"
            . ' ORDER BY t.name LIMIT 1) END AS matched_tag'
            . ' FROM notes n'
            . ' LEFT JOIN note_tags nt ON nt.note_id = n.id'
            . ' WHERE ' . $condition
            . ' GROUP BY n.id'
            . ' ORDER BY n.updated_at DESC, n.id DESC'
            . ' LIMIT :limit OFFSET :offset';

        $stmt = $this->db->pdo()->prepare($sql);
        foreach ($params as $key => $value) {
            $stmt->bindValue($key, $value);
        }
        $stmt->bindValue('limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue('offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        return [
            'items' => $stmt->fetchAll(PDO::FETCH_ASSOC),
            'total' => $total,
        ];
    }

    /**
     * @param list<string> $ids
     * @return list<string>
     */
    public function findVisibleIdsInCanvas(string $canvasId, array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        $in = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->db->pdo()->prepare(
            "SELECT id FROM notes WHERE canvas_id = ? AND deleted_at IS NULL AND id IN ($in)"
        );
        $stmt->execute(array_merge([$canvasId], array_values($ids)));

        return array_values(array_map(
            static fn (array $row): string => (string) $row['id'],
            $stmt->fetchAll(PDO::FETCH_ASSOC),
        ));
    }

    /**
     * @param list<string> $titles
     * @return array<string, string>
     */
    public function findVisibleByLowerTitles(string $canvasId, array $titles): array
    {
        if ($titles === []) {
            return [];
        }

        $in = implode(',', array_fill(0, count($titles), '?'));
        $stmt = $this->db->pdo()->prepare(
            'SELECT id, lower(title) AS lt FROM notes'
            . " WHERE canvas_id = ? AND deleted_at IS NULL AND lower(title) IN ($in)"
            . ' ORDER BY created_at'
        );
        $stmt->execute(array_merge([$canvasId], array_map('mb_strtolower', array_values($titles))));

        $byLower = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key = mb_strtolower((string) $row['lt']);
            if (!isset($byLower[$key])) {
                $byLower[$key] = (string) $row['id'];
            }
        }

        return $byLower;
    }

    /**
     * @param list<string> $ids
     * @param list<string> $titles
     * @return list<array<string,mixed>>
     */
    public function findVisibleLinkTargets(string $canvasId, ?string $userId, array $ids, array $titles): array
    {
        if ($ids === [] && $titles === []) {
            return [];
        }

        [$visible, $visParams] = $this->visibilityCondition($userId);
        $select = 'SELECT n.id, n.title, n.is_relevant, n.visibility, n.author_id'
            . ' FROM notes n WHERE n.canvas_id = :canvasId AND n.deleted_at IS NULL';

        $rows = [];

        if ($ids !== []) {
            $placeholders = [];
            $params = ['canvasId' => $canvasId] + $visParams;
            foreach (array_values($ids) as $index => $id) {
                $key = 'id' . $index;
                $placeholders[] = ':' . $key;
                $params[$key] = $id;
            }

            $stmt = $this->db->pdo()->prepare(
                $select . ' AND n.id IN (' . implode(', ', $placeholders) . ') AND ' . $visible,
            );
            $stmt->execute($params);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $rows[] = $row;
            }
        }

        if ($titles !== []) {
            $placeholders = [];
            $params = ['canvasId' => $canvasId] + $visParams;
            foreach (array_values($titles) as $index => $title) {
                $key = 'title' . $index;
                $placeholders[] = ':' . $key;
                $params[$key] = mb_strtolower($title);
            }

            $stmt = $this->db->pdo()->prepare(
                $select . ' AND lower(n.title) IN (' . implode(', ', $placeholders) . ')'
                . ' AND ' . $visible . ' ORDER BY n.created_at',
            );
            $stmt->execute($params);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $rows[] = $row;
            }
        }

        return $rows;
    }

    public function setVisibility(string $noteId, string $visibility): void
    {
        $stmt = $this->db->pdo()->prepare(
            'UPDATE notes SET visibility = :visibility, updated_at = now() WHERE id = :id'
        );
        $stmt->execute(['visibility' => $visibility, 'id' => $noteId]);
    }

    public function findPublicIdsInCanvas(string $canvasId, array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        $in = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->db->pdo()->prepare(
            "SELECT id FROM notes
              WHERE canvas_id = ? AND deleted_at IS NULL AND is_relevant = true
                AND visibility = 'public' AND id IN ($in)"
        );
        $stmt->execute(array_merge([$canvasId], array_values($ids)));

        return array_values(array_map(
            static fn (array $row): string => (string) $row['id'],
            $stmt->fetchAll(PDO::FETCH_ASSOC),
        ));
    }

    public function findPublicByLowerTitles(string $canvasId, array $titles): array
    {
        if ($titles === []) {
            return [];
        }

        $in = implode(',', array_fill(0, count($titles), '?'));
        $stmt = $this->db->pdo()->prepare(
            'SELECT id, lower(title) AS lt FROM notes'
            . ' WHERE canvas_id = ? AND deleted_at IS NULL AND is_relevant = true'
            . " AND visibility = 'public' AND lower(title) IN ($in)"
            . ' ORDER BY created_at'
        );
        $stmt->execute(array_merge([$canvasId], array_map('mb_strtolower', array_values($titles))));

        $byLower = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key = mb_strtolower((string) $row['lt']);
            if (!isset($byLower[$key])) {
                $byLower[$key] = (string) $row['id'];
            }
        }

        return $byLower;
    }

    /** @return list<array<string,mixed>> */
    public function findTags(string $noteId): array
    {
        $stmt = $this->db->pdo()->prepare(
            'SELECT t.id, t.name, t.color FROM note_tags nt JOIN tags t ON t.id = nt.tag_id'
            . ' WHERE nt.note_id = :noteId ORDER BY t.name, t.id'
        );
        $stmt->execute(['noteId' => $noteId]);

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @param list<mixed> $tagIds */
    public function syncTags(string $noteId, array $tagIds): void
    {
        $pdo = $this->db->pdo();
        $pdo->prepare('DELETE FROM note_tags WHERE note_id = :noteId')->execute(['noteId' => $noteId]);
        if ($tagIds === []) {
            return;
        }
        $stmt = $pdo->prepare('INSERT INTO note_tags (note_id, tag_id) VALUES (:noteId, :tagId) ON CONFLICT DO NOTHING');
        foreach ($tagIds as $tagId) {
            if (is_string($tagId) && $tagId !== '') {
                $stmt->execute(['noteId' => $noteId, 'tagId' => $tagId]);
            }
        }
    }

    private static function escapeLike(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value);
    }
}
