<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

use PDO;
use Vistynq\Support\Database;

final class AccessRepository implements AccessRepositoryInterface
{
    public function __construct(private readonly Database $db)
    {
    }

    public function listCanvasEntries(string $canvasId): array
    {
        $stmt = $this->db->pdo()->prepare(
            "SELECT a.user_id, u.email::text AS email, a.role,
                    NULL::uuid AS invitation_id, false AS pending
               FROM canvas_access a
               JOIN users u ON u.id = a.user_id
              WHERE a.canvas_id = :canvas_id
             UNION ALL
             SELECT NULL::uuid AS user_id, i.email::text AS email, i.role,
                    i.id AS invitation_id, true AS pending
               FROM invitations i
              WHERE i.canvas_id = :canvas_id AND i.status = 'pending'
              ORDER BY email"
        );
        $stmt->execute(['canvas_id' => $canvasId]);

        /** @var list<array{user_id: string|null, email: string, role: string, invitation_id: string|null, pending: bool}> $rows */
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return $rows;
    }

    public function grantCanvas(string $canvasId, string $userId, string $role, ?string $grantedBy): void
    {
        $stmt = $this->db->pdo()->prepare(
            'INSERT INTO canvas_access (canvas_id, user_id, role, granted_by)
             VALUES (:canvas_id, :user_id, :role, :granted_by)
             ON CONFLICT (canvas_id, user_id)
             DO UPDATE SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by'
        );
        $stmt->execute([
            'canvas_id' => $canvasId,
            'user_id' => $userId,
            'role' => $role,
            'granted_by' => $grantedBy,
        ]);
    }

    public function updateCanvasRole(string $canvasId, string $userId, string $role): bool
    {
        $stmt = $this->db->pdo()->prepare(
            'UPDATE canvas_access SET role = :role
              WHERE canvas_id = :canvas_id AND user_id = :user_id
              RETURNING user_id'
        );
        $stmt->execute(['role' => $role, 'canvas_id' => $canvasId, 'user_id' => $userId]);

        return $stmt->fetchColumn() !== false;
    }

    public function revokeCanvas(string $canvasId, string $userId): bool
    {
        $stmt = $this->db->pdo()->prepare(
            'DELETE FROM canvas_access WHERE canvas_id = :canvas_id AND user_id = :user_id'
        );
        $stmt->execute(['canvas_id' => $canvasId, 'user_id' => $userId]);

        return $stmt->rowCount() > 0;
    }
}
