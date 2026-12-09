<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface InvitationRepositoryInterface
{
    /** @return array<string,mixed> */
    public function upsertPendingForCanvas(string $canvasId, string $email, string $role, ?string $invitedBy): array;

    /** @return array<string,mixed>|null */
    public function findPendingById(string $invitationId): ?array;

    /** @return list<array<string,mixed>> */
    public function findPendingForEmailWithDetails(string $email): array;

    /** @return array<string,mixed>|null */
    public function findPendingByIdForUpdate(string $invitationId, string $email): ?array;

    public function accept(string $invitationId): void;

    /** @return bool false, */
    public function revoke(string $invitationId): bool;
}
