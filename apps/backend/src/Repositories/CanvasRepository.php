<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

use PDO;
use Vistynq\Support\Database;

final class CanvasRepository implements CanvasRepositoryInterface
{
    private const USER_CANVAS_WHERE = 'c.owner_id = :userId OR ca.user_id IS NOT NULL';

    public function __construct(private readonly Database $db)
    {
    }

    /** @return array<string,mixed>|null */
    public function findById(string $id): ?array
    {
        $stmt = $this->db->pdo()->prepare('SELECT * FROM canvases WHERE id = :id');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    /** @return array{items: list<array<string,mixed>>, total: int} */
    public function findForUser(string $userId, int $limit, int $offset): array
    {


        $pdo = $this->db->pdo();

        $count = $pdo->prepare(
            'SELECT count(DISTINCT c.id) FROM canvases c'
            . ' LEFT JOIN canvas_access ca ON ca.canvas_id = c.id AND ca.user_id = :userId'
            . ' WHERE ' . self::USER_CANVAS_WHERE
        );
        $count->execute(['userId' => $userId]);
        $total = (int) $count->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT c.*,
                    CASE
                        WHEN c.owner_id = :userId THEN 'owner'
                        WHEN ca.role IS NOT NULL THEN ca.role
                        ELSE NULL
                    END as my_role,
                    (SELECT count(*) FROM notes n
                      WHERE n.canvas_id = c.id AND n.deleted_at IS NULL
                        AND n.is_relevant = true
                        AND (n.author_id = :userId
                             OR c.owner_id = :userId
                             OR EXISTS (SELECT 1 FROM canvas_access ca2
                                 WHERE ca2.canvas_id = c.id AND ca2.user_id = :userId)
                             OR c.access_level = 'public')
                        AND (n.visibility = 'public'
                             OR n.author_id = :userId
                             OR c.owner_id = :userId)) AS note_count
             FROM canvases c
             LEFT JOIN canvas_access ca ON ca.canvas_id = c.id AND ca.user_id = :userId
             WHERE " . self::USER_CANVAS_WHERE
            . ' ORDER BY c.created_at DESC, c.id DESC'
            . ' LIMIT :limit OFFSET :offset'
        );
        $stmt->bindValue('userId', $userId);
        $stmt->bindValue('limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue('offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        return [
            'items' => $stmt->fetchAll(PDO::FETCH_ASSOC),
            'total' => $total,
        ];
    }

    /** @return array<string,mixed> */
    public function create(string $ownerId, string $title): array
    {
        $stmt = $this->db->pdo()->prepare(
            'INSERT INTO canvases (owner_id, title) VALUES (:owner_id, :title) RETURNING *'
        );
        $stmt->execute(['owner_id' => $ownerId, 'title' => $title]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : [];
    }

    /** @param array<string,mixed> $fields */
    public function update(string $id, array $fields): void
    {
        $sets = [];
        $params = ['id' => $id];
        foreach (['title'] as $key) {
            if (array_key_exists($key, $fields)) {
                $sets[] = $key . ' = :' . $key;
                $params[$key] = $fields[$key];
            }
        }
        if ($sets === []) {
            return;
        }
        $sets[] = 'updated_at = now()';
        $sql = 'UPDATE canvases SET ' . implode(', ', $sets) . ' WHERE id = :id';
        $stmt = $this->db->pdo()->prepare($sql);
        $stmt->execute($params);
    }


    public function delete(string $id): void
    {


        $this->db->transaction(function () use ($id): void {
            $stmt = $this->db->pdo()->prepare('DELETE FROM canvases WHERE id = :id');
            $stmt->execute(['id' => $id]);
        });
    }

    public function findCanvasAccess(string $canvasId, string $userId): ?string
    {
        $stmt = $this->db->pdo()->prepare('SELECT role FROM canvas_access WHERE canvas_id = :canvas_id AND user_id = :user_id');
        $stmt->execute(['canvas_id' => $canvasId, 'user_id' => $userId]);
        $role = $stmt->fetchColumn();

        return is_string($role) ? $role : null;
    }

    public function findByPublicSlug(string $slug): ?array
    {
        $stmt = $this->db->pdo()->prepare(
            "SELECT * FROM canvases WHERE public_slug = :slug AND access_level = 'public'"
        );
        $stmt->execute(['slug' => $slug]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function setAccessLevel(string $canvasId, string $level, ?string $publicSlug): void
    {
        $stmt = $this->db->pdo()->prepare(
            'UPDATE canvases
                SET access_level = :level, public_slug = :public_slug, updated_at = now()
              WHERE id = :id'
        );
        $stmt->execute([
            'level' => $level,
            'public_slug' => $publicSlug,
            'id' => $canvasId,
        ]);
    }
}
