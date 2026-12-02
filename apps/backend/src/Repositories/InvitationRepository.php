<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

use PDO;
use Vistynq\Support\Database;

final class InvitationRepository implements InvitationRepositoryInterface
{
    public function __construct(private readonly Database $db)
    {
    }

    public function upsertPendingForCanvas(string $canvasId, string $email, string $role, ?string $invitedBy): array
    {
        return $this->upsertPending('canvas_id', $canvasId, $email, $role, $invitedBy);
    }

    public function upsertPendingForNote(string $noteId, string $email, string $role, ?string $invitedBy): array
    {
        return $this->upsertPending('note_id', $noteId, $email, $role, $invitedBy);
    }

    public function findPendingById(string $invitationId): ?array
    {
        $stmt = $this->db->pdo()->prepare(
            "SELECT * FROM invitations WHERE id = :id AND status = 'pending'"
        );
        $stmt->execute(['id' => $invitationId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function findPendingForEmailWithDetails(string $email): array
    {
        $stmt = $this->db->pdo()->prepare(
            "SELECT i.id, i.role, i.created_at,
                    CASE WHEN i.canvas_id IS NOT NULL THEN 'canvas' ELSE 'note' END AS resource_type,
                    COALESCE(i.canvas_id, n.canvas_id) AS canvas_id,
                    i.note_id,
                    COALESCE(c.title, n.title) AS title,
                    u.display_name AS invited_by_name
               FROM invitations i
               LEFT JOIN canvases c ON c.id = i.canvas_id
               LEFT JOIN notes n ON n.id = i.note_id
               LEFT JOIN users u ON u.id = i.invited_by
              WHERE i.email = :email AND i.status = 'pending'
              ORDER BY i.created_at DESC"
        );
        $stmt->execute(['email' => $email]);

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function findPendingByIdForUpdate(string $invitationId, string $email): ?array
    {
        $stmt = $this->db->pdo()->prepare(
            "SELECT i.*, COALESCE(i.canvas_id, n.canvas_id) AS resource_canvas_id
               FROM invitations i
               LEFT JOIN notes n ON n.id = i.note_id
              WHERE i.id = :id AND i.email = :email AND i.status = 'pending'
                FOR UPDATE OF i"
        );
        $stmt->execute(['id' => $invitationId, 'email' => $email]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function accept(string $invitationId): void
    {
        $stmt = $this->db->pdo()->prepare(
            "UPDATE invitations
                SET status = 'accepted', resolved_at = now()
              WHERE id = :id AND status = 'pending'"
        );
        $stmt->execute(['id' => $invitationId]);
    }

    public function revoke(string $invitationId): bool
    {
        $stmt = $this->db->pdo()->prepare(
            "UPDATE invitations
                SET status = 'revoked', resolved_at = now()
              WHERE id = :id AND status = 'pending'
              RETURNING id"
        );
        $stmt->execute(['id' => $invitationId]);

        return $stmt->fetchColumn() !== false;
    }

    /**
     * Partial unique index: ON CONFLICT (resource, email) WHERE pending.
     *
     * @return array<string,mixed> the stored invitation row
     */
    private function upsertPending(string $column, string $id, string $email, string $role, ?string $invitedBy): array
    {
        $stmt = $this->db->pdo()->prepare(
            "INSERT INTO invitations ({$column}, email, role, invited_by)
             VALUES (:resource_id, :email, :role, :invited_by)
             ON CONFLICT ({$column}, email) WHERE status = 'pending'
             DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by
             RETURNING *"
        );
        $stmt->execute([
            'resource_id' => $id,
            'email' => $email,
            'role' => $role,
            'invited_by' => $invitedBy,
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : [];
    }
}
