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
        return $this->upsertPending($canvasId, $email, $role, $invitedBy);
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
            "SELECT i.id, i.role, i.created_at, i.canvas_id,
                    c.title,
                    u.display_name AS invited_by_name
               FROM invitations i
               JOIN canvases c ON c.id = i.canvas_id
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
            "SELECT i.*
               FROM invitations i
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
     * Partial unique index: ON CONFLICT (canvas_id, email) WHERE pending.
     *
     * @return array<string,mixed> the stored invitation row
     */
    private function upsertPending(string $canvasId, string $email, string $role, ?string $invitedBy): array
    {
        $stmt = $this->db->pdo()->prepare(
            "INSERT INTO invitations (canvas_id, email, role, invited_by)
             VALUES (:resource_id, :email, :role, :invited_by)
             ON CONFLICT (canvas_id, email) WHERE status = 'pending'
             DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by
             RETURNING *"
        );
        $stmt->execute([
            'resource_id' => $canvasId,
            'email' => $email,
            'role' => $role,
            'invited_by' => $invitedBy,
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : [];
    }
}
